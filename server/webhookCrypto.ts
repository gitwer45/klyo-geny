import crypto from 'node:crypto';

export function signGenyWebhookPayload(secret: string, timestampSec: number, rawBody: string | Buffer): string {
  const hmac = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.`)
    .update(rawBody)
    .digest('hex');
  return `t=${timestampSec},v1=${hmac}`;
}

export function verifyGenySignature(
  secret: string,
  header: string | undefined,
  rawBody: Buffer | string,
  nowEpochSec: number = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !header) return false;
  const parts: Record<string, string> = {};
  for (const segment of String(header).split(',')) {
    const idx = segment.indexOf('=');
    if (idx > 0) {
      parts[segment.slice(0, idx).trim()] = segment.slice(idx + 1).trim();
    }
  }
  const t = Number(parts.t);
  if (!parts.t || !parts.v1 || !Number.isFinite(t)) return false;
  if (Math.abs(nowEpochSec - t) > 300) return false;

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${parts.t}.`)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(parts.v1, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
