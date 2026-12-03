import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, nowSec } from './db.ts';
import type {
  AdminPermissions,
  TenantConfigSummary,
  UserAccount,
  UserRole,
} from '../src/shared/types.ts';

// Ephemeral fallback key in memory only if env var is unset (never hardcoded, never written to disk)
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getTokenEncryptionKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (raw && raw.length >= 16) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return EPHEMERAL_SECRET;
}

export function generateUniqueRandomPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#%*+-?';
  const all = upper + lower + digits + symbols;
  const targetLen = Math.max(10, length);

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];

  while (chars.length < targetLen) {
    chars.push(all[crypto.randomInt(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hex] = storedHash.split(':');
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function encryptToken(plaintext: string): string {
  const key = getTokenEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptToken(payload: string): string | null {
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    const key = getTokenEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signPublicShopOrderToken(orderRef: string, resellerCode: string): string {
  return crypto
    .createHmac('sha256', getTokenEncryptionKey())
    .update(`public_shop:${resellerCode.toUpperCase()}:${orderRef}`)
    .digest('hex');
}

export function verifyPublicShopOrderToken(orderRef: string, resellerCode: string, token: string): boolean {
  if (!token || token.length !== 64) return false;
  const expected = signPublicShopOrderToken(orderRef, resellerCode);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex'));
  } catch {
    return false;
  }
}

export async function createSession(userId: number, ttlSeconds = 60 * 60 * 12): Promise<string> {
  const token = `klyo_sess_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashSessionToken(token);
  const now = nowSec();
  await db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    tokenHash,
    userId,
    now,
    now + ttlSeconds
  );
  return token;
}

export async function revokeSession(token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
}

const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'token',
  'code',
  'otp',
  'api_key',
  'payout_key',
  'bot_token',
  'secret',
  'authorization',
  'token_encrypted',
]);

export function sanitizeMetadata(obj: Record<string, unknown>): string {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      clean[k] = '[REDACTED]';
    } else if (
      typeof v === 'string' &&
      (v.startsWith('gk_') ||
        v.startsWith('lk_') ||
        v.startsWith('klyo_') ||
        v.startsWith('whsec_') ||
        v.startsWith('lwhsec_'))
    ) {
      clean[k] = '[REDACTED]';
    } else {
      clean[k] = v;
    }
  }
  return JSON.stringify(clean);
}

export async function logAudit(
  actorUserId: number | null,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  await db.run(
    'INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata_sanitized, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    actorUserId,
    action,
    targetType,
    targetId,
    sanitizeMetadata(metadata),
    nowSec()
  );
}

// In-memory brute-force protection for login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = nowSec();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= 10) {
    return { allowed: false, retryAfterSec: entry.resetAt - now };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLogin(key: string): void {
  const now = nowSec();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 900 });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogin(key: string): void {
  loginAttempts.delete(key);
}

export const DEFAULT_ADMIN_PERMISSIONS: AdminPermissions = {
  manage_resellers: false,
  view_orders: true,
  handle_incidents: false,
  view_reports: true,
  manage_catalog: false,
};

export const FULL_ADMIN_PERMISSIONS: AdminPermissions = {
  manage_resellers: true,
  view_orders: true,
  handle_incidents: true,
  view_reports: true,
  manage_catalog: true,
};

export async function hydrateUserAccount(row: Record<string, unknown>): Promise<UserAccount> {
  const role = row.role as UserRole;
  let permissions = { ...DEFAULT_ADMIN_PERMISSIONS };
  if (role === 'super_admin' || role === 'partner_admin' || role === 'distributor') {
    permissions = { ...FULL_ADMIN_PERMISSIONS };
  } else if (role === 'admin') {
    try {
      const parsed = JSON.parse(String(row.permissions_json || '{}'));
      permissions = { ...DEFAULT_ADMIN_PERMISSIONS, ...parsed };
    } catch {
      permissions = { ...DEFAULT_ADMIN_PERMISSIONS };
    }
  }

  let resellerProfile: UserAccount['reseller_profile'] = null;
  if (role === 'reseller') {
    const rp = await db.get<Record<string, unknown>>(
      'SELECT user_id, reseller_code, tier, pricing_policy_json, wallet_balance_xaf, status, created_by FROM reseller_profiles WHERE user_id = ?',
      Number(row.id)
    );
    if (rp) {
      let policy = {
        mode: 'geny_default' as const,
        markup_xaf: 0,
        allow_custom_price: false,
        allow_clients_module: true,
        allow_wallet: false,
        locked_payment_phone: '',
      };
      try {
        policy = { ...policy, ...JSON.parse(String(rp.pricing_policy_json || '{}')) };
      } catch {
        // default policy
      }
      resellerProfile = {
        reseller_code: String(rp.reseller_code),
        tier: String(rp.tier || 'Standard'),
        pricing_policy: policy,
        wallet_balance_xaf: Number(rp.wallet_balance_xaf || 0),
        status: rp.status as 'active' | 'suspended',
        created_by: rp.created_by ? Number(rp.created_by) : null,
      };
    }
  }

  let tenantConfig: TenantConfigSummary | null = null;
  if (role === 'partner_admin' || role === 'distributor') {
    const tc = await db.get<Record<string, unknown>>(
      'SELECT * FROM tenant_configs WHERE user_id = ?',
      Number(row.id)
    );
    if (tc) {
      tenantConfig = {
        user_id: Number(tc.user_id),
        tenant_type: String(tc.tenant_type) as 'partner_admin' | 'distributor',
        parent_user_id: tc.parent_user_id ? Number(tc.parent_user_id) : null,
        brand_name: String(tc.brand_name || row.name || ''),
        markup_xaf: Number(tc.markup_xaf || 0),
        allow_wallet: Boolean(tc.allow_wallet),
        force_primary_api: Boolean(tc.force_primary_api),
        failover_active: Boolean(tc.failover_active),
        failover_reason: tc.failover_reason ? String(tc.failover_reason) : null,
        last_api_check_at: tc.last_api_check_at ? Number(tc.last_api_check_at) : null,
        last_api_status: tc.last_api_status !== null && tc.last_api_status !== undefined ? Number(tc.last_api_status) : null,
        has_external_api_key: Boolean(tc.external_api_key_enc),
        external_api_key_prefix: tc.external_api_key_prefix ? String(tc.external_api_key_prefix) : null,
        external_base_url: tc.external_base_url ? String(tc.external_base_url) : null,
        has_external_payout_key: Boolean(tc.external_payout_key_enc),
        has_external_webhook_secret: Boolean(tc.external_webhook_secret_enc),
        payouts_enabled: Boolean(tc.payouts_enabled),
        payout_daily_cap_xaf: Number(tc.payout_daily_cap_xaf || 500000),
        payout_per_phone_cap_xaf: Number(tc.payout_per_phone_cap_xaf || 250000),
        payout_cooldown_sec: Number(tc.payout_cooldown_sec || 120),
        payout_min_xaf: Number(tc.payout_min_xaf || 500),
        bot_pricing_markup_xaf: Number(tc.bot_pricing_markup_xaf || 0),
      };
    }
  }

  return {
    id: Number(row.id),
    name: String(row.name),
    email: String(row.email),
    phone: String(row.phone || ''),
    role,
    status: row.status as 'active' | 'suspended',
    parent_user_id: row.parent_user_id ? Number(row.parent_user_id) : null,
    permissions,
    must_change_password: Boolean(row.must_change_password),
    reseller_profile: resellerProfile,
    tenant_config: tenantConfig,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

export interface AuthenticatedRequest extends Request {
  user?: UserAccount;
  sessionToken?: string;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentification requise.', code: 'unauthorized' });
      return;
    }
    const token = auth.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Jeton de session invalide.', code: 'unauthorized' });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const now = nowSec();
    const session = await db.get<{ user_id: number; expires_at: number }>(
      'SELECT user_id, expires_at FROM sessions WHERE token_hash = ?',
      tokenHash
    );

    if (!session || Number(session.expires_at) <= now) {
      if (session) {
        await db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
      }
      res.status(401).json({ error: 'Session expirée. Veuillez vous reconnecter.', code: 'session_expired' });
      return;
    }

    const userRow = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', Number(session.user_id));
    if (!userRow) {
      res.status(401).json({ error: 'Compte introuvable.', code: 'unauthorized' });
      return;
    }

    const user = await hydrateUserAccount(userRow);
    if (user.status !== 'active' || (user.role === 'reseller' && user.reseller_profile?.status === 'suspended')) {
      res.status(403).json({
        error: 'Votre compte est actuellement suspendu. Contactez un administrateur KLYO.',
        code: 'account_suspended',
      });
      return;
    }

    req.user = user;
    req.sessionToken = token;
    next();
  } catch (err) {
    console.error('requireAuth error:', err);
    res.status(500).json({ error: 'Erreur d’authentification serveur.', code: 'server_error' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Accès refusé pour ce rôle.', code: 'forbidden' });
      return;
    }
    next();
  };
}

export function requireAdminPermission(permission: keyof AdminPermissions) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.', code: 'unauthorized' });
      return;
    }
    if (
      req.user.role === 'super_admin' ||
      req.user.role === 'partner_admin' ||
      req.user.role === 'distributor'
    ) {
      next();
      return;
    }
    if (req.user.role === 'admin' && req.user.permissions[permission]) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Permission administrateur insuffisante pour cette action.',
      code: 'insufficient_permissions',
    });
  };
}
