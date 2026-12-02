import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { db, nowSec } from '../db.ts';
import { decryptToken, encryptToken, hashSessionToken, logAudit } from '../security.ts';
import {
  callGenyApi,
  fetchGenyAccountSummary,
  fetchGenyEarningsLedger,
  lookupCodeInGeny,
  reconcileOrderFromGeny,
} from '../genyClient.ts';
import {
  computeEffectiveGenyPrice,
  isValidOrderRef,
  normalizeCameroonPhone,
  sanitizeCustomerRef,
  validateOperatorForPhone,
  validateWebhookUrl,
} from '../../src/shared/genyRules.ts';
import { dispatchPartnerWebhooks, getDistributorBalanceXaf } from '../tenantUtils.ts';
import type { KlyoPlan } from '../../src/shared/types.ts';

interface PartnerRequest extends Request {
  partnerKey?: {
    id: number;
    ownerUserId: number;
    ownerRole: string;
    brandName: string;
    markupXaf: number;
    allowWallet: boolean;
    webhookUrl: string;
    webhookEnabled: boolean;
    livemode: boolean;
  };
}

async function requirePartnerApiKey(req: PartnerRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Clé API partenaire manquante (Bearer klyo_...).', code: 'unauthorized' });
      return;
    }
    const rawKey = auth.slice(7).trim();
    const keyHash = hashSessionToken(rawKey);
    const row = await db.get<Record<string, unknown>>(
      `SELECT k.*, u.role as owner_role, u.name as owner_name, u.status as owner_status,
              tc.brand_name, tc.markup_xaf, tc.allow_wallet
       FROM partner_api_keys k
       JOIN users u ON u.id = k.owner_user_id
       LEFT JOIN tenant_configs tc ON tc.user_id = u.id
       WHERE k.key_hash = ? AND k.active = 1`,
      keyHash
    );

    if (!row || String(row.owner_status) !== 'active') {
      res.status(401).json({ error: 'Clé API partenaire invalide ou révoquée.', code: 'unauthorized' });
      return;
    }

    await db.run('UPDATE partner_api_keys SET last_used_at = ? WHERE id = ?', nowSec(), Number(row.id));

    req.partnerKey = {
      id: Number(row.id),
      ownerUserId: Number(row.owner_user_id),
      ownerRole: String(row.owner_role),
      brandName: String(row.brand_name || row.owner_name || 'KLYO Partner'),
      markupXaf: Math.max(0, Number(row.markup_xaf || 0)),
      allowWallet: Boolean(row.allow_wallet),
      webhookUrl: String(row.webhook_url || ''),
      webhookEnabled: Boolean(row.webhook_enabled),
      livemode: Boolean(row.livemode),
    };
    next();
  } catch (err) {
    console.error('Partner API auth error:', err);
    res.status(500).json({ error: 'Erreur interne API partenaire.', code: 'server_error' });
  }
}

const router = Router();
router.use(requirePartnerApiKey);

router.get('/account', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  let balance = 0;
  if (pk.ownerRole === 'distributor') {
    balance = await getDistributorBalanceXaf(pk.ownerUserId);
  } else {
    const acct = await fetchGenyAccountSummary(pk.ownerRole === 'partner_admin' ? pk.ownerUserId : null);
    balance = Number(acct?.balances?.earnings || 0);
  }

  res.json({
    object: 'partner_account',
    owner_id: pk.ownerUserId,
    brand_name: pk.brandName,
    livemode: pk.livemode,
    modes: { direct: true, wallet: pk.allowWallet },
    balances: { available_xaf: balance, currency: 'XAF' },
    webhook: pk.webhookUrl ? { url: pk.webhookUrl, enabled: pk.webhookEnabled } : null,
  });
});

router.get('/plans', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  const rows = await db.all<Record<string, unknown>>('SELECT * FROM plans WHERE active = 1 ORDER BY wholesale_price ASC');
  const plans = rows.map((row) => {
    const wholesale = Number(row.wholesale_price);
    const min = Number(row.customer_price_min);
    const max = Number(row.customer_price_max);
    const base =
      row.klyo_recommended_price !== null
        ? Number(row.klyo_recommended_price)
        : Number(row.customer_price_default);
    const effective = Math.min(max, Math.max(min, base + pk.markupXaf));
    return {
      id: String(row.geny_plan_id),
      name: String(row.name),
      quota_bytes: row.quota_bytes !== null ? Number(row.quota_bytes) : null,
      duration_value: Number(row.duration_value),
      duration_unit: String(row.duration_unit),
      wholesale_price: wholesale,
      recommended_price: effective,
      customer_price: { min, max, default: effective },
      modes: JSON.parse(String(row.available_modes_json || '[]')),
      operators: JSON.parse(String(row.operators_json || '[]')),
    };
  });
  res.json({ object: 'list', data: plans });
});

router.post('/orders', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  const planId = String(req.body?.plan_id || '').trim();
  const planRow = await db.get<Record<string, unknown>>(
    'SELECT * FROM plans WHERE geny_plan_id = ? AND active = 1',
    planId
  );
  if (!planRow) {
    res.status(404).json({ error: 'Forfait introuvable.', code: 'plan_not_found' });
    return;
  }

  const mode = String(req.body?.mode || 'direct').toLowerCase() === 'wallet' ? 'wallet' : 'direct';
  if (mode === 'wallet' && !pk.allowWallet) {
    res.status(403).json({ error: 'Mode wallet non autorisé sur cette clé partenaire.', code: 'mode_not_enabled' });
    return;
  }

  const customer = (req.body?.customer || {}) as Record<string, unknown>;
  const phoneNorm = normalizeCameroonPhone(String(customer.phone ?? req.body?.phone ?? ''));
  if (!phoneNorm.valid) {
    res.status(400).json({ error: phoneNorm.error, code: 'invalid_phone' });
    return;
  }

  const operators = JSON.parse(String(planRow.operators_json || '[]'));
  const operator = String(customer.operator ?? req.body?.operator ?? '').toLowerCase();
  const opCheck = validateOperatorForPhone(phoneNorm.local9, operator, operators);
  if (!opCheck.valid) {
    res.status(400).json({ error: opCheck.error, code: 'invalid_operator' });
    return;
  }

  const planObj: KlyoPlan = {
    geny_plan_id: String(planRow.geny_plan_id),
    name: String(planRow.name),
    quota_bytes: planRow.quota_bytes !== null ? Number(planRow.quota_bytes) : null,
    duration_value: Number(planRow.duration_value),
    duration_unit: planRow.duration_unit as KlyoPlan['duration_unit'],
    window: planRow.window ? String(planRow.window) : null,
    device_limit: planRow.device_limit !== null ? Number(planRow.device_limit) : null,
    public_price: Number(planRow.public_price),
    wholesale_price: Number(planRow.wholesale_price),
    customer_price_min: Number(planRow.customer_price_min),
    customer_price_max: Number(planRow.customer_price_max),
    customer_price_default: Number(planRow.customer_price_default),
    klyo_recommended_price:
      planRow.klyo_recommended_price !== null ? Number(planRow.klyo_recommended_price) : null,
    available_modes: JSON.parse(String(planRow.available_modes_json || '[]')),
    operators,
    synced_at: Number(planRow.synced_at),
    active: true,
  };

  const requestedPrice =
    req.body?.customer_price !== undefined ? Number(req.body.customer_price) : null;
  const priceCheck = computeEffectiveGenyPrice(planObj, null, requestedPrice);
  if (!priceCheck.valid) {
    res.status(422).json({ error: priceCheck.error, code: 'price_out_of_range' });
    return;
  }

  const orderRef =
    req.body?.order_ref && isValidOrderRef(String(req.body.order_ref))
      ? String(req.body.order_ref)
      : `KPART-${pk.ownerUserId}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const existing = await db.get('SELECT id FROM orders WHERE order_ref = ?', orderRef);
  if (existing) {
    res.status(409).json({ error: 'order_ref déjà utilisé.', code: 'idempotency_conflict' });
    return;
  }

  const customerRef = sanitizeCustomerRef(String(req.body?.customer_ref || `API-${pk.ownerUserId}`));
  const topupCode = req.body?.topup_code ? String(req.body.topup_code).trim() : null;
  const payerName = String(customer.name || pk.brandName).trim().slice(0, 80);

  const genyPayload: Record<string, unknown> = {
    mode,
    order_ref: orderRef,
    plan_id: planObj.geny_plan_id,
    customer: { phone: phoneNorm.e164, operator, name: payerName },
    customer_price: priceCheck.customerPrice,
    customer_ref: customerRef,
    ...(topupCode ? { topup_code: topupCode } : {}),
  };

  const now = nowSec();
  const tenantMargin = Math.max(0, Math.min(priceCheck.genyMargin, pk.markupXaf));
  const insert = await db.run(
    `INSERT INTO orders (
      order_ref, reseller_id, tenant_owner_id, geny_plan_id, plan_name, mode, payer_phone, operator,
      payer_name, customer_ref, topup_code, wholesale_price, customer_price_sent_to_geny,
      geny_margin, tenant_margin, failover_used, currency, status, final, request_payload_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'XAF', 'pending', 0, ?, ?, ?)`,
    orderRef,
    pk.ownerUserId,
    pk.ownerUserId,
    planObj.geny_plan_id,
    planObj.name,
    mode,
    phoneNorm.e164,
    operator,
    payerName,
    customerRef,
    topupCode,
    planObj.wholesale_price,
    priceCheck.customerPrice,
    priceCheck.genyMargin,
    tenantMargin,
    JSON.stringify(genyPayload),
    now,
    now
  );
  const localId = Number(insert.lastInsertRowid);

  const genyRes = await callGenyApi<Record<string, unknown>>(
    'partner_api_create_order',
    'POST',
    '/orders',
    genyPayload,
    { tenantOwnerId: pk.ownerUserId }
  );

  if (!genyRes.ok) {
    await db.run(
      "UPDATE orders SET status = 'failed', failure_code = ?, failure_message = ?, updated_at = ? WHERE id = ?",
      genyRes.errorCode || 'provider_error',
      genyRes.errorMessage || 'Erreur fournisseur',
      nowSec(),
      localId
    );
    res.status(genyRes.status).json({ error: genyRes.errorMessage, code: genyRes.errorCode });
    return;
  }

  const g = genyRes.data;
  const code = g.code ? String(g.code) : null;
  const nextStatus = String(g.status || 'pending');
  const payment = (g.payment || {}) as Record<string, unknown>;
  const after = nowSec();

  await db.run(
    `UPDATE orders SET
      geny_reference = ?, status = ?, final = ?, requires_otp = ?, otp_instruction = ?,
      code_kind = COALESCE(?, code_kind), request_id = ?, failover_used = ?, updated_at = ?,
      succeeded_at = CASE WHEN ? = 'succeeded' THEN ? ELSE succeeded_at END
     WHERE id = ?`,
    g.reference ? String(g.reference) : null,
    nextStatus,
    g.final ? 1 : 0,
    payment.requires_otp ? 1 : 0,
    String(payment.otp_instruction || ''),
    g.code_kind ? String(g.code_kind) : null,
    genyRes.requestId,
    genyRes.failoverUsed ? 1 : 0,
    after,
    nextStatus,
    after,
    localId
  );

  if (nextStatus === 'succeeded' && code) {
    await db.run(
      'INSERT INTO order_tokens (order_id, token_encrypted, code_kind, retrieved_at) VALUES (?, ?, ?, ?) ON CONFLICT(order_id) DO NOTHING',
      localId,
      encryptToken(code),
      g.code_kind ? String(g.code_kind) : 'new',
      after
    );
    await dispatchPartnerWebhooks(pk.ownerUserId, 'order.succeeded', { order_ref: orderRef, status: 'succeeded', code });
  }

  await logAudit(pk.ownerUserId, 'partner_api.order_created', 'order', orderRef, { mode, operator });

  res.status(201).json({
    order_ref: orderRef,
    reference: g.reference || null,
    status: nextStatus,
    mode,
    requires_otp: Boolean(payment.requires_otp),
    otp_instruction: String(payment.otp_instruction || ''),
    code,
    customer_price: priceCheck.customerPrice,
  });
});

router.get('/orders/:orderRef', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  const local = await db.get<Record<string, unknown>>(
    'SELECT * FROM orders WHERE order_ref = ? AND tenant_owner_id = ?',
    req.params.orderRef,
    pk.ownerUserId
  );
  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  const updated = (await reconcileOrderFromGeny(req.params.orderRef)) || local;
  const tok = await db.get<{ token_encrypted: string }>(
    'SELECT token_encrypted FROM order_tokens WHERE order_id = ?',
    Number(local.id)
  );
  const code = tok ? decryptToken(String(tok.token_encrypted)) : null;

  res.json({
    order_ref: String(updated.order_ref),
    status: String(updated.status),
    final: Boolean(updated.final),
    requires_otp: Boolean(updated.requires_otp),
    otp_instruction: String(updated.otp_instruction || ''),
    code,
    failure_code: updated.failure_code ? String(updated.failure_code) : null,
    failure_message: updated.failure_message ? String(updated.failure_message) : null,
  });
});

router.post('/orders/:orderRef/otp', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  const local = await db.get<Record<string, unknown>>(
    'SELECT * FROM orders WHERE order_ref = ? AND tenant_owner_id = ?',
    req.params.orderRef,
    pk.ownerUserId
  );
  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  const otp = String(req.body?.otp || '').trim();
  const genyRes = await callGenyApi<Record<string, unknown>>(
    'partner_api_submit_otp',
    'POST',
    `/orders/${encodeURIComponent(req.params.orderRef)}/otp`,
    { otp },
    { tenantOwnerId: pk.ownerUserId }
  );
  if (!genyRes.ok) {
    res.status(genyRes.status).json({ error: genyRes.errorMessage, code: genyRes.errorCode });
    return;
  }
  const updated = await reconcileOrderFromGeny(req.params.orderRef);
  res.json({ order_ref: req.params.orderRef, status: updated?.status });
});

router.post('/codes/lookup', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  const code = String(req.body?.code || '').trim();
  if (!code) {
    res.status(400).json({ error: 'Code requis.', code: 'invalid_request' });
    return;
  }
  const result = await lookupCodeInGeny(code, pk.ownerUserId);
  if (!result.ok) {
    res.status(result.status).json({ error: result.errorMessage, code: result.errorCode });
    return;
  }
  res.json(result.data);
});

router.get('/ledger', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  if (pk.ownerRole === 'distributor') {
    const balance = await getDistributorBalanceXaf(pk.ownerUserId);
    const payouts = await db.all(
      'SELECT payout_ref, phone, operator, amount_xaf, status, created_at FROM payouts WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 50',
      pk.ownerUserId
    );
    res.json({ balance, currency: 'XAF', payouts });
    return;
  }
  const ledger = await fetchGenyEarningsLedger(50, pk.ownerRole === 'partner_admin' ? pk.ownerUserId : null);
  res.json({ balance: ledger.balance, currency: 'XAF', data: ledger.entries });
});

router.put('/webhook', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  const url = String(req.body?.url || '').trim();
  const check = validateWebhookUrl(url);
  if (!check.valid) {
    res.status(400).json({ error: check.error, code: 'invalid_webhook_url' });
    return;
  }
  const enabled = req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : 1;
  await db.run(
    'UPDATE partner_api_keys SET webhook_url = ?, webhook_enabled = ? WHERE id = ?',
    url,
    enabled,
    pk.id
  );
  res.json({ url, enabled: Boolean(enabled) });
});

router.post('/webhook/test', async (req: PartnerRequest, res) => {
  const pk = req.partnerKey!;
  if (!pk.webhookUrl || !pk.webhookEnabled) {
    res.status(409).json({ error: 'Webhook non configuré ou désactivé.', code: 'webhook_not_configured' });
    return;
  }
  await dispatchPartnerWebhooks(pk.ownerUserId, 'ping', { object: 'ping', owner_id: pk.ownerUserId });
  res.status(202).json({ ok: true });
});

export default router;
