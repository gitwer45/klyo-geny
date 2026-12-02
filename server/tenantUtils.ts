import { db, nowSec } from './db.ts';
import { decryptToken } from './security.ts';
import { signGenyWebhookPayload } from './webhookCrypto.ts';
import { validateWebhookUrl } from '../src/shared/genyRules.ts';
import type { AppDownloadsConfig, KlyoOrder, UserAccount } from '../src/shared/types.ts';

export interface ResellerTenantContext {
  tenantOwnerId: number | null;
  tenantBrandName: string;
  tenantMarkupXaf: number;
  tenantAllowWallet: boolean;
}

export async function resolveResellerTenantContext(user: UserAccount): Promise<ResellerTenantContext> {
  const parentId = user.parent_user_id || user.reseller_profile?.created_by || null;
  if (!parentId) {
    return {
      tenantOwnerId: null,
      tenantBrandName: 'KLYO',
      tenantMarkupXaf: 0,
      tenantAllowWallet: false,
    };
  }

  const tc = await db.get<Record<string, unknown>>(
    'SELECT * FROM tenant_configs WHERE user_id = ?',
    parentId
  );
  if (!tc) {
    return {
      tenantOwnerId: null,
      tenantBrandName: 'KLYO',
      tenantMarkupXaf: 0,
      tenantAllowWallet: false,
    };
  }

  return {
    tenantOwnerId: Number(tc.user_id),
    tenantBrandName: String(tc.brand_name || 'KLYO'),
    tenantMarkupXaf: Math.max(0, Number(tc.markup_xaf || 0)),
    tenantAllowWallet: Boolean(tc.allow_wallet),
  };
}

export function mapOrderRow(
  row: Record<string, unknown>,
  hasToken: boolean,
  retrievedAt: number | null,
  shownAt: number | null
): KlyoOrder {
  return {
    id: Number(row.id),
    order_ref: String(row.order_ref),
    geny_reference: row.geny_reference ? String(row.geny_reference) : null,
    reseller_id: Number(row.reseller_id),
    tenant_owner_id: row.tenant_owner_id ? Number(row.tenant_owner_id) : null,
    reseller_name: row.reseller_name ? String(row.reseller_name) : undefined,
    reseller_code: row.reseller_code ? String(row.reseller_code) : undefined,
    geny_plan_id: String(row.geny_plan_id),
    plan_name: String(row.plan_name),
    mode: String(row.mode || 'direct') === 'wallet' ? 'wallet' : 'direct',
    payer_phone: String(row.payer_phone),
    operator: row.operator as 'mtn' | 'orange',
    payer_name: String(row.payer_name || ''),
    customer_ref: String(row.customer_ref || ''),
    topup_code: row.topup_code ? String(row.topup_code) : null,
    wholesale_price: Number(row.wholesale_price),
    customer_price_sent_to_geny: Number(row.customer_price_sent_to_geny),
    reseller_declared_sale_price:
      row.reseller_declared_sale_price !== null && row.reseller_declared_sale_price !== undefined
        ? Number(row.reseller_declared_sale_price)
        : null,
    geny_margin: Number(row.geny_margin),
    tenant_margin: Number(row.tenant_margin || 0),
    failover_used: Boolean(row.failover_used),
    currency: 'XAF',
    status: row.status as KlyoOrder['status'],
    final: Boolean(row.final),
    requires_otp: Boolean(row.requires_otp),
    otp_instruction: String(row.otp_instruction || ''),
    code_kind: row.code_kind ? (String(row.code_kind) as 'new' | 'topup') : null,
    code_balance: row.code_balance_json ? JSON.parse(String(row.code_balance_json)) : null,
    has_token: hasToken,
    token_retrieved_at: retrievedAt,
    token_shown_at: shownAt,
    failure_code: row.failure_code ? String(row.failure_code) : null,
    failure_message: row.failure_message ? String(row.failure_message) : null,
    request_id: row.request_id ? String(row.request_id) : null,
    livemode: Boolean(row.livemode),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
    succeeded_at: row.succeeded_at ? Number(row.succeeded_at) : null,
  };
}

export async function getAppDownloadsConfig(): Promise<AppDownloadsConfig> {
  const row = await db.get<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    'app_downloads_config'
  );
  const base: AppDownloadsConfig = {
    android_apk_url: 'https://geny.pagnol.xyz/api/v1/app/android.apk',
    android_apk_version: 'v1.3.8',
    windows_exe_url: 'https://geny.pagnol.xyz/api/v1/app/windows.exe',
    windows_exe_version: 'v1.3.8',
    guide_pdf_url: 'https://geny.pagnol.xyz/api/v1/guide.pdf',
    support_whatsapp: '',
    support_note: 'Installez l’application adaptée à votre appareil puis saisissez votre code d’accès VPN.',
    updated_at: 0,
  };
  if (!row) return base;
  try {
    return { ...base, ...(JSON.parse(row.value) as Partial<AppDownloadsConfig>) };
  } catch {
    return base;
  }
}

export async function saveAppDownloadsConfig(cfg: AppDownloadsConfig): Promise<AppDownloadsConfig> {
  const updated: AppDownloadsConfig = {
    ...cfg,
    updated_at: nowSec(),
  };
  await db.run(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'app_downloads_config',
    JSON.stringify(updated)
  );
  return updated;
}

export async function getDistributorBalanceXaf(ownerUserId: number): Promise<number> {
  const earnedRow = await db.get<{ total: number }>(
    `SELECT COALESCE(SUM(tenant_margin), 0) as total
     FROM orders
     WHERE tenant_owner_id = ? AND status = 'succeeded'`,
    ownerUserId
  );
  const withdrawnRow = await db.get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_xaf), 0) as total
     FROM payouts
     WHERE owner_user_id = ? AND source_scope = 'distributor_balance' AND status != 'failed'`,
    ownerUserId
  );
  const earned = Number(earnedRow?.total || 0);
  const withdrawn = Number(withdrawnRow?.total || 0);
  return Math.max(0, earned - withdrawn);
}

export async function dispatchPartnerWebhooks(
  ownerUserId: number,
  eventType: string,
  dataObject: Record<string, unknown>
): Promise<void> {
  const keys = await db.all<Record<string, unknown>>(
    'SELECT * FROM partner_api_keys WHERE owner_user_id = ? AND active = 1 AND webhook_enabled = 1 AND webhook_url != ?',
    ownerUserId,
    ''
  );
  if (keys.length === 0) return;

  const ts = nowSec();
  const eventId = `kevt_${ts}_${Math.random().toString(36).slice(2, 10)}`;
  const body = JSON.stringify({
    id: eventId,
    object: 'event',
    type: eventType,
    created_at: ts,
    data: { object: dataObject },
  });

  for (const key of keys) {
    const url = String(key.webhook_url || '').trim();
    const check = validateWebhookUrl(url);
    if (!check.valid) continue;
    const secret = key.webhook_secret_enc ? decryptToken(String(key.webhook_secret_enc)) : null;
    const sig = secret ? signGenyWebhookPayload(secret, ts, body) : '';
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8000);
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Klyo-Event-Id': eventId,
        'Klyo-Event-Type': eventType,
        ...(sig ? { 'Klyo-Signature': sig } : {}),
      },
      body,
      signal: controller.signal,
    })
      .catch(() => undefined)
      .finally(() => clearTimeout(t));
  }
}
