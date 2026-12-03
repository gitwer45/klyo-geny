import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import {
  checkLoginRateLimit,
  clearFailedLogin,
  createSession,
  FULL_ADMIN_PERMISSIONS,
  hashPassword,
  hydrateUserAccount,
  logAudit,
  recordFailedLogin,
  requireAuth,
  revokeSession,
  verifyPassword,
  type AuthenticatedRequest,
} from '../security.ts';
import { syncPlansFromGeny } from '../genyClient.ts';

const router = Router();

router.get('/status', async (_req, res) => {
  const row = await db.get<{ cnt: number }>("SELECT COUNT(*) as cnt FROM users WHERE role = 'super_admin'");
  const envConfigured = Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
  res.json({
    claimed: Number(row?.cnt || 0) > 0,
    env_admin_configured: envConfigured,
  });
});

router.post('/claim-admin', async (req, res) => {
  const existing = await db.get<{ cnt: number }>("SELECT COUNT(*) as cnt FROM users WHERE role = 'super_admin'");
  if (Number(existing?.cnt || 0) > 0) {
    res.status(409).json({
      error: 'Le compte Super Administrateur a déjà été initialisé.',
      code: 'already_claimed',
    });
    return;
  }

  const envPass = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');

  if (!name || !email || !email.includes('@')) {
    res.status(400).json({ error: 'Nom et adresse email valides requis.', code: 'invalid_request' });
    return;
  }

  const effectivePassword = envPass || password;
  if (!effectivePassword || effectivePassword.length < 8) {
    res.status(400).json({
      error: 'Le mot de passe doit contenir au moins 8 caractères.',
      code: 'invalid_password',
    });
    return;
  }

  const now = nowSec();
  const passwordHash = hashPassword(effectivePassword);
  const info = await db.run(
    `INSERT INTO users (name, email, phone, password_hash, role, status, permissions_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'super_admin', 'active', ?, ?, ?)`,
    name,
    email,
    phone,
    passwordHash,
    JSON.stringify(FULL_ADMIN_PERMISSIONS),
    now,
    now
  );

  const userId = Number(info.lastInsertRowid);
  await logAudit(userId, 'super_admin.claimed', 'user', String(userId), { email });

  // Optionally create a reseller account using a user-supplied password on first setup
  const createReseller = Boolean(req.body?.create_reseller);
  const resellerEmail = String(req.body?.reseller_email || '').trim().toLowerCase();
  const resellerName = String(req.body?.reseller_name || '').trim();
  const resellerPassword = String(req.body?.reseller_password || '');
  const resellerPhone = String(req.body?.reseller_phone || '').trim();

  if (createReseller && resellerEmail && resellerName && resellerPassword.length >= 8) {
    const rHash = hashPassword(resellerPassword);
    const rInfo = await db.run(
      `INSERT INTO users (name, email, phone, password_hash, role, status, parent_user_id, permissions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'reseller', 'active', ?, '{}', ?, ?)`,
      resellerName,
      resellerEmail,
      resellerPhone,
      rHash,
      userId,
      now,
      now
    );
    const rId = Number(rInfo.lastInsertRowid);
    const code = `REV-${String(rId).padStart(4, '0')}`;
    const defaultPolicy = {
      mode: 'custom_within_bounds',
      markup_xaf: 0,
      allow_custom_price: true,
      allow_clients_module: true,
      allow_wallet: false,
      locked_payment_phone: '',
    };
    await db.run(
      `INSERT INTO reseller_profiles (user_id, reseller_code, tier, pricing_policy_json, status, created_by)
       VALUES (?, ?, 'Standard', ?, 'active', ?)`,
      rId,
      code,
      JSON.stringify(defaultPolicy),
      userId
    );
    await logAudit(userId, 'reseller.created', 'user', String(rId), { reseller_code: code });
  }

  // Initial sync of Geny plans so the catalog is immediately populated
  await syncPlansFromGeny();

  const userRow = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId))!;
  const token = await createSession(userId);
  res.status(201).json({
    token,
    user: await hydrateUserAccount(userRow),
  });
});

router.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const ipKey = `${req.ip || 'unknown'}:${email}`;

  const limit = checkLoginRateLimit(ipKey);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: 'Trop de tentatives de connexion. Réessayez dans quelques minutes.',
      code: 'rate_limited',
    });
    return;
  }

  if (!email || !password) {
    res.status(400).json({ error: 'Identifiant et mot de passe requis.', code: 'invalid_request' });
    return;
  }

  const userRow = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE email = ?', email);

  // Support env override for super_admin if ADMIN_INITIAL_PASSWORD is set
  const envPass = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  let passwordMatches = false;
  if (userRow) {
    if (String(userRow.role) === 'super_admin' && envPass && password === envPass) {
      passwordMatches = true;
    } else {
      passwordMatches = verifyPassword(password, String(userRow.password_hash));
    }
  }

  if (!userRow || !passwordMatches) {
    recordFailedLogin(ipKey);
    await logAudit(userRow ? Number(userRow.id) : null, 'auth.login_failed', 'auth', email, { ip: req.ip || 'unknown' });
    res.status(401).json({ error: 'Identifiants incorrects.', code: 'invalid_credentials' });
    return;
  }

  const user = await hydrateUserAccount(userRow);
  if (user.status !== 'active' || (user.role === 'reseller' && user.reseller_profile?.status === 'suspended')) {
    res.status(403).json({
      error: 'Ce compte est suspendu. Contactez votre administrateur.',
      code: 'account_suspended',
    });
    return;
  }

  clearFailedLogin(ipKey);
  const token = await createSession(user.id);
  await logAudit(user.id, 'auth.login', 'user', String(user.id), { role: user.role });
  res.json({ token, user });
});

router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
  if (req.sessionToken) {
    await revokeSession(req.sessionToken);
  }
  if (req.user) {
    await logAudit(req.user.id, 'auth.logout', 'user', String(req.user.id), {});
  }
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');
  if (!newPassword || newPassword.length < 8) {
    res.status(400).json({
      error: 'Le nouveau mot de passe doit contenir au moins 8 caractères.',
      code: 'invalid_password',
    });
    return;
  }

  const userRow = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', req.user!.id))!;
  if (!verifyPassword(currentPassword, String(userRow.password_hash))) {
    res.status(401).json({ error: 'Mot de passe actuel incorrect.', code: 'invalid_credentials' });
    return;
  }

  const now = nowSec();
  await db.run(
    'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?',
    hashPassword(newPassword),
    now,
    req.user!.id
  );
  await logAudit(req.user!.id, 'auth.password_changed', 'user', String(req.user!.id), {});
  const updatedRow = (await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', req.user!.id))!;
  res.json({ ok: true, user: await hydrateUserAccount(updatedRow) });
});

export default router;
