-- KLYO PostgreSQL Production Schema (Ubuntu VPS)
-- Automatically applied by KLYO on startup when DATABASE_URL or PGHOST is configured.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('super_admin', 'admin', 'partner_admin', 'distributor', 'reseller')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
  parent_user_id INTEGER REFERENCES users(id),
  permissions_json TEXT NOT NULL DEFAULT '{}',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS reseller_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reseller_code TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL DEFAULT 'Standard',
  pricing_policy_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
  created_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS tenant_configs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tenant_type TEXT NOT NULL CHECK(tenant_type IN ('partner_admin', 'distributor')),
  parent_user_id INTEGER REFERENCES users(id),
  brand_name TEXT NOT NULL DEFAULT '',
  markup_xaf INTEGER NOT NULL DEFAULT 0,
  allow_wallet INTEGER NOT NULL DEFAULT 0,
  force_primary_api INTEGER NOT NULL DEFAULT 0,
  failover_active INTEGER NOT NULL DEFAULT 0,
  failover_reason TEXT,
  last_api_check_at BIGINT,
  last_api_status INTEGER,
  external_base_url TEXT,
  external_api_key_enc TEXT,
  external_api_key_prefix TEXT,
  external_payout_key_enc TEXT,
  external_webhook_secret_enc TEXT,
  payouts_enabled INTEGER NOT NULL DEFAULT 1,
  payout_daily_cap_xaf BIGINT NOT NULL DEFAULT 500000,
  payout_per_phone_cap_xaf BIGINT NOT NULL DEFAULT 250000,
  payout_cooldown_sec INTEGER NOT NULL DEFAULT 120,
  payout_min_xaf INTEGER NOT NULL DEFAULT 500,
  bot_pricing_markup_xaf INTEGER NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  geny_plan_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  quota_bytes BIGINT,
  duration_value INTEGER NOT NULL,
  duration_unit TEXT NOT NULL,
  "window" TEXT,
  device_limit INTEGER,
  public_price INTEGER NOT NULL,
  wholesale_price INTEGER NOT NULL,
  customer_price_min INTEGER NOT NULL,
  customer_price_max INTEGER NOT NULL,
  customer_price_default INTEGER NOT NULL,
  klyo_recommended_price INTEGER,
  available_modes_json TEXT NOT NULL,
  operators_json TEXT NOT NULL,
  synced_at BIGINT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  order_ref TEXT NOT NULL UNIQUE,
  geny_reference TEXT,
  reseller_id INTEGER NOT NULL REFERENCES users(id),
  tenant_owner_id INTEGER REFERENCES users(id),
  geny_plan_id TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'direct' CHECK(mode IN ('direct', 'wallet')),
  payer_phone TEXT NOT NULL,
  operator TEXT NOT NULL CHECK(operator IN ('mtn', 'orange')),
  payer_name TEXT NOT NULL DEFAULT '',
  customer_ref TEXT NOT NULL DEFAULT '',
  topup_code TEXT,
  wholesale_price INTEGER NOT NULL,
  customer_price_sent_to_geny INTEGER NOT NULL,
  reseller_declared_sale_price INTEGER,
  geny_margin INTEGER NOT NULL DEFAULT 0,
  tenant_margin INTEGER NOT NULL DEFAULT 0,
  failover_used INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XAF',
  status TEXT NOT NULL CHECK(status IN ('pending', 'succeeded', 'failed', 'expired', 'refunded')),
  final INTEGER NOT NULL DEFAULT 0,
  requires_otp INTEGER NOT NULL DEFAULT 0,
  otp_instruction TEXT NOT NULL DEFAULT '',
  code_kind TEXT,
  code_balance_json TEXT,
  failure_code TEXT,
  failure_message TEXT,
  request_id TEXT,
  request_payload_json TEXT NOT NULL,
  livemode INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  succeeded_at BIGINT
);

CREATE TABLE IF NOT EXISTS order_tokens (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  token_encrypted TEXT NOT NULL,
  code_kind TEXT NOT NULL DEFAULT 'new',
  retrieved_at BIGINT NOT NULL,
  shown_at BIGINT
);

CREATE TABLE IF NOT EXISTS reseller_customers (
  id SERIAL PRIMARY KEY,
  reseller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS payouts (
  id SERIAL PRIMARY KEY,
  payout_ref TEXT NOT NULL UNIQUE,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  requested_by_user_id INTEGER NOT NULL REFERENCES users(id),
  phone TEXT NOT NULL,
  operator TEXT NOT NULL CHECK(operator IN ('mtn', 'orange')),
  amount_xaf BIGINT NOT NULL,
  fee_xaf INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'succeeded', 'failed')),
  geny_payout_ref TEXT,
  source_scope TEXT NOT NULL CHECK(source_scope IN ('geny_earnings', 'distributor_balance')),
  failure_message TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  completed_at BIGINT
);

CREATE TABLE IF NOT EXISTS partner_api_keys (
  id SERIAL PRIMARY KEY,
  owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  livemode INTEGER NOT NULL DEFAULT 0,
  webhook_url TEXT NOT NULL DEFAULT '',
  webhook_secret_enc TEXT,
  webhook_enabled INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  last_used_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_configs (
  id SERIAL PRIMARY KEY,
  owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('telegram', 'whatsapp')),
  bot_token_enc TEXT,
  bot_username TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  welcome_message TEXT NOT NULL DEFAULT '',
  support_contact TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'stopped',
  last_error TEXT,
  last_heartbeat_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_sessions (
  id SERIAL PRIMARY KEY,
  bot_id INTEGER NOT NULL REFERENCES bot_configs(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  step TEXT NOT NULL DEFAULT 'idle',
  selected_plan_id TEXT,
  payer_phone TEXT,
  operator TEXT,
  active_order_ref TEXT,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id SERIAL PRIMARY KEY,
  geny_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  order_ref TEXT,
  livemode INTEGER NOT NULL DEFAULT 0,
  signature_valid INTEGER NOT NULL DEFAULT 0,
  processing_status TEXT NOT NULL DEFAULT 'received',
  payload_summary TEXT NOT NULL DEFAULT '',
  received_at BIGINT NOT NULL,
  processed_at BIGINT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata_sanitized TEXT NOT NULL DEFAULT '{}',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS geny_sync_logs (
  id SERIAL PRIMARY KEY,
  operation TEXT NOT NULL,
  http_status INTEGER NOT NULL,
  geny_error_code TEXT,
  request_id TEXT,
  duration_ms INTEGER NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  order_ref TEXT,
  read_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_reseller ON orders(reseller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_tenant ON orders(tenant_owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_payouts_owner ON payouts(owner_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
