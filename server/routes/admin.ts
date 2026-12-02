import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import {
  DEFAULT_ADMIN_PERMISSIONS,
  decryptToken,
  hashPassword,
  hydrateUserAccount,
  logAudit,
  requireAdminPermission,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../security.ts';
import {
  callGenyApi,
  fetchGenyAccountSummary,
  fetchGenyEarningsLedger,
  fetchGenyEvents,
  getGenyIntegrationStatus,
  getResilienceStatus,
  getSuggestedWebhookUrl,
  isTokenEncryptionPersistent,
  reconcileOrderFromGeny,
  syncPlansFromGeny,
} from '../genyClient.ts';
import { normalizeCameroonPhone, validateWebhookUrl } from '../../src/shared/genyRules.ts';
import type { AdminPermissions, AppDownloadsConfig, ResellerPricingPolicy } from '../../src/shared/types.ts';
import {
  getAppDownloadsConfig,
  getDistributorBalanceXaf,
  mapOrderRow,
  saveAppDownloadsConfig,
} from '../tenantUtils.ts';

const router = Router();
router.use(requireAuth, requireRole('super_admin', 'admin', 'partner_admin', 'distributor'));

function isTenantRole(req: AuthenticatedRequest): boolean {
  return req.user!.role === 'partner_admin' || req.user!.role === 'distributor';
}

router.get('/overview', async (req: AuthenticatedRequest, res) => {
  const tenantScoped = isTenantRole(req);
  const ownerId = req.user!.id;

  const resellers = tenantScoped
    ? await db.all<{ status: string; cnt: number }>(
        "SELECT status, COUNT(*) as cnt FROM users WHERE role = 'reseller' AND parent_user_id = ? GROUP BY status",
        ownerId
      )
    : await db.all<{ status: string; cnt: number }>(
        "SELECT status, COUNT(*) as cnt FROM users WHERE role = 'reseller' GROUP BY status"
      );

  let activeResellers = 0;
  let suspendedResellers = 0;
  for (const r of resellers) {
    if (r.status === 'active') activeResellers = Number(r.cnt);
    if (r.status === 'suspended') suspendedResellers = Number(r.cnt);
  }

  const orders = tenantScoped
    ? await db.all<Record<string, unknown>>(
        'SELECT * FROM orders WHERE tenant_owner_id = ? ORDER BY created_at DESC',
        ownerId
      )
    : await db.all<Record<string, unknown>>('SELECT * FROM orders ORDER BY created_at DESC');

  const summary = {
    total_orders: orders.length,
    pending: 0,
    succeeded: 0,
    failed: 0,
    expired: 0,
    total_wholesale_xaf: 0,
    total_customer_price_sent_xaf: 0,
    total_geny_margin_xaf: 0,
    total_tenant_margin_xaf: 0,
    total_declared_reseller_sales_xaf: 0,
    total_estimated_reseller_margin_xaf: 0,
    mtn_count: 0,
    orange_count: 0,
  };

  // Compute real today + 7-day activity series (UTC+1 Douala/Yaounde offset)
  const WAT_OFFSET_MS = 3600 * 1000;
  const toWatDateKey = (unixSec: number): string => {
    const d = new Date(unixSec * 1000 + WAT_OFFSET_MS);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const todayKey = toWatDateKey(nowSec);
  const dayBuckets = new Map<
    string,
    { date_key: string; label: string; short_label: string; total_orders: number; succeeded_orders: number; revenue_fcfa: number; margin_fcfa: number }
  >();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dSec = nowSec - offset * 86400;
    const key = toWatDateKey(dSec);
    const dObj = new Date(dSec * 1000 + WAT_OFFSET_MS);
    const shortLabel = dObj.toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
    const fullLabel = dObj.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: 'short', timeZone: 'UTC' });
    dayBuckets.set(key, {
      date_key: key,
      label: fullLabel,
      short_label: shortLabel,
      total_orders: 0,
      succeeded_orders: 0,
      revenue_fcfa: 0,
      margin_fcfa: 0,
    });
  }

  let todayRevenue = 0;
  let todaySucceeded = 0;
  let todayMargin = 0;

  for (const o of orders) {
    const st = String(o.status);
    const createdAt = Number(o.created_at || 0);
    const dayKey = createdAt > 0 ? toWatDateKey(createdAt) : '';
    const bucket = dayKey ? dayBuckets.get(dayKey) : undefined;
    if (bucket) bucket.total_orders += 1;

    if (st === 'pending') summary.pending += 1;
    else if (st === 'succeeded') {
      summary.succeeded += 1;
      const w = Number(o.wholesale_price);
      const sent = Number(o.customer_price_sent_to_geny);
      const marginVal = tenantScoped ? Number(o.tenant_margin || 0) : Number(o.geny_margin || 0);
      summary.total_wholesale_xaf += w;
      summary.total_customer_price_sent_xaf += sent;
      summary.total_geny_margin_xaf += Number(o.geny_margin);
      summary.total_tenant_margin_xaf += Number(o.tenant_margin || 0);
      if (o.reseller_declared_sale_price !== null && o.reseller_declared_sale_price !== undefined) {
        const declared = Number(o.reseller_declared_sale_price);
        summary.total_declared_reseller_sales_xaf += declared;
        summary.total_estimated_reseller_margin_xaf += declared - sent;
      }
      if (dayKey === todayKey) {
        todayRevenue += sent;
        todaySucceeded += 1;
        todayMargin += marginVal;
      }
      if (bucket) {
        bucket.succeeded_orders += 1;
        bucket.revenue_fcfa += sent;
        bucket.margin_fcfa += marginVal;
      }
    } else if (st === 'failed') summary.failed += 1;
    else if (st === 'expired') summary.expired += 1;

    if (String(o.operator) === 'mtn') summary.mtn_count += 1;
    else if (String(o.operator) === 'orange') summary.orange_count += 1;
  }

  const [genyAccount, recentWebhookEvents, recentSyncLogs, distributorBalance] = await Promise.all([
    req.user!.role === 'distributor'
      ? Promise.resolve(null)
      : fetchGenyAccountSummary(req.user!.role === 'partner_admin' ? ownerId : null),
    tenantScoped
      ? Promise.resolve([])
      : db.all('SELECT * FROM webhook_events ORDER BY received_at DESC LIMIT 8'),
    tenantScoped
      ? Promise.resolve([])
      : db.all('SELECT * FROM geny_sync_logs ORDER BY created_at DESC LIMIT 8'),
    req.user!.role === 'distributor' ? getDistributorBalanceXaf(ownerId) : Promise.resolve(0),
  ]);

  res.json({
    resellers: { active: activeResellers, suspended: suspendedResellers },
    summary: {
      ...summary,
      today_revenue_xaf: todayRevenue,
      today_succeeded: todaySucceeded,
      today_margin_xaf: todayMargin,
    },
    daily_7d: Array.from(dayBuckets.values()),
    geny_account: genyAccount,
    distributor_balance_xaf: distributorBalance,
    integration: getGenyIntegrationStatus(),
    resilience: getResilienceStatus(),
    recent_webhook_events: recentWebhookEvents,
    recent_sync_logs: recentSyncLogs,
  });
});

// Resellers management
router.get('/resellers', requireAdminPermission('manage_resellers'), async (req: AuthenticatedRequest, res) => {
  const tenantScoped = isTenantRole(req);
  const ownerId = req.user!.id;

  const rows = tenantScoped
    ? await db.all<Record<string, unknown>>(
        "SELECT * FROM users WHERE role = 'reseller' AND parent_user_id = ? ORDER BY created_at DESC",
        ownerId
      )
    : await db.all<Record<string, unknown>>(
        "SELECT * FROM users WHERE role = 'reseller' ORDER BY created_at DESC"
      );

  const orderAgg = tenantScoped
    ? await db.all<{ reseller_id: number; total_orders: number; succeeded_orders: number; total_paid_xaf: number }>(
        `SELECT reseller_id,
                COUNT(*) as total_orders,
                SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as total_paid_xaf
         FROM orders WHERE tenant_owner_id = ? GROUP BY reseller_id`,
        ownerId
      )
    : await db.all<{ reseller_id: number; total_orders: number; succeeded_orders: number; total_paid_xaf: number }>(
        `SELECT reseller_id,
                COUNT(*) as total_orders,
                SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as total_paid_xaf
         FROM orders GROUP BY reseller_id`
      );

  const aggMap = new Map(orderAgg.map((a) => [Number(a.reseller_id), {
    total_orders: Number(a.total_orders),
    succeeded_orders: Number(a.succeeded_orders),
    total_paid_xaf: Number(a.total_paid_xaf),
  }]));

  const hydrated = await Promise.all(
    rows.map(async (r) => ({
      ...(await hydrateUserAccount(r)),
      stats: aggMap.get(Number(r.id)) || { total_orders: 0, succeeded_orders: 0, total_paid_xaf: 0 },
    }))
  );

  res.json({ resellers: hydrated });
});

router.post('/resellers', requireAdminPermission('manage_resellers'), async (req: AuthenticatedRequest, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const tier = String(req.body?.tier || 'Standard').trim();
  const lockedPhoneRaw = String(req.body?.pricing_policy?.locked_payment_phone || '').trim();
  if (lockedPhoneRaw) {
    const check = normalizeCameroonPhone(lockedPhoneRaw);
    if (!check.valid) {
      res.status(400).json({ error: check.error, code: 'invalid_phone' });
      return;
    }
  }

  const policy: ResellerPricingPolicy = {
    mode: req.body?.pricing_policy?.mode || 'custom_within_bounds',
    markup_xaf: Number(req.body?.pricing_policy?.markup_xaf || 0),
    allow_custom_price: Boolean(req.body?.pricing_policy?.allow_custom_price ?? true),
    allow_clients_module: Boolean(req.body?.pricing_policy?.allow_clients_module ?? true),
    allow_wallet: Boolean(req.body?.pricing_policy?.allow_wallet ?? false),
    locked_payment_phone: lockedPhoneRaw,
  };

  if (!name || !email || !email.includes('@')) {
    res.status(400).json({ error: 'Nom et email valides requis.', code: 'invalid_request' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Mot de passe de 8 caractères minimum requis.', code: 'invalid_password' });
    return;
  }
  const exists = await db.get('SELECT id FROM users WHERE email = ?', email);
  if (exists) {
    res.status(409).json({ error: 'Cet identifiant email est déjà utilisé.', code: 'duplicate_email' });
    return;
  }

  const parentUserId = isTenantRole(req) ? req.user!.id : req.user!.id;
  const now = nowSec();
  const info = await db.run(
    `INSERT INTO users (name, email, phone, password_hash, role, status, parent_user_id, permissions_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'reseller', 'active', ?, '{}', ?, ?)`,
    name,
    email,
    phone,
    hashPassword(password),
    parentUserId,
    now,
    now
  );

  const userId = Number(info.lastInsertRowid);
  const resellerCode = `REV-${String(userId).padStart(4, '0')}`;
  await db.run(
    `INSERT INTO reseller_profiles (user_id, reseller_code, tier, pricing_policy_json, status, created_by)
     VALUES (?, ?, ?, ?, 'active', ?)`,
    userId,
    resellerCode,
    tier,
    JSON.stringify(policy),
    req.user!.id
  );

  await logAudit(req.user!.id, 'reseller.created', 'user', String(userId), { reseller_code: resellerCode, email });
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId))!;
  res.status(201).json({ reseller: await hydrateUserAccount(row) });
});

router.put('/resellers/:id', requireAdminPermission('manage_resellers'), async (req: AuthenticatedRequest, res) => {
  const userId = Number(req.params.id);
  const existing = await db.get<Record<string, unknown>>("SELECT * FROM users WHERE id = ? AND role = 'reseller'", userId);
  if (!existing) {
    res.status(404).json({ error: 'Revendeur introuvable.', code: 'not_found' });
    return;
  }
  if (isTenantRole(req) && Number(existing.parent_user_id) !== req.user!.id) {
    res.status(403).json({ error: 'Ce revendeur n’appartient pas à votre espace.', code: 'forbidden' });
    return;
  }

  const now = nowSec();
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : String(existing.name);
  const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : String(existing.phone);
  const status =
    req.body?.status === 'active' || req.body?.status === 'suspended'
      ? req.body.status
      : (String(existing.status) as 'active' | 'suspended');

  await db.run('UPDATE users SET name = ?, phone = ?, status = ?, updated_at = ? WHERE id = ?', name, phone, status, now, userId);

  if (req.body?.password && String(req.body.password).length >= 8) {
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(String(req.body.password)), userId);
  }

  const rp = await db.get<Record<string, unknown>>('SELECT * FROM reseller_profiles WHERE user_id = ?', userId);
  if (rp) {
    const tier = req.body?.tier !== undefined ? String(req.body.tier).trim() : String(rp.tier);
    const lockedPhoneRaw = String(req.body?.pricing_policy?.locked_payment_phone || '').trim();
    if (lockedPhoneRaw) {
      const check = normalizeCameroonPhone(lockedPhoneRaw);
      if (!check.valid) {
        res.status(400).json({ error: check.error, code: 'invalid_phone' });
        return;
      }
    }
    const policyJson = req.body?.pricing_policy
      ? JSON.stringify(req.body.pricing_policy)
      : String(rp.pricing_policy_json);
    await db.run(
      'UPDATE reseller_profiles SET tier = ?, pricing_policy_json = ?, status = ? WHERE user_id = ?',
      tier,
      policyJson,
      status,
      userId
    );
  }

  await logAudit(req.user!.id, 'reseller.updated', 'user', String(userId), { status });
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId))!;
  res.json({ reseller: await hydrateUserAccount(row) });
});

// Admins management (Super Admin only)
router.get('/admins', requireRole('super_admin'), async (_req, res) => {
  const rows = await db.all<Record<string, unknown>>(
    "SELECT * FROM users WHERE role IN ('super_admin', 'admin') ORDER BY created_at ASC"
  );
  res.json({ admins: await Promise.all(rows.map(hydrateUserAccount)) });
});

router.post('/admins', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const permissions: AdminPermissions = {
    ...DEFAULT_ADMIN_PERMISSIONS,
    ...(req.body?.permissions || {}),
  };

  if (!name || !email || !email.includes('@')) {
    res.status(400).json({ error: 'Nom et email valides requis.', code: 'invalid_request' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Mot de passe de 8 caractères minimum requis.', code: 'invalid_password' });
    return;
  }
  const exists = await db.get('SELECT id FROM users WHERE email = ?', email);
  if (exists) {
    res.status(409).json({ error: 'Cet identifiant email est déjà utilisé.', code: 'duplicate_email' });
    return;
  }

  const now = nowSec();
  const info = await db.run(
    `INSERT INTO users (name, email, phone, password_hash, role, status, permissions_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?, ?)`,
    name,
    email,
    phone,
    hashPassword(password),
    JSON.stringify(permissions),
    now,
    now
  );

  const userId = Number(info.lastInsertRowid);
  await logAudit(req.user!.id, 'admin.created', 'user', String(userId), { email, permissions });
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId))!;
  res.status(201).json({ admin: await hydrateUserAccount(row) });
});

router.put('/admins/:id', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const userId = Number(req.params.id);
  const existing = await db.get<Record<string, unknown>>("SELECT * FROM users WHERE id = ? AND role = 'admin'", userId);
  if (!existing) {
    res.status(404).json({ error: 'Administrateur introuvable.', code: 'not_found' });
    return;
  }

  const status =
    req.body?.status === 'active' || req.body?.status === 'suspended'
      ? req.body.status
      : (String(existing.status) as 'active' | 'suspended');
  const permissionsJson = req.body?.permissions
    ? JSON.stringify({ ...DEFAULT_ADMIN_PERMISSIONS, ...req.body.permissions })
    : String(existing.permissions_json);

  await db.run(
    'UPDATE users SET status = ?, permissions_json = ?, updated_at = ? WHERE id = ?',
    status,
    permissionsJson,
    nowSec(),
    userId
  );

  await logAudit(req.user!.id, 'admin.updated', 'user', String(userId), { status });
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId))!;
  res.json({ admin: await hydrateUserAccount(row) });
});

// Catalog
router.get('/plans', async (_req, res) => {
  const rows = await db.all<Record<string, unknown>>('SELECT * FROM plans ORDER BY active DESC, wholesale_price ASC');
  res.json({
    plans: rows.map((row) => ({
      geny_plan_id: String(row.geny_plan_id),
      name: String(row.name),
      quota_bytes: row.quota_bytes !== null ? Number(row.quota_bytes) : null,
      duration_value: Number(row.duration_value),
      duration_unit: String(row.duration_unit),
      window: row.window ? String(row.window) : null,
      device_limit: row.device_limit !== null ? Number(row.device_limit) : null,
      public_price: Number(row.public_price),
      wholesale_price: Number(row.wholesale_price),
      customer_price_min: Number(row.customer_price_min),
      customer_price_max: Number(row.customer_price_max),
      customer_price_default: Number(row.customer_price_default),
      klyo_recommended_price: row.klyo_recommended_price !== null ? Number(row.klyo_recommended_price) : null,
      available_modes: JSON.parse(String(row.available_modes_json || '[]')),
      operators: JSON.parse(String(row.operators_json || '[]')),
      synced_at: Number(row.synced_at),
      active: Boolean(row.active),
    })),
  });
});

router.post('/plans/sync', requireRole('super_admin', 'admin'), requireAdminPermission('manage_catalog'), async (req: AuthenticatedRequest, res) => {
  const result = await syncPlansFromGeny();
  await logAudit(req.user!.id, 'catalog.synced', 'plans', 'geny', { synced_count: result.syncedCount, from_cache: Boolean(result.fromCache) });
  if (result.error && !result.fromCache) {
    res.status(502).json({ error: result.error, code: 'sync_failed' });
    return;
  }
  res.json({ ok: true, synced_count: result.syncedCount, from_cache: Boolean(result.fromCache), warning: result.error || null });
});

router.put('/plans/:id', requireRole('super_admin', 'admin'), requireAdminPermission('manage_catalog'), async (req: AuthenticatedRequest, res) => {
  const planId = req.params.id;
  const plan = await db.get<Record<string, unknown>>('SELECT * FROM plans WHERE geny_plan_id = ?', planId);
  if (!plan) {
    res.status(404).json({ error: 'Forfait introuvable.', code: 'plan_not_found' });
    return;
  }

  const rawPrice = req.body?.klyo_recommended_price;
  if (rawPrice === null || rawPrice === '' || rawPrice === undefined) {
    await db.run('UPDATE plans SET klyo_recommended_price = NULL WHERE geny_plan_id = ?', planId);
  } else {
    const val = Number(rawPrice);
    const min = Number(plan.customer_price_min);
    const max = Number(plan.customer_price_max);
    if (!Number.isInteger(val) || val < min || val > max) {
      res.status(422).json({
        error: `Le prix KLYO doit être un entier compris dans les bornes Geny (${min}–${max} FCFA).`,
        code: 'price_out_of_range',
      });
      return;
    }
    await db.run('UPDATE plans SET klyo_recommended_price = ? WHERE geny_plan_id = ?', val, planId);
  }

  await logAudit(req.user!.id, 'catalog.price_updated', 'plan', planId, {
    klyo_recommended_price: rawPrice ?? null,
  });
  res.json({ ok: true });
});

// Orders supervision
router.get('/orders', requireAdminPermission('view_orders'), async (req: AuthenticatedRequest, res) => {
  const status = String(req.query.status || '').trim();
  const operator = String(req.query.operator || '').trim();
  const resellerId = String(req.query.reseller_id || '').trim();
  const search = String(req.query.q || '').trim().toLowerCase();
  const tenantScoped = isTenantRole(req);

  const rows = tenantScoped
    ? await db.all<Record<string, unknown>>(
        `SELECT o.*, u.name as reseller_name, rp.reseller_code,
                CASE WHEN t.order_id IS NOT NULL THEN 1 ELSE 0 END as has_token,
                t.retrieved_at as token_retrieved_at, t.shown_at as token_shown_at
         FROM orders o
         JOIN users u ON u.id = o.reseller_id
         LEFT JOIN reseller_profiles rp ON rp.user_id = u.id
         LEFT JOIN order_tokens t ON t.order_id = o.id
         WHERE o.tenant_owner_id = ?
         ORDER BY o.created_at DESC
         LIMIT 300`,
        req.user!.id
      )
    : await db.all<Record<string, unknown>>(
        `SELECT o.*, u.name as reseller_name, rp.reseller_code,
                CASE WHEN t.order_id IS NOT NULL THEN 1 ELSE 0 END as has_token,
                t.retrieved_at as token_retrieved_at, t.shown_at as token_shown_at
         FROM orders o
         JOIN users u ON u.id = o.reseller_id
         LEFT JOIN reseller_profiles rp ON rp.user_id = u.id
         LEFT JOIN order_tokens t ON t.order_id = o.id
         ORDER BY o.created_at DESC
         LIMIT 300`
      );

  const filtered = rows.filter((r) => {
    if (status && status !== 'all' && String(r.status) !== status) return false;
    if (operator && operator !== 'all' && String(r.operator) !== operator) return false;
    if (resellerId && resellerId !== 'all' && String(r.reseller_id) !== resellerId) return false;
    if (search) {
      const hay = `${r.order_ref} ${r.geny_reference || ''} ${r.reseller_name} ${r.plan_name} ${r.payer_phone}`.toLowerCase();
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

router.post('/orders/:orderRef/refresh', requireAdminPermission('handle_incidents'), async (req: AuthenticatedRequest, res) => {
  const local = await db.get<{ tenant_owner_id: number | null }>(
    'SELECT tenant_owner_id FROM orders WHERE order_ref = ?',
    req.params.orderRef
  );
  if (!local) {
    res.status(404).json({ error: 'Commande introuvable.', code: 'order_not_found' });
    return;
  }
  if (isTenantRole(req) && Number(local.tenant_owner_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès refusé à cette commande.', code: 'forbidden' });
    return;
  }
  const updated = await reconcileOrderFromGeny(req.params.orderRef);
  await logAudit(req.user!.id, 'order.admin_refreshed', 'order', req.params.orderRef, {});
  res.json({ ok: true, status: updated?.status });
});

router.post('/orders/:orderRef/simulate', requireRole('super_admin', 'admin'), requireAdminPermission('handle_incidents'), async (req: AuthenticatedRequest, res) => {
  const outcome = String(req.body?.outcome || '');
  const genyRes = await callGenyApi<Record<string, unknown>>(
    'simulate_order',
    'POST',
    `/test/orders/${encodeURIComponent(req.params.orderRef)}/simulate`,
    { outcome }
  );
  if (!genyRes.ok) {
    res.status(genyRes.status).json({
      error: genyRes.errorMessage || 'Simulation refusée.',
      code: genyRes.errorCode || 'simulate_failed',
    });
    return;
  }
  await reconcileOrderFromGeny(req.params.orderRef);
  await logAudit(req.user!.id, 'order.test_simulated', 'order', req.params.orderRef, { outcome });
  res.json({ ok: true });
});

router.get('/orders/:orderRef/token', requireAdminPermission('view_orders'), async (req: AuthenticatedRequest, res) => {
  const row = await db.get<Record<string, unknown>>(
    `SELECT o.*, t.token_encrypted, t.code_kind as tok_kind, t.retrieved_at, t.shown_at
     FROM orders o
     JOIN order_tokens t ON t.order_id = o.id
     WHERE o.order_ref = ?`,
    req.params.orderRef
  );

  if (!row) {
    res.status(404).json({ error: 'Token indisponible.', code: 'token_not_found' });
    return;
  }
  if (isTenantRole(req) && Number(row.tenant_owner_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès refusé à cette commande.', code: 'forbidden' });
    return;
  }
  const code = decryptToken(String(row.token_encrypted));
  if (!code) {
    res.status(500).json({ error: 'Erreur de déchiffrement.', code: 'decryption_error' });
    return;
  }
  await logAudit(req.user!.id, 'token.admin_viewed', 'order', req.params.orderRef, {});
  res.json({ code, code_kind: String(row.tok_kind), retrieved_at: Number(row.retrieved_at) });
});

// Financial Ledger & Margins
router.get('/ledger', requireAdminPermission('view_reports'), async (req: AuthenticatedRequest, res) => {
  const tenantScoped = isTenantRole(req);
  const ownerId = req.user!.id;

  const [account, ledger, distributorBalance] = await Promise.all([
    req.user!.role === 'distributor'
      ? Promise.resolve(null)
      : fetchGenyAccountSummary(req.user!.role === 'partner_admin' ? ownerId : null),
    req.user!.role === 'distributor'
      ? Promise.resolve({ balance: 0, entries: [] })
      : fetchGenyEarningsLedger(100, req.user!.role === 'partner_admin' ? ownerId : null),
    req.user!.role === 'distributor' ? getDistributorBalanceXaf(ownerId) : Promise.resolve(0),
  ]);

  const orderTotals = tenantScoped
    ? await db.get<Record<string, number | null>>(
        `SELECT
           SUM(CASE WHEN status = 'succeeded' THEN wholesale_price ELSE 0 END) as local_wholesale_total,
           SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as local_geny_billed_total,
           SUM(CASE WHEN status = 'succeeded' THEN geny_margin ELSE 0 END) as local_geny_margin_total,
           SUM(CASE WHEN status = 'succeeded' THEN tenant_margin ELSE 0 END) as local_tenant_margin_total,
           SUM(CASE WHEN status = 'succeeded' AND reseller_declared_sale_price IS NOT NULL THEN reseller_declared_sale_price ELSE 0 END) as local_declared_sales_total,
           SUM(CASE WHEN status = 'succeeded' AND reseller_declared_sale_price IS NOT NULL THEN (reseller_declared_sale_price - customer_price_sent_to_geny) ELSE 0 END) as local_estimated_reseller_margin
         FROM orders WHERE tenant_owner_id = ?`,
        ownerId
      )
    : await db.get<Record<string, number | null>>(
        `SELECT
           SUM(CASE WHEN status = 'succeeded' THEN wholesale_price ELSE 0 END) as local_wholesale_total,
           SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as local_geny_billed_total,
           SUM(CASE WHEN status = 'succeeded' THEN geny_margin ELSE 0 END) as local_geny_margin_total,
           SUM(CASE WHEN status = 'succeeded' THEN tenant_margin ELSE 0 END) as local_tenant_margin_total,
           SUM(CASE WHEN status = 'succeeded' AND reseller_declared_sale_price IS NOT NULL THEN reseller_declared_sale_price ELSE 0 END) as local_declared_sales_total,
           SUM(CASE WHEN status = 'succeeded' AND reseller_declared_sale_price IS NOT NULL THEN (reseller_declared_sale_price - customer_price_sent_to_geny) ELSE 0 END) as local_estimated_reseller_margin
         FROM orders`
      );

  res.json({
    account,
    earnings_balance: req.user!.role === 'distributor' ? distributorBalance : ledger.balance,
    ledger_entries: ledger.entries,
    klyo_reconciliation: {
      local_wholesale_total: Number(orderTotals?.local_wholesale_total || 0),
      local_geny_billed_total: Number(orderTotals?.local_geny_billed_total || 0),
      local_geny_margin_total: Number(orderTotals?.local_geny_margin_total || 0),
      local_tenant_margin_total: Number(orderTotals?.local_tenant_margin_total || 0),
      local_declared_sales_total: Number(orderTotals?.local_declared_sales_total || 0),
      local_estimated_reseller_margin: Number(orderTotals?.local_estimated_reseller_margin || 0),
    },
  });
});

// Reports & CSV export
router.get('/reports', requireAdminPermission('view_reports'), async (req: AuthenticatedRequest, res) => {
  const tenantScoped = isTenantRole(req);
  const ownerId = req.user!.id;

  const byReseller = tenantScoped
    ? await db.all(
        `SELECT u.id as reseller_id, u.name as reseller_name, rp.reseller_code,
                COUNT(o.id) as total_orders,
                SUM(CASE WHEN o.status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN o.status = 'succeeded' THEN o.wholesale_price ELSE 0 END) as wholesale_xaf,
                SUM(CASE WHEN o.status = 'succeeded' THEN o.customer_price_sent_to_geny ELSE 0 END) as paid_to_geny_xaf,
                SUM(CASE WHEN o.status = 'succeeded' THEN o.geny_margin ELSE 0 END) as geny_margin_xaf,
                SUM(CASE WHEN o.status = 'succeeded' AND o.reseller_declared_sale_price IS NOT NULL THEN o.reseller_declared_sale_price ELSE 0 END) as declared_sales_xaf
         FROM users u
         LEFT JOIN reseller_profiles rp ON rp.user_id = u.id
         LEFT JOIN orders o ON o.reseller_id = u.id
         WHERE u.role = 'reseller' AND u.parent_user_id = ?
         GROUP BY u.id, u.name, rp.reseller_code
         ORDER BY paid_to_geny_xaf DESC`,
        ownerId
      )
    : await db.all(
        `SELECT u.id as reseller_id, u.name as reseller_name, rp.reseller_code,
                COUNT(o.id) as total_orders,
                SUM(CASE WHEN o.status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN o.status = 'succeeded' THEN o.wholesale_price ELSE 0 END) as wholesale_xaf,
                SUM(CASE WHEN o.status = 'succeeded' THEN o.customer_price_sent_to_geny ELSE 0 END) as paid_to_geny_xaf,
                SUM(CASE WHEN o.status = 'succeeded' THEN o.geny_margin ELSE 0 END) as geny_margin_xaf,
                SUM(CASE WHEN o.status = 'succeeded' AND o.reseller_declared_sale_price IS NOT NULL THEN o.reseller_declared_sale_price ELSE 0 END) as declared_sales_xaf
         FROM users u
         LEFT JOIN reseller_profiles rp ON rp.user_id = u.id
         LEFT JOIN orders o ON o.reseller_id = u.id
         WHERE u.role = 'reseller'
         GROUP BY u.id, u.name, rp.reseller_code
         ORDER BY paid_to_geny_xaf DESC`
      );

  const byPlan = tenantScoped
    ? await db.all(
        `SELECT geny_plan_id, plan_name,
                COUNT(*) as total_orders,
                SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as paid_to_geny_xaf,
                SUM(CASE WHEN status = 'succeeded' THEN geny_margin ELSE 0 END) as geny_margin_xaf
         FROM orders WHERE tenant_owner_id = ?
         GROUP BY geny_plan_id, plan_name
         ORDER BY succeeded_orders DESC`,
        ownerId
      )
    : await db.all(
        `SELECT geny_plan_id, plan_name,
                COUNT(*) as total_orders,
                SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as paid_to_geny_xaf,
                SUM(CASE WHEN status = 'succeeded' THEN geny_margin ELSE 0 END) as geny_margin_xaf
         FROM orders
         GROUP BY geny_plan_id, plan_name
         ORDER BY succeeded_orders DESC`
      );

  const byOperator = tenantScoped
    ? await db.all(
        `SELECT operator,
                COUNT(*) as total_orders,
                SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as paid_to_geny_xaf
         FROM orders WHERE tenant_owner_id = ?
         GROUP BY operator`,
        ownerId
      )
    : await db.all(
        `SELECT operator,
                COUNT(*) as total_orders,
                SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) as succeeded_orders,
                SUM(CASE WHEN status = 'succeeded' THEN customer_price_sent_to_geny ELSE 0 END) as paid_to_geny_xaf
         FROM orders
         GROUP BY operator`
      );

  res.json({ by_reseller: byReseller, by_plan: byPlan, by_operator: byOperator });
});

router.get('/reports/export.csv', requireAdminPermission('view_reports'), async (req: AuthenticatedRequest, res) => {
  const tenantScoped = isTenantRole(req);
  const rows = tenantScoped
    ? await db.all<Record<string, unknown>>(
        `SELECT o.order_ref, o.geny_reference, u.name as reseller_name, o.plan_name, o.operator,
                o.payer_phone, o.wholesale_price, o.customer_price_sent_to_geny, o.geny_margin,
                o.reseller_declared_sale_price, o.status, o.created_at
         FROM orders o
         JOIN users u ON u.id = o.reseller_id
         WHERE o.tenant_owner_id = ?
         ORDER BY o.created_at DESC`,
        req.user!.id
      )
    : await db.all<Record<string, unknown>>(
        `SELECT o.order_ref, o.geny_reference, u.name as reseller_name, o.plan_name, o.operator,
                o.payer_phone, o.wholesale_price, o.customer_price_sent_to_geny, o.geny_margin,
                o.reseller_declared_sale_price, o.status, o.created_at
         FROM orders o
         JOIN users u ON u.id = o.reseller_id
         ORDER BY o.created_at DESC`
      );

  const escapeCsv = (val: unknown) => {
    const s = String(val ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };

  const header = [
    'order_ref',
    'geny_reference',
    'revendeur',
    'forfait',
    'operateur',
    'telephone',
    'prix_fournisseur_xaf',
    'prix_envoye_geny_xaf',
    'marge_geny_earnings_xaf',
    'prix_declare_revendeur_xaf',
    'statut',
    'created_at_unix',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.order_ref,
      r.geny_reference || '',
      r.reseller_name,
      r.plan_name,
      r.operator,
      r.payer_phone,
      r.wholesale_price,
      r.customer_price_sent_to_geny,
      r.geny_margin,
      r.reseller_declared_sale_price ?? '',
      r.status,
      r.created_at,
    ]
      .map(escapeCsv)
      .join(',')
  );

  await logAudit(req.user!.id, 'reports.exported_csv', 'reports', 'orders', { rows: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="klyo-commandes-rapport.csv"');
  res.send([header, ...lines].join('\n'));
});

// Webhooks & Events
router.get('/webhooks', requireRole('super_admin', 'admin'), async (req, res) => {
  const [account, genyEvents, localEvents] = await Promise.all([
    fetchGenyAccountSummary(),
    fetchGenyEvents(50),
    db.all('SELECT * FROM webhook_events ORDER BY received_at DESC LIMIT 100'),
  ]);
  res.json({
    webhook: account?.webhook || null,
    suggested_webhook_url: getSuggestedWebhookUrl(req.get('host'), req.protocol),
    webhook_secret_configured: Boolean(process.env.GENY_WEBHOOK_SECRET?.trim()) || account?.integration_mode === 'sandbox',
    local_webhook_events: localEvents,
    geny_events: genyEvents,
  });
});

router.put('/webhooks/config', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const url = req.body?.url !== undefined ? String(req.body.url).trim() : undefined;
  if (url !== undefined) {
    const check = validateWebhookUrl(url);
    if (!check.valid) {
      res.status(400).json({ error: check.error, code: 'invalid_request' });
      return;
    }
  }

  const payload: Record<string, unknown> = {};
  if (url !== undefined) payload.url = url;
  if (req.body?.enabled !== undefined) payload.enabled = Boolean(req.body.enabled);
  if (req.body?.rotate_secret === true) payload.rotate_secret = true;

  const genyRes = await callGenyApi<Record<string, unknown>>('configure_webhook', 'PUT', '/webhook', payload);
  if (!genyRes.ok) {
    if (genyRes.status === 404 || genyRes.status === 410) {
      res.status(422).json({
        error:
          'Avec une clé API Distributeur Luna (lk_live_...), la configuration du webhook s’effectue depuis votre portail partenaire Luna ; renseignez simplement GENY_WEBHOOK_SECRET côté serveur pour vérifier les signatures Luna-Signature / Geny-Signature.',
        code: 'luna_portal_managed',
      });
      return;
    }
    res.status(genyRes.status).json({
      error: genyRes.errorMessage || 'Impossible de configurer le webhook chez Geny.',
      code: genyRes.errorCode || 'webhook_config_failed',
    });
    return;
  }

  await logAudit(req.user!.id, 'webhook.configured', 'webhook', 'geny', { url: url ?? 'unchanged', enabled: payload.enabled });
  res.json({ webhook: genyRes.data });
});

router.post('/webhooks/test', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const genyRes = await callGenyApi<Record<string, unknown>>('test_webhook', 'POST', '/webhook/test');
  if (!genyRes.ok) {
    if (genyRes.status === 404 || genyRes.status === 410) {
      res.status(422).json({
        error:
          'Le bouton ping distant n’est pas exposé sur l’API Partenaire Luna (/api/v1/partner) : déclenchez le test webhook directement depuis votre portail partenaire Luna.',
        code: 'luna_portal_managed',
      });
      return;
    }
    res.status(genyRes.status).json({
      error: genyRes.errorMessage || 'Test webhook refusé par Geny.',
      code: genyRes.errorCode || 'webhook_test_failed',
    });
    return;
  }
  await logAudit(req.user!.id, 'webhook.test_sent', 'webhook', 'geny', { event_id: genyRes.data.event_id });
  res.status(202).json(genyRes.data);
});

// Logs
router.get('/logs', async (req: AuthenticatedRequest, res) => {
  const tenantScoped = isTenantRole(req);
  const auditLogs = tenantScoped
    ? await db.all(
        `SELECT a.*, u.name as actor_name, u.role as actor_role
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         WHERE a.actor_user_id = ?
         ORDER BY a.created_at DESC
         LIMIT 150`,
        req.user!.id
      )
    : await db.all(
        `SELECT a.*, u.name as actor_name, u.role as actor_role
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.created_at DESC
         LIMIT 150`
      );

  const syncLogs = tenantScoped
    ? []
    : await db.all('SELECT * FROM geny_sync_logs ORDER BY created_at DESC LIMIT 150');

  res.json({ audit_logs: auditLogs, sync_logs: syncLogs });
});

// API Settings & Client App Links (Super Admin only)
router.get('/settings', requireRole('super_admin'), async (req, res) => {
  const integration = getGenyIntegrationStatus();
  const [account, appDownloads] = await Promise.all([
    fetchGenyAccountSummary(),
    getAppDownloadsConfig(),
  ]);
  res.json({
    integration: {
      ...integration,
      encryption_key_persistent: isTokenEncryptionPersistent(),
      suggested_webhook_url: getSuggestedWebhookUrl(req.get('host'), req.protocol),
    },
    resilience: getResilienceStatus(),
    account,
    app_downloads: appDownloads,
  });
});

router.put('/settings/app-downloads', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const nextCfg: AppDownloadsConfig = {
    android_apk_url: String(req.body?.android_apk_url || '').trim(),
    android_apk_version: String(req.body?.android_apk_version || '').trim(),
    windows_exe_url: String(req.body?.windows_exe_url || '').trim(),
    windows_exe_version: String(req.body?.windows_exe_version || '').trim(),
    guide_pdf_url: String(req.body?.guide_pdf_url || '').trim(),
    support_whatsapp: String(req.body?.support_whatsapp || '').trim(),
    support_note: String(req.body?.support_note || '').trim().slice(0, 400),
    updated_at: nowSec(),
  };

  for (const field of [nextCfg.android_apk_url, nextCfg.windows_exe_url, nextCfg.guide_pdf_url]) {
    if (field && !/^https?:\/\//i.test(field)) {
      res.status(400).json({
        error: 'Les liens APK, EXE et PDF doivent commencer par https:// ou http://.',
        code: 'invalid_url',
      });
      return;
    }
  }

  const saved = await saveAppDownloadsConfig(nextCfg);
  await logAudit(req.user!.id, 'settings.app_downloads_updated', 'settings', 'app_downloads', {
    has_apk: Boolean(saved.android_apk_url),
    has_exe: Boolean(saved.windows_exe_url),
    has_pdf: Boolean(saved.guide_pdf_url),
  });
  res.json({ app_downloads: saved });
});

router.post('/settings/test-connection', requireRole('super_admin'), async (req: AuthenticatedRequest, res) => {
  const started = Date.now();
  const integration = getGenyIntegrationStatus();
  const [accountRes, plansRes] = await Promise.all([
    callGenyApi<{
      id?: string;
      name?: string;
      livemode?: boolean;
      modes?: { direct?: boolean; wallet?: boolean };
      limits?: { direct_opened_today?: number; direct_daily_cap?: number };
      webhook?: { url: string | null; enabled: boolean } | null;
    }>('diagnostic_account', 'GET', '/account'),
    callGenyApi<{ data?: unknown[] }>('diagnostic_plans', 'GET', '/plans'),
  ]);
  const latencyMs = Date.now() - started;

  const localPlansRow = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM plans WHERE active = 1');
  const suggestedWebhookUrl = getSuggestedWebhookUrl(req.get('host'), req.protocol);
  const resilience = getResilienceStatus();

  const diagnostic = {
    checked_at: nowSec(),
    latency_ms: latencyMs,
    api_reachable: accountRes.ok && plansRes.ok,
    integration_mode: integration.integration_mode,
    livemode: Boolean(accountRes.data?.livemode ?? integration.livemode),
    account_id: accountRes.ok && accountRes.data?.id ? String(accountRes.data.id) : null,
    account_name: accountRes.ok && accountRes.data?.name ? String(accountRes.data.name) : null,
    direct_mode_enabled: Boolean(accountRes.ok && accountRes.data?.modes?.direct),
    wallet_mode_enabled: Boolean(accountRes.ok && accountRes.data?.modes?.wallet),
    direct_opened_today: Number(accountRes.data?.limits?.direct_opened_today || 0),
    direct_daily_cap: Number(accountRes.data?.limits?.direct_daily_cap || 0),
    plans_remote_count: plansRes.ok && Array.isArray(plansRes.data?.data) ? plansRes.data.data.length : 0,
    plans_local_active_count: Number(localPlansRow?.cnt || 0),
    catalog_cache_age_sec: resilience.catalog_cache_age_sec,
    circuit_state: resilience.circuit_state,
    webhook_configured: Boolean(accountRes.data?.webhook?.url),
    webhook_enabled: Boolean(accountRes.data?.webhook?.enabled),
    webhook_url: accountRes.data?.webhook?.url ? String(accountRes.data.webhook.url) : null,
    suggested_webhook_url: suggestedWebhookUrl,
    webhook_secret_configured: integration.webhook_secret_configured,
    encryption_key_persistent: isTokenEncryptionPersistent(),
    db_engine: resilience.db_engine,
    error_message: !accountRes.ok
      ? accountRes.errorMessage
      : !plansRes.ok
      ? plansRes.errorMessage
      : null,
  };

  await logAudit(req.user!.id, 'settings.diagnostic_run', 'integration', 'geny', {
    api_reachable: diagnostic.api_reachable,
    latency_ms: diagnostic.latency_ms,
    integration_mode: diagnostic.integration_mode,
  });

  res.json({ diagnostic });
});

export default router;
