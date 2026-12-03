import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import {
  encryptToken,
  FULL_ADMIN_PERMISSIONS,
  generateUniqueRandomPassword,
  hashPassword,
  hydrateUserAccount,
  logAudit,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../security.ts';
import { callGenyApi } from '../genyClient.ts';
import { getDistributorBalanceXaf } from '../tenantUtils.ts';

const router = Router();
router.use(requireAuth, requireRole('super_admin', 'partner_admin'));

router.get('/', async (req: AuthenticatedRequest, res) => {
  const isSuper = req.user!.role === 'super_admin';
  const rows = isSuper
    ? await db.all<Record<string, unknown>>(
        "SELECT * FROM users WHERE role IN ('partner_admin', 'distributor') ORDER BY created_at DESC"
      )
    : await db.all<Record<string, unknown>>(
        "SELECT * FROM users WHERE role = 'distributor' AND parent_user_id = ? ORDER BY created_at DESC",
        req.user!.id
      );

  const resellersCountRows = await db.all<{ parent_user_id: number; cnt: number }>(
    "SELECT parent_user_id, COUNT(*) as cnt FROM users WHERE role = 'reseller' AND parent_user_id IS NOT NULL GROUP BY parent_user_id"
  );
  const resellerCountMap = new Map(resellersCountRows.map((r) => [Number(r.parent_user_id), Number(r.cnt)]));

  const orderAggRows = await db.all<{
    tenant_owner_id: number;
    total_orders: number;
    succeeded_orders: number;
    revenue_xaf: number;
    margin_xaf: number;
    failover_orders: number;
  }>(
    `SELECT tenant_owner_id,
            COUNT(*) as total_orders,
            SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
            SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as revenue_xaf,
            SUM(CASE WHEN status = 'succeeded' THEN tenant_margin ELSE 0 END) as margin_xaf,
            SUM(CASE WHEN failover_used = 1 THEN 1 ELSE 0 END) as failover_orders
     FROM orders
     WHERE tenant_owner_id IS NOT NULL
     GROUP BY tenant_owner_id`
  );
  const aggMap = new Map(orderAggRows.map((a) => [Number(a.tenant_owner_id), a]));

  const tenants = await Promise.all(
    rows.map(async (r) => {
      const account = await hydrateUserAccount(r);
      const id = Number(r.id);
      const agg = aggMap.get(id);
      const availableBalance =
        account.role === 'distributor' ? await getDistributorBalanceXaf(id) : 0;
      return {
        ...account,
        stats: {
          resellers_count: resellerCountMap.get(id) || 0,
          total_orders: Number(agg?.total_orders || 0),
          succeeded_orders: Number(agg?.succeeded_orders || 0),
          revenue_xaf: Number(agg?.revenue_xaf || 0),
          tenant_margin_xaf: Number(agg?.margin_xaf || 0),
          failover_orders: Number(agg?.failover_orders || 0),
          available_balance_xaf: availableBalance,
        },
      };
    })
  );

  res.json({ tenants });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const isSuper = req.user!.role === 'super_admin';
  const tenantType =
    req.body?.tenant_type === 'partner_admin' && isSuper ? 'partner_admin' : 'distributor';

  const name = String(req.body?.name || '').trim();
  const brandName = String(req.body?.brand_name || name).trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const rawPassword = String(req.body?.password || '').trim();
  if (rawPassword && rawPassword.length < 8) {
    res.status(400).json({ error: 'Mot de passe de 8 caractères minimum requis.', code: 'invalid_password' });
    return;
  }
  const password = rawPassword || generateUniqueRandomPassword(12);
  const markupXaf = Math.max(0, Math.round(Number(req.body?.markup_xaf || 0)));
  const allowWallet = Boolean(req.body?.allow_wallet);
  const forcePrimary = Boolean(req.body?.force_primary_api);
  const externalBaseUrl = String(req.body?.external_base_url || '').trim();
  const externalApiKey = String(req.body?.external_api_key || '').trim();
  const externalPayoutKey = String(req.body?.external_payout_key || '').trim();
  const externalWebhookSecret = String(req.body?.external_webhook_secret || '').trim();

  if (!name || !email || !email.includes('@')) {
    res.status(400).json({ error: 'Nom et adresse email valides requis.', code: 'invalid_request' });
    return;
  }
  if (tenantType === 'partner_admin' && !externalApiKey) {
    res.status(400).json({
      error: 'Une clé API fournisseur est requise pour un partenaire API externe.',
      code: 'invalid_request',
    });
    return;
  }
  const exists = await db.get('SELECT id FROM users WHERE email = ?', email);
  if (exists) {
    res.status(409).json({ error: 'Cet identifiant email est déjà utilisé.', code: 'duplicate_email' });
    return;
  }

  const now = nowSec();
  const parentId = req.user!.id;
  const mustChangePassword = rawPassword ? 0 : 1;
  const info = await db.run(
    `INSERT INTO users (name, email, phone, password_hash, role, status, parent_user_id, permissions_json, must_change_password, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    name,
    email,
    phone,
    hashPassword(password),
    tenantType,
    parentId,
    JSON.stringify(FULL_ADMIN_PERMISSIONS),
    mustChangePassword,
    now,
    now
  );
  const userId = Number(info.lastInsertRowid);

  await db.run(
    `INSERT INTO tenant_configs (
      user_id, tenant_type, parent_user_id, brand_name, markup_xaf, allow_wallet,
      force_primary_api, external_base_url, external_api_key_enc, external_api_key_prefix,
      external_payout_key_enc, external_webhook_secret_enc, payouts_enabled,
      payout_daily_cap_xaf, payout_per_phone_cap_xaf, payout_cooldown_sec, payout_min_xaf, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    userId,
    tenantType,
    parentId,
    brandName,
    markupXaf,
    allowWallet ? 1 : 0,
    forcePrimary ? 1 : 0,
    externalBaseUrl || null,
    externalApiKey ? encryptToken(externalApiKey) : null,
    externalApiKey ? `${externalApiKey.slice(0, 12)}…` : null,
    externalPayoutKey ? encryptToken(externalPayoutKey) : null,
    externalWebhookSecret ? encryptToken(externalWebhookSecret) : null,
    Number(req.body?.payout_daily_cap_xaf || 500000),
    Number(req.body?.payout_per_phone_cap_xaf || 250000),
    Number(req.body?.payout_cooldown_sec || 120),
    Number(req.body?.payout_min_xaf || 500),
    now
  );

  await logAudit(req.user!.id, 'tenant.created', 'user', String(userId), {
    tenant_type: tenantType,
    email,
    markup_xaf: markupXaf,
  });

  const row = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId))!;
  res.status(201).json({
    tenant: await hydrateUserAccount(row),
    generated_password: password,
  });
});

router.post('/:id/reset-password', async (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const existing = await db.get<Record<string, unknown>>(
    "SELECT * FROM users WHERE id = ? AND role IN ('partner_admin', 'distributor')",
    targetId
  );
  if (!existing) {
    res.status(404).json({ error: 'Espace partenaire/distributeur introuvable.', code: 'not_found' });
    return;
  }
  if (req.user!.role !== 'super_admin' && Number(existing.parent_user_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès refusé à ce distributeur.', code: 'forbidden' });
    return;
  }

  const newPassword = generateUniqueRandomPassword(12);
  await db.run(
    'UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?',
    hashPassword(newPassword),
    nowSec(),
    targetId
  );
  await logAudit(req.user!.id, 'tenant.password_reset', 'user', String(targetId), { email: String(existing.email) });

  res.json({
    tenant_id: targetId,
    email: String(existing.email),
    name: String(existing.name),
    generated_password: newPassword,
  });
});

router.put('/:id', async (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const existing = await db.get<Record<string, unknown>>(
    "SELECT * FROM users WHERE id = ? AND role IN ('partner_admin', 'distributor')",
    targetId
  );
  if (!existing) {
    res.status(404).json({ error: 'Espace partenaire/distributeur introuvable.', code: 'not_found' });
    return;
  }
  if (req.user!.role !== 'super_admin' && Number(existing.parent_user_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès refusé à ce distributeur.', code: 'forbidden' });
    return;
  }

  const now = nowSec();
  const status =
    req.body?.status === 'active' || req.body?.status === 'suspended'
      ? req.body.status
      : String(existing.status);
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : String(existing.name);
  const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : String(existing.phone);

  await db.run('UPDATE users SET name = ?, phone = ?, status = ?, updated_at = ? WHERE id = ?', name, phone, status, now, targetId);

  if (req.body?.password && String(req.body.password).length >= 8) {
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(String(req.body.password)), targetId);
  }

  const tc = await db.get<Record<string, unknown>>('SELECT * FROM tenant_configs WHERE user_id = ?', targetId);
  if (tc) {
    const newApiKey = String(req.body?.external_api_key || '').trim();
    const newPayoutKey = String(req.body?.external_payout_key || '').trim();
    const newWebhookSecret = String(req.body?.external_webhook_secret || '').trim();
    const resetFailover = Boolean(req.body?.reset_failover) || Boolean(newApiKey);

    await db.run(
      `UPDATE tenant_configs SET
        brand_name = ?,
        markup_xaf = ?,
        allow_wallet = ?,
        force_primary_api = ?,
        failover_active = ?,
        failover_reason = ?,
        external_base_url = ?,
        external_api_key_enc = COALESCE(?, external_api_key_enc),
        external_api_key_prefix = COALESCE(?, external_api_key_prefix),
        external_payout_key_enc = COALESCE(?, external_payout_key_enc),
        external_webhook_secret_enc = COALESCE(?, external_webhook_secret_enc),
        payouts_enabled = ?,
        payout_daily_cap_xaf = ?,
        payout_per_phone_cap_xaf = ?,
        payout_cooldown_sec = ?,
        payout_min_xaf = ?,
        updated_at = ?
      WHERE user_id = ?`,
      req.body?.brand_name !== undefined ? String(req.body.brand_name).trim() : String(tc.brand_name),
      req.body?.markup_xaf !== undefined ? Math.max(0, Math.round(Number(req.body.markup_xaf))) : Number(tc.markup_xaf),
      req.body?.allow_wallet !== undefined ? (req.body.allow_wallet ? 1 : 0) : Number(tc.allow_wallet),
      req.user!.role === 'super_admin' && req.body?.force_primary_api !== undefined
        ? (req.body.force_primary_api ? 1 : 0)
        : Number(tc.force_primary_api),
      resetFailover ? 0 : Number(tc.failover_active),
      resetFailover ? null : tc.failover_reason,
      req.body?.external_base_url !== undefined ? (String(req.body.external_base_url).trim() || null) : tc.external_base_url,
      newApiKey ? encryptToken(newApiKey) : null,
      newApiKey ? `${newApiKey.slice(0, 12)}…` : null,
      newPayoutKey ? encryptToken(newPayoutKey) : null,
      newWebhookSecret ? encryptToken(newWebhookSecret) : null,
      req.body?.payouts_enabled !== undefined ? (req.body.payouts_enabled ? 1 : 0) : Number(tc.payouts_enabled),
      req.body?.payout_daily_cap_xaf !== undefined ? Number(req.body.payout_daily_cap_xaf) : Number(tc.payout_daily_cap_xaf),
      req.body?.payout_per_phone_cap_xaf !== undefined ? Number(req.body.payout_per_phone_cap_xaf) : Number(tc.payout_per_phone_cap_xaf),
      req.body?.payout_cooldown_sec !== undefined ? Number(req.body.payout_cooldown_sec) : Number(tc.payout_cooldown_sec),
      req.body?.payout_min_xaf !== undefined ? Number(req.body.payout_min_xaf) : Number(tc.payout_min_xaf),
      now,
      targetId
    );
  }

  await logAudit(req.user!.id, 'tenant.updated', 'user', String(targetId), { status });
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', targetId))!;
  res.json({ tenant: await hydrateUserAccount(row) });
});

router.post('/:id/test-api', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const result = await callGenyApi<Record<string, unknown>>(
    'partner_health_check',
    'GET',
    '/account',
    undefined,
    { tenantOwnerId: targetId, allowFailoverToPrimary: false }
  );

  await db.run(
    'UPDATE tenant_configs SET last_api_check_at = ?, last_api_status = ?, failover_active = ?, failover_reason = ? WHERE user_id = ?',
    nowSec(),
    result.ok ? 200 : Number((result.data as Record<string, unknown>)?._upstream_http_status || result.status),
    result.ok ? 0 : 1,
    result.ok ? null : result.errorMessage,
    targetId
  );

  await logAudit(req.user!.id, 'tenant.api_tested', 'user', String(targetId), { ok: result.ok, status: result.status });
  res.json({
    ok: result.ok,
    status: result.status,
    error_message: result.errorMessage,
    account_name: result.ok ? result.data?.name : null,
  });
});

export default router;
