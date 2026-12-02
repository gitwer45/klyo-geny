import crypto from 'node:crypto';
import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import { logAudit, requireAuth, requireRole, type AuthenticatedRequest } from '../security.ts';
import { callGenyApi, fetchGenyAccountSummary, resolveTenantGenyCredentials } from '../genyClient.ts';
import { normalizeCameroonPhone, validateOperatorForPhone } from '../../src/shared/genyRules.ts';
import { getDistributorBalanceXaf } from '../tenantUtils.ts';
import { publishKlyoEvent } from '../realtime.ts';

const router = Router();
router.use(requireAuth, requireRole('super_admin', 'partner_admin', 'distributor'));

async function getPayoutPolicyForUser(userId: number, role: string): Promise<{
  payoutsEnabled: boolean;
  dailyCap: number;
  perPhoneCap: number;
  cooldownSec: number;
  minAmount: number;
}> {
  if (role === 'super_admin') {
    const row = await db.get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', 'super_admin_payout_policy');
    if (row) {
      try {
        const parsed = JSON.parse(row.value);
        return {
          payoutsEnabled: parsed.payouts_enabled ?? true,
          dailyCap: Number(parsed.daily_cap_xaf || 1000000),
          perPhoneCap: Number(parsed.per_phone_cap_xaf || 500000),
          cooldownSec: Number(parsed.cooldown_sec || 60),
          minAmount: Number(parsed.min_amount_xaf || 500),
        };
      } catch {
        // default below
      }
    }
    return { payoutsEnabled: true, dailyCap: 1000000, perPhoneCap: 500000, cooldownSec: 60, minAmount: 500 };
  }

  const tc = await db.get<Record<string, unknown>>('SELECT * FROM tenant_configs WHERE user_id = ?', userId);
  return {
    payoutsEnabled: tc ? Boolean(tc.payouts_enabled) : true,
    dailyCap: Number(tc?.payout_daily_cap_xaf || 500000),
    perPhoneCap: Number(tc?.payout_per_phone_cap_xaf || 250000),
    cooldownSec: Number(tc?.payout_cooldown_sec || 120),
    minAmount: Number(tc?.payout_min_xaf || 500),
  };
}

router.get('/', async (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const role = req.user!.role;
  const isDistributor = role === 'distributor';
  const sourceScope = isDistributor ? 'distributor_balance' : 'geny_earnings';

  const policy = await getPayoutPolicyForUser(userId, role);

  let availableBalance = 0;
  if (isDistributor) {
    availableBalance = await getDistributorBalanceXaf(userId);
  } else {
    const acct = await fetchGenyAccountSummary(role === 'partner_admin' ? userId : null);
    availableBalance = Number(acct?.balances?.earnings || 0);
  }

  const todayStart = Math.floor(Date.now() / 86400000) * 86400;
  const dailyRow = await db.get<{ total: number }>(
    "SELECT COALESCE(SUM(amount_xaf), 0) as total FROM payouts WHERE owner_user_id = ? AND created_at >= ? AND status != 'failed'",
    userId,
    todayStart
  );

  const payouts =
    role === 'super_admin'
      ? await db.all<Record<string, unknown>>(
          `SELECT p.*, u.name as owner_name
           FROM payouts p
           JOIN users u ON u.id = p.owner_user_id
           ORDER BY p.created_at DESC
           LIMIT 100`
        )
      : await db.all<Record<string, unknown>>(
          `SELECT p.*, u.name as owner_name
           FROM payouts p
           JOIN users u ON u.id = p.owner_user_id
           WHERE p.owner_user_id = ?
           ORDER BY p.created_at DESC
           LIMIT 100`,
          userId
        );

  const lastOwn = payouts.find((p) => Number(p.owner_user_id) === userId);
  const lastPayoutAt = lastOwn ? Number(lastOwn.created_at) : null;
  const nextAllowedAt =
    lastPayoutAt !== null ? lastPayoutAt + policy.cooldownSec : null;

  res.json({
    available_balance_xaf: availableBalance,
    source_scope: sourceScope,
    payouts_enabled: policy.payoutsEnabled,
    daily_cap_xaf: policy.dailyCap,
    daily_used_xaf: Number(dailyRow?.total || 0),
    per_phone_cap_xaf: policy.perPhoneCap,
    cooldown_sec: policy.cooldownSec,
    min_amount_xaf: policy.minAmount,
    last_payout_at: lastPayoutAt,
    next_allowed_at: nextAllowedAt,
    payouts: payouts.map((p) => ({
      id: Number(p.id),
      payout_ref: String(p.payout_ref),
      owner_user_id: Number(p.owner_user_id),
      owner_name: p.owner_name ? String(p.owner_name) : undefined,
      requested_by_user_id: Number(p.requested_by_user_id),
      phone: String(p.phone),
      operator: p.operator as 'mtn' | 'orange',
      amount_xaf: Number(p.amount_xaf),
      fee_xaf: Number(p.fee_xaf || 0),
      status: String(p.status) as 'pending' | 'processing' | 'succeeded' | 'failed',
      geny_payout_ref: p.geny_payout_ref ? String(p.geny_payout_ref) : null,
      source_scope: String(p.source_scope) as 'geny_earnings' | 'distributor_balance',
      failure_message: p.failure_message ? String(p.failure_message) : null,
      created_at: Number(p.created_at),
      updated_at: Number(p.updated_at),
      completed_at: p.completed_at ? Number(p.completed_at) : null,
    })),
  });
});

router.put('/settings', async (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const role = req.user!.role;

  const dailyCap = Math.max(5000, Math.round(Number(req.body?.daily_cap_xaf || 500000)));
  const perPhoneCap = Math.max(5000, Math.round(Number(req.body?.per_phone_cap_xaf || 250000)));
  const cooldownSec = Math.max(0, Math.round(Number(req.body?.cooldown_sec || 60)));
  const minAmount = Math.max(500, Math.round(Number(req.body?.min_amount_xaf || 500)));
  const payoutsEnabled = req.body?.payouts_enabled !== undefined ? Boolean(req.body.payouts_enabled) : true;

  if (role === 'super_admin') {
    await db.run(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      'super_admin_payout_policy',
      JSON.stringify({
        payouts_enabled: payoutsEnabled,
        daily_cap_xaf: dailyCap,
        per_phone_cap_xaf: perPhoneCap,
        cooldown_sec: cooldownSec,
        min_amount_xaf: minAmount,
      })
    );
  } else {
    await db.run(
      `UPDATE tenant_configs SET
        payout_daily_cap_xaf = ?,
        payout_per_phone_cap_xaf = ?,
        payout_cooldown_sec = ?,
        payout_min_xaf = ?,
        updated_at = ?
       WHERE user_id = ?`,
      dailyCap,
      perPhoneCap,
      cooldownSec,
      minAmount,
      nowSec(),
      userId
    );
  }

  await logAudit(userId, 'payout.settings_updated', 'payout', String(userId), { dailyCap, perPhoneCap, cooldownSec });
  res.json({ ok: true });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const role = req.user!.role;
  const isDistributor = role === 'distributor';
  const sourceScope = isDistributor ? 'distributor_balance' : 'geny_earnings';

  const policy = await getPayoutPolicyForUser(userId, role);
  if (!policy.payoutsEnabled) {
    res.status(403).json({
      error: 'Les retraits sont temporairement désactivés sur cet espace.',
      code: 'payouts_disabled',
    });
    return;
  }

  const amount = Math.round(Number(req.body?.amount_xaf || 0));
  if (!Number.isInteger(amount) || amount < policy.minAmount) {
    res.status(400).json({
      error: `Le montant minimum par retrait est de ${policy.minAmount} FCFA.`,
      code: 'invalid_amount',
    });
    return;
  }

  const phoneNorm = normalizeCameroonPhone(String(req.body?.phone || ''));
  if (!phoneNorm.valid) {
    res.status(400).json({ error: phoneNorm.error, code: 'invalid_phone' });
    return;
  }

  const operator = String(req.body?.operator || '').trim().toLowerCase();
  const opCheck = validateOperatorForPhone(phoneNorm.local9, operator);
  if (!opCheck.valid) {
    res.status(400).json({ error: opCheck.error, code: 'invalid_operator' });
    return;
  }

  const now = nowSec();
  const todayStart = Math.floor(Date.now() / 86400000) * 86400;

  // Anti-spam cooldown check
  const lastPayout = await db.get<{ created_at: number }>(
    'SELECT created_at FROM payouts WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 1',
    userId
  );
  if (lastPayout && now - Number(lastPayout.created_at) < policy.cooldownSec) {
    const wait = policy.cooldownSec - (now - Number(lastPayout.created_at));
    res.status(429).json({
      error: `Délai de sécurité anti-spam actif. Patientez ${wait} seconde(s) avant le prochain retrait.`,
      code: 'payout_cooldown',
    });
    return;
  }

  // Daily cap check
  const dailyTotalRow = await db.get<{ total: number }>(
    "SELECT COALESCE(SUM(amount_xaf), 0) as total FROM payouts WHERE owner_user_id = ? AND created_at >= ? AND status != 'failed'",
    userId,
    todayStart
  );
  if (Number(dailyTotalRow?.total || 0) + amount > policy.dailyCap) {
    res.status(422).json({
      error: `Plafond journalier de retrait dépassé (${policy.dailyCap} FCFA/jour).`,
      code: 'daily_payout_cap_reached',
    });
    return;
  }

  // Per-phone daily cap check
  const phoneTotalRow = await db.get<{ total: number }>(
    "SELECT COALESCE(SUM(amount_xaf), 0) as total FROM payouts WHERE owner_user_id = ? AND phone = ? AND created_at >= ? AND status != 'failed'",
    userId,
    phoneNorm.e164,
    todayStart
  );
  if (Number(phoneTotalRow?.total || 0) + amount > policy.perPhoneCap) {
    res.status(422).json({
      error: `Plafond journalier pour ce numéro dépassé (${policy.perPhoneCap} FCFA/jour).`,
      code: 'phone_payout_cap_reached',
    });
    return;
  }

  // Live liquidity check
  let availableBalance = 0;
  if (isDistributor) {
    availableBalance = await getDistributorBalanceXaf(userId);
  } else {
    const acct = await fetchGenyAccountSummary(role === 'partner_admin' ? userId : null);
    availableBalance = Number(acct?.balances?.earnings || 0);
  }

  if (amount > availableBalance) {
    res.status(402).json({
      error: `Liquidité disponible insuffisante (${availableBalance} FCFA disponibles).`,
      code: 'insufficient_liquidity',
    });
    return;
  }

  const payoutRef = `PAY-${userId}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const insert = await db.run(
    `INSERT INTO payouts (
      payout_ref, owner_user_id, requested_by_user_id, phone, operator,
      amount_xaf, fee_xaf, status, source_scope, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 'processing', ?, ?, ?)`,
    payoutRef,
    userId,
    userId,
    phoneNorm.e164,
    operator,
    amount,
    sourceScope,
    now,
    now
  );
  const payoutId = Number(insert.lastInsertRowid);

  // Trigger Geny /payouts using payout key (primary or partner payout key)
  const creds =
    role === 'partner_admin'
      ? await resolveTenantGenyCredentials(userId)
      : {
          payoutKey: process.env.GENY_PAYOUT_KEY?.trim() || process.env.GENY_API_KEY?.trim() || null,
          baseUrl: process.env.GENY_API_BASE_URL?.trim() || null,
        };

  const genyPayoutRes = await callGenyApi<Record<string, unknown>>(
    'create_payout',
    'POST',
    '/payouts',
    {
      reference: payoutRef,
      phone: phoneNorm.e164,
      operator,
      amount,
      currency: 'XAF',
    },
    {
      apiKey: creds.payoutKey,
      baseUrl: creds.baseUrl,
      allowFailoverToPrimary: false,
    }
  );

  const after = nowSec();
  if (!genyPayoutRes.ok) {
    await db.run(
      "UPDATE payouts SET status = 'failed', failure_message = ?, updated_at = ? WHERE id = ?",
      genyPayoutRes.errorMessage || 'Retrait refusé par le fournisseur.',
      after,
      payoutId
    );
    await logAudit(userId, 'payout.failed', 'payout', payoutRef, {
      amount_xaf: amount,
      reason: genyPayoutRes.errorCode,
    });
    res.status(genyPayoutRes.status).json({
      error: genyPayoutRes.errorMessage || 'Échec du retrait Mobile Money.',
      code: genyPayoutRes.errorCode || 'payout_failed',
    });
    return;
  }

  const remoteStatus = String(genyPayoutRes.data?.status || 'succeeded');
  const finalStatus =
    remoteStatus === 'pending' || remoteStatus === 'processing' ? remoteStatus : 'succeeded';
  const genyRef = genyPayoutRes.data?.id || genyPayoutRes.data?.reference || null;

  await db.run(
    'UPDATE payouts SET status = ?, geny_payout_ref = ?, updated_at = ?, completed_at = ? WHERE id = ?',
    finalStatus,
    genyRef ? String(genyRef) : null,
    after,
    finalStatus === 'succeeded' ? after : null,
    payoutId
  );

  await logAudit(userId, 'payout.requested', 'payout', payoutRef, {
    amount_xaf: amount,
    operator,
    status: finalStatus,
    source_scope: sourceScope,
  });

  publishKlyoEvent({
    type: 'payout.updated',
    tenant_owner_id: userId,
  });

  const saved = await db.get<Record<string, unknown>>('SELECT * FROM payouts WHERE id = ?', payoutId);
  res.status(201).json({ payout: saved });
});

export default router;
