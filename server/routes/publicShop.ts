import crypto from 'node:crypto';
import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import {
  decryptToken,
  encryptToken,
  hydrateUserAccount,
  logAudit,
  signPublicShopOrderToken,
  verifyPublicShopOrderToken,
} from '../security.ts';
import { callGenyApi, createUserNotification, reconcileOrderFromGeny } from '../genyClient.ts';
import { publishKlyoEvent } from '../realtime.ts';
import {
  computeEffectiveGenyPrice,
  normalizeCameroonPhone,
  validateOperatorForPhone,
} from '../../src/shared/genyRules.ts';
import type { KlyoOrder, KlyoPlan } from '../../src/shared/types.ts';
import { getAppDownloadsConfig, resolveResellerTenantContext } from '../tenantUtils.ts';

const router = Router();

function hydratePlanRow(row: Record<string, unknown>, tenantMarkupXaf = 0): KlyoPlan {
  const wholesale = Number(row.wholesale_price);
  const minPrice = Number(row.customer_price_min);
  const maxPrice = Number(row.customer_price_max);
  const baseDefault = Number(row.customer_price_default);
  const baseRecommended =
    row.klyo_recommended_price !== null ? Number(row.klyo_recommended_price) : null;

  const effectiveBase = baseRecommended ?? baseDefault;
  const withTenantMarkup =
    tenantMarkupXaf > 0
      ? Math.min(maxPrice, Math.max(minPrice, effectiveBase + tenantMarkupXaf))
      : baseRecommended;

  return {
    geny_plan_id: String(row.geny_plan_id),
    name: String(row.name),
    quota_bytes: row.quota_bytes !== null ? Number(row.quota_bytes) : null,
    duration_value: Number(row.duration_value),
    duration_unit: row.duration_unit as KlyoPlan['duration_unit'],
    window: row.window ? String(row.window) : null,
    device_limit: row.device_limit !== null ? Number(row.device_limit) : null,
    public_price: Number(row.public_price),
    wholesale_price: wholesale,
    customer_price_min: minPrice,
    customer_price_max: maxPrice,
    customer_price_default: baseDefault,
    klyo_recommended_price: withTenantMarkup,
    available_modes: JSON.parse(String(row.available_modes_json || '[]')),
    operators: JSON.parse(String(row.operators_json || '[]')),
    synced_at: Number(row.synced_at),
    active: Boolean(row.active),
  };
}

async function resolveActiveResellerByCode(rawCode: string) {
  const cleanCode = String(rawCode || '').trim().toUpperCase();
  if (!cleanCode) return null;

  const row = await db.get<Record<string, unknown>>(
    `SELECT u.*
     FROM users u
     JOIN reseller_profiles rp ON rp.user_id = u.id
     WHERE UPPER(rp.reseller_code) = ?
       AND u.role = 'reseller'
       AND u.status = 'active'
       AND rp.status = 'active'`,
    cleanCode
  );
  if (!row) return null;
  return hydrateUserAccount(row);
}

function toPublicOrderDto(row: Record<string, unknown>) {
  return {
    order_ref: String(row.order_ref),
    plan_name: String(row.plan_name),
    operator: String(row.operator) as 'mtn' | 'orange',
    payer_phone: String(row.payer_phone),
    amount_xaf: Number(row.customer_price_sent_to_geny),
    status: String(row.status) as KlyoOrder['status'],
    requires_otp: Boolean(row.requires_otp),
    otp_instruction: String(row.otp_instruction || ''),
    failure_message: row.failure_message ? String(row.failure_message) : null,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
    succeeded_at: row.succeeded_at ? Number(row.succeeded_at) : null,
  };
}

router.get('/:resellerCode', async (req, res) => {
  const reseller = await resolveActiveResellerByCode(req.params.resellerCode);
  if (!reseller || !reseller.reseller_profile) {
    res.status(404).json({ error: 'Boutique revendeur introuvable ou inactive.', code: 'shop_not_found' });
    return;
  }

  const [planRows, tenantCtx, appDownloads] = await Promise.all([
    db.all<Record<string, unknown>>('SELECT * FROM plans WHERE active = 1 ORDER BY wholesale_price ASC'),
    resolveResellerTenantContext(reseller),
    getAppDownloadsConfig(),
  ]);

  const policy = reseller.reseller_profile.pricing_policy;
  const plans = planRows
    .map((row) => {
      const plan = hydratePlanRow(row, tenantCtx.tenantMarkupXaf);
      const effective = computeEffectiveGenyPrice(plan, policy);
      return {
        geny_plan_id: plan.geny_plan_id,
        name: plan.name,
        quota_bytes: plan.quota_bytes,
        duration_value: plan.duration_value,
        duration_unit: plan.duration_unit,
        window: plan.window,
        device_limit: plan.device_limit,
        operators: plan.operators,
        available_modes: plan.available_modes,
        applicable_geny_price: effective.customerPrice,
      };
    })
    .filter((p) => p.available_modes.includes('direct'));

  res.json({
    shop: {
      reseller_code: reseller.reseller_profile.reseller_code,
      reseller_name: reseller.name,
      brand_name: tenantCtx.tenantBrandName || 'KLYO',
      support_whatsapp: appDownloads.support_whatsapp || reseller.phone || '',
      app_downloads: appDownloads,
    },
    plans,
  });
});

router.post('/:resellerCode/orders', async (req, res) => {
  const reseller = await resolveActiveResellerByCode(req.params.resellerCode);
  if (!reseller || !reseller.reseller_profile) {
    res.status(404).json({ error: 'Boutique revendeur introuvable ou inactive.', code: 'shop_not_found' });
    return;
  }

  const planId = String(req.body?.plan_id || '').trim();
  const planRow = await db.get<Record<string, unknown>>(
    'SELECT * FROM plans WHERE geny_plan_id = ? AND active = 1',
    planId
  );
  if (!planRow) {
    res.status(404).json({ error: 'Ce forfait n’est plus disponible.', code: 'plan_not_found' });
    return;
  }

  const tenantCtx = await resolveResellerTenantContext(reseller);
  const plan = hydratePlanRow(planRow, tenantCtx.tenantMarkupXaf);
  if (!plan.available_modes.includes('direct')) {
    res.status(422).json({ error: 'Ce forfait n’est pas disponible en paiement direct Mobile Money.', code: 'mode_not_enabled' });
    return;
  }

  const phoneNorm = normalizeCameroonPhone(String(req.body?.phone || ''));
  if (!phoneNorm.valid) {
    res.status(400).json({ error: phoneNorm.error, code: 'invalid_phone' });
    return;
  }

  const operator = String(req.body?.operator || '').trim().toLowerCase();
  const opCheck = validateOperatorForPhone(phoneNorm.local9, operator, plan.operators);
  if (!opCheck.valid) {
    res.status(400).json({ error: opCheck.error, code: 'invalid_operator' });
    return;
  }

  const priceCheck = computeEffectiveGenyPrice(plan, reseller.reseller_profile.pricing_policy, null);
  if (!priceCheck.valid) {
    res.status(422).json({ error: priceCheck.error, code: 'price_out_of_range' });
    return;
  }

  const tenantMargin =
    tenantCtx.tenantOwnerId && tenantCtx.tenantMarkupXaf > 0
      ? Math.max(0, Math.min(priceCheck.genyMargin, tenantCtx.tenantMarkupXaf))
      : 0;

  const payerName = String(req.body?.payer_name || 'Client Boutique').trim().slice(0, 60) || 'Client Boutique';
  const orderRef = `KLYO-SHOP-${reseller.id}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const resellerCode = reseller.reseller_profile.reseller_code;
  const shopAccessToken = signPublicShopOrderToken(orderRef, resellerCode);

  const genyPayload: Record<string, unknown> = {
    mode: 'direct',
    order_ref: orderRef,
    plan_id: plan.geny_plan_id,
    customer: {
      phone: phoneNorm.e164,
      operator,
      name: payerName,
    },
    customer_price: priceCheck.customerPrice,
    customer_ref: `SHOP-${resellerCode}`,
  };

  const now = nowSec();
  const insertResult = await db.run(
    `INSERT INTO orders (
      order_ref, reseller_id, tenant_owner_id, geny_plan_id, plan_name, mode, payer_phone, operator,
      payer_name, customer_ref, topup_code, wholesale_price, customer_price_sent_to_geny,
      reseller_declared_sale_price, geny_margin, tenant_margin, failover_used, currency, status, final,
      request_payload_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'direct', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 0, 'XAF', 'pending', 0, ?, ?, ?)`,
    orderRef,
    reseller.id,
    tenantCtx.tenantOwnerId,
    plan.geny_plan_id,
    plan.name,
    phoneNorm.e164,
    operator,
    payerName,
    `SHOP-${resellerCode}`,
    plan.wholesale_price,
    priceCheck.customerPrice,
    priceCheck.customerPrice,
    priceCheck.genyMargin,
    tenantMargin,
    JSON.stringify(genyPayload),
    now,
    now
  );

  const localOrderId = Number(insertResult.lastInsertRowid);
  await logAudit(reseller.id, 'public_shop.order_created', 'order', orderRef, {
    reseller_code: resellerCode,
    plan_id: plan.geny_plan_id,
    operator,
    customer_price: priceCheck.customerPrice,
  });

  const genyRes = await callGenyApi<Record<string, unknown>>(
    'public_shop_create_order',
    'POST',
    '/orders',
    genyPayload,
    tenantCtx.tenantOwnerId ? { tenantOwnerId: tenantCtx.tenantOwnerId } : undefined
  );

  if (genyRes.status === 402 && genyRes.errorCode === 'payment_refused') {
    await db.run(
      `UPDATE orders SET status = 'failed', failure_code = 'payment_refused', failure_message = ?, request_id = ?, failover_used = ?, updated_at = ? WHERE id = ?`,
      genyRes.errorMessage || 'Paiement refusé par l’opérateur.',
      genyRes.requestId,
      genyRes.failoverUsed ? 1 : 0,
      nowSec(),
      localOrderId
    );
    const updated = (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', localOrderId))!;
    res.status(402).json({
      error: genyRes.errorMessage || 'Paiement refusé par l’opérateur Mobile Money.',
      code: 'payment_refused',
      order: toPublicOrderDto(updated),
      shop_access_token: shopAccessToken,
    });
    return;
  }

  if (!genyRes.ok) {
    const nonConsumingCodes = new Set([
      'invalid_phone',
      'invalid_operator',
      'price_out_of_range',
      'plan_not_found',
      'mode_not_enabled',
      'payment_unavailable',
      'operator_unavailable',
      'daily_cap_reached',
      'rate_limited',
      'upstream_rate_limited',
      'upstream_auth_failed',
      'upstream_forbidden',
      'invalid_request',
    ]);
    if (genyRes.errorCode && nonConsumingCodes.has(genyRes.errorCode)) {
      await db.run('DELETE FROM orders WHERE id = ?', localOrderId);
      res.status(genyRes.status).json({
        error: genyRes.errorMessage || 'La demande n’a pas pu être initiée.',
        code: genyRes.errorCode,
      });
      return;
    }

    await db.run(
      `UPDATE orders SET failure_code = ?, failure_message = ?, request_id = ?, failover_used = ?, updated_at = ? WHERE id = ?`,
      genyRes.errorCode || 'provider_error',
      genyRes.errorMessage || 'Réponse incertaine. Vérification automatique en cours.',
      genyRes.requestId,
      genyRes.failoverUsed ? 1 : 0,
      nowSec(),
      localOrderId
    );
    const pendingRow = (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', localOrderId))!;
    res.status(202).json({
      order: toPublicOrderDto(pendingRow),
      shop_access_token: shopAccessToken,
      token: null,
    });
    return;
  }

  const g = genyRes.data;
  const payment = (g.payment || {}) as Record<string, unknown>;
  const requiresOtp = Boolean(payment.requires_otp);
  const otpInstruction = String(payment.otp_instruction || '');
  const nextStatus = String(g.status || 'pending');
  const nowAfter = nowSec();
  const immediateCode = g.code ? String(g.code) : null;
  const codeKind = g.code_kind ? String(g.code_kind) : null;
  const codeBalance = g.code_balance ? JSON.stringify(g.code_balance) : null;

  await db.run(
    `UPDATE orders SET
      geny_reference = ?, geny_margin = COALESCE(?, geny_margin), status = ?, final = ?,
      requires_otp = ?, otp_instruction = ?, code_kind = COALESCE(?, code_kind),
      code_balance_json = COALESCE(?, code_balance_json),
      request_id = ?, failover_used = ?, livemode = ?, updated_at = ?,
      succeeded_at = CASE WHEN ? = 'succeeded' THEN COALESCE(succeeded_at, ?) ELSE succeeded_at END
     WHERE id = ?`,
    g.reference ? String(g.reference) : null,
    g.margin !== undefined ? Number(g.margin) : null,
    nextStatus,
    g.final ? 1 : 0,
    requiresOtp ? 1 : 0,
    otpInstruction,
    codeKind,
    codeBalance,
    genyRes.requestId,
    genyRes.failoverUsed ? 1 : 0,
    g.livemode ? 1 : 0,
    nowAfter,
    nextStatus,
    nowAfter,
    localOrderId
  );

  let deliveredToken: string | null = null;
  if (nextStatus === 'succeeded' && immediateCode) {
    await db.run(
      'INSERT INTO order_tokens (order_id, token_encrypted, code_kind, retrieved_at, shown_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(order_id) DO NOTHING',
      localOrderId,
      encryptToken(immediateCode),
      codeKind || 'new',
      nowAfter,
      nowAfter
    );
    deliveredToken = immediateCode;
    await createUserNotification(
      reseller.id,
      'code_available',
      'Vente boutique publique réussie',
      `${plan.name} acheté via votre lien boutique (${phoneNorm.e164}).`,
      orderRef
    );
  }

  const created = (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', localOrderId))!;
  publishKlyoEvent({
    type: 'order.updated',
    reseller_id: reseller.id,
    tenant_owner_id: tenantCtx.tenantOwnerId ?? undefined,
    order_ref: orderRef,
    status: nextStatus as KlyoOrder['status'],
  });

  res.status(201).json({
    order: toPublicOrderDto(created),
    shop_access_token: shopAccessToken,
    token: deliveredToken,
  });
});

router.post('/:resellerCode/orders/:orderRef/refresh', async (req, res) => {
  const reseller = await resolveActiveResellerByCode(req.params.resellerCode);
  if (!reseller || !reseller.reseller_profile) {
    res.status(404).json({ error: 'Boutique introuvable.', code: 'shop_not_found' });
    return;
  }
  const orderRef = req.params.orderRef;
  const shopToken = String(req.headers['x-shop-token'] || req.body?.shop_access_token || '');
  if (!verifyPublicShopOrderToken(orderRef, reseller.reseller_profile.reseller_code, shopToken)) {
    res.status(403).json({ error: 'Jeton de commande boutique invalide.', code: 'forbidden' });
    return;
  }

  const local = await db.get<Record<string, unknown>>(
    'SELECT id FROM orders WHERE order_ref = ? AND reseller_id = ?',
    orderRef,
    reseller.id
  );
  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  const updated = await reconcileOrderFromGeny(orderRef);
  let token: string | null = null;
  if (updated && String(updated.status) === 'succeeded') {
    const tok = await db.get<{ token_encrypted: string }>(
      'SELECT token_encrypted FROM order_tokens WHERE order_id = ?',
      Number(local.id)
    );
    if (tok) {
      token = decryptToken(tok.token_encrypted);
      await db.run('UPDATE order_tokens SET shown_at = COALESCE(shown_at, ?) WHERE order_id = ?', nowSec(), Number(local.id));
    }
  }

  res.json({
    order: toPublicOrderDto(updated!),
    token,
  });
});

router.post('/:resellerCode/orders/:orderRef/otp', async (req, res) => {
  const reseller = await resolveActiveResellerByCode(req.params.resellerCode);
  if (!reseller || !reseller.reseller_profile) {
    res.status(404).json({ error: 'Boutique introuvable.', code: 'shop_not_found' });
    return;
  }
  const orderRef = req.params.orderRef;
  const shopToken = String(req.headers['x-shop-token'] || req.body?.shop_access_token || '');
  if (!verifyPublicShopOrderToken(orderRef, reseller.reseller_profile.reseller_code, shopToken)) {
    res.status(403).json({ error: 'Jeton de commande boutique invalide.', code: 'forbidden' });
    return;
  }

  const local = await db.get<Record<string, unknown>>(
    'SELECT * FROM orders WHERE order_ref = ? AND reseller_id = ?',
    orderRef,
    reseller.id
  );
  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  const otp = String(req.body?.otp || '').trim();
  if (!otp) {
    res.status(400).json({ error: 'Code OTP requis.', code: 'invalid_otp' });
    return;
  }

  const tenantOwnerId = local.tenant_owner_id ? Number(local.tenant_owner_id) : null;
  const genyRes = await callGenyApi<Record<string, unknown>>(
    'public_shop_otp',
    'POST',
    `/orders/${encodeURIComponent(orderRef)}/otp`,
    { otp },
    tenantOwnerId ? { tenantOwnerId } : undefined
  );

  if (!genyRes.ok) {
    res.status(genyRes.status).json({
      error: genyRes.errorMessage || 'Code OTP refusé.',
      code: genyRes.errorCode || 'invalid_otp',
    });
    return;
  }

  const updated = await reconcileOrderFromGeny(orderRef);
  let token: string | null = null;
  if (updated && String(updated.status) === 'succeeded') {
    const tok = await db.get<{ token_encrypted: string }>(
      'SELECT token_encrypted FROM order_tokens WHERE order_id = ?',
      Number(local.id)
    );
    if (tok) {
      token = decryptToken(tok.token_encrypted);
    }
  }

  res.json({
    order: toPublicOrderDto(updated || local),
    token,
  });
});

export default router;
