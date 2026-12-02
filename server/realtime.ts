import crypto from 'node:crypto';
import type { Response } from 'express';
import type { KlyoRealtimeEvent, UserRole } from '../src/shared/types.ts';

interface SseClient {
  id: string;
  userId: number;
  role: UserRole;
  res: Response;
}

const clients = new Map<string, SseClient>();

function writeSseFrame(res: Response, event: KlyoRealtimeEvent): void {
  if (res.writableEnded) return;
  res.write(`id: ${event.event_id}\n`);
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function registerSseClient(userId: number, role: UserRole, res: Response): string {
  const id = crypto.randomUUID();
  clients.set(id, { id, userId, role, res });

  writeSseFrame(res, {
    event_id: `conn_${id}`,
    type: 'connected',
    timestamp: Math.floor(Date.now() / 1000),
  });

  return id;
}

export function unregisterSseClient(id: string): void {
  clients.delete(id);
}

export function publishKlyoEvent(
  payload: Omit<KlyoRealtimeEvent, 'event_id' | 'timestamp'>
): void {
  const event: KlyoRealtimeEvent = {
    ...payload,
    event_id: `evt_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: Math.floor(Date.now() / 1000),
  };

  for (const client of clients.values()) {
    if (client.res.writableEnded) {
      clients.delete(client.id);
      continue;
    }

    if (event.type === 'notification.created') {
      if (client.userId !== event.reseller_id) continue;
    } else if (event.type === 'webhook.received') {
      if (client.role !== 'super_admin' && client.role !== 'admin') continue;
    } else if (event.type === 'order.updated') {
      const isGlobalAdmin = client.role === 'super_admin' || client.role === 'admin';
      const isTenantOwner =
        (client.role === 'partner_admin' || client.role === 'distributor') &&
        event.tenant_owner_id !== undefined &&
        client.userId === event.tenant_owner_id;
      const isOwner = client.role === 'reseller' && client.userId === event.reseller_id;
      if (!isGlobalAdmin && !isTenantOwner && !isOwner) continue;
    } else if (event.type === 'payout.updated') {
      const isGlobalAdmin = client.role === 'super_admin' || client.role === 'admin';
      const isTenantOwner =
        event.tenant_owner_id !== undefined && client.userId === event.tenant_owner_id;
      if (!isGlobalAdmin && !isTenantOwner) continue;
    }

    try {
      writeSseFrame(client.res, event);
    } catch {
      clients.delete(client.id);
    }
  }
}

export function getActiveSseClientCount(): number {
  return clients.size;
}
