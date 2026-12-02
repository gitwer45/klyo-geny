import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../security.ts';
import { registerSseClient, unregisterSseClient } from '../realtime.ts';

const router = Router();

router.get('/stream', requireAuth, (req: AuthenticatedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const clientId = registerSseClient(req.user!.id, req.user!.role, res);

  const heartbeat = setInterval(() => {
    if (res.writableEnded) {
      clearInterval(heartbeat);
      unregisterSseClient(clientId);
      return;
    }
    res.write(': ping\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregisterSseClient(clientId);
  });
});

export default router;
