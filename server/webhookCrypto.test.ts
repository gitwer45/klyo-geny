import test from 'node:test';
import assert from 'node:assert/strict';
import { signGenyWebhookPayload, verifyGenySignature } from './webhookCrypto.ts';

test('verifyGenySignature accepts valid signature within 5 minute window', () => {
  const secret = 'whsec_test_secret_123456';
  const now = 1763020090;
  const body = Buffer.from('{"id":"evt_1","type":"order.succeeded"}', 'utf8');
  const header = signGenyWebhookPayload(secret, now, body);

  assert.equal(verifyGenySignature(secret, header, body, now + 100), true);
  assert.equal(verifyGenySignature(secret, header, body, now + 301), false);
  assert.equal(verifyGenySignature(secret, header, Buffer.from('{"id":"evt_2"}', 'utf8'), now), false);
  assert.equal(verifyGenySignature('whsec_wrong', header, body, now), false);
});
