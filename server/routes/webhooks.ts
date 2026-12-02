import { Router } from 'express';
import { db, nowSec } from '../db.ts';
import { verifyGenySignature } from '../webhookCrypto.ts';
import { getSandboxWebhookSecret, registerSandboxWebhookDispatcher } from '../genySandbox.ts';
import { isRemoteGenyConfigured, reconcileOrderFromGeny } from '../genyClient.ts';
import { publishKlyoEvent } from '../realtime.ts';

const router = Router();

export async function processGenyWebhook(
  rawBody: Buffer,
  headers: Record<string, string | undefined>
): Promise<{ status: number; body?: Record<string, unknown> }> {
  const secret = isRemoteGenyConfigured()
    ? process.env.GENY_WEBHOOK_SECRET?.trim() || ''
    : await getSandboxWebhookSecret();

  const signatureHeader = headers['geny-signature'] || headers['luna-signature'];
  const valid = verifyGenySignature(secret, signatureHeader, rawBody);

  if (!valid) {
    return { status: 400 };
  }

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
  } catch {
    return { status: 400 };
  }

  const eventId = String(headers['geny-event-id'] || headers['luna-event-id'] || event.id || '');
  const eventType = String(headers['geny-event-type'] || headers['luna-event-type'] || event.type || '');
  if (!eventId || !eventType) {
    return { status: 400 };
  }

  const data = (event.data || {}) as Record<string, unknown>;
  const dataObject = (data.object || {}) as Record<string, unknown>;
  const orderRef = dataObject.order_ref ? String(dataObject.order_ref) : null;
  const livemode = event.livemode ? 1 : 0;
  const now = nowSec();

  // Deduplicate on Geny-Event-Id / Luna-Event-Id
  const existing = await db.get('SELECT id FROM webhook_events WHERE geny_event_id = ?', eventId);
  if (existing) {
    return { status: 204 };
  }

  const sanitizedSummary = JSON.stringify({
    type: eventType,
    order_ref: orderRef,
    status: dataObject.status ?? null,
    amount: dataObject.amount ?? null,
  });

  await db.run(
    `INSERT INTO webhook_events (
      geny_event_id, event_type, order_ref, livemode, signature_valid,
      processing_status, payload_summary, received_at
    ) VALUES (?, ?, ?, ?, 1, 'queued', ?, ?)`,
    eventId,
    eventType,
    orderRef,
    livemode,
    sanitizedSummary,
    now
  );

  publishKlyoEvent({
    type: 'webhook.received',
    order_ref: orderRef || undefined,
  });

  // Asynchronous reconciliation per Geny spec (fast 2xx first, fetch GET /orders/{order_ref} after)
  setImmediate(async () => {
    try {
      if (orderRef && eventType.startsWith('order.')) {
        await reconcileOrderFromGeny(orderRef);
      }
      await db.run(
        "UPDATE webhook_events SET processing_status = 'processed', processed_at = ? WHERE geny_event_id = ?",
        nowSec(),
        eventId
      );
      publishKlyoEvent({
        type: 'webhook.received',
        order_ref: orderRef || undefined,
      });
    } catch {
      await db.run(
        "UPDATE webhook_events SET processing_status = 'error', processed_at = ? WHERE geny_event_id = ?",
        nowSec(),
        eventId
      );
      publishKlyoEvent({
        type: 'webhook.received',
        order_ref: orderRef || undefined,
      });
    }
  });

  return { status: 204 };
}

// Wire sandbox webhooks directly into the exact same verification & reconciliation pipeline
registerSandboxWebhookDispatcher(async ({ headers, rawBody }) => {
  const result = await processGenyWebhook(Buffer.from(rawBody, 'utf8'), headers);
  return result.status;
});

router.post('/geny', async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');

  const normalizedHeaders: Record<string, string | undefined> = {
    'geny-signature': req.get('Geny-Signature') || req.get('Luna-Signature'),
    'luna-signature': req.get('Luna-Signature'),
    'geny-event-id': req.get('Geny-Event-Id') || req.get('Luna-Event-Id'),
    'luna-event-id': req.get('Luna-Event-Id'),
    'geny-event-type': req.get('Geny-Event-Type') || req.get('Luna-Event-Type'),
    'luna-event-type': req.get('Luna-Event-Type'),
  };

  const result = await processGenyWebhook(rawBody, normalizedHeaders);
  res.sendStatus(result.status);
});

export default router;
