import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool, type PoolClient } from 'pg';

export type DbEngine = 'postgresql' | 'sqlite';

export interface DbRunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<DbRunResult>;
  exec(sql: string): Promise<void>;
}

const TABLES_WITH_ID = new Set([
  'users',
  'sessions',
  'orders',
  'reseller_customers',
  'webhook_events',
  'audit_logs',
  'geny_sync_logs',
  'notifications',
  'sandbox_ledger',
  'payouts',
  'partner_api_keys',
  'bot_configs',
  'bot_sessions',
  'wallet_topup_requests',
  'wallet_ledger',
]);

function isPostgresEnvConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() ||
      (process.env.PGHOST?.trim() && process.env.PGDATABASE?.trim())
  );
}

export const dbEngine: DbEngine = isPostgresEnvConfigured() ? 'postgresql' : 'sqlite';

function toPgPlaceholders(sql: string): string {
  let out = '';
  let idx = 1;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      out += `$${idx++}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function maybeAppendReturningId(sql: string): string {
  const trimmed = sql.trim();
  if (!/^insert\s+into\s+/i.test(trimmed) || /\breturning\b/i.test(trimmed)) {
    return trimmed;
  }
  const match = trimmed.match(/^insert\s+into\s+([a-zA-Z0-9_]+)/i);
  if (match && TABLES_WITH_ID.has(match[1].toLowerCase())) {
    return `${trimmed.replace(/;+$/, '')} RETURNING id`;
  }
  return trimmed;
}

let sqliteDb: DatabaseSync | null = null;
let pgPool: Pool | null = null;

function getSqlite(): DatabaseSync {
  if (!sqliteDb) {
    const customPath = process.env.KLYO_DB_PATH?.trim();
    const targetPath = customPath
      ? path.resolve(customPath)
      : path.join(path.resolve(process.cwd(), 'data'), 'klyo.db');
    const targetDir = path.dirname(targetPath);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    sqliteDb = new DatabaseSync(targetPath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  }
  return sqliteDb;
}

function getPgPool(): Pool {
  if (!pgPool) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    const useSsl = process.env.PGSSL === 'true' || process.env.PGSSLMODE === 'require';
    pgPool = databaseUrl
      ? new Pool({
          connectionString: databaseUrl,
          max: 15,
          connectionTimeoutMillis: 15000,
          ssl: useSsl ? { rejectUnauthorized: false } : undefined,
        })
      : new Pool({
          host: process.env.PGHOST?.trim() || '127.0.0.1',
          port: Number(process.env.PGPORT) || 5432,
          database: process.env.PGDATABASE?.trim() || 'klyo',
          user: process.env.PGUSER?.trim() || 'klyo',
          password: process.env.PGPASSWORD || '',
          max: 15,
          connectionTimeoutMillis: 15000,
          ssl: useSsl ? { rejectUnauthorized: false } : undefined,
        });
    pgPool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err.message);
    });
  }
  return pgPool;
}

function makePgExecutor(client: Pool | PoolClient): DbExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await client.query(toPgPlaceholders(sql), params);
      return res.rows[0] as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await client.query(toPgPlaceholders(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<DbRunResult> {
      const prepared = maybeAppendReturningId(toPgPlaceholders(sql));
      const res = await client.query(prepared, params);
      const idVal = res.rows[0]?.id;
      return {
        lastInsertRowid: idVal !== undefined && idVal !== null ? Number(idVal) : 0,
        changes: res.rowCount ?? 0,
      };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
  };
}

function makeSqliteExecutor(instance: DatabaseSync): DbExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      return instance.prepare(sql).get(...(params as never[])) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      return instance.prepare(sql).all(...(params as never[])) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<DbRunResult> {
      const info = instance.prepare(sql).run(...(params as never[]));
      return {
        lastInsertRowid: Number(info.lastInsertRowid || 0),
        changes: Number(info.changes || 0),
      };
    },
    async exec(sql: string): Promise<void> {
      instance.exec(sql);
    },
  };
}

export const db: DbExecutor & {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
} = {
  async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
    if (dbEngine === 'postgresql') return makePgExecutor(getPgPool()).get<T>(sql, ...params);
    return makeSqliteExecutor(getSqlite()).get<T>(sql, ...params);
  },
  async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
    if (dbEngine === 'postgresql') return makePgExecutor(getPgPool()).all<T>(sql, ...params);
    return makeSqliteExecutor(getSqlite()).all<T>(sql, ...params);
  },
  async run(sql: string, ...params: unknown[]): Promise<DbRunResult> {
    if (dbEngine === 'postgresql') return makePgExecutor(getPgPool()).run(sql, ...params);
    return makeSqliteExecutor(getSqlite()).run(sql, ...params);
  },
  async exec(sql: string): Promise<void> {
    if (dbEngine === 'postgresql') return makePgExecutor(getPgPool()).exec(sql);
    return makeSqliteExecutor(getSqlite()).exec(sql);
  },
  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    if (dbEngine === 'postgresql') {
      const client = await getPgPool().connect();
      const txExec = makePgExecutor(client);
      try {
        await client.query('BEGIN');
        const result = await fn(txExec);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    }

    const sqlite = getSqlite();
    const txExec = makeSqliteExecutor(sqlite);
    sqlite.exec('BEGIN');
    try {
      const result = await fn(txExec);
      sqlite.exec('COMMIT');
      return result;
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  },
};

function buildSchemaDdl(engine: DbEngine): string {
  const pk = engine === 'postgresql' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const big = engine === 'postgresql' ? 'BIGINT' : 'INTEGER';
  const int = 'INTEGER';

  return `
    CREATE TABLE IF NOT EXISTS users (
      id ${pk},
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('super_admin', 'admin', 'partner_admin', 'distributor', 'reseller')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      parent_user_id ${int} REFERENCES users(id),
      permissions_json TEXT NOT NULL DEFAULT '{}',
      must_change_password ${int} NOT NULL DEFAULT 0,
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id ${pk},
      token_hash TEXT NOT NULL UNIQUE,
      user_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at ${big} NOT NULL,
      expires_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reseller_profiles (
      user_id ${int} PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      reseller_code TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL DEFAULT 'Standard',
      pricing_policy_json TEXT NOT NULL,
      wallet_balance_xaf ${big} NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      created_by ${int} REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS tenant_configs (
      user_id ${int} PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      tenant_type TEXT NOT NULL CHECK(tenant_type IN ('partner_admin', 'distributor')),
      parent_user_id ${int} REFERENCES users(id),
      brand_name TEXT NOT NULL DEFAULT '',
      markup_xaf ${int} NOT NULL DEFAULT 0,
      allow_wallet ${int} NOT NULL DEFAULT 0,
      force_primary_api ${int} NOT NULL DEFAULT 0,
      failover_active ${int} NOT NULL DEFAULT 0,
      failover_reason TEXT,
      last_api_check_at ${big},
      last_api_status ${int},
      external_base_url TEXT,
      external_api_key_enc TEXT,
      external_api_key_prefix TEXT,
      external_payout_key_enc TEXT,
      external_webhook_secret_enc TEXT,
      payouts_enabled ${int} NOT NULL DEFAULT 1,
      payout_daily_cap_xaf ${big} NOT NULL DEFAULT 500000,
      payout_per_phone_cap_xaf ${big} NOT NULL DEFAULT 250000,
      payout_cooldown_sec ${int} NOT NULL DEFAULT 120,
      payout_min_xaf ${int} NOT NULL DEFAULT 500,
      bot_pricing_markup_xaf ${int} NOT NULL DEFAULT 0,
      updated_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plans (
      geny_plan_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      quota_bytes ${big},
      duration_value ${int} NOT NULL,
      duration_unit TEXT NOT NULL,
      "window" TEXT,
      device_limit ${int},
      public_price ${int} NOT NULL,
      wholesale_price ${int} NOT NULL,
      customer_price_min ${int} NOT NULL,
      customer_price_max ${int} NOT NULL,
      customer_price_default ${int} NOT NULL,
      klyo_recommended_price ${int},
      available_modes_json TEXT NOT NULL,
      operators_json TEXT NOT NULL,
      synced_at ${big} NOT NULL,
      active ${int} NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS orders (
      id ${pk},
      order_ref TEXT NOT NULL UNIQUE,
      geny_reference TEXT,
      reseller_id ${int} NOT NULL REFERENCES users(id),
      tenant_owner_id ${int} REFERENCES users(id),
      geny_plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'direct' CHECK(mode IN ('direct', 'wallet')),
      payer_phone TEXT NOT NULL,
      operator TEXT NOT NULL CHECK(operator IN ('mtn', 'orange')),
      payer_name TEXT NOT NULL DEFAULT '',
      customer_ref TEXT NOT NULL DEFAULT '',
      topup_code TEXT,
      wholesale_price ${int} NOT NULL,
      customer_price_sent_to_geny ${int} NOT NULL,
      reseller_declared_sale_price ${int},
      geny_margin ${int} NOT NULL DEFAULT 0,
      tenant_margin ${int} NOT NULL DEFAULT 0,
      failover_used ${int} NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XAF',
      status TEXT NOT NULL CHECK(status IN ('pending', 'succeeded', 'failed', 'expired', 'refunded')),
      final ${int} NOT NULL DEFAULT 0,
      requires_otp ${int} NOT NULL DEFAULT 0,
      otp_instruction TEXT NOT NULL DEFAULT '',
      code_kind TEXT,
      code_balance_json TEXT,
      failure_code TEXT,
      failure_message TEXT,
      request_id TEXT,
      request_payload_json TEXT NOT NULL,
      livemode ${int} NOT NULL DEFAULT 0,
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL,
      succeeded_at ${big}
    );

    CREATE TABLE IF NOT EXISTS order_tokens (
      order_id ${int} PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
      token_encrypted TEXT NOT NULL,
      code_kind TEXT NOT NULL DEFAULT 'new',
      retrieved_at ${big} NOT NULL,
      shown_at ${big}
    );

    CREATE TABLE IF NOT EXISTS reseller_customers (
      id ${pk},
      reseller_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id ${pk},
      payout_ref TEXT NOT NULL UNIQUE,
      owner_user_id ${int} NOT NULL REFERENCES users(id),
      requested_by_user_id ${int} NOT NULL REFERENCES users(id),
      phone TEXT NOT NULL,
      operator TEXT NOT NULL CHECK(operator IN ('mtn', 'orange')),
      amount_xaf ${big} NOT NULL,
      fee_xaf ${int} NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'succeeded', 'failed')),
      geny_payout_ref TEXT,
      source_scope TEXT NOT NULL CHECK(source_scope IN ('geny_earnings', 'distributor_balance')),
      failure_message TEXT,
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL,
      completed_at ${big}
    );

    CREATE TABLE IF NOT EXISTS partner_api_keys (
      id ${pk},
      owner_user_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      livemode ${int} NOT NULL DEFAULT 0,
      webhook_url TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT,
      webhook_enabled ${int} NOT NULL DEFAULT 0,
      active ${int} NOT NULL DEFAULT 1,
      last_used_at ${big},
      created_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_configs (
      id ${pk},
      owner_user_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('telegram', 'whatsapp')),
      bot_token_enc TEXT,
      bot_username TEXT NOT NULL DEFAULT '',
      enabled ${int} NOT NULL DEFAULT 0,
      welcome_message TEXT NOT NULL DEFAULT '',
      support_contact TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'stopped',
      last_error TEXT,
      last_heartbeat_at ${big},
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_sessions (
      id ${pk},
      bot_id ${int} NOT NULL REFERENCES bot_configs(id) ON DELETE CASCADE,
      chat_id TEXT NOT NULL,
      step TEXT NOT NULL DEFAULT 'idle',
      selected_plan_id TEXT,
      payer_phone TEXT,
      operator TEXT,
      active_order_ref TEXT,
      updated_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id ${pk},
      geny_event_id TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      order_ref TEXT,
      livemode ${int} NOT NULL DEFAULT 0,
      signature_valid ${int} NOT NULL DEFAULT 0,
      processing_status TEXT NOT NULL DEFAULT 'received',
      payload_summary TEXT NOT NULL DEFAULT '',
      received_at ${big} NOT NULL,
      processed_at ${big}
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id ${pk},
      actor_user_id ${int} REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      metadata_sanitized TEXT NOT NULL DEFAULT '{}',
      created_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS geny_sync_logs (
      id ${pk},
      operation TEXT NOT NULL,
      http_status ${int} NOT NULL,
      geny_error_code TEXT,
      request_id TEXT,
      duration_ms ${int} NOT NULL,
      created_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id ${pk},
      user_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      order_ref TEXT,
      read_at ${big},
      created_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sandbox_orders (
      order_ref TEXT PRIMARY KEY,
      reference TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'direct',
      payer_phone TEXT NOT NULL,
      operator TEXT NOT NULL,
      payer_name TEXT NOT NULL DEFAULT '',
      customer_ref TEXT NOT NULL DEFAULT '',
      topup_code TEXT,
      wholesale_price ${int} NOT NULL,
      customer_price ${int} NOT NULL,
      margin ${int} NOT NULL,
      status TEXT NOT NULL,
      final ${int} NOT NULL DEFAULT 0,
      requires_otp ${int} NOT NULL DEFAULT 0,
      otp_instruction TEXT NOT NULL DEFAULT '',
      otp_attempts ${int} NOT NULL DEFAULT 0,
      otp_window_start ${big} NOT NULL DEFAULT 0,
      code TEXT,
      code_kind TEXT,
      code_balance_json TEXT,
      failure_json TEXT,
      request_hash TEXT NOT NULL,
      margin_credited ${int} NOT NULL DEFAULT 0,
      created_at ${big} NOT NULL,
      updated_at ${big} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sandbox_ledger (
      id ${pk},
      account TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount ${int} NOT NULL,
      balance_after ${int} NOT NULL,
      ref TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at ${big} NOT NULL,
      currency TEXT NOT NULL DEFAULT 'XAF'
    );

    CREATE TABLE IF NOT EXISTS sandbox_events (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      order_ref TEXT,
      created_at ${big} NOT NULL,
      delivery_status TEXT NOT NULL,
      attempts ${int} NOT NULL DEFAULT 1,
      last_status ${int},
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sandbox_codes (
      code TEXT PRIMARY KEY,
      plan_name TEXT NOT NULL,
      status TEXT NOT NULL,
      quota_bytes ${big},
      remaining_bytes ${big},
      expires_at ${big},
      trial ${int} NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS wallet_topup_requests (
      id ${pk},
      request_ref TEXT NOT NULL UNIQUE,
      reseller_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tenant_owner_id ${int} REFERENCES users(id),
      amount_xaf ${big} NOT NULL,
      operator TEXT NOT NULL CHECK(operator IN ('mtn', 'orange')),
      payer_phone TEXT NOT NULL,
      transaction_ref TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      reviewed_by ${int} REFERENCES users(id),
      review_note TEXT NOT NULL DEFAULT '',
      created_at ${big} NOT NULL,
      reviewed_at ${big}
    );

    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id ${pk},
      reseller_id ${int} NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('topup', 'order_debit', 'order_refund', 'admin_adjustment')),
      amount_xaf ${big} NOT NULL,
      balance_after_xaf ${big} NOT NULL,
      ref TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by ${int} REFERENCES users(id),
      created_at ${big} NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_reseller ON orders(reseller_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_tenant ON orders(tenant_owner_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_payouts_owner ON payouts(owner_user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wallet_req_reseller ON wallet_topup_requests(reseller_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_reseller ON wallet_ledger(reseller_id, created_at DESC);
  `;
}

async function migrateExistingSqliteIfNeeded(sqlite: DatabaseSync): Promise<void> {
  const usersMeta = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;

  if (usersMeta?.sql && !usersMeta.sql.includes("'distributor'")) {
    const userCount = (sqlite.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    if (userCount === 0) {
      sqlite.exec(`
        PRAGMA foreign_keys = OFF;
        DROP TABLE IF EXISTS order_tokens;
        DROP TABLE IF EXISTS orders;
        DROP TABLE IF EXISTS reseller_customers;
        DROP TABLE IF EXISTS reseller_profiles;
        DROP TABLE IF EXISTS sessions;
        DROP TABLE IF EXISTS notifications;
        DROP TABLE IF EXISTS audit_logs;
        DROP TABLE IF EXISTS users;
        PRAGMA foreign_keys = ON;
      `);
      return;
    }
    const cols = sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'parent_user_id')) {
      sqlite.exec('ALTER TABLE users ADD COLUMN parent_user_id INTEGER REFERENCES users(id);');
    }
  }

  const orderCols = sqlite.prepare('PRAGMA table_info(orders)').all() as Array<{ name: string }>;
  if (orderCols.length > 0) {
    if (!orderCols.some((c) => c.name === 'tenant_owner_id')) {
      sqlite.exec('ALTER TABLE orders ADD COLUMN tenant_owner_id INTEGER REFERENCES users(id);');
    }
    if (!orderCols.some((c) => c.name === 'tenant_margin')) {
      sqlite.exec('ALTER TABLE orders ADD COLUMN tenant_margin INTEGER NOT NULL DEFAULT 0;');
    }
    if (!orderCols.some((c) => c.name === 'failover_used')) {
      sqlite.exec('ALTER TABLE orders ADD COLUMN failover_used INTEGER NOT NULL DEFAULT 0;');
    }
  }

  const usersColsAll = sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (usersColsAll.length > 0 && !usersColsAll.some((c) => c.name === 'must_change_password')) {
    sqlite.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
  }

  const rpCols = sqlite.prepare('PRAGMA table_info(reseller_profiles)').all() as Array<{ name: string }>;
  if (rpCols.length > 0 && !rpCols.some((c) => c.name === 'wallet_balance_xaf')) {
    sqlite.exec('ALTER TABLE reseller_profiles ADD COLUMN wallet_balance_xaf INTEGER NOT NULL DEFAULT 0;');
  }

  const sandboxOrderCols = sqlite.prepare('PRAGMA table_info(sandbox_orders)').all() as Array<{ name: string }>;
  if (sandboxOrderCols.length > 0 && !sandboxOrderCols.some((c) => c.name === 'mode')) {
    sqlite.exec("ALTER TABLE sandbox_orders ADD COLUMN mode TEXT NOT NULL DEFAULT 'direct';");
  }
}

let initPromise: Promise<void> | null = null;

export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      if (dbEngine === 'sqlite') {
        const sqlite = getSqlite();
        await migrateExistingSqliteIfNeeded(sqlite);
        sqlite.exec(buildSchemaDdl('sqlite'));
      } else {
        const pool = getPgPool();
        await pool.query(buildSchemaDdl('postgresql'));
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS parent_user_id INTEGER REFERENCES users(id)');
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0');
        await pool.query('ALTER TABLE reseller_profiles ADD COLUMN IF NOT EXISTS wallet_balance_xaf BIGINT NOT NULL DEFAULT 0');
        await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS tenant_owner_id INTEGER REFERENCES users(id)');
        await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS tenant_margin INTEGER NOT NULL DEFAULT 0');
        await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS failover_used INTEGER NOT NULL DEFAULT 0');
        await pool.query("ALTER TABLE sandbox_orders ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'direct'");
      }
    })();
  }
  return initPromise;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}
