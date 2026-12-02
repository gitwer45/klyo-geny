import { useEffect, useRef, useState } from 'react';
import { getAuthToken } from '../api/client';
import type { KlyoRealtimeEvent } from '../shared/types';

export type RealtimeStreamState = 'connecting' | 'live' | 'reconnecting';

export function useKlyoRealtime(
  enabled: boolean,
  onEvent: (event: KlyoRealtimeEvent) => void
): RealtimeStreamState {
  const [streamState, setStreamState] = useState<RealtimeStreamState>('connecting');
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setStreamState('connecting');
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let activeController: AbortController | null = null;
    let backoffMs = 1500;

    async function connect() {
      if (cancelled) return;
      const token = getAuthToken();
      if (!token) return;

      activeController = new AbortController();
      try {
        const res = await fetch('/api/events/stream', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: activeController.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`SSE status ${res.status}`);
        }

        backoffMs = 1500;
        setStreamState('live');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let separatorIdx = buffer.indexOf('\n\n');
          while (separatorIdx !== -1) {
            const rawBlock = buffer.slice(0, separatorIdx);
            buffer = buffer.slice(separatorIdx + 2);

            const dataLines = rawBlock
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim());

            if (dataLines.length > 0) {
              try {
                const parsed = JSON.parse(dataLines.join('\n')) as KlyoRealtimeEvent;
                onEventRef.current(parsed);
              } catch {
                // Ignore malformed keepalive or partial block
              }
            }
            separatorIdx = buffer.indexOf('\n\n');
          }
        }

        if (!cancelled) {
          throw new Error('SSE stream ended');
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setStreamState('reconnecting');
        const wait = backoffMs;
        backoffMs = Math.min(backoffMs * 2, 15000);
        retryTimer = setTimeout(() => {
          connect();
        }, wait);
      }
    }

    connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (activeController) activeController.abort();
    };
  }, [enabled]);

  return streamState;
}
