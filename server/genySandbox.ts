import crypto from 'node:crypto';
import { db, nowSec } from './db.ts';
import {
  DEFAULT_GENY_OPERATORS,
  isValidOrderRef,
  normalizeCameroonPhone,
  sanitizeCustomerRef,
  validateOperatorForPhone,
  validateWebhookUrl,
} from '../src/shared/genyRules.ts';
import { signGenyWebhookPayload } from './webhookCrypto.ts';

export interface SandboxPlan {
  id: string;
  name: string;
  quota_bytes: number | null;
  duration_value: number;
  duration_unit: 'hours' | 'days' | 'months';
  window: string | null;
  device_limit: number | null;
  public_price: number;
  wholesale_price: number;
  customer_price: {
    min: number;
    max: number;
    default: number;
  };
  modes: string[];
}

const SANDBOX_PLANS: SandboxPlan[] = [
  {
    id: 'plan_hebdo_3go',
    name: 'Hebdo 3 Go',
    quota_bytes: 3 * 1024 * 1024 * 1024,
    duration_value: 7,
    duration_unit: 'days',
    window: null,
    device_limit: 2,
    public_price: 700,
    wholesale_price: 500,
    customer_price: { min: 500, max: 1500, default: 700 },
    modes: ['direct', 'wallet'],
  },
  {
    id: '95016d46ba9e8f9424fee29f',
    name: 'Mensuel 10 Go',
    quota_bytes: 10 * 1024 * 1024 * 1024,
    duration_value: 30,
    duration_unit: 'days',
    window: null,
    device_limit: 2,
    public_price: 1500,
    wholesale_price: 1200,
    customer_price: { min: 1200, max: 3600, default: 1500 },
    modes: ['direct', 'wallet'],
  },
  {
    id: 'plan_mensuel_25go',
    name: 'Mensuel 25 Go',
    quota_bytes: 25 * 1024 * 1024 * 1024,
    duration_value: 30,
    duration_unit: 'days',
    window: null,
    device_limit: 3,
    public_price: 3000,
    wholesale_price: 2500,
    customer_price: { min: 2500, max: 7500, default: 3000 },
    modes: ['direct', 'wallet'],
  },
  {
    id: 'plan_mensuel_illimite',
    name: 'Mensuel Illimité',
    quota_bytes: null,
    duration_value: 30,
    duration_unit: 'days',
    window: null,
    device_limit: 5,
    public_price: 5500,
    wholesale_price: 4500,
    customer_price: { min: 4500, max: 13500, default: 5500 },
    modes: ['direct', 'wallet'],
  },
];

export interface SandboxWebhookDispatcher {
  (eventPayload: {
    headers: Record<string, string>;
    rawBody: string;
  }): Promise<number>;
}

let webhookDispatcher: SandboxWebhookDispatcher | null = null;

export function registerSandboxWebhookDispatcher(fn: SandboxWebhookDispatcher): void {
  webhookDispatcher = fn;
}

async function getSandboxSetting(key: string, fallback = ''): Promise<string> {
  const row = await db.get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', `sandbox_${key}`);
  return row ? row.value : fallback;
}

async function setSandboxSetting(key: string, value: string): Promise<void> {
  await db.run(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    `sandbox_${key}`,
    value
  );
}

export async function getSandboxWebhookSecret(): Promise<string> {
  let secret = await getSandboxSetting('webhook_secret');
  if (!secret) {
    secret = `whsec_test_${crypto.randomBytes(16).toString('hex')}`;
    await setSandboxSetting('webhook_secret', secret);
  }
  return secret;
}

function makeRequestId(): string {
  return `req_${crypto.randomBytes(8).toString('hex')}`;
}

function makeTestCode(): string {
  return `GENY-TEST-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
}

function makeTestReference(): string {
  return `TEST-${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
}

async function getEarningsBalance(): Promise<number> {
  const row = await db.get<{ balance_after: number }>(
    "SELECT balance_after FROM sandbox_ledger WHERE account = 'earnings' ORDER BY id DESC LIMIT 1"
  );
  return row ? Number(row.balance_after) : 0;
}

async function getWalletBalance(): Promise<number> {
  const row = await db.get<{ balance_after: number }>(
    "SELECT balance_after FROM sandbox_ledger WHERE account = 'wallet' ORDER BY id DESC LIMIT 1"
  );
  return row ? Number(row.balance_after) : 25000;
}

async function creditSandboxMarginIfNeeded(orderRow: Record<string, unknown>): Promise<void> {
  if (Number(orderRow.margin_credited) === 1) return;
  const margin = Number(orderRow.margin);
  const now = nowSec();
  const prevBalance = await getEarningsBalance();
  const nextBalance = prevBalance + margin;
  await db.run(
    "INSERT INTO sandbox_ledger (account, kind, amount, balance_after, ref, note, created_at, currency) VALUES ('earnings', 'margin', ?, ?, ?, ?, ?, 'XAF')",
    margin,
    nextBalance,
    String(orderRow.reference),
    `Marge (${String(orderRow.mode || 'direct')}) (${String(orderRow.order_ref)})`,
    now
  );
  await db.run('UPDATE sandbox_orders SET margin_credited = 1 WHERE order_ref = ?', String(orderRow.order_ref));
}

function formatSandboxOrder(row: Record<string, unknown>, includeCode: boolean): Record<string, unknown> {
  const failure = row.failure_json ? JSON.parse(String(row.failure_json)) : null;
  const codeBalance = row.code_balance_json ? JSON.parse(String(row.code_balance_json)) : null;
  return {
    object: 'order',
    order_ref: String(row.order_ref),
    reference: String(row.reference),
    livemode: false,
    mode: String(row.mode || 'direct'),
    status: String(row.status),
    final: Boolean(row.final),
    plan: {
      id: String(row.plan_id),
      name: String(row.plan_name),
    },
    currency: 'XAF',
    wholesale_price: Number(row.wholesale_price),
    customer_price: Number(row.customer_price),
    margin: Number(row.margin),
    customer: {
      phone: String(row.payer_phone),
      operator: String(row.operator),
    },
    customer_ref: String(row.customer_ref || ''),
    payment: {
      requires_otp: Boolean(row.requires_otp),
      otp_instruction: String(row.otp_instruction || ''),
    },
    code: includeCode && row.code ? String(row.code) : null,
    code_kind: row.code_kind ? String(row.code_kind) : null,
    code_balance: codeBalance,
    failure,
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

async function emitSandboxEvent(type: string, orderRef: string | null, dataObject: Record<string, unknown>): Promise<string> {
  const eventId = `evt_${crypto.randomBytes(10).toString('hex')}`;
  const createdAt = nowSec();
  const envelope = {
    id: eventId,
    object: 'event',
    type,
    livemode: false,
    created_at: createdAt,
    api_version: '2026-11-13',
    data: {
      object: dataObject,
    },
  };
  const rawBody = JSON.stringify(envelope);

  const webhookUrl = await getSandboxSetting('webhook_url');
  const webhookEnabled = (await getSandboxSetting('webhook_enabled', 'true')) !== 'false';
  let deliveryStatus = 'skipped';
  let lastStatus: number | null = null;

  if (webhookUrl && webhookEnabled && webhookDispatcher) {
    const secret = await getSandboxWebhookSecret();
    const signature = signGenyWebhookPayload(secret, createdAt, rawBody);
    try {
      lastStatus = await webhookDispatcher({
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Geny-Webhooks/1',
          'geny-event-id': eventId,
          'geny-event-type': type,
          'geny-signature': signature,
        },
        rawBody,
      });
      deliveryStatus = lastStatus >= 200 && lastStatus < 300 ? 'delivered' : 'failed';
    } catch {
      deliveryStatus = 'failed';
    }
  }

  await db.run(
    'INSERT INTO sandbox_events (id, type, order_ref, created_at, delivery_status, attempts, last_status, data_json) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
    eventId,
    type,
    orderRef,
    createdAt,
    deliveryStatus,
    lastStatus,
    rawBody
  );

  return eventId;
}

async function ensureCodeInSandbox(
  code: string,
  planName: string,
  quotaBytes: number | null,
  durationDays: number
): Promise<Record<string, unknown>> {
  const now = nowSec();
  const expiresAt = now + durationDays * 86400;
  await db.run(
    'INSERT INTO sandbox_codes (code, plan_name, status, quota_bytes, remaining_bytes, expires_at, trial) VALUES (?, ?, ?, ?, ?, ?, 0) ON CONFLICT(code) DO UPDATE SET plan_name = excluded.plan_name, status = excluded.status, quota_bytes = excluded.quota_bytes, remaining_bytes = excluded.remaining_bytes, expires_at = excluded.expires_at',
    code,
    planName,
    'active',
    quotaBytes,
    quotaBytes,
    expiresAt
  );

  return {
    plan_name: planName,
    status: 'active',
    quota_bytes: quotaBytes,
    remaining_bytes: quotaBytes,
    expires_at: expiresAt,
    trial: false,
  };
}

async function advanceSandboxOrderIfNeeded(orderRef: string): Promise<Record<string, unknown> | undefined> {
  const row = await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef);
  if (!row) return undefined;

  const now = nowSec();
  const createdAt = Number(row.created_at);
  const local9 = String(row.payer_phone).replace(/^237/, '');

  if (String(row.status) === 'pending' && /^6\d000000\d$/.test(local9)) {
    const suffix = local9.slice(-1);
    if (suffix === '1' && now - createdAt >= 5) {
      return await transitionSandboxOrder(orderRef, 'succeeded');
    }
    if (suffix === '2' && now - createdAt >= 5) {
      return await transitionSandboxOrder(orderRef, 'failed');
    }
    if (suffix === '4' && now - createdAt >= 1800) {
      return await transitionSandboxOrder(orderRef, 'expired');
    }
  }
  return row;
}

export async function transitionSandboxOrder(
  orderRef: string,
  outcome: 'succeeded' | 'failed' | 'expired'
): Promise<Record<string, unknown> | undefined> {
  const row = await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef);
  if (!row) return undefined;

  const now = nowSec();
  const plan = SANDBOX_PLANS.find((p) => p.id === String(row.plan_id));
  const durationDays = plan ? (plan.duration_unit === 'days' ? plan.duration_value : 30) : 30;

  if (outcome === 'succeeded') {
    const isTopup = Boolean(row.topup_code);
    const code = isTopup ? String(row.topup_code) : String(row.code || makeTestCode());
    const codeKind = isTopup ? 'topup' : 'new';
    const codeBalance = await ensureCodeInSandbox(
      code,
      String(row.plan_name),
      plan ? plan.quota_bytes : null,
      durationDays
    );

    await db.run(
      'UPDATE sandbox_orders SET status = ?, final = 1, requires_otp = 0, code = ?, code_kind = ?, code_balance_json = ?, failure_json = NULL, updated_at = ? WHERE order_ref = ?',
      'succeeded',
      code,
      codeKind,
      JSON.stringify(codeBalance),
      now,
      orderRef
    );

    const updated = (await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef))!;
    await creditSandboxMarginIfNeeded(updated);
    await emitSandboxEvent('order.succeeded', orderRef, formatSandboxOrder(updated, false));
    return updated;
  }

  const failure =
    outcome === 'failed'
      ? { code: 'payment_failed', message: 'Paiement Mobile Money refusé ou annulé par le client.' }
      : { code: 'payment_expired', message: 'La demande de paiement n’a pas été validée dans les 30 minutes.' };

  await db.run(
    'UPDATE sandbox_orders SET status = ?, final = 0, requires_otp = 0, failure_json = ?, updated_at = ? WHERE order_ref = ?',
    outcome,
    JSON.stringify(failure),
    now,
    orderRef
  );

  const updated = (await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef))!;
  await emitSandboxEvent(`order.${outcome}`, orderRef, formatSandboxOrder(updated, false));
  return updated;
}

export interface SandboxHttpResult {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export async function handleSandboxRequest(
  method: string,
  path: string,
  body?: Record<string, unknown>
): Promise<SandboxHttpResult> {
  const requestId = makeRequestId();
  const baseHeaders: Record<string, string> = { 'x-request-id': requestId };
  const cleanPath = path.split('?')[0];
  const queryStr = path.includes('?') ? path.split('?')[1] : '';
  const query = new URLSearchParams(queryStr);

  if (method === 'GET' && cleanPath === '/account') {
    const webhookUrl = await getSandboxSetting('webhook_url');
    const webhookEnabled = (await getSandboxSetting('webhook_enabled', 'true')) !== 'false';
    const todayStart = Math.floor(Date.now() / 86400000) * 86400;
    const openedRow = await db.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM sandbox_orders WHERE created_at >= ?',
      todayStart
    );
    const openedToday = Number(openedRow?.cnt || 0);
    const [walletBal, earningsBal] = await Promise.all([getWalletBalance(), getEarningsBalance()]);

    return {
      status: 200,
      headers: baseHeaders,
      body: {
        object: 'account',
        id: 'pt_klyo_sandbox_01',
        name: 'KLYO Partner Sandbox',
        livemode: false,
        modes: { direct: true, wallet: true },
        balances: {
          wallet: walletBal,
          earnings: earningsBal,
          currency: 'XAF',
        },
        limits: {
          wallet_daily_cap: 500000,
          wallet_spent_today: 0,
          direct_daily_cap: 1000,
          direct_opened_today: openedToday,
        },
        webhook: webhookUrl
          ? {
              url: webhookUrl,
              enabled: webhookEnabled,
              disabled_by_admin: false,
            }
          : null,
        code_days: 30,
      },
    };
  }

  if (method === 'GET' && cleanPath === '/plans') {
    return {
      status: 200,
      headers: baseHeaders,
      body: {
        object: 'list',
        data: SANDBOX_PLANS,
        operators: DEFAULT_GENY_OPERATORS,
      },
    };
  }

  if (method === 'POST' && cleanPath === '/orders') {
    const payload = body || {};
    const mode = String(payload.mode || 'direct');
    if (mode !== 'direct' && mode !== 'wallet') {
      return {
        status: 403,
        headers: baseHeaders,
        body: {
          error: 'Mode de commande invalide (direct ou wallet attendu).',
          code: 'mode_not_enabled',
          request_id: requestId,
        },
      };
    }

    const orderRef = String(payload.order_ref || '');
    if (!isValidOrderRef(orderRef)) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: 'Format order_ref invalide.',
          code: 'invalid_request',
          param: 'order_ref',
          request_id: requestId,
        },
      };
    }

    const customer = (payload.customer || {}) as Record<string, unknown>;
    const phoneNorm = normalizeCameroonPhone(String(customer.phone ?? ''));
    if (!phoneNorm.valid) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: phoneNorm.error || 'Numéro invalide.',
          code: 'invalid_phone',
          param: 'customer.phone',
          request_id: requestId,
        },
      };
    }

    const operator = String(customer.operator || '');
    const opCheck = validateOperatorForPhone(phoneNorm.local9, operator);
    if (!opCheck.valid) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: opCheck.error || 'Opérateur invalide.',
          code: 'invalid_operator',
          param: 'customer.operator',
          request_id: requestId,
        },
      };
    }

    const planId = String(payload.plan_id || '');
    const plan = SANDBOX_PLANS.find((p) => p.id === planId);
    if (!plan) {
      return {
        status: 404,
        headers: baseHeaders,
        body: {
          error: 'Forfait introuvable dans le catalogue Geny.',
          code: 'plan_not_found',
          param: 'plan_id',
          request_id: requestId,
        },
      };
    }

    const customerPrice =
      payload.customer_price !== undefined && payload.customer_price !== null
        ? Number(payload.customer_price)
        : plan.customer_price.default;

    if (!Number.isInteger(customerPrice) || customerPrice < plan.customer_price.min || customerPrice > plan.customer_price.max) {
      return {
        status: 422,
        headers: baseHeaders,
        body: {
          error: `Le prix client doit être compris entre ${plan.customer_price.min} et ${plan.customer_price.max} FCFA.`,
          code: 'price_out_of_range',
          min: plan.customer_price.min,
          max: plan.customer_price.max,
          param: 'customer_price',
          request_id: requestId,
        },
      };
    }

    const topupCode = payload.topup_code ? String(payload.topup_code).trim() : null;
    if (topupCode) {
      const existingCode = await db.get('SELECT * FROM sandbox_codes WHERE code = ?', topupCode);
      if (!existingCode) {
        return {
          status: 422,
          headers: baseHeaders,
          body: {
            error: 'Code de test introuvable ou non rechargeable.',
            code: 'topup_refused',
            param: 'topup_code',
            request_id: requestId,
          },
        };
      }
    }

    const canonicalInput = JSON.stringify({
      mode,
      order_ref: orderRef,
      plan_id: planId,
      phone: phoneNorm.e164,
      operator,
      name: String(customer.name || ''),
      customer_price: customerPrice,
      topup_code: topupCode,
      customer_ref: sanitizeCustomerRef(String(payload.customer_ref || '')),
    });
    const reqHash = crypto.createHash('sha256').update(canonicalInput).digest('hex');

    const existing = await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef);
    if (existing) {
      if (String(existing.request_hash) !== reqHash) {
        return {
          status: 409,
          headers: baseHeaders,
          body: {
            error: 'Conflit d’idempotence : cet order_ref a déjà été utilisé avec des paramètres différents.',
            code: 'idempotency_conflict',
            param: 'order_ref',
            request_id: requestId,
          },
        };
      }
      return {
        status: 200,
        headers: { ...baseHeaders, 'idempotent-replayed': 'true' },
        body: formatSandboxOrder(existing, false),
      };
    }

    const now = nowSec();
    const reference = makeTestReference();
    const margin = customerPrice - plan.wholesale_price;

    if (mode === 'wallet') {
      const walletBal = await getWalletBalance();
      if (walletBal < plan.wholesale_price) {
        return {
          status: 402,
          headers: baseHeaders,
          body: {
            error: 'Solde Wallet insuffisant pour ce forfait.',
            code: 'insufficient_wallet_balance',
            request_id: requestId,
          },
        };
      }
      await db.run(
        "INSERT INTO sandbox_ledger (account, kind, amount, balance_after, ref, note, created_at, currency) VALUES ('wallet', 'debit', ?, ?, ?, ?, ?, 'XAF')",
        -plan.wholesale_price,
        walletBal - plan.wholesale_price,
        reference,
        `Achat mode wallet (${orderRef})`,
        now
      );
      const isTopup = Boolean(topupCode);
      const code = isTopup ? String(topupCode) : makeTestCode();
      const codeKind = isTopup ? 'topup' : 'new';
      const durationDays = plan.duration_unit === 'days' ? plan.duration_value : 30;
      const codeBalance = await ensureCodeInSandbox(code, plan.name, plan.quota_bytes, durationDays);

      await db.run(
        `INSERT INTO sandbox_orders (
          order_ref, reference, plan_id, plan_name, mode, payer_phone, operator, payer_name,
          customer_ref, topup_code, wholesale_price, customer_price, margin, status, final,
          requires_otp, otp_instruction, code, code_kind, code_balance_json, failure_json, request_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'wallet', ?, ?, ?, ?, ?, ?, ?, ?, 'succeeded', 1, 0, '', ?, ?, ?, NULL, ?, ?, ?)`,
        orderRef,
        reference,
        plan.id,
        plan.name,
        phoneNorm.e164,
        operator,
        String(customer.name || '').slice(0, 80),
        sanitizeCustomerRef(String(payload.customer_ref || '')),
        topupCode,
        plan.wholesale_price,
        customerPrice,
        margin,
        code,
        codeKind,
        JSON.stringify(codeBalance),
        reqHash,
        now,
        now
      );
      const created = (await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef))!;
      await emitSandboxEvent('order.succeeded', orderRef, formatSandboxOrder(created, false));
      return {
        status: 201,
        headers: baseHeaders,
        body: formatSandboxOrder(created, true),
      };
    }

    const suffix = /^6\d000000\d$/.test(phoneNorm.local9) ? phoneNorm.local9.slice(-1) : '';
    const isImmediateRefusal = suffix === '9';
    const requiresOtp = suffix === '3';

    const status = isImmediateRefusal ? 'failed' : 'pending';
    const failureObj = isImmediateRefusal
      ? { code: 'payment_refused', message: 'Demande refusée immédiatement par l’opérateur (simulation 6X0000009).' }
      : null;

    await db.run(
      `INSERT INTO sandbox_orders (
        order_ref, reference, plan_id, plan_name, mode, payer_phone, operator, payer_name,
        customer_ref, topup_code, wholesale_price, customer_price, margin, status, final,
        requires_otp, otp_instruction, code_kind, failure_json, request_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'direct', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      orderRef,
      reference,
      plan.id,
      plan.name,
      phoneNorm.e164,
      operator,
      String(customer.name || '').slice(0, 80),
      sanitizeCustomerRef(String(payload.customer_ref || '')),
      topupCode,
      plan.wholesale_price,
      customerPrice,
      margin,
      status,
      requiresOtp ? 1 : 0,
      requiresOtp ? 'Saisissez le code de confirmation reçu par SMS (en test : 123456).' : '',
      topupCode ? 'topup' : null,
      failureObj ? JSON.stringify(failureObj) : null,
      reqHash,
      now,
      now
    );

    const created = (await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef))!;
    const formatted = formatSandboxOrder(created, false);

    if (isImmediateRefusal) {
      await emitSandboxEvent('order.failed', orderRef, formatted);
      return {
        status: 402,
        headers: baseHeaders,
        body: {
          error: 'Paiement refusé par l’opérateur Mobile Money.',
          code: 'payment_refused',
          order: formatted,
          request_id: requestId,
        },
      };
    }

    return {
      status: 201,
      headers: baseHeaders,
      body: formatted,
    };
  }

  if (method === 'GET' && cleanPath.startsWith('/orders/') && !cleanPath.endsWith('/otp')) {
    const orderRef = decodeURIComponent(cleanPath.slice('/orders/'.length));
    const updated = await advanceSandboxOrderIfNeeded(orderRef);
    if (!updated) {
      return {
        status: 404,
        headers: baseHeaders,
        body: { error: 'Commande introuvable.', code: 'order_not_found', request_id: requestId },
      };
    }
    return {
      status: 200,
      headers: baseHeaders,
      body: formatSandboxOrder(updated, true),
    };
  }

  if (method === 'POST' && cleanPath.startsWith('/orders/') && cleanPath.endsWith('/otp')) {
    const orderRef = decodeURIComponent(cleanPath.slice('/orders/'.length, -'/otp'.length));
    const row = await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef);
    if (!row) {
      return {
        status: 404,
        headers: baseHeaders,
        body: { error: 'Commande introuvable.', code: 'order_not_found', request_id: requestId },
      };
    }
    if (String(row.status) !== 'pending' || Number(row.requires_otp) !== 1) {
      return {
        status: 409,
        headers: baseHeaders,
        body: {
          error: 'Cette commande n’attend pas de code de confirmation OTP.',
          code: 'order_not_awaiting_otp',
          request_id: requestId,
        },
      };
    }

    const now = nowSec();
    let attempts = Number(row.otp_attempts || 0);
    let windowStart = Number(row.otp_window_start || 0);
    if (now - windowStart > 300) {
      attempts = 0;
      windowStart = now;
    }
    if (attempts >= 8) {
      return {
        status: 429,
        headers: { ...baseHeaders, 'retry-after': String(300 - (now - windowStart)) },
        body: {
          error: 'Trop de tentatives OTP pour cette commande. Patientez 5 minutes.',
          code: 'rate_limited',
          request_id: requestId,
        },
      };
    }

    const otp = String(body?.otp || '').trim();
    if (otp !== '123456') {
      await db.run(
        'UPDATE sandbox_orders SET otp_attempts = ?, otp_window_start = ? WHERE order_ref = ?',
        attempts + 1,
        windowStart,
        orderRef
      );
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: 'Code OTP refusé (en mode test, saisissez 123456).',
          code: 'invalid_otp',
          param: 'otp',
          request_id: requestId,
        },
      };
    }

    const succeeded = await transitionSandboxOrder(orderRef, 'succeeded');
    return {
      status: 200,
      headers: baseHeaders,
      body: formatSandboxOrder(succeeded!, true),
    };
  }

  if (method === 'POST' && cleanPath.startsWith('/test/orders/') && cleanPath.endsWith('/simulate')) {
    const orderRef = decodeURIComponent(cleanPath.slice('/test/orders/'.length, -'/simulate'.length));
    const row = await db.get<Record<string, unknown>>('SELECT * FROM sandbox_orders WHERE order_ref = ?', orderRef);
    if (!row) {
      return {
        status: 404,
        headers: baseHeaders,
        body: { error: 'Commande introuvable.', code: 'order_not_found', request_id: requestId },
      };
    }
    if (String(row.status) === 'succeeded') {
      return {
        status: 409,
        headers: baseHeaders,
        body: {
          error: 'Cette commande de test est déjà réussie.',
          code: 'order_not_simulable',
          request_id: requestId,
        },
      };
    }
    const outcome = String(body?.outcome || '') as 'succeeded' | 'failed' | 'expired';
    if (!['succeeded', 'failed', 'expired'].includes(outcome)) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: 'Outcome invalide (succeeded, failed ou expired attendu).',
          code: 'invalid_request',
          param: 'outcome',
          request_id: requestId,
        },
      };
    }
    const transitioned = await transitionSandboxOrder(orderRef, outcome);
    return {
      status: 200,
      headers: baseHeaders,
      body: formatSandboxOrder(transitioned!, outcome === 'succeeded'),
    };
  }

  if (method === 'POST' && cleanPath === '/payouts') {
    const amount = Number(body?.amount || 0);
    const phone = String(body?.phone || '');
    const operator = String(body?.operator || 'mtn');
    const bal = await getEarningsBalance();
    if (!Number.isInteger(amount) || amount < 500) {
      return {
        status: 400,
        headers: baseHeaders,
        body: { error: 'Montant minimum 500 FCFA.', code: 'invalid_request', request_id: requestId },
      };
    }
    if (amount > bal) {
      return {
        status: 402,
        headers: baseHeaders,
        body: { error: 'Solde earnings insuffisant.', code: 'insufficient_balance', request_id: requestId },
      };
    }
    const payoutRef = `PAY-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    await db.run(
      "INSERT INTO sandbox_ledger (account, kind, amount, balance_after, ref, note, created_at, currency) VALUES ('earnings', 'payout', ?, ?, ?, ?, ?, 'XAF')",
      -amount,
      bal - amount,
      payoutRef,
      `Retrait ${operator.toUpperCase()} vers ${phone}`,
      nowSec()
    );
    return {
      status: 201,
      headers: baseHeaders,
      body: {
        object: 'payout',
        id: payoutRef,
        reference: payoutRef,
        amount,
        phone,
        operator,
        status: 'succeeded',
        currency: 'XAF',
      },
    };
  }

  if (method === 'POST' && cleanPath === '/codes/lookup') {
    const code = String(body?.code || '').trim();
    const row = await db.get<Record<string, unknown>>('SELECT * FROM sandbox_codes WHERE code = ?', code);
    if (!row) {
      return {
        status: 422,
        headers: baseHeaders,
        body: {
          error: 'Code inconnu ou non rechargeable dans cet environnement de test.',
          code: 'topup_refused',
          request_id: requestId,
        },
      };
    }
    return {
      status: 200,
      headers: baseHeaders,
      body: {
        object: 'code',
        rechargeable: true,
        balance: {
          plan_name: String(row.plan_name),
          status: String(row.status),
          quota_bytes: row.quota_bytes !== null ? Number(row.quota_bytes) : null,
          remaining_bytes: row.remaining_bytes !== null ? Number(row.remaining_bytes) : null,
          expires_at: row.expires_at !== null ? Number(row.expires_at) : null,
          trial: Boolean(row.trial),
        },
        plans: SANDBOX_PLANS.map((p) => ({
          id: p.id,
          wholesale_price: p.wholesale_price,
          customer_price: p.customer_price,
          effect: p.name === String(row.plan_name) ? 'stack' : 'replace',
          remaining_bytes: p.quota_bytes,
          expires_at: nowSec() + (p.duration_unit === 'days' ? p.duration_value : 30) * 86400,
        })),
      },
    };
  }

  if (method === 'GET' && cleanPath === '/ledger') {
    const account = query.get('account') || 'wallet';
    const limit = Math.min(100, Math.max(1, Number(query.get('limit') || 50)));
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM sandbox_ledger WHERE account = ? ORDER BY id DESC LIMIT ?',
      account,
      limit
    );
    const balance = account === 'earnings' ? await getEarningsBalance() : await getWalletBalance();

    return {
      status: 200,
      headers: baseHeaders,
      body: {
        object: 'list',
        balance,
        has_more: false,
        data: rows.map((r) => ({
          id: Number(r.id),
          account: String(r.account),
          kind: String(r.kind),
          amount: Number(r.amount),
          balance_after: Number(r.balance_after),
          ref: String(r.ref),
          note: String(r.note),
          created_at: Number(r.created_at),
          currency: String(r.currency),
        })),
      },
    };
  }

  if (method === 'GET' && cleanPath === '/events') {
    const limit = Math.min(100, Math.max(1, Number(query.get('limit') || 50)));
    const rows = await db.all<Record<string, unknown>>(
      'SELECT * FROM sandbox_events ORDER BY created_at DESC LIMIT ?',
      limit
    );
    return {
      status: 200,
      headers: baseHeaders,
      body: {
        object: 'list',
        has_more: false,
        data: rows.map((r) => ({
          id: String(r.id),
          type: String(r.type),
          created_at: Number(r.created_at),
          delivery: {
            status: String(r.delivery_status),
            attempts: Number(r.attempts),
            last_status: r.last_status !== null ? Number(r.last_status) : null,
            next_attempt: null,
          },
          data: JSON.parse(String(r.data_json)).data,
        })),
      },
    };
  }

  if (method === 'PUT' && cleanPath === '/webhook') {
    const url = body?.url !== undefined ? String(body.url) : await getSandboxSetting('webhook_url');
    if (body?.url !== undefined) {
      const check = validateWebhookUrl(url);
      if (!check.valid) {
        return {
          status: 400,
          headers: baseHeaders,
          body: { error: check.error, code: 'invalid_request', param: 'url', request_id: requestId },
        };
      }
      await setSandboxSetting('webhook_url', url);
    }
    if (body?.enabled !== undefined) {
      await setSandboxSetting('webhook_enabled', Boolean(body.enabled) ? 'true' : 'false');
    }
    let secret: string | undefined;
    if (!(await getSandboxSetting('webhook_secret')) || body?.rotate_secret === true) {
      secret = `whsec_test_${crypto.randomBytes(16).toString('hex')}`;
      await setSandboxSetting('webhook_secret', secret);
    }
    return {
      status: 200,
      headers: baseHeaders,
      body: {
        url: await getSandboxSetting('webhook_url'),
        enabled: (await getSandboxSetting('webhook_enabled', 'true')) !== 'false',
        disabled_by_admin: false,
        ...(secret ? { secret } : {}),
      },
    };
  }

  if (method === 'POST' && cleanPath === '/webhook/test') {
    const url = await getSandboxSetting('webhook_url');
    const enabled = (await getSandboxSetting('webhook_enabled', 'true')) !== 'false';
    if (!url) {
      return {
        status: 409,
        headers: baseHeaders,
        body: {
          error: 'Aucune URL webhook configurée.',
          code: 'webhook_not_configured',
          request_id: requestId,
        },
      };
    }
    if (!enabled) {
      return {
        status: 409,
        headers: baseHeaders,
        body: {
          error: 'Le webhook est désactivé.',
          code: 'webhook_disabled',
          request_id: requestId,
        },
      };
    }
    const eventId = await emitSandboxEvent('ping', null, {
      object: 'ping',
      account: 'pt_klyo_sandbox_01',
      created_at: nowSec(),
    });
    return {
      status: 202,
      headers: baseHeaders,
      body: { event_id: eventId },
    };
  }

  return {
    status: 404,
    headers: baseHeaders,
    body: { error: 'Route Geny introuvable.', code: 'not_found', request_id: requestId },
  };
}
