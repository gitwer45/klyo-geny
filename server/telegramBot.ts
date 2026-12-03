import crypto from 'node:crypto';
import { db, nowSec } from './db.ts';
import { decryptToken, encryptToken } from './security.ts';
import { callGenyApi, reconcileOrderFromGeny } from './genyClient.ts';
import {
  computeEffectiveGenyPrice,
  detectOperatorFromPhone,
  formatDurationLabel,
  formatQuotaBytes,
  formatXaf,
  normalizeCameroonPhone,
} from '../src/shared/genyRules.ts';
import { getAppDownloadsConfig } from './tenantUtils.ts';
import type { KlyoPlan } from '../src/shared/types.ts';

interface TelegramUpdate {
  update_id: number;
  message?: {
    chat: { id: number };
    from?: { first_name?: string; username?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string };
    message?: { chat: { id: number } };
    data?: string;
  };
}

const pollOffsets = new Map<number, number>();
let workerStarted = false;

async function tgCall(token: string, method: string, body?: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: controller.signal,
    });
    const json = (await resp.json()) as Record<string, unknown>;
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getTenantMarkupForOwner(ownerUserId: number): Promise<number> {
  const tc = await db.get<{ markup_xaf: number }>('SELECT markup_xaf FROM tenant_configs WHERE user_id = ?', ownerUserId);
  return tc ? Math.max(0, Number(tc.markup_xaf || 0)) : 0;
}

async function sendCatalogMenu(
  token: string,
  chatId: string,
  ownerUserId: number,
  welcomeMsg: string,
  supportContact: string
): Promise<void> {
  const rows = await db.all<Record<string, unknown>>('SELECT * FROM plans WHERE active = 1 ORDER BY wholesale_price ASC LIMIT 12');
  const markup = await getTenantMarkupForOwner(ownerUserId);
  const apps = await getAppDownloadsConfig();

  const keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
  for (const row of rows) {
    const min = Number(row.customer_price_min);
    const max = Number(row.customer_price_max);
    const base = row.klyo_recommended_price !== null ? Number(row.klyo_recommended_price) : Number(row.customer_price_default);
    const price = Math.min(max, Math.max(min, base + markup));
    const quota = formatQuotaBytes(row.quota_bytes !== null ? Number(row.quota_bytes) : null);
    const dur = formatDurationLabel(Number(row.duration_value), String(row.duration_unit));
    keyboard.push([
      {
        text: `${String(row.name)} (${quota} · ${dur}) — ${formatXaf(price)}`,
        callback_data: `buy:${String(row.geny_plan_id)}`,
      },
    ]);
  }

  const appBase = process.env.APP_URL?.trim().replace(/\/+$/, '');
  const linksRow: Array<{ text: string; url: string }> = [];
  if (apps.android_apk_url) {
    linksRow.push({
      text: 'App Android (APK)',
      url: appBase ? `${appBase}/api/downloads/android` : apps.android_apk_url,
    });
  }
  if (apps.windows_exe_url) {
    linksRow.push({
      text: 'App Windows (EXE)',
      url: appBase ? `${appBase}/api/downloads/windows` : apps.windows_exe_url,
    });
  }
  if (linksRow.length > 0) keyboard.push(linksRow);

  const lines = [
    welcomeMsg || 'Bienvenue sur la boutique automatique KLYO !',
    '',
    'Choisissez un forfait ci-dessous pour obtenir votre code VPN par Mobile Money (MTN MoMo / Orange Money) :',
  ];
  if (supportContact) {
    lines.push('', `Support : ${supportContact}`);
  }

  await tgCall(token, 'sendMessage', {
    chat_id: chatId,
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: keyboard },
  });
}

async function handleBotUpdate(
  botId: number,
  ownerUserId: number,
  token: string,
  welcomeMsg: string,
  supportContact: string,
  upd: TelegramUpdate
): Promise<void> {
  const now = nowSec();

  if (upd.callback_query?.data && upd.callback_query.message) {
    const chatId = String(upd.callback_query.message.chat.id);
    const data = upd.callback_query.data;
    await tgCall(token, 'answerCallbackQuery', { callback_query_id: upd.callback_query.id });

    if (data.startsWith('buy:')) {
      const planId = data.slice(4);
      const planRow = await db.get<Record<string, unknown>>(
        'SELECT * FROM plans WHERE geny_plan_id = ? AND active = 1',
        planId
      );
      if (!planRow) {
        await tgCall(token, 'sendMessage', { chat_id: chatId, text: 'Ce forfait n’est plus disponible. Tapez /start.' });
        return;
      }

      const existingSession = await db.get('SELECT id FROM bot_sessions WHERE bot_id = ? AND chat_id = ?', botId, chatId);
      if (existingSession) {
        await db.run(
          "UPDATE bot_sessions SET step = 'awaiting_phone', selected_plan_id = ?, updated_at = ? WHERE bot_id = ? AND chat_id = ?",
          planId,
          now,
          botId,
          chatId
        );
      } else {
        await db.run(
          "INSERT INTO bot_sessions (bot_id, chat_id, step, selected_plan_id, updated_at) VALUES (?, ?, 'awaiting_phone', ?, ?)",
          botId,
          chatId,
          planId,
          now
        );
      }

      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `Forfait sélectionné : ${String(planRow.name)}.\n\nEnvoyez maintenant votre numéro Mobile Money à 9 chiffres (ex: 67XXXXXXX ou 69XXXXXXX) :`,
      });
      return;
    }

    if (data.startsWith('check:')) {
      const orderRef = data.slice(6);
      const updated = await reconcileOrderFromGeny(orderRef);
      if (!updated) {
        await tgCall(token, 'sendMessage', { chat_id: chatId, text: 'Commande introuvable.' });
        return;
      }
      if (String(updated.status) === 'succeeded') {
        const tok = await db.get<{ token_encrypted: string }>(
          'SELECT token_encrypted FROM order_tokens WHERE order_id = ?',
          Number(updated.id)
        );
        const code = tok ? decryptToken(String(tok.token_encrypted)) : null;
        await tgCall(token, 'sendMessage', {
          chat_id: chatId,
          text: code
            ? `Paiement confirmé !\n\nVoici votre code d'accès VPN (${String(updated.plan_name)}) :\n\n${code}\n\nRéférence : ${orderRef}`
            : `Paiement confirmé pour ${orderRef}.`,
        });
      } else if (String(updated.status) === 'failed' || String(updated.status) === 'expired') {
        await tgCall(token, 'sendMessage', {
          chat_id: chatId,
          text: `Commande ${orderRef} : ${String(updated.status)}. Tapez /start pour recommencer.`,
        });
      } else {
        await tgCall(token, 'sendMessage', {
          chat_id: chatId,
          text: `Commande ${orderRef} toujours en attente de validation sur votre téléphone.`,
          reply_markup: {
            inline_keyboard: [[{ text: 'Vérifier le paiement', callback_data: `check:${orderRef}` }]],
          },
        });
      }
      return;
    }
  }

  if (!upd.message?.text) return;
  const chatId = String(upd.message.chat.id);
  const text = upd.message.text.trim();

  if (text === '/start' || text === '/menu' || text === '/forfaits') {
    await db.run("UPDATE bot_sessions SET step = 'idle', updated_at = ? WHERE bot_id = ? AND chat_id = ?", now, botId, chatId);
    await sendCatalogMenu(token, chatId, ownerUserId, welcomeMsg, supportContact);
    return;
  }

  const session = await db.get<Record<string, unknown>>(
    'SELECT * FROM bot_sessions WHERE bot_id = ? AND chat_id = ?',
    botId,
    chatId
  );

  if (session && String(session.step) === 'awaiting_otp' && session.active_order_ref) {
    const orderRef = String(session.active_order_ref);
    const otpRes = await callGenyApi<Record<string, unknown>>(
      'tg_submit_otp',
      'POST',
      `/orders/${encodeURIComponent(orderRef)}/otp`,
      { otp: text },
      { tenantOwnerId: ownerUserId }
    );
    if (!otpRes.ok) {
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `OTP refusé : ${otpRes.errorMessage || 'réessayez ou tapez /start.'}`,
      });
      return;
    }
    const updated = await reconcileOrderFromGeny(orderRef);
    const tok = updated
      ? await db.get<{ token_encrypted: string }>('SELECT token_encrypted FROM order_tokens WHERE order_id = ?', Number(updated.id))
      : undefined;
    const code = tok ? decryptToken(String(tok.token_encrypted)) : null;
    await db.run("UPDATE bot_sessions SET step = 'idle', updated_at = ? WHERE id = ?", now, Number(session.id));
    await tgCall(token, 'sendMessage', {
      chat_id: chatId,
      text: code
        ? `Paiement validé !\n\nVotre code d'accès VPN :\n\n${code}\n\nRéférence : ${orderRef}`
        : `OTP transmis pour ${orderRef}. Vérification en cours…`,
    });
    return;
  }

  if (session && String(session.step) === 'awaiting_phone' && session.selected_plan_id) {
    const phoneNorm = normalizeCameroonPhone(text);
    if (!phoneNorm.valid) {
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `${phoneNorm.error}\nRéessayez (ex: 67XXXXXXX) ou tapez /start.`,
      });
      return;
    }

    const operator = detectOperatorFromPhone(phoneNorm.local9);
    if (!operator) {
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: 'Opérateur non reconnu pour ce numéro (MTN ou Orange requis). Tapez /start pour recommencer.',
      });
      return;
    }

    const planRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM plans WHERE geny_plan_id = ? AND active = 1',
      String(session.selected_plan_id)
    );
    if (!planRow) {
      await tgCall(token, 'sendMessage', { chat_id: chatId, text: 'Forfait introuvable. Tapez /start.' });
      return;
    }

    const markup = await getTenantMarkupForOwner(ownerUserId);
    const min = Number(planRow.customer_price_min);
    const max = Number(planRow.customer_price_max);
    const base =
      planRow.klyo_recommended_price !== null
        ? Number(planRow.klyo_recommended_price)
        : Number(planRow.customer_price_default);
    const effectiveDefault = Math.min(max, Math.max(min, base + markup));

    const planObj: KlyoPlan = {
      geny_plan_id: String(planRow.geny_plan_id),
      name: String(planRow.name),
      quota_bytes: planRow.quota_bytes !== null ? Number(planRow.quota_bytes) : null,
      duration_value: Number(planRow.duration_value),
      duration_unit: planRow.duration_unit as KlyoPlan['duration_unit'],
      window: planRow.window ? String(planRow.window) : null,
      device_limit: planRow.device_limit !== null ? Number(planRow.device_limit) : null,
      public_price: Number(planRow.public_price),
      wholesale_price: Number(planRow.wholesale_price),
      customer_price_min: min,
      customer_price_max: max,
      customer_price_default: Number(planRow.customer_price_default),
      klyo_recommended_price: effectiveDefault,
      available_modes: JSON.parse(String(planRow.available_modes_json || '[]')),
      operators: JSON.parse(String(planRow.operators_json || '[]')),
      synced_at: Number(planRow.synced_at),
      active: true,
    };

    const priceCheck = computeEffectiveGenyPrice(planObj, null, effectiveDefault);
    const orderRef = `TG-${ownerUserId}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const payerName = upd.message.from?.first_name || 'Client Telegram';
    const payload = {
      mode: 'direct',
      order_ref: orderRef,
      plan_id: planObj.geny_plan_id,
      customer: { phone: phoneNorm.e164, operator, name: payerName },
      customer_price: priceCheck.customerPrice,
      customer_ref: `TG-${chatId}`,
    };

    const tenantMargin = Math.max(0, Math.min(priceCheck.genyMargin, markup));
    const ins = await db.run(
      `INSERT INTO orders (
        order_ref, reseller_id, tenant_owner_id, geny_plan_id, plan_name, mode, payer_phone, operator,
        payer_name, customer_ref, wholesale_price, customer_price_sent_to_geny,
        geny_margin, tenant_margin, failover_used, currency, status, final, request_payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'direct', ?, ?, ?, ?, ?, ?, ?, ?, 0, 'XAF', 'pending', 0, ?, ?, ?)`,
      orderRef,
      ownerUserId,
      ownerUserId,
      planObj.geny_plan_id,
      planObj.name,
      phoneNorm.e164,
      operator,
      payerName,
      `TG-${chatId}`,
      planObj.wholesale_price,
      priceCheck.customerPrice,
      priceCheck.genyMargin,
      tenantMargin,
      JSON.stringify(payload),
      now,
      now
    );
    const localOrderId = Number(ins.lastInsertRowid);

    const genyRes = await callGenyApi<Record<string, unknown>>(
      'tg_create_order',
      'POST',
      '/orders',
      payload,
      { tenantOwnerId: ownerUserId }
    );

    if (!genyRes.ok) {
      await db.run(
        "UPDATE orders SET status = 'failed', failure_code = ?, failure_message = ?, updated_at = ? WHERE id = ?",
        genyRes.errorCode || 'provider_error',
        genyRes.errorMessage || 'Erreur',
        nowSec(),
        localOrderId
      );
      await db.run("UPDATE bot_sessions SET step = 'idle', updated_at = ? WHERE id = ?", nowSec(), Number(session.id));
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `Impossible de lancer le paiement : ${genyRes.errorMessage || 'erreur opérateur'}. Tapez /start pour réessayer.`,
      });
      return;
    }

    const g = genyRes.data;
    const payment = (g.payment || {}) as Record<string, unknown>;
    const requiresOtp = Boolean(payment.requires_otp);
    const nextStatus = String(g.status || 'pending');
    const code = g.code ? String(g.code) : null;

    await db.run(
      'UPDATE orders SET geny_reference = ?, status = ?, final = ?, requires_otp = ?, otp_instruction = ?, updated_at = ? WHERE id = ?',
      g.reference ? String(g.reference) : null,
      nextStatus,
      g.final ? 1 : 0,
      requiresOtp ? 1 : 0,
      String(payment.otp_instruction || ''),
      nowSec(),
      localOrderId
    );

    if (nextStatus === 'succeeded' && code) {
      await db.run(
        'INSERT INTO order_tokens (order_id, token_encrypted, code_kind, retrieved_at) VALUES (?, ?, ?, ?) ON CONFLICT(order_id) DO NOTHING',
        localOrderId,
        encryptToken(code),
        'new',
        nowSec()
      );
      await db.run("UPDATE bot_sessions SET step = 'idle', updated_at = ? WHERE id = ?", nowSec(), Number(session.id));
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `Paiement confirmé !\n\nVotre code d'accès VPN :\n\n${code}\n\nRéférence : ${orderRef}`,
      });
      return;
    }

    if (requiresOtp) {
      await db.run(
        "UPDATE bot_sessions SET step = 'awaiting_otp', active_order_ref = ?, updated_at = ? WHERE id = ?",
        orderRef,
        nowSec(),
        Number(session.id)
      );
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `Code OTP requis : ${String(payment.otp_instruction || 'Saisissez le code reçu par SMS')}\nRépondez directement avec le code OTP :`,
      });
      return;
    }

    await db.run(
      "UPDATE bot_sessions SET step = 'idle', active_order_ref = ?, updated_at = ? WHERE id = ?",
      orderRef,
      nowSec(),
      Number(session.id)
    );
    await tgCall(token, 'sendMessage', {
      chat_id: chatId,
      text: `Demande ${operator.toUpperCase()} de ${formatXaf(priceCheck.customerPrice)} envoyée sur le ${phoneNorm.local9}.\n\nValidez sur votre téléphone puis appuyez ci-dessous :`,
      reply_markup: {
        inline_keyboard: [[{ text: 'Vérifier le paiement et recevoir le code', callback_data: `check:${orderRef}` }]],
      },
    });
    return;
  }

  await sendCatalogMenu(token, chatId, ownerUserId, welcomeMsg, supportContact);
}

async function ensureEnvBotRegistered(): Promise<void> {
  const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!envToken) return;
  const superAdmin = await db.get<{ id: number }>("SELECT id FROM users WHERE role = 'super_admin' ORDER BY id ASC LIMIT 1");
  if (!superAdmin) return;
  const existing = await db.get("SELECT id FROM bot_configs WHERE owner_user_id = ? AND channel = 'telegram'", superAdmin.id);
  if (existing) return;

  const me = await tgCall(envToken, 'getMe');
  const username = (me?.result as { username?: string } | undefined)?.username;
  if (username) {
    const now = nowSec();
    await db.run(
      `INSERT INTO bot_configs (
        owner_user_id, channel, bot_token_enc, bot_username, enabled, welcome_message, support_contact, status, created_at, updated_at
      ) VALUES (?, 'telegram', ?, ?, 1, '', '', 'running', ?, ?)`,
      superAdmin.id,
      encryptToken(envToken),
      `@${username}`,
      now,
      now
    );
  }
}

export function startTelegramBotWorker(): void {
  if (workerStarted) return;
  workerStarted = true;

  let ticking = false;
  setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      await ensureEnvBotRegistered();
      const bots = await db.all<Record<string, unknown>>(
        "SELECT * FROM bot_configs WHERE channel = 'telegram' AND enabled = 1 AND bot_token_enc IS NOT NULL"
      );

      for (const bot of bots) {
        const botId = Number(bot.id);
        const ownerUserId = Number(bot.owner_user_id);
        const token = decryptToken(String(bot.bot_token_enc));
        if (!token) {
          await db.run(
            "UPDATE bot_configs SET status = 'error', last_error = 'Clé de chiffrement modifiée — resaisissez le token.' WHERE id = ?",
            botId
          );
          continue;
        }

        const offset = pollOffsets.get(botId) || 0;
        const resp = await tgCall(token, 'getUpdates', { offset, timeout: 0, limit: 20 });
        if (!resp || !resp.ok) {
          await db.run(
            "UPDATE bot_configs SET status = 'error', last_error = ?, updated_at = ? WHERE id = ?",
            String(resp?.description || 'Erreur de connexion Telegram'),
            nowSec(),
            botId
          );
          continue;
        }

        await db.run(
          "UPDATE bot_configs SET status = 'running', last_error = NULL, last_heartbeat_at = ? WHERE id = ?",
          nowSec(),
          botId
        );

        const updates = (Array.isArray(resp.result) ? resp.result : []) as TelegramUpdate[];
        for (const u of updates) {
          pollOffsets.set(botId, u.update_id + 1);
          await handleBotUpdate(
            botId,
            ownerUserId,
            token,
            String(bot.welcome_message || ''),
            String(bot.support_contact || ''),
            u
          ).catch(() => undefined);
        }
      }
    } catch {
      // Keep polling worker alive
    } finally {
      ticking = false;
    }
  }, 4000);
}
