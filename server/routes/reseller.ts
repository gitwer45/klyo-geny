import crypto from 'node:crypto';
import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import {
  decryptToken,
  encryptToken,
  logAudit,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../security.ts';
import {
  callGenyApi,
  createUserNotification,
  lookupCodeInGeny,
  reconcileOrderFromGeny,
} from '../genyClient.ts';
import { publishKlyoEvent } from '../realtime.ts';
import {
  computeEffectiveGenyPrice,
  isValidOrderRef,
  normalizeCameroonPhone,
  sanitizeCustomerRef,
  validateOperatorForPhone,
} from '../../src/shared/genyRules.ts';
import type { ExpiringTokenItem, KlyoOrder, KlyoPlan, PaymentMode } from '../../src/shared/types.ts';
import { getAppDownloadsConfig, mapOrderRow, resolveResellerTenantContext } from '../tenantUtils.ts';

const router = Router();
router.use(requireAuth, requireRole('reseller'));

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

router.get('/dashboard', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const rows = await db.all<Record<string, unknown>>(
    `SELECT o.*, CASE WHEN t.order_id IS NOT NULL THEN 1 ELSE 0 END as has_token,
            t.token_encrypted,
            t.retrieved_at as token_retrieved_at, t.shown_at as token_shown_at,
            p.duration_value, p.duration_unit
     FROM orders o
     LEFT JOIN order_tokens t ON t.order_id = o.id
     LEFT JOIN plans p ON p.geny_plan_id = o.geny_plan_id
     WHERE o.reseller_id = ?
     ORDER BY o.created_at DESC`,
    resellerId
  );

  const stats = {
    total_orders: rows.length,
    pending: 0,
    succeeded: 0,
    failed: 0,
    expired: 0,
    total_paid_to_geny: 0,
    total_wholesale: 0,
    total_declared_revenue: 0,
    declared_orders_count: 0,
    estimated_commercial_margin: 0,
  };

  const now = nowSec();
  const WAT_OFFSET_MS = 3600 * 1000;
  const watNow = new Date(now * 1000 + WAT_OFFSET_MS);
  const monthStartSec = Math.floor(
    (Date.UTC(watNow.getUTCFullYear(), watNow.getUTCMonth(), 1, 0, 0, 0) - WAT_OFFSET_MS) / 1000
  );
  let monthlySucceeded = 0;

  const seenExpiringCodes = new Set<string>();
  const expiringSoon: ExpiringTokenItem[] = [];

  for (const r of rows) {
    const st = String(r.status);
    if (st === 'pending') stats.pending += 1;
    else if (st === 'succeeded') {
      stats.succeeded += 1;
      const sent = Number(r.customer_price_sent_to_geny);
      stats.total_paid_to_geny += sent;
      stats.total_wholesale += Number(r.wholesale_price);
      if (r.reseller_declared_sale_price !== null && r.reseller_declared_sale_price !== undefined) {
        const declared = Number(r.reseller_declared_sale_price);
        stats.total_declared_revenue += declared;
        stats.declared_orders_count += 1;
        stats.estimated_commercial_margin += declared - sent;
      }

      const succeededAt = Number(r.succeeded_at || r.created_at || 0);
      if (succeededAt >= monthStartSec) {
        monthlySucceeded += 1;
      }

      if (r.token_encrypted) {
        let expiresAt: number | null = null;
        if (r.code_balance_json) {
          try {
            const parsedBal = JSON.parse(String(r.code_balance_json)) as Record<string, unknown>;
            if (typeof parsedBal.expires_at === 'number' && parsedBal.expires_at > 0) {
              expiresAt = parsedBal.expires_at;
            }
          } catch {
            // ignore
          }
        }
        if (!expiresAt && succeededAt > 0 && r.duration_value) {
          const dVal = Number(r.duration_value);
          const dUnit = String(r.duration_unit || 'days');
          const mult = dUnit === 'hours' ? 3600 : dUnit === 'months' ? 30 * 86400 : 86400;
          expiresAt = succeededAt + dVal * mult;
        }
        if (expiresAt && expiresAt >= now - 86400 && expiresAt <= now + 48 * 3600) {
          const code = decryptToken(String(r.token_encrypted));
          if (code && !seenExpiringCodes.has(code)) {
            seenExpiringCodes.add(code);
            const hoursRemaining = Math.round((expiresAt - now) / 3600);
            expiringSoon.push({
              order_ref: String(r.order_ref),
              plan_name: String(r.plan_name),
              customer_name: String(r.payer_name || r.customer_ref || 'Client'),
              payer_phone: String(r.payer_phone),
              code,
              expires_at: expiresAt,
              hours_remaining: hoursRemaining,
              status_label: expiresAt >= now ? 'expiring_soon' : 'recently_expired',
            });
          }
        }
      }
    } else if (st === 'failed') stats.failed += 1;
    else if (st === 'expired') stats.expired += 1;
  }

  expiringSoon.sort((a, b) => a.expires_at - b.expires_at);

  const notifications = await db.all<Record<string, unknown>>(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15',
    resellerId
  );

  const rpRow = await db.get<{ wallet_balance_xaf: number; reseller_code: string }>(
    'SELECT wallet_balance_xaf, reseller_code FROM reseller_profiles WHERE user_id = ?',
    resellerId
  );

  const tierBadge =
    monthlySucceeded >= 30
      ? 'Or'
      : monthlySucceeded >= 10
      ? 'Argent'
      : monthlySucceeded >= 1
      ? 'Bronze'
      : 'Démarrage';

  res.json({
    stats,
    wallet_balance_xaf: Number(rpRow?.wallet_balance_xaf || 0),
    reseller_code: rpRow?.reseller_code || req.user!.reseller_profile?.reseller_code || '',
    monthly_succeeded: monthlySucceeded,
    tier_badge: tierBadge,
    expiring_soon: expiringSoon.slice(0, 8),
    recent_orders: rows.slice(0, 8).map((r) =>
      mapOrderRow(
        r,
        Boolean(r.has_token),
        r.token_retrieved_at ? Number(r.token_retrieved_at) : null,
        r.token_shown_at ? Number(r.token_shown_at) : null
      )
    ),
    notifications,
  });
});

router.get('/wallet', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const tenantCtx = await resolveResellerTenantContext(req.user!);
  const policy = req.user!.reseller_profile?.pricing_policy;
  const allowWallet = Boolean(policy?.allow_wallet) || tenantCtx.tenantAllowWallet;

  const [rp, requests, ledger, appDownloads, parentRow] = await Promise.all([
    db.get<{ wallet_balance_xaf: number }>('SELECT wallet_balance_xaf FROM reseller_profiles WHERE user_id = ?', resellerId),
    db.all<Record<string, unknown>>(
      'SELECT * FROM wallet_topup_requests WHERE reseller_id = ? ORDER BY created_at DESC LIMIT 50',
      resellerId
    ),
    db.all<Record<string, unknown>>(
      'SELECT * FROM wallet_ledger WHERE reseller_id = ? ORDER BY created_at DESC LIMIT 60',
      resellerId
    ),
    getAppDownloadsConfig(),
    req.user!.parent_user_id
      ? db.get<{ name: string; phone: string }>('SELECT name, phone FROM users WHERE id = ?', req.user!.parent_user_id)
      : Promise.resolve(undefined),
  ]);

  res.json({
    wallet_balance_xaf: Number(rp?.wallet_balance_xaf || 0),
    allow_wallet: allowWallet,
    requests,
    ledger,
    support_contact: parentRow?.phone || appDownloads.support_whatsapp || '',
    support_name: parentRow?.name || tenantCtx.tenantBrandName || 'KLYO',
  });
});

router.post('/wallet/topup-requests', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const amount = Math.round(Number(req.body?.amount_xaf || 0));
  if (!Number.isInteger(amount) || amount < 500 || amount > 5_000_000) {
    res.status(400).json({
      error: 'Le montant de recharge doit être compris entre 500 et 5 000 000 FCFA.',
      code: 'invalid_amount',
    });
    return;
  }

  const operator = String(req.body?.operator || '').trim().toLowerCase();
  if (operator !== 'mtn' && operator !== 'orange') {
    res.status(400).json({ error: 'Opérateur Mobile Money invalide (MTN ou Orange requis).', code: 'invalid_operator' });
    return;
  }

  const phoneNorm = normalizeCameroonPhone(String(req.body?.payer_phone || ''));
  if (!phoneNorm.valid) {
    res.status(400).json({ error: phoneNorm.error, code: 'invalid_phone' });
    return;
  }

  const txRef = String(req.body?.transaction_ref || '').trim().slice(0, 80);
  if (txRef.length < 3) {
    res.status(400).json({
      error: 'Saisissez la référence ou l’ID de transaction Mobile Money (ex: MP261203...).',
      code: 'invalid_request',
    });
    return;
  }

  const note = String(req.body?.note || '').trim().slice(0, 200);
  const tenantCtx = await resolveResellerTenantContext(req.user!);
  const now = nowSec();
  const requestRef = `REQ-${resellerId}-${Date.now().toString(36).toUpperCase()}`;

  const info = await db.run(
    `INSERT INTO wallet_topup_requests (
      request_ref, reseller_id, tenant_owner_id, amount_xaf, operator, payer_phone,
      transaction_ref, note, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    requestRef,
    resellerId,
    tenantCtx.tenantOwnerId,
    amount,
    operator,
    phoneNorm.e164,
    txRef,
    note,
    now
  );

  await logAudit(resellerId, 'wallet.topup_requested', 'wallet_topup_request', requestRef, {
    amount_xaf: amount,
    operator,
    transaction_ref: txRef,
  });

  const adminTargetId = req.user!.parent_user_id || null;
  if (adminTargetId) {
    await createUserNotification(
      adminTargetId,
      'wallet_topup',
      'Nouvelle demande de recharge Wallet',
      `${req.user!.name} demande +${amount.toLocaleString('fr-FR')} FCFA (${operator.toUpperCase()} · Réf ${txRef}).`,
      null
    );
  }

  const created = await db.get('SELECT * FROM wallet_topup_requests WHERE id = ?', Number(info.lastInsertRowid));
  res.status(201).json({ request: created });
});

router.get('/plans', async (req: AuthenticatedRequest, res) => {
  const rows = await db.all<Record<string, unknown>>(
    'SELECT * FROM plans WHERE active = 1 ORDER BY wholesale_price ASC'
  );
  const policy = req.user!.reseller_profile?.pricing_policy;
  const tenantCtx = await resolveResellerTenantContext(req.user!);
  const allowWallet = Boolean(policy?.allow_wallet) || tenantCtx.tenantAllowWallet;

  const plans = rows.map((row) => {
    const plan = hydratePlanRow(row, tenantCtx.tenantMarkupXaf);
    const effective = computeEffectiveGenyPrice(plan, policy);
    return {
      ...plan,
      applicable_geny_price: effective.customerPrice,
    };
  });
  res.json({
    plans,
    pricing_policy: policy
      ? {
          ...policy,
          allow_wallet: allowWallet,
        }
      : policy,
    tenant_brand_name: tenantCtx.tenantBrandName,
  });
});

router.post('/codes/lookup', async (req: AuthenticatedRequest, res) => {
  const code = String(req.body?.code || '').trim();
  if (!code) {
    res.status(400).json({ error: 'Veuillez saisir un code GENY-… à vérifier.', code: 'invalid_request' });
    return;
  }
  const tenantCtx = await resolveResellerTenantContext(req.user!);
  const result = await lookupCodeInGeny(code, tenantCtx.tenantOwnerId);
  if (!result.ok) {
    res.status(result.status).json({
      error: result.errorMessage || 'Code impossible à vérifier.',
      code: result.errorCode || 'lookup_failed',
      request_id: result.requestId,
    });
    return;
  }
  res.json(result.data);
});

router.post('/orders', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const policy = req.user!.reseller_profile?.pricing_policy;
  const tenantCtx = await resolveResellerTenantContext(req.user!);
  const planId = String(req.body?.plan_id || '').trim();
  const planRow = await db.get<Record<string, unknown>>(
    'SELECT * FROM plans WHERE geny_plan_id = ? AND active = 1',
    planId
  );

  if (!planRow) {
    res.status(404).json({
      error: 'Ce forfait n’est plus disponible dans le catalogue synchronisé.',
      code: 'plan_not_found',
    });
    return;
  }

  const requestedMode: PaymentMode =
    String(req.body?.mode || 'direct').toLowerCase() === 'wallet' ? 'wallet' : 'direct';

  const plan = hydratePlanRow(planRow, tenantCtx.tenantMarkupXaf);
  const walletAllowedForUser = Boolean(policy?.allow_wallet) || tenantCtx.tenantAllowWallet;

  if (requestedMode === 'wallet' && !walletAllowedForUser) {
    res.status(403).json({
      error: 'Le mode Wallet n’est pas activé pour votre compte revendeur.',
      code: 'mode_not_enabled',
    });
    return;
  }

  if (!plan.available_modes.includes(requestedMode)) {
    res.status(422).json({
      error: `Ce forfait n’est pas compatible avec le mode ${requestedMode}.`,
      code: 'mode_not_enabled',
    });
    return;
  }

  const phoneNorm = normalizeCameroonPhone(String(req.body?.phone || ''));
  if (!phoneNorm.valid) {
    res.status(400).json({ error: phoneNorm.error, code: 'invalid_phone' });
    return;
  }

  if (policy?.locked_payment_phone?.trim()) {
    const lockedNorm = normalizeCameroonPhone(policy.locked_payment_phone);
    if (lockedNorm.valid && lockedNorm.local9 !== phoneNorm.local9) {
      res.status(403).json({
        error: `Votre compte est verrouillé sur le numéro Mobile Money ${lockedNorm.local9}.`,
        code: 'locked_payment_phone_mismatch',
      });
      return;
    }
  }

  const operator = String(req.body?.operator || '').trim().toLowerCase();
  const opCheck = validateOperatorForPhone(phoneNorm.local9, operator, plan.operators);
  if (!opCheck.valid) {
    res.status(400).json({ error: opCheck.error, code: 'invalid_operator' });
    return;
  }

  const requestedPrice =
    req.body?.customer_price !== undefined && req.body?.customer_price !== null && req.body?.customer_price !== ''
      ? Number(req.body.customer_price)
      : null;

  const priceCheck = computeEffectiveGenyPrice(plan, policy, requestedPrice);
  if (!priceCheck.valid) {
    res.status(422).json({ error: priceCheck.error, code: 'price_out_of_range' });
    return;
  }

  const tenantMargin =
    tenantCtx.tenantOwnerId && tenantCtx.tenantMarkupXaf > 0
      ? Math.max(0, Math.min(priceCheck.genyMargin, tenantCtx.tenantMarkupXaf))
      : 0;

  let declaredPrice: number | null = null;
  if (
    req.body?.reseller_declared_sale_price !== undefined &&
    req.body?.reseller_declared_sale_price !== null &&
    req.body?.reseller_declared_sale_price !== ''
  ) {
    const parsed = Number(req.body.reseller_declared_sale_price);
    if (!Number.isInteger(parsed) || parsed < 0) {
      res.status(400).json({
        error: 'Le prix de vente client déclaré doit être un entier positif en FCFA.',
        code: 'invalid_request',
      });
      return;
    }
    declaredPrice = parsed;
  }

  const topupCode = req.body?.topup_code ? String(req.body.topup_code).trim() : null;
  const payerName = String(req.body?.payer_name || req.user!.name).trim().slice(0, 80);
  const customerRef = sanitizeCustomerRef(String(req.body?.customer_ref || ''));

  const orderRef =
    req.body?.order_ref && isValidOrderRef(String(req.body.order_ref))
      ? String(req.body.order_ref)
      : `KLYO-${resellerId}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const genyPayload: Record<string, unknown> = {
    mode: requestedMode,
    order_ref: orderRef,
    plan_id: plan.geny_plan_id,
    customer: {
      phone: phoneNorm.e164,
      operator,
      name: payerName,
    },
    customer_price: priceCheck.customerPrice,
    customer_ref: customerRef || req.user!.reseller_profile?.reseller_code || `REV-${resellerId}`,
    ...(topupCode ? { topup_code: topupCode } : {}),
  };

  const now = nowSec();
  let localOrderId = 0;

  try {
    localOrderId = await db.transaction(async (tx) => {
      const existingLocal = await tx.get('SELECT id FROM orders WHERE order_ref = ?', orderRef);
      if (existingLocal) {
        throw new Error('IDEMPOTENCY_CONFLICT');
      }

      if (requestedMode === 'wallet') {
        const debitRes = await tx.run(
          'UPDATE reseller_profiles SET wallet_balance_xaf = wallet_balance_xaf - ? WHERE user_id = ? AND wallet_balance_xaf >= ?',
          priceCheck.customerPrice,
          resellerId,
          priceCheck.customerPrice
        );
        if (debitRes.changes === 0) {
          throw new Error('INSUFFICIENT_WALLET');
        }
        const balRow = await tx.get<{ wallet_balance_xaf: number }>(
          'SELECT wallet_balance_xaf FROM reseller_profiles WHERE user_id = ?',
          resellerId
        );
        await tx.run(
          `INSERT INTO wallet_ledger (reseller_id, kind, amount_xaf, balance_after_xaf, ref, note, created_by, created_at)
           VALUES (?, 'order_debit', ?, ?, ?, ?, ?, ?)`,
          resellerId,
          -priceCheck.customerPrice,
          Number(balRow?.wallet_balance_xaf || 0),
          orderRef,
          `Achat Wallet · ${plan.name}`,
          resellerId,
          now
        );
      }

      const insertResult = await tx.run(
        `INSERT INTO orders (
          order_ref, reseller_id, tenant_owner_id, geny_plan_id, plan_name, mode, payer_phone, operator,
          payer_name, customer_ref, topup_code, wholesale_price, customer_price_sent_to_geny,
          reseller_declared_sale_price, geny_margin, tenant_margin, failover_used, currency, status, final,
          request_payload_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'XAF', 'pending', 0, ?, ?, ?)`,
        orderRef,
        resellerId,
        tenantCtx.tenantOwnerId,
        plan.geny_plan_id,
        plan.name,
        requestedMode,
        phoneNorm.e164,
        operator,
        payerName,
        customerRef,
        topupCode,
        plan.wholesale_price,
        priceCheck.customerPrice,
        declaredPrice,
        priceCheck.genyMargin,
        tenantMargin,
        JSON.stringify(genyPayload),
        now,
        now
      );
      return Number(insertResult.lastInsertRowid);
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'IDEMPOTENCY_CONFLICT') {
      res.status(409).json({
        error: 'Cette référence de commande existe déjà. Veuillez utiliser une nouvelle référence.',
        code: 'idempotency_conflict',
      });
      return;
    }
    if (msg === 'INSUFFICIENT_WALLET') {
      res.status(422).json({
        error: 'Solde Wallet KLYO insuffisant pour ce forfait. Effectuez une demande de recharge dans Mon Wallet.',
        code: 'insufficient_wallet_balance',
      });
      return;
    }
    throw err;
  }

  const refundWalletIfNeeded = async (reason: string): Promise<void> => {
    if (requestedMode !== 'wallet') return;
    await db.transaction(async (tx) => {
      const alreadyRefunded = await tx.get<{ id: number }>(
        "SELECT id FROM wallet_ledger WHERE reseller_id = ? AND kind = 'order_refund' AND ref = ?",
        resellerId,
        orderRef
      );
      if (alreadyRefunded) return;
      await tx.run(
        'UPDATE reseller_profiles SET wallet_balance_xaf = wallet_balance_xaf + ? WHERE user_id = ?',
        priceCheck.customerPrice,
        resellerId
      );
      const balRow = await tx.get<{ wallet_balance_xaf: number }>(
        'SELECT wallet_balance_xaf FROM reseller_profiles WHERE user_id = ?',
        resellerId
      );
      await tx.run(
        `INSERT INTO wallet_ledger (reseller_id, kind, amount_xaf, balance_after_xaf, ref, note, created_by, created_at)
         VALUES (?, 'order_refund', ?, ?, ?, ?, NULL, ?)`,
        resellerId,
        priceCheck.customerPrice,
        Number(balRow?.wallet_balance_xaf || 0),
        orderRef,
        reason,
        nowSec()
      );
    });
  };

  await logAudit(resellerId, 'order.created', 'order', orderRef, {
    plan_id: plan.geny_plan_id,
    mode: requestedMode,
    operator,
    customer_price: priceCheck.customerPrice,
  });
  await createUserNotification(
    resellerId,
    'order_created',
    'Commande créée',
    `Commande ${orderRef} (${plan.name}) transmise à Geny.`,
    orderRef
  );

  const genyRes = await callGenyApi<Record<string, unknown>>(
    'create_order',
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
    await refundWalletIfNeeded('Remboursement automatique · paiement refusé');

    await createUserNotification(
      resellerId,
      'payment_failed',
      'Paiement refusé par l’opérateur',
      `La commande ${orderRef} a été refusée (${genyRes.errorMessage}). Créez une nouvelle commande pour réessayer.`,
      orderRef
    );

    const updated = (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', localOrderId))!;
    publishKlyoEvent({
      type: 'order.updated',
      reseller_id: resellerId,
      tenant_owner_id: tenantCtx.tenantOwnerId ?? undefined,
      order_ref: orderRef,
      status: 'failed',
    });
    res.status(402).json({
      error: genyRes.errorMessage || 'Paiement refusé par l’opérateur Mobile Money.',
      code: 'payment_refused',
      request_id: genyRes.requestId,
      order: mapOrderRow(updated, false, null, null),
    });
    return;
  }

  if (!genyRes.ok) {
    const nonConsumingCodes = new Set([
      'invalid_phone',
      'invalid_operator',
      'price_out_of_range',
      'plan_not_found',
      'topup_refused',
      'mode_not_enabled',
      'payment_unavailable',
      'operator_unavailable',
      'daily_cap_reached',
      'wallet_daily_cap_reached',
      'insufficient_wallet_balance',
      'rate_limited',
      'upstream_rate_limited',
      'upstream_auth_failed',
      'upstream_forbidden',
      'invalid_request',
    ]);
    if (genyRes.errorCode && nonConsumingCodes.has(genyRes.errorCode)) {
      await refundWalletIfNeeded(`Remboursement automatique · ${genyRes.errorCode}`);
      await db.run('DELETE FROM orders WHERE id = ?', localOrderId);
      res.status(genyRes.status).json({
        error: genyRes.errorMessage || 'La demande n’a pas pu être créée chez Geny.',
        code: genyRes.errorCode,
        request_id: genyRes.requestId,
      });
      return;
    }

    await db.run(
      `UPDATE orders SET failure_code = ?, failure_message = ?, request_id = ?, failover_used = ?, updated_at = ? WHERE id = ?`,
      genyRes.errorCode || 'provider_error',
      genyRes.errorMessage || 'Réponse incertaine de Geny. Rejeu idempotent disponible.',
      genyRes.requestId,
      genyRes.failoverUsed ? 1 : 0,
      nowSec(),
      localOrderId
    );
    const pendingRow = (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', localOrderId))!;
    res.status(202).json({
      order: mapOrderRow(pendingRow, false, null, null),
      warning: 'Délai dépassé ou erreur temporaire Geny. Vous pouvez rafraîchir ou rejouer en toute sécurité avec le même order_ref.',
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

  let hasToken = false;
  let tokenRetrievedAt: number | null = null;
  if (nextStatus === 'succeeded' && immediateCode) {
    await db.run(
      'INSERT INTO order_tokens (order_id, token_encrypted, code_kind, retrieved_at) VALUES (?, ?, ?, ?) ON CONFLICT(order_id) DO NOTHING',
      localOrderId,
      encryptToken(immediateCode),
      codeKind || 'new',
      nowAfter
    );
    hasToken = true;
    tokenRetrievedAt = nowAfter;
    await createUserNotification(
      resellerId,
      'code_available',
      'Code d’accès VPN disponible',
      `Le code de la commande ${orderRef} est prêt.`,
      orderRef
    );
  } else if (requiresOtp) {
    await createUserNotification(
      resellerId,
      'otp_required',
      'Validation OTP requise',
      `Saisissez le code OTP pour finaliser ${orderRef}.`,
      orderRef
    );
  } else {
    await createUserNotification(
      resellerId,
      'payment_pending',
      'Paiement en attente sur votre téléphone',
      `Validez la demande Mobile Money sur ${phoneNorm.e164}.`,
      orderRef
    );
  }

  const created = (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', localOrderId))!;
  publishKlyoEvent({
    type: 'order.updated',
    reseller_id: resellerId,
    tenant_owner_id: tenantCtx.tenantOwnerId ?? undefined,
    order_ref: orderRef,
    status: nextStatus as KlyoOrder['status'],
  });
  res.status(201).json({ order: mapOrderRow(created, hasToken, tokenRetrievedAt, null) });
});

router.post('/orders/:orderRef/otp', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const orderRef = req.params.orderRef;
  const otp = String(req.body?.otp || '').trim();

  const local = await db.get<Record<string, unknown>>(
    'SELECT * FROM orders WHERE order_ref = ? AND reseller_id = ?',
    orderRef,
    resellerId
  );

  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  if (!otp) {
    res.status(400).json({ error: 'Code OTP requis.', code: 'invalid_otp' });
    return;
  }

  const tenantOwnerId = local.tenant_owner_id ? Number(local.tenant_owner_id) : null;
  const genyRes = await callGenyApi<Record<string, unknown>>(
    'submit_otp',
    'POST',
    `/orders/${encodeURIComponent(orderRef)}/otp`,
    { otp },
    tenantOwnerId ? { tenantOwnerId } : undefined
  );

  if (!genyRes.ok) {
    res.status(genyRes.status).json({
      error: genyRes.errorMessage || 'Code OTP refusé.',
      code: genyRes.errorCode || 'invalid_otp',
      request_id: genyRes.requestId,
    });
    return;
  }

  await logAudit(resellerId, 'order.otp_submitted', 'order', orderRef, {});
  const updated = await reconcileOrderFromGeny(orderRef);
  const tok = await db.get<{ retrieved_at: number; shown_at: number | null }>(
    'SELECT retrieved_at, shown_at FROM order_tokens WHERE order_id = ?',
    Number(local.id)
  );

  res.json({
    order: mapOrderRow(updated || local, Boolean(tok), tok?.retrieved_at ?? null, tok?.shown_at ?? null),
  });
});

router.post('/orders/:orderRef/replay', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const orderRef = req.params.orderRef;
  const local = await db.get<Record<string, unknown>>(
    'SELECT * FROM orders WHERE order_ref = ? AND reseller_id = ?',
    orderRef,
    resellerId
  );

  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  const tenantOwnerId = local.tenant_owner_id ? Number(local.tenant_owner_id) : null;
  const payload = JSON.parse(String(local.request_payload_json));
  const genyRes = await callGenyApi<Record<string, unknown>>(
    'replay_order',
    'POST',
    '/orders',
    payload,
    tenantOwnerId ? { tenantOwnerId } : undefined
  );
  if (!genyRes.ok && genyRes.errorCode === 'idempotency_conflict') {
    await logAudit(resellerId, 'order.idempotency_conflict', 'order', orderRef, { request_id: genyRes.requestId });
    res.status(409).json({
      error: 'Conflit d’idempotence détecté chez Geny. Traitement arrêté par sécurité.',
      code: 'idempotency_conflict',
    });
    return;
  }

  const reconciled = await reconcileOrderFromGeny(orderRef);
  const tok = await db.get<{ retrieved_at: number; shown_at: number | null }>(
    'SELECT retrieved_at, shown_at FROM order_tokens WHERE order_id = ?',
    Number(local.id)
  );

  res.json({
    order: mapOrderRow(reconciled || local, Boolean(tok), tok?.retrieved_at ?? null, tok?.shown_at ?? null),
  });
});

router.get('/orders', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const status = String(req.query.status || '').trim();
  const operator = String(req.query.operator || '').trim();
  const search = String(req.query.q || '').trim().toLowerCase();

  const rows = await db.all<Record<string, unknown>>(
    `SELECT o.*, CASE WHEN t.order_id IS NOT NULL THEN 1 ELSE 0 END as has_token,
            t.retrieved_at as token_retrieved_at, t.shown_at as token_shown_at
     FROM orders o
     LEFT JOIN order_tokens t ON t.order_id = o.id
     WHERE o.reseller_id = ?
     ORDER BY o.created_at DESC
     LIMIT 200`,
    resellerId
  );

  const filtered = rows.filter((r) => {
    if (status && status !== 'all' && String(r.status) !== status) return false;
    if (operator && operator !== 'all' && String(r.operator) !== operator) return false;
    if (search) {
      const hay = `${r.order_ref} ${r.plan_name} ${r.payer_phone} ${r.customer_ref}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  res.json({
    orders: filtered.map((r) =>
      mapOrderRow(
        r,
        Boolean(r.has_token),
        r.token_retrieved_at ? Number(r.token_retrieved_at) : null,
        r.token_shown_at ? Number(r.token_shown_at) : null
      )
    ),
  });
});

router.post('/orders/:orderRef/refresh', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const orderRef = req.params.orderRef;
  const local = await db.get<{ id: number }>(
    'SELECT id FROM orders WHERE order_ref = ? AND reseller_id = ?',
    orderRef,
    resellerId
  );

  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }

  const updated = await reconcileOrderFromGeny(orderRef);
  const tok = await db.get<{ retrieved_at: number; shown_at: number | null }>(
    'SELECT retrieved_at, shown_at FROM order_tokens WHERE order_id = ?',
    Number(local.id)
  );

  res.json({
    order: mapOrderRow(updated!, Boolean(tok), tok?.retrieved_at ?? null, tok?.shown_at ?? null),
  });
});

router.get('/orders/:orderRef/token', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const orderRef = req.params.orderRef;
  const row = await db.get<Record<string, unknown>>(
    `SELECT o.*, t.token_encrypted, t.code_kind as tok_kind, t.retrieved_at, t.shown_at
     FROM orders o
     JOIN order_tokens t ON t.order_id = o.id
     WHERE o.order_ref = ? AND o.reseller_id = ?`,
    orderRef,
    resellerId
  );

  if (!row) {
    res.status(404).json({ error: 'Token introuvable ou non encore disponible.', code: 'token_not_found' });
    return;
  }

  const code = decryptToken(String(row.token_encrypted));
  if (!code) {
    res.status(500).json({ error: 'Impossible de déchiffrer le token sauvegardé.', code: 'decryption_error' });
    return;
  }

  const now = nowSec();
  if (!row.shown_at) {
    await db.run('UPDATE order_tokens SET shown_at = ? WHERE order_id = ?', now, Number(row.id));
  }
  await logAudit(resellerId, 'token.viewed', 'order', orderRef, {});

  res.json({
    order_ref: String(row.order_ref),
    geny_reference: row.geny_reference ? String(row.geny_reference) : null,
    plan_name: String(row.plan_name),
    code,
    code_kind: String(row.tok_kind) as 'new' | 'topup',
    payer_phone: String(row.payer_phone),
    operator: row.operator as 'mtn' | 'orange',
    customer_price_sent_to_geny: Number(row.customer_price_sent_to_geny),
    wholesale_price: Number(row.wholesale_price),
    reseller_declared_sale_price:
      row.reseller_declared_sale_price !== null ? Number(row.reseller_declared_sale_price) : null,
    retrieved_at: Number(row.retrieved_at),
    shown_at: row.shown_at ? Number(row.shown_at) : now,
    succeeded_at: row.succeeded_at ? Number(row.succeeded_at) : null,
    livemode: Boolean(row.livemode),
  });
});

router.get('/tokens', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const rows = await db.all<Record<string, unknown>>(
    `SELECT o.*, t.token_encrypted, t.code_kind as tok_kind, t.retrieved_at, t.shown_at
     FROM orders o
     JOIN order_tokens t ON t.order_id = o.id
     WHERE o.reseller_id = ? AND o.status = 'succeeded'
     ORDER BY o.succeeded_at DESC, o.created_at DESC`,
    resellerId
  );

  const tokens = rows.map((row) => ({
    order_ref: String(row.order_ref),
    geny_reference: row.geny_reference ? String(row.geny_reference) : null,
    plan_name: String(row.plan_name),
    code: decryptToken(String(row.token_encrypted)) || '[Indisponible après rotation de clé]',
    code_kind: String(row.tok_kind) as 'new' | 'topup',
    payer_phone: String(row.payer_phone),
    operator: row.operator as 'mtn' | 'orange',
    customer_price_sent_to_geny: Number(row.customer_price_sent_to_geny),
    wholesale_price: Number(row.wholesale_price),
    reseller_declared_sale_price:
      row.reseller_declared_sale_price !== null ? Number(row.reseller_declared_sale_price) : null,
    retrieved_at: Number(row.retrieved_at),
    shown_at: row.shown_at ? Number(row.shown_at) : null,
    succeeded_at: row.succeeded_at ? Number(row.succeeded_at) : null,
    livemode: Boolean(row.livemode),
  }));

  res.json({ tokens });
});

router.get('/customers', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const customers = await db.all(
    'SELECT * FROM reseller_customers WHERE reseller_id = ? ORDER BY created_at DESC',
    resellerId
  );
  res.json({ customers });
});

router.post('/customers', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  if (!req.user!.reseller_profile?.pricing_policy.allow_clients_module) {
    res.status(403).json({ error: 'Module clients désactivé pour votre profil.', code: 'forbidden' });
    return;
  }
  const fullName = String(req.body?.full_name || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const notes = String(req.body?.notes || '').trim().slice(0, 300);
  if (!fullName || !phone) {
    res.status(400).json({ error: 'Nom complet et téléphone requis.', code: 'invalid_request' });
    return;
  }
  const now = nowSec();
  const info = await db.run(
    'INSERT INTO reseller_customers (reseller_id, full_name, phone, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    resellerId,
    fullName,
    phone,
    notes,
    now,
    now
  );
  const customer = await db.get('SELECT * FROM reseller_customers WHERE id = ?', Number(info.lastInsertRowid));
  res.status(201).json({ customer });
});

router.delete('/customers/:id', async (req: AuthenticatedRequest, res) => {
  const resellerId = req.user!.id;
  const id = Number(req.params.id);
  const info = await db.run(
    'DELETE FROM reseller_customers WHERE id = ? AND reseller_id = ?',
    id,
    resellerId
  );
  if (info.changes === 0) {
    res.status(404).json({ error: 'Client introuvable.', code: 'not_found' });
    return;
  }
  res.json({ ok: true });
});

router.get('/notifications', async (req: AuthenticatedRequest, res) => {
  const notifications = await db.all(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
    req.user!.id
  );
  res.json({ notifications });
});

router.post('/notifications/read', async (req: AuthenticatedRequest, res) => {
  await db.run(
    'UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL',
    nowSec(),
    req.user!.id
  );
  res.json({ ok: true });
});

export default router;
