export type UserRole = 'super_admin' | 'admin' | 'partner_admin' | 'distributor' | 'reseller';
export type AccountStatus = 'active' | 'suspended';

export interface AdminPermissions {
  manage_resellers: boolean;
  view_orders: boolean;
  handle_incidents: boolean;
  view_reports: boolean;
  manage_catalog: boolean;
}

export type ResellerPricingMode = 'geny_default' | 'fixed_markup' | 'custom_within_bounds';

export interface ResellerPricingPolicy {
  mode: ResellerPricingMode;
  markup_xaf: number;
  allow_custom_price: boolean;
  allow_clients_module: boolean;
  allow_wallet?: boolean;
  locked_payment_phone?: string;
}

export interface TenantConfigSummary {
  user_id: number;
  tenant_type: 'partner_admin' | 'distributor';
  parent_user_id: number | null;
  brand_name: string;
  markup_xaf: number;
  allow_wallet: boolean;
  force_primary_api: boolean;
  failover_active: boolean;
  failover_reason: string | null;
  last_api_check_at: number | null;
  last_api_status: number | null;
  has_external_api_key: boolean;
  external_api_key_prefix: string | null;
  external_base_url: string | null;
  has_external_payout_key: boolean;
  has_external_webhook_secret: boolean;
  payouts_enabled: boolean;
  payout_daily_cap_xaf: number;
  payout_per_phone_cap_xaf: number;
  payout_cooldown_sec: number;
  payout_min_xaf: number;
  bot_pricing_markup_xaf: number;
}

export interface UserAccount {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: AccountStatus;
  parent_user_id: number | null;
  permissions: AdminPermissions;
  must_change_password?: boolean;
  reseller_profile?: {
    reseller_code: string;
    tier: string;
    pricing_policy: ResellerPricingPolicy;
    wallet_balance_xaf: number;
    status: AccountStatus;
    created_by: number | null;
  } | null;
  tenant_config?: TenantConfigSummary | null;
  created_at: number;
  updated_at: number;
}

export type GenyOperatorId = 'mtn' | 'orange';

export interface GenyOperatorInfo {
  id: GenyOperatorId;
  name: string;
  short: string;
  prefixes: string[];
}

export interface PlanCustomerPriceRange {
  min: number;
  max: number;
  default: number;
}

export interface KlyoPlan {
  geny_plan_id: string;
  name: string;
  quota_bytes: number | null;
  duration_value: number;
  duration_unit: 'hours' | 'days' | 'months';
  window: string | null;
  device_limit: number | null;
  public_price: number;
  wholesale_price: number;
  customer_price_min: number;
  customer_price_max: number;
  customer_price_default: number;
  klyo_recommended_price: number | null;
  available_modes: string[];
  operators: GenyOperatorInfo[];
  synced_at: number;
  active: boolean;
}

export type OrderStatus = 'pending' | 'succeeded' | 'failed' | 'expired' | 'refunded';
export type PaymentMode = 'direct' | 'wallet';

export interface KlyoOrder {
  id: number;
  order_ref: string;
  geny_reference: string | null;
  reseller_id: number;
  tenant_owner_id: number | null;
  reseller_name?: string;
  reseller_code?: string;
  geny_plan_id: string;
  plan_name: string;
  mode: PaymentMode;
  payer_phone: string;
  operator: GenyOperatorId;
  payer_name: string;
  customer_ref: string;
  topup_code: string | null;
  wholesale_price: number;
  customer_price_sent_to_geny: number;
  reseller_declared_sale_price: number | null;
  geny_margin: number;
  tenant_margin: number;
  failover_used: boolean;
  currency: 'XAF';
  status: OrderStatus;
  final: boolean;
  requires_otp: boolean;
  otp_instruction: string;
  code_kind: 'new' | 'topup' | null;
  code_balance: Record<string, unknown> | null;
  has_token: boolean;
  token_retrieved_at: number | null;
  token_shown_at: number | null;
  failure_code: string | null;
  failure_message: string | null;
  request_id: string | null;
  livemode: boolean;
  created_at: number;
  updated_at: number;
  succeeded_at: number | null;
}

export interface DecryptedTokenRecord {
  order_ref: string;
  geny_reference: string | null;
  plan_name: string;
  code: string;
  code_kind: 'new' | 'topup';
  payer_phone: string;
  operator: GenyOperatorId;
  customer_price_sent_to_geny: number;
  wholesale_price: number;
  reseller_declared_sale_price: number | null;
  retrieved_at: number;
  shown_at: number | null;
  succeeded_at: number | null;
  livemode: boolean;
}

export interface ResellerCustomer {
  id: number;
  reseller_id: number;
  full_name: string;
  phone: string;
  notes: string;
  created_at: number;
  updated_at: number;
}

export interface GenyAccountSummary {
  object: 'account';
  id: string;
  name: string;
  livemode: boolean;
  integration_mode: 'sandbox' | 'remote';
  modes: {
    direct: boolean;
    wallet: boolean;
  };
  balances: {
    wallet: number;
    earnings: number;
    currency: 'XAF';
  };
  limits: {
    wallet_daily_cap: number;
    wallet_spent_today: number;
    direct_daily_cap: number;
    direct_opened_today: number;
  };
  webhook: {
    url: string | null;
    enabled: boolean;
    disabled_by_admin?: boolean;
    has_secret?: boolean;
  } | null;
  code_days: number;
}

export interface GenyLedgerEntry {
  id: number;
  account: 'earnings' | 'wallet';
  kind: 'margin' | 'payout' | 'payout_release' | 'transfer' | 'debit' | 'credit' | 'sale' | 'refund';
  amount: number;
  balance_after: number;
  ref: string;
  note: string;
  created_at: number;
  currency: 'XAF';
}

export interface WebhookEventRecord {
  id: number;
  geny_event_id: string;
  event_type: string;
  order_ref: string | null;
  livemode: boolean;
  signature_valid: boolean;
  processing_status: string;
  payload_summary: string;
  received_at: number;
  processed_at: number | null;
}

export interface AuditLogRecord {
  id: number;
  actor_user_id: number | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata_sanitized: string;
  created_at: number;
}

export interface GenySyncLogRecord {
  id: number;
  operation: string;
  http_status: number;
  geny_error_code: string | null;
  request_id: string | null;
  duration_ms: number;
  created_at: number;
}

export interface KlyoNotification {
  id: number;
  user_id: number;
  kind:
    | 'order_created'
    | 'payment_pending'
    | 'otp_required'
    | 'payment_succeeded'
    | 'payment_failed'
    | 'payment_expired'
    | 'code_available'
    | 'api_incident'
    | 'plan_unavailable'
    | 'wallet_topup';
  title: string;
  message: string;
  order_ref: string | null;
  read_at: number | null;
  created_at: number;
}

export interface CodeLookupDevice {
  id?: string;
  name?: string;
  os?: string;
  platform?: string;
  ip?: string;
  online?: boolean;
  last_seen?: number | string | null;
  activated_at?: number | string | null;
}

export interface CodeLookupResult {
  object: 'code';
  rechargeable: boolean;
  balance: {
    plan_name: string;
    status: 'unused' | 'active' | 'expired' | 'used_up';
    quota_bytes: number | null;
    remaining_bytes: number | null;
    expires_at: number | null;
    trial: boolean;
    device_limit?: number | null;
    devices_online?: number;
    devices?: CodeLookupDevice[];
  };
  plans: Array<{
    id: string;
    wholesale_price: number;
    customer_price: PlanCustomerPriceRange | null;
    effect: 'stack' | 'renew' | 'replace' | 'start';
    remaining_bytes: number | null;
    expires_at: number | null;
  }>;
}

export type PlanCategoryFilter = 'all' | 'short' | 'week' | 'month' | 'unlimited';

export type KlyoRealtimeEventType =
  | 'connected'
  | 'order.updated'
  | 'notification.created'
  | 'webhook.received'
  | 'catalog.synced'
  | 'payout.updated';

export interface KlyoRealtimeEvent {
  event_id: string;
  type: KlyoRealtimeEventType;
  reseller_id?: number;
  tenant_owner_id?: number;
  order_ref?: string;
  status?: OrderStatus;
  notification?: KlyoNotification;
  synced_count?: number;
  timestamp: number;
}

export interface GenyDiagnosticResult {
  checked_at: number;
  latency_ms: number;
  api_reachable: boolean;
  integration_mode: 'remote' | 'sandbox';
  livemode: boolean;
  account_id: string | null;
  account_name: string | null;
  direct_mode_enabled: boolean;
  wallet_mode_enabled: boolean;
  direct_opened_today: number;
  direct_daily_cap: number;
  plans_remote_count: number;
  plans_local_active_count: number;
  catalog_cache_age_sec: number | null;
  circuit_state: 'closed' | 'open' | 'rate_limited';
  webhook_configured: boolean;
  webhook_enabled: boolean;
  webhook_url: string | null;
  suggested_webhook_url: string | null;
  webhook_secret_configured: boolean;
  encryption_key_persistent: boolean;
  db_engine: 'postgresql' | 'sqlite';
  error_message: string | null;
}

export interface PayoutRecord {
  id: number;
  payout_ref: string;
  owner_user_id: number;
  owner_name?: string;
  requested_by_user_id: number;
  phone: string;
  operator: GenyOperatorId;
  amount_xaf: number;
  fee_xaf: number;
  status: 'pending' | 'processing' | 'succeeded' | 'failed';
  geny_payout_ref: string | null;
  source_scope: 'geny_earnings' | 'distributor_balance';
  failure_message: string | null;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

export interface PayoutSummary {
  available_balance_xaf: number;
  source_scope: 'geny_earnings' | 'distributor_balance';
  payouts_enabled: boolean;
  daily_cap_xaf: number;
  daily_used_xaf: number;
  per_phone_cap_xaf: number;
  cooldown_sec: number;
  min_amount_xaf: number;
  last_payout_at: number | null;
  next_allowed_at: number | null;
  payouts: PayoutRecord[];
}

export interface AppDownloadsConfig {
  android_apk_url: string;
  android_apk_version: string;
  windows_exe_url: string;
  windows_exe_version: string;
  guide_pdf_url: string;
  support_whatsapp: string;
  support_note: string;
  updated_at: number;
}

export interface PartnerApiKeyRecord {
  id: number;
  owner_user_id: number;
  label: string;
  key_prefix: string;
  livemode: boolean;
  webhook_url: string;
  webhook_enabled: boolean;
  active: boolean;
  last_used_at: number | null;
  created_at: number;
}

export interface BotConfigRecord {
  id: number;
  owner_user_id: number;
  channel: 'telegram' | 'whatsapp';
  bot_username: string;
  enabled: boolean;
  welcome_message: string;
  support_contact: string;
  status: string;
  last_error: string | null;
  last_heartbeat_at: number | null;
  has_token: boolean;
  updated_at: number;
}

export interface ResilienceStatus {
  db_engine: 'postgresql' | 'sqlite';
  catalog_cache_exists: boolean;
  catalog_cache_updated_at: number | null;
  catalog_cache_age_sec: number | null;
  catalog_cache_plans_count: number;
  circuit_state: 'closed' | 'open' | 'rate_limited';
  circuit_open_until: number | null;
  rate_limited_until: number | null;
  consecutive_failures: number;
  last_error_code: string | null;
  last_error_at: number | null;
}

export interface WalletTopupRequestRecord {
  id: number;
  request_ref: string;
  reseller_id: number;
  reseller_name?: string;
  reseller_code?: string;
  reseller_email?: string;
  tenant_owner_id: number | null;
  amount_xaf: number;
  operator: GenyOperatorId;
  payer_phone: string;
  transaction_ref: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: number | null;
  review_note: string;
  created_at: number;
  reviewed_at: number | null;
}

export interface WalletLedgerEntry {
  id: number;
  reseller_id: number;
  kind: 'topup' | 'order_debit' | 'order_refund' | 'admin_adjustment';
  amount_xaf: number;
  balance_after_xaf: number;
  ref: string;
  note: string;
  created_by: number | null;
  created_at: number;
}

export interface ExpiringTokenItem {
  order_ref: string;
  plan_name: string;
  customer_name: string;
  payer_phone: string;
  code: string;
  expires_at: number;
  hours_remaining: number;
  status_label: 'expiring_soon' | 'recently_expired';
}

export interface AdminHealthAlert {
  id: string;
  severity: 'warning' | 'error';
  title: string;
  message: string;
}

export interface GlobalSearchResultItem {
  kind: 'order' | 'token' | 'client' | 'reseller' | 'tenant';
  id: string;
  title: string;
  subtitle: string;
  badge?: string;
  target_tab: string;
}
