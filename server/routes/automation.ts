import crypto from 'node:crypto';
import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import {
  encryptToken,
  hashSessionToken,
  logAudit,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../security.ts';
import { validateWebhookUrl } from '../../src/shared/genyRules.ts';

const router = Router();
router.use(requireAuth, requireRole('super_admin', 'partner_admin', 'distributor'));

// Partner White-Label API Keys
router.get('/api-keys', async (req: AuthenticatedRequest, res) => {
  const rows = await db.all<Record<string, unknown>>(
    'SELECT * FROM partner_api_keys WHERE owner_user_id = ? ORDER BY created_at DESC',
    req.user!.id
  );
  res.json({
    keys: rows.map((r) => ({
      id: Number(r.id),
      owner_user_id: Number(r.owner_user_id),
      label: String(r.label),
      key_prefix: String(r.key_prefix),
      livemode: Boolean(r.livemode),
      webhook_url: String(r.webhook_url || ''),
      webhook_enabled: Boolean(r.webhook_enabled),
      active: Boolean(r.active),
      last_used_at: r.last_used_at ? Number(r.last_used_at) : null,
      created_at: Number(r.created_at),
    })),
  });
});

router.post('/api-keys', async (req: AuthenticatedRequest, res) => {
  const label = String(req.body?.label || 'Application partenaire').trim().slice(0, 60);
  const livemode = Boolean(req.body?.livemode);
  const webhookUrl = String(req.body?.webhook_url || '').trim();
  if (webhookUrl) {
    const check = validateWebhookUrl(webhookUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.error, code: 'invalid_webhook_url' });
      return;
    }
  }

  const rawKey = `klyo_${livemode ? 'live' : 'test'}_${crypto.randomBytes(20).toString('hex')}`;
  const rawSecret = `kwhsec_${crypto.randomBytes(18).toString('hex')}`;
  const keyHash = hashSessionToken(rawKey);
  const now = nowSec();

  const insert = await db.run(
    `INSERT INTO partner_api_keys (
      owner_user_id, label, key_prefix, key_hash, livemode, webhook_url, webhook_secret_enc, webhook_enabled, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    req.user!.id,
    label,
    `${rawKey.slice(0, 16)}…`,
    keyHash,
    livemode ? 1 : 0,
    webhookUrl,
    encryptToken(rawSecret),
    webhookUrl ? 1 : 0,
    now
  );

  await logAudit(req.user!.id, 'partner_api_key.created', 'partner_api_key', String(insert.lastInsertRowid), {
    label,
    livemode,
  });

  res.status(201).json({
    id: Number(insert.lastInsertRowid),
    api_key: rawKey,
    webhook_secret: rawSecret,
    key_prefix: `${rawKey.slice(0, 16)}…`,
  });
});

router.put('/api-keys/:id', async (req: AuthenticatedRequest, res) => {
  const keyId = Number(req.params.id);
  const existing = await db.get<Record<string, unknown>>(
    'SELECT * FROM partner_api_keys WHERE id = ? AND owner_user_id = ?',
    keyId,
    req.user!.id
  );
  if (!existing) {
    res.status(404).json({ error: 'Clé API introuvable.', code: 'not_found' });
    return;
  }

  const webhookUrl = req.body?.webhook_url !== undefined ? String(req.body.webhook_url).trim() : String(existing.webhook_url || '');
  if (webhookUrl) {
    const check = validateWebhookUrl(webhookUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.error, code: 'invalid_webhook_url' });
      return;
    }
  }

  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(existing.active);
  const webhookEnabled =
    req.body?.webhook_enabled !== undefined ? (req.body.webhook_enabled ? 1 : 0) : Number(existing.webhook_enabled);

  await db.run(
    'UPDATE partner_api_keys SET webhook_url = ?, webhook_enabled = ?, active = ? WHERE id = ?',
    webhookUrl,
    webhookEnabled,
    active,
    keyId
  );

  await logAudit(req.user!.id, 'partner_api_key.updated', 'partner_api_key', String(keyId), { active: Boolean(active) });
  res.json({ ok: true });
});

router.delete('/api-keys/:id', async (req: AuthenticatedRequest, res) => {
  const keyId = Number(req.params.id);
  const info = await db.run(
    'DELETE FROM partner_api_keys WHERE id = ? AND owner_user_id = ?',
    keyId,
    req.user!.id
  );
  if (info.changes === 0) {
    res.status(404).json({ error: 'Clé API introuvable.', code: 'not_found' });
    return;
  }
  await logAudit(req.user!.id, 'partner_api_key.deleted', 'partner_api_key', String(keyId), {});
  res.json({ ok: true });
});

// Telegram & WhatsApp Bot Configurations
router.get('/bots', async (req: AuthenticatedRequest, res) => {
  const rows = await db.all<Record<string, unknown>>(
    'SELECT * FROM bot_configs WHERE owner_user_id = ? ORDER BY updated_at DESC',
    req.user!.id
  );
  res.json({
    bots: rows.map((r) => ({
      id: Number(r.id),
      owner_user_id: Number(r.owner_user_id),
      channel: String(r.channel) as 'telegram' | 'whatsapp',
      bot_username: String(r.bot_username || ''),
      enabled: Boolean(r.enabled),
      welcome_message: String(r.welcome_message || ''),
      support_contact: String(r.support_contact || ''),
      status: String(r.status || 'stopped'),
      last_error: r.last_error ? String(r.last_error) : null,
      last_heartbeat_at: r.last_heartbeat_at ? Number(r.last_heartbeat_at) : null,
      has_token: Boolean(r.bot_token_enc),
      updated_at: Number(r.updated_at),
    })),
    env_telegram_configured: req.user!.role === 'super_admin' && Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
  });
});

router.put('/bots/telegram', async (req: AuthenticatedRequest, res) => {
  const ownerId = req.user!.id;
  const rawToken = String(req.body?.bot_token || '').trim();
  const enabled = Boolean(req.body?.enabled);
  const welcomeMessage = String(req.body?.welcome_message || '').trim().slice(0, 500);
  const supportContact = String(req.body?.support_contact || '').trim().slice(0, 120);
  const now = nowSec();

  let botUsername = '';
  if (rawToken) {
    // Verify BotFather token against Telegram Bot API getMe
    try {
      const resp = await fetch(`https://api.telegram.org/bot${rawToken}/getMe`);
      const json = (await resp.json()) as { ok?: boolean; result?: { username?: string }; description?: string };
      if (!resp.ok || !json.ok || !json.result?.username) {
        res.status(400).json({
          error: `Token BotFather invalide : ${json.description || 'impossible de joindre Telegram.'}`,
          code: 'invalid_telegram_token',
        });
        return;
      }
      botUsername = `@${json.result.username}`;
    } catch {
      res.status(502).json({
        error: 'Impossible de joindre api.telegram.org pour vérifier ce token BotFather.',
        code: 'telegram_unreachable',
      });
      return;
    }
  }

  const existing = await db.get<Record<string, unknown>>(
    "SELECT * FROM bot_configs WHERE owner_user_id = ? AND channel = 'telegram'",
    ownerId
  );

  if (!existing) {
    if (!rawToken) {
      res.status(400).json({ error: 'Token Telegram BotFather requis.', code: 'invalid_request' });
      return;
    }
    const info = await db.run(
      `INSERT INTO bot_configs (
        owner_user_id, channel, bot_token_enc, bot_username, enabled, welcome_message,
        support_contact, status, created_at, updated_at
      ) VALUES (?, 'telegram', ?, ?, ?, ?, ?, ?, ?, ?)`,
      ownerId,
      encryptToken(rawToken),
      botUsername,
      enabled ? 1 : 0,
      welcomeMessage,
      supportContact,
      enabled ? 'starting' : 'stopped',
      now,
      now
    );
    await logAudit(ownerId, 'bot.telegram_configured', 'bot_config', String(info.lastInsertRowid), { botUsername, enabled });
    res.status(201).json({ ok: true, bot_username: botUsername });
    return;
  }

  await db.run(
    `UPDATE bot_configs SET
      bot_token_enc = COALESCE(?, bot_token_enc),
      bot_username = CASE WHEN ? != '' THEN ? ELSE bot_username END,
      enabled = ?,
      welcome_message = ?,
      support_contact = ?,
      status = ?,
      last_error = NULL,
      updated_at = ?
     WHERE id = ?`,
    rawToken ? encryptToken(rawToken) : null,
    botUsername,
    botUsername,
    enabled ? 1 : 0,
    welcomeMessage,
    supportContact,
    enabled ? 'starting' : 'stopped',
    now,
    Number(existing.id)
  );

  await logAudit(ownerId, 'bot.telegram_updated', 'bot_config', String(existing.id), { enabled });
  res.json({ ok: true, bot_username: botUsername || String(existing.bot_username || '') });
});

export default router;
