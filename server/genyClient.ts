import fs from 'node:fs';
import path from 'node:path';
import { db, dbEngine, nowSec } from './db.ts';
import { decryptToken, encryptToken } from './security.ts';
import { handleSandboxRequest } from './genySandbox.ts';
import type {
  CodeLookupResult,
  GenyAccountSummary,
  GenyLedgerEntry,
  GenyOperatorInfo,
  OrderStatus,
  ResilienceStatus,
} from '../src/shared/types.ts';
import { DEFAULT_GENY_OPERATORS, getPollingIntervalMs } from '../src/shared/genyRules.ts';
import { publishKlyoEvent } from './realtime.ts';

export interface GenyCallResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  requestId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  data: T;
  failoverUsed?: boolean;
}

export interface GenyCredentialsOverride {
  apiKey?: string | null;
  baseUrl?: string | null;
  tenantOwnerId?: number | null;
  allowFailoverToPrimary?: boolean;
}

interface CircuitState {
  consecutiveFailures: number;
  openUntil: number;
  rateLimitedUntil: number;
  lastErrorCode: string | null;
  lastErrorAt: number | null;
}

const circuitMap = new Map<string, CircuitState>();
const CATALOG_CACHE_MAX_AGE_SEC = 7 * 86400; // 7 days resilient disk fallback

function getCatalogCachePath(): string {
  const dir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'catalog-cache.json');
}

function getCircuit(scope: string): CircuitState {
  let state = circuitMap.get(scope);
  if (!state) {
    state = {
      consecutiveFailures: 0,
      openUntil: 0,
      rateLimitedUntil: 0,
      lastErrorCode: null,
      lastErrorAt: null,
    };
    circuitMap.set(scope, state);
  }
  return state;
}

export function getResilienceStatus(scope = 'primary'): ResilienceStatus {
  const c = getCircuit(scope);
  const now = nowSec();
  const cachePath = getCatalogCachePath();
  let cacheExists = false;
  let cacheUpdatedAt: number | null = null;
  let cacheCount = 0;

  if (fs.existsSync(cachePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as {
        updated_at?: number;
        plans?: unknown[];
      };
      cacheExists = true;
      cacheUpdatedAt = typeof raw.updated_at === 'number' ? raw.updated_at : null;
      cacheCount = Array.isArray(raw.plans) ? raw.plans.length : 0;
    } catch {
      cacheExists = false;
    }
  }

  let circuitState: ResilienceStatus['circuit_state'] = 'closed';
  if (c.rateLimitedUntil > now) circuitState = 'rate_limited';
  else if (c.openUntil > now) circuitState = 'open';

  return {
    db_engine: dbEngine,
    catalog_cache_exists: cacheExists,
    catalog_cache_updated_at: cacheUpdatedAt,
    catalog_cache_age_sec: cacheUpdatedAt ? Math.max(0, now - cacheUpdatedAt) : null,
    catalog_cache_plans_count: cacheCount,
    circuit_state: circuitState,
    circuit_open_until: c.openUntil > now ? c.openUntil : null,
    rate_limited_until: c.rateLimitedUntil > now ? c.rateLimitedUntil : null,
    consecutive_failures: c.consecutiveFailures,
    last_error_code: c.lastErrorCode,
    last_error_at: c.lastErrorAt,
  };
}

export function isRemoteGenyConfigured(): boolean {
  return Boolean(process.env.GENY_API_KEY && process.env.GENY_API_KEY.trim().length > 0);
}

export function getGenyIntegrationStatus(): {
  integration_mode: 'remote' | 'sandbox';
  base_url: string;
  key_prefix: string | null;
  livemode: boolean;
  webhook_secret_configured: boolean;
  payout_key_configured: boolean;
} {
  const apiKey = process.env.GENY_API_KEY?.trim() || '';
  const baseUrl = process.env.GENY_API_BASE_URL?.trim() || 'https://geny.pagnol.xyz/api/v1/partner';
  const isRemote = apiKey.length > 0;
  return {
    integration_mode: isRemote ? 'remote' : 'sandbox',
    base_url: isRemote ? baseUrl : 'Bac à sable Geny intégré (simulation gk_test_…)',
    key_prefix: isRemote ? `${apiKey.slice(0, 12)}…` : 'gk_test_sandbox…',
    livemode: isRemote ? (apiKey.startsWith('gk_live_') || apiKey.startsWith('lk_live_') || apiKey.includes('_live_')) : false,
    webhook_secret_configured: Boolean(process.env.GENY_WEBHOOK_SECRET?.trim()) || !isRemote,
    payout_key_configured: Boolean(process.env.GENY_PAYOUT_KEY?.trim() || apiKey),
  };
}

export function isTokenEncryptionPersistent(): boolean {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim() || '';
  return raw.length >= 16;
}

export function getSuggestedWebhookUrl(reqHost?: string | null, protocol?: string | null): string | null {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl) {
    const candidate = `${envUrl.replace(/\/+$/, '')}/api/webhooks/geny`;
    if (candidate.startsWith('https://')) {
      return candidate;
    }
  }
  if (reqHost && (protocol === 'https' || !reqHost.startsWith('localhost'))) {
    const candidate = `https://${reqHost.trim()}/api/webhooks/geny`;
    if (candidate.startsWith('https://')) {
      return candidate;
    }
  }
  return null;
}

async function logGenySync(
  operation: string,
  httpStatus: number,
  errorCode: string | null,
  requestId: string | null,
  durationMs: number
): Promise<void> {
  await db.run(
    'INSERT INTO geny_sync_logs (operation, http_status, geny_error_code, request_id, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    operation,
    httpStatus,
    errorCode,
    requestId,
    durationMs,
    nowSec()
  );
}

/**
 * Resolves effective Geny credentials for a tenant owner (Partner Admin / Distributor)
 * with automatic failover to Super-Admin primary API when partner key is expired/blocked (401/403).
 */
export async function resolveTenantGenyCredentials(tenantOwnerId?: number | null): Promise<{
  apiKey: string | null;
  baseUrl: string | null;
  payoutKey: string | null;
  partnerOwnerId: number | null;
  forcePrimary: boolean;
  failoverActive: boolean;
}> {
  if (!tenantOwnerId) {
    return {
      apiKey: process.env.GENY_API_KEY?.trim() || null,
      baseUrl: process.env.GENY_API_BASE_URL?.trim() || null,
      payoutKey: process.env.GENY_PAYOUT_KEY?.trim() || process.env.GENY_API_KEY?.trim() || null,
      partnerOwnerId: null,
      forcePrimary: false,
      failoverActive: false,
    };
  }

  let currentId: number | null = tenantOwnerId;
  for (let depth = 0; depth < 4 && currentId; depth++) {
    const tc: Record<string, unknown> | undefined = await db.get<Record<string, unknown>>(
      'SELECT * FROM tenant_configs WHERE user_id = ?',
      currentId
    );
    if (!tc) break;
    if (String(tc.tenant_type) === 'partner_admin') {
      const forcePrimary = Boolean(tc.force_primary_api) || Boolean(tc.failover_active);
      if (forcePrimary || !tc.external_api_key_enc) {
        return {
          apiKey: process.env.GENY_API_KEY?.trim() || null,
          baseUrl: process.env.GENY_API_BASE_URL?.trim() || null,
          payoutKey: process.env.GENY_PAYOUT_KEY?.trim() || process.env.GENY_API_KEY?.trim() || null,
          partnerOwnerId: Number(tc.user_id),
          forcePrimary: true,
          failoverActive: Boolean(tc.failover_active),
        };
      }
      const decryptedKey = decryptToken(String(tc.external_api_key_enc));
      const decryptedPayout = tc.external_payout_key_enc
        ? decryptToken(String(tc.external_payout_key_enc))
        : decryptedKey;
      return {
        apiKey: decryptedKey,
        baseUrl: tc.external_base_url ? String(tc.external_base_url) : process.env.GENY_API_BASE_URL?.trim() || null,
        payoutKey: decryptedPayout,
        partnerOwnerId: Number(tc.user_id),
        forcePrimary: false,
        failoverActive: false,
      };
    }
    currentId = tc.parent_user_id ? Number(tc.parent_user_id) : null;
  }

  return {
    apiKey: process.env.GENY_API_KEY?.trim() || null,
    baseUrl: process.env.GENY_API_BASE_URL?.trim() || null,
    payoutKey: process.env.GENY_PAYOUT_KEY?.trim() || process.env.GENY_API_KEY?.trim() || null,
    partnerOwnerId: null,
    forcePrimary: false,
    failoverActive: false,
  };
}

async function performSingleHttpCall<T>(
  operation: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  reqPath: string,
  body: Record<string, unknown> | undefined,
  apiKey: string,
  baseUrlRaw: string | null,
  scope: string
): Promise<GenyCallResult<T>> {
  const started = Date.now();
  const now = nowSec();
  const circuit = getCircuit(scope);

  // Do not hit upstream while circuit breaker or upstream 429 cooldown is open (except manual diagnostic)
  if (operation !== 'diagnostic_account' && operation !== 'diagnostic_plans') {
    if (circuit.rateLimitedUntil > now) {
      return {
        ok: false,
        status: 429,
        requestId: null,
        errorCode: 'upstream_rate_limited',
        errorMessage: `API fournisseur temporairement saturée (429). Reprise dans ${circuit.rateLimitedUntil - now}s.`,
        data: {} as T,
      };
    }
    if (circuit.openUntil > now && method === 'GET' && reqPath === '/plans') {
      return {
        ok: false,
        status: 503,
        requestId: null,
        errorCode: 'circuit_open',
        errorMessage: 'Disjoncteur actif suite aux coupures fournisseur — cache local conservé.',
        data: {} as T,
      };
    }
  }

  const baseUrl = (baseUrlRaw?.trim() || 'https://geny.pagnol.xyz/api/v1/partner').replace(/\/+$/, '');
  const url = `${baseUrl}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    clearTimeout(timer);
    const durationMs = Date.now() - started;
    const reqId = response.headers.get('x-request-id');
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const rawErrCode = !response.ok ? String(json.code || `http_${response.status}`) : null;
    const rawErrMsg = !response.ok ? String(json.error || 'Erreur du fournisseur Geny.') : null;
    await logGenySync(operation, response.status, rawErrCode, reqId || String(json.request_id || '') || null, durationMs);

    if (response.ok) {
      circuit.consecutiveFailures = 0;
      circuit.openUntil = 0;
      circuit.rateLimitedUntil = 0;
      return {
        ok: true,
        status: response.status,
        requestId: reqId || (json.request_id ? String(json.request_id) : null),
        errorCode: null,
        errorMessage: null,
        data: json as T,
      };
    }

    // Separate business daily caps from true upstream 429 API saturation
    const isBusinessDailyCap = rawErrCode === 'daily_cap_reached' || rawErrCode === 'wallet_daily_cap_reached';
    if (response.status === 429 && !isBusinessDailyCap) {
      const retryAfter = Math.min(120, Math.max(10, Number(response.headers.get('retry-after') || 20)));
      circuit.rateLimitedUntil = nowSec() + retryAfter;
      circuit.lastErrorCode = 'upstream_rate_limited';
      circuit.lastErrorAt = nowSec();
    } else if (response.status >= 500) {
      circuit.consecutiveFailures += 1;
      circuit.lastErrorCode = rawErrCode;
      circuit.lastErrorAt = nowSec();
      if (circuit.consecutiveFailures >= 3) {
        circuit.openUntil = nowSec() + 45;
      }
    }

    // CRITICAL RESILIENCE RULE: Never forward upstream 401/403 directly as HTTP 401 to the browser
    // (which the frontend would misinterpret as an expired KLYO user session).
    const safeStatus = response.status === 401 || response.status === 403 ? 502 : response.status;
    const mappedCode =
      response.status === 401
        ? 'upstream_auth_failed'
        : response.status === 403 && !rawErrCode?.includes('mode')
        ? 'upstream_forbidden'
        : rawErrCode;

    return {
      ok: false,
      status: safeStatus,
      requestId: reqId || (json.request_id ? String(json.request_id) : null),
      errorCode: mappedCode,
      errorMessage:
        response.status === 401 || response.status === 403
          ? `Clé API fournisseur refusée (${response.status}) : ${rawErrMsg || 'vérifiez la clé Geny.'}`
          : rawErrMsg,
      data: { ...json, _upstream_http_status: response.status } as T,
    };
  } catch (err) {
    clearTimeout(timer);
    const durationMs = Date.now() - started;
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const errCode = isTimeout ? 'timeout' : 'network_error';
    circuit.consecutiveFailures += 1;
    circuit.lastErrorCode = errCode;
    circuit.lastErrorAt = nowSec();
    if (circuit.consecutiveFailures >= 3) {
      circuit.openUntil = nowSec() + 45;
    }
    await logGenySync(operation, 503, errCode, null, durationMs);
    return {
      ok: false,
      status: 503,
      requestId: null,
      errorCode: errCode,
      errorMessage: isTimeout
        ? 'Délai dépassé lors de la communication avec Geny.'
        : 'Impossible de joindre le serveur Geny.',
      data: {} as T,
    };
  }
}

export async function callGenyApi<T = Record<string, unknown>>(
  operation: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  reqPath: string,
  body?: Record<string, unknown>,
  override?: GenyCredentialsOverride
): Promise<GenyCallResult<T>> {
  const started = Date.now();
  const tenantCreds = override?.tenantOwnerId
    ? await resolveTenantGenyCredentials(override.tenantOwnerId)
    : null;

  const effectiveApiKey =
    override?.apiKey !== undefined
      ? override.apiKey
      : tenantCreds
      ? tenantCreds.apiKey
      : process.env.GENY_API_KEY?.trim() || null;

  const effectiveBaseUrl =
    override?.baseUrl !== undefined
      ? override.baseUrl
      : tenantCreds
      ? tenantCreds.baseUrl
      : process.env.GENY_API_BASE_URL?.trim() || null;

  if (!effectiveApiKey) {
    const res = await handleSandboxRequest(method, reqPath, body);
    const durationMs = Date.now() - started;
    const reqId = res.headers['x-request-id'] || null;
    const errCode = res.status >= 400 ? String(res.body.code || 'unknown_error') : null;
    const errMsg = res.status >= 400 ? String(res.body.error || 'Erreur API Geny') : null;
    await logGenySync(operation, res.status, errCode, reqId, durationMs);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      requestId: reqId,
      errorCode: errCode,
      errorMessage: errMsg,
      data: res.body as T,
      failoverUsed: Boolean(tenantCreds?.forcePrimary || tenantCreds?.failoverActive),
    };
  }

  const scope = tenantCreds?.partnerOwnerId ? `partner:${tenantCreds.partnerOwnerId}` : 'primary';
  const result = await performSingleHttpCall<T>(
    operation,
    method,
    reqPath,
    body,
    effectiveApiKey,
    effectiveBaseUrl,
    scope
  );

  // Automatic Failover for external partners when their API key fails (401/403)
  if (
    !result.ok &&
    (result.errorCode === 'upstream_auth_failed' || result.errorCode === 'upstream_forbidden') &&
    tenantCreds?.partnerOwnerId &&
    !tenantCreds.forcePrimary &&
    override?.allowFailoverToPrimary !== false
  ) {
    const primaryKey = process.env.GENY_API_KEY?.trim();
    const primaryBase = process.env.GENY_API_BASE_URL?.trim() || null;
    await db.run(
      `UPDATE tenant_configs
       SET failover_active = 1, failover_reason = ?, last_api_check_at = ?, last_api_status = ?
       WHERE user_id = ?`,
      result.errorMessage || 'Clé partenaire invalide/bloquée — bascule automatique',
      nowSec(),
      Number((result.data as Record<string, unknown>)?._upstream_http_status || 401),
      tenantCreds.partnerOwnerId
    );

    if (primaryKey) {
      const failoverResult = await performSingleHttpCall<T>(
        `${operation}_failover`,
        method,
        reqPath,
        body,
        primaryKey,
        primaryBase,
        'primary'
      );
      return { ...failoverResult, failoverUsed: true };
    }
    // Fallback to sandbox if primary key is unset (dev mode)
    const sb = await handleSandboxRequest(method, reqPath, body);
    return {
      ok: sb.status >= 200 && sb.status < 300,
      status: sb.status,
      requestId: sb.headers['x-request-id'] || null,
      errorCode: sb.status >= 400 ? String(sb.body.code || 'unknown_error') : null,
      errorMessage: sb.status >= 400 ? String(sb.body.error || 'Erreur') : null,
      data: sb.body as T,
      failoverUsed: true,
    };
  }

  return {
    ...result,
    failoverUsed: Boolean(tenantCreds?.forcePrimary || tenantCreds?.failoverActive),
  };
}

export async function createUserNotification(
  userId: number,
  kind: string,
  title: string,
  message: string,
  orderRef: string | null = null
): Promise<void> {
  const createdAt = nowSec();
  const info = await db.run(
    'INSERT INTO notifications (user_id, kind, title, message, order_ref, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    userId,
    kind,
    title,
    message,
    orderRef,
    createdAt
  );

  publishKlyoEvent({
    type: 'notification.created',
    reseller_id: userId,
    order_ref: orderRef || undefined,
    notification: {
      id: Number(info.lastInsertRowid),
      user_id: userId,
      kind: kind as never,
      title,
      message,
      order_ref: orderRef,
      read_at: null,
      created_at: createdAt,
    },
  });
}

async function applyPlansToDatabase(
  plansList: Array<{
    id: string;
    name: string;
    quota_bytes: number | null;
    duration_value: number;
    duration_unit: string;
    window: string | null;
    device_limit: number | null;
    public_price: number;
    wholesale_price: number;
    customer_price: { min: number; max: number; default: number } | null;
    modes: string[];
  }>,
  operators: GenyOperatorInfo[],
  syncedAt: number
): Promise<number> {
  const seenIds = new Set<string>();
  for (const p of plansList) {
    seenIds.add(p.id);
    const cp = p.customer_price || {
      min: p.wholesale_price,
      max: p.wholesale_price * 3,
      default: p.public_price || p.wholesale_price,
    };
    await db.run(
      `INSERT INTO plans (
        geny_plan_id, name, quota_bytes, duration_value, duration_unit, "window",
        device_limit, public_price, wholesale_price, customer_price_min, customer_price_max,
        customer_price_default, available_modes_json, operators_json, synced_at, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(geny_plan_id) DO UPDATE SET
        name = excluded.name,
        quota_bytes = excluded.quota_bytes,
        duration_value = excluded.duration_value,
        duration_unit = excluded.duration_unit,
        "window" = excluded."window",
        device_limit = excluded.device_limit,
        public_price = excluded.public_price,
        wholesale_price = excluded.wholesale_price,
        customer_price_min = excluded.customer_price_min,
        customer_price_max = excluded.customer_price_max,
        customer_price_default = excluded.customer_price_default,
        available_modes_json = excluded.available_modes_json,
        operators_json = excluded.operators_json,
        synced_at = excluded.synced_at,
        active = 1`,
      p.id,
      p.name,
      p.quota_bytes,
      p.duration_value,
      p.duration_unit,
      p.window,
      p.device_limit,
      p.public_price,
      p.wholesale_price,
      cp.min,
      cp.max,
      cp.default,
      JSON.stringify(p.modes || []),
      JSON.stringify(operators),
      syncedAt
    );
  }

  const allLocal = await db.all<{ geny_plan_id: string }>('SELECT geny_plan_id FROM plans WHERE active = 1');
  for (const row of allLocal) {
    if (!seenIds.has(row.geny_plan_id)) {
      await db.run('UPDATE plans SET active = 0, synced_at = ? WHERE geny_plan_id = ?', syncedAt, row.geny_plan_id);
    }
  }
  return plansList.length;
}

export async function syncPlansFromGeny(): Promise<{ syncedCount: number; fromCache?: boolean; error?: string }> {
  const res = await callGenyApi<{
    data?: Array<{
      id: string;
      name: string;
      quota_bytes: number | null;
      duration_value: number;
      duration_unit: string;
      window: string | null;
      device_limit: number | null;
      public_price: number;
      wholesale_price: number;
      customer_price: { min: number; max: number; default: number } | null;
      modes: string[];
    }>;
    operators?: GenyOperatorInfo[];
  }>('sync_plans', 'GET', '/plans');

  const now = nowSec();
  const cachePath = getCatalogCachePath();

  if (!res.ok || !Array.isArray(res.data?.data)) {
    // Resilient fallback: never wipe catalog on upstream failure; restore from disk cache up to 7 days
    if (fs.existsSync(cachePath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as {
          updated_at?: number;
          plans?: Array<{
            id: string;
            name: string;
            quota_bytes: number | null;
            duration_value: number;
            duration_unit: string;
            window: string | null;
            device_limit: number | null;
            public_price: number;
            wholesale_price: number;
            customer_price: { min: number; max: number; default: number } | null;
            modes: string[];
          }>;
          operators?: GenyOperatorInfo[];
        };
        if (
          cached.updated_at &&
          now - cached.updated_at <= CATALOG_CACHE_MAX_AGE_SEC &&
          Array.isArray(cached.plans) &&
          cached.plans.length > 0
        ) {
          const existingLocal = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM plans WHERE active = 1');
          if (Number(existingLocal?.cnt || 0) === 0) {
            await applyPlansToDatabase(
              cached.plans,
              cached.operators || DEFAULT_GENY_OPERATORS,
              cached.updated_at
            );
          }
          return {
            syncedCount: cached.plans.length,
            fromCache: true,
            error: res.errorMessage || 'API Geny indisponible — catalogue servi depuis le cache disque.',
          };
        }
      } catch {
        // Ignore corrupted cache file
      }
    }
    return { syncedCount: 0, error: res.errorMessage || 'Synchronisation catalogue échouée.' };
  }

  const operators = Array.isArray(res.data.operators) ? res.data.operators : DEFAULT_GENY_OPERATORS;
  const count = await applyPlansToDatabase(res.data.data, operators, now);

  try {
    fs.writeFileSync(
      cachePath,
      JSON.stringify({ updated_at: now, plans: res.data.data, operators }, null, 2),
      'utf8'
    );
  } catch {
    // Disk write non-fatal
  }

  publishKlyoEvent({
    type: 'catalog.synced',
    synced_count: count,
  });

  return { syncedCount: count };
}

export async function reconcileOrderFromGeny(orderRef: string): Promise<Record<string, unknown> | null> {
  const local = await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE order_ref = ?', orderRef);
  if (!local) return null;

  const tenantOwnerId = local.tenant_owner_id ? Number(local.tenant_owner_id) : null;
  const res = await callGenyApi<Record<string, unknown>>(
    'get_order',
    'GET',
    `/orders/${encodeURIComponent(orderRef)}`,
    undefined,
    tenantOwnerId ? { tenantOwnerId } : undefined
  );
  if (!res.ok) {
    return local;
  }

  const g = res.data;
  const now = nowSec();
  const prevStatus = String(local.status) as OrderStatus;
  const nextStatus = String(g.status || prevStatus) as OrderStatus;
  const payment = (g.payment || {}) as Record<string, unknown>;
  const failure = (g.failure || null) as Record<string, unknown> | null;
  const code = g.code ? String(g.code) : null;
  const codeKind = g.code_kind ? String(g.code_kind) : null;
  const codeBalance = g.code_balance ? JSON.stringify(g.code_balance) : null;
  const succeededAt =
    nextStatus === 'succeeded'
      ? Number(local.succeeded_at || now)
      : local.succeeded_at
      ? Number(local.succeeded_at)
      : null;

  await db.run(
    `UPDATE orders SET
      geny_reference = COALESCE(?, geny_reference),
      geny_margin = ?,
      status = ?,
      final = ?,
      requires_otp = ?,
      otp_instruction = ?,
      code_kind = COALESCE(?, code_kind),
      code_balance_json = COALESCE(?, code_balance_json),
      failure_code = ?,
      failure_message = ?,
      request_id = COALESCE(?, request_id),
      livemode = ?,
      updated_at = ?,
      succeeded_at = ?
    WHERE order_ref = ?`,
    g.reference ? String(g.reference) : null,
    g.margin !== undefined ? Number(g.margin) : Number(local.geny_margin),
    nextStatus,
    g.final ? 1 : 0,
    payment.requires_otp ? 1 : 0,
    payment.otp_instruction ? String(payment.otp_instruction) : '',
    codeKind,
    codeBalance,
    failure?.code ? String(failure.code) : null,
    failure?.message ? String(failure.message) : null,
    res.requestId,
    g.livemode ? 1 : 0,
    now,
    succeededAt,
    orderRef
  );

  const resellerId = Number(local.reseller_id);

  let newlySavedToken = false;
  if (nextStatus === 'succeeded' && code) {
    const existingTok = await db.get('SELECT order_id FROM order_tokens WHERE order_id = ?', Number(local.id));
    if (!existingTok) {
      await db.run(
        'INSERT INTO order_tokens (order_id, token_encrypted, code_kind, retrieved_at) VALUES (?, ?, ?, ?) ON CONFLICT(order_id) DO NOTHING',
        Number(local.id),
        encryptToken(code),
        codeKind || 'new',
        now
      );
      newlySavedToken = true;
      await createUserNotification(
        resellerId,
        'code_available',
        'Code d’accès VPN disponible',
        `Le paiement de la commande ${orderRef} est confirmé et le token est prêt.`,
        orderRef
      );
    }
  }

  if (
    prevStatus !== nextStatus &&
    String(local.mode || 'direct') === 'wallet' &&
    prevStatus === 'pending' &&
    (nextStatus === 'failed' || nextStatus === 'expired')
  ) {
    const refundAmount = Number(local.customer_price_sent_to_geny || 0);
    if (refundAmount > 0) {
      await db.transaction(async (tx) => {
        const alreadyRefunded = await tx.get<{ id: number }>(
          "SELECT id FROM wallet_ledger WHERE reseller_id = ? AND kind = 'order_refund' AND ref = ?",
          resellerId,
          orderRef
        );
        if (!alreadyRefunded) {
          await tx.run(
            'UPDATE reseller_profiles SET wallet_balance_xaf = wallet_balance_xaf + ? WHERE user_id = ?',
            refundAmount,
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
            refundAmount,
            Number(balRow?.wallet_balance_xaf || 0),
            orderRef,
            `Remboursement automatique (${nextStatus})`,
            now
          );
        }
      });
    }
  }

  if (prevStatus !== nextStatus) {
    if (nextStatus === 'succeeded') {
      await createUserNotification(
        resellerId,
        'payment_succeeded',
        'Paiement confirmé par Geny',
        `Commande ${orderRef} validée (${String(local.plan_name)}).`,
        orderRef
      );
    } else if (nextStatus === 'failed') {
      await createUserNotification(
        resellerId,
        'payment_failed',
        'Paiement refusé',
        `La commande ${orderRef} est passée au statut failed (une confirmation tardive reste surveillée).`,
        orderRef
      );
    } else if (nextStatus === 'expired') {
      await createUserNotification(
        resellerId,
        'payment_expired',
        'Paiement expiré',
        `La demande Mobile Money de ${orderRef} a expiré sans validation.`,
        orderRef
      );
    }
  }

  if (prevStatus !== nextStatus || newlySavedToken || Boolean(local.requires_otp) !== Boolean(payment.requires_otp)) {
    publishKlyoEvent({
      type: 'order.updated',
      reseller_id: resellerId,
      tenant_owner_id: tenantOwnerId ?? undefined,
      order_ref: orderRef,
      status: nextStatus,
    });
  }

  return (await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE order_ref = ?', orderRef)) || null;
}

export async function fetchGenyAccountSummary(tenantOwnerId?: number | null): Promise<GenyAccountSummary | null> {
  const res = await callGenyApi<Omit<GenyAccountSummary, 'integration_mode'>>(
    'get_account',
    'GET',
    '/account',
    undefined,
    tenantOwnerId ? { tenantOwnerId } : undefined
  );
  if (!res.ok) return null;
  return {
    ...res.data,
    integration_mode: isRemoteGenyConfigured() ? 'remote' : 'sandbox',
  };
}

export async function fetchGenyEarningsLedger(
  limit = 50,
  tenantOwnerId?: number | null
): Promise<{
  balance: number;
  entries: GenyLedgerEntry[];
}> {
  const res = await callGenyApi<{ balance?: number; data?: GenyLedgerEntry[] }>(
    'get_ledger',
    'GET',
    `/ledger?account=earnings&limit=${limit}`,
    undefined,
    tenantOwnerId ? { tenantOwnerId } : undefined
  );
  if (!res.ok) return { balance: 0, entries: [] };
  return {
    balance: Number(res.data.balance || 0),
    entries: Array.isArray(res.data.data) ? res.data.data : [],
  };
}

export async function fetchGenyEvents(limit = 50): Promise<Array<Record<string, unknown>>> {
  const res = await callGenyApi<{ data?: Array<Record<string, unknown>> }>(
    'get_events',
    'GET',
    `/events?limit=${limit}`
  );
  if (!res.ok || !Array.isArray(res.data.data)) return [];
  return res.data.data;
}

export async function lookupCodeInGeny(
  code: string,
  tenantOwnerId?: number | null
): Promise<GenyCallResult<CodeLookupResult>> {
  return callGenyApi<CodeLookupResult>(
    'lookup_code',
    'POST',
    '/codes/lookup',
    { code },
    tenantOwnerId ? { tenantOwnerId } : undefined
  );
}

// Background polling fallback per Geny spec (5s during first 2 min, then 30s)
const lastPolledAt = new Map<string, number>();

export function startGenyPollingWorker(): void {
  setInterval(async () => {
    try {
      const nowMs = Date.now();
      const now = Math.floor(nowMs / 1000);
      const candidates = await db.all<{ order_ref: string; status: string; created_at: number }>(
        `SELECT order_ref, status, created_at FROM orders
         WHERE status = 'pending' OR (status IN ('failed', 'expired') AND updated_at >= ?)`,
        now - 7200
      );

      for (const row of candidates) {
        const elapsedMs = (now - Number(row.created_at)) * 1000;
        const interval = row.status === 'pending' ? getPollingIntervalMs(elapsedMs) : 30_000;
        const last = lastPolledAt.get(row.order_ref) || 0;
        if (nowMs - last >= interval) {
          lastPolledAt.set(row.order_ref, nowMs);
          await reconcileOrderFromGeny(row.order_ref);
        }
      }
    } catch {
      // Background worker keeps running silently
    }
  }, 3000);
}
