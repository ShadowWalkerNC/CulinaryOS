import { useState, useEffect, useRef } from 'react';
import { usePOSStore } from '../lib/store';
import {
  flushDurableQueue,
  migrateLegacyQueueToDurable,
  getPosDeviceId,
  apiHeaders,
  getApiBase,
} from '@culinaryos/shared';

export type ConnectionStatusState = 'connecting' | 'live' | 'error';

/**
 * Live connectivity state + offline-queue flush driver. The header pills read
 * this hook; there is no separate LIVE badge (single honest indicator).
 */
export function useConnectionStatus(): ConnectionStatusState {
  const tenantId = usePOSStore((s) => s.tenantId);
  const [status, setStatus] = useState<ConnectionStatusState>('connecting');
  const flushing = useRef(false);

  async function flushPending() {
    if (flushing.current) return;
    flushing.current = true;
    try {
      // Tenant/device-partitioned durable queue (R4/P4a). A device-ID
      // failure skips this attempt; the queue is preserved for the next.
      let deviceId: string;
      try {
        deviceId = getPosDeviceId();
      } catch {
        return;
      }
      const scope = { tenantId, deviceId };
      // Best-effort safe legacy migration: failures preserve the legacy
      // original for a later retry and never block the durable flush.
      try {
        await migrateLegacyQueueToDurable(scope);
      } catch {
        // keep legacy for next attempt
      }
      // Durable flush acks only submitted known IDs for this tenant and
      // never submits card-like rows; failures preserve the queue.
      await flushDurableQueue(scope, getApiBase(), apiHeaders(tenantId));
    } catch {
      // keep queue for next attempt
    } finally {
      flushing.current = false;
    }
  }

  useEffect(() => {
    const onOnline = () => {
      setStatus('live');
      flushPending();
    };
    const onOffline = () => setStatus('error');

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (!navigator.onLine) setStatus('error');

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [tenantId]);

  useEffect(() => {
    // Native only: no presence channel. Flush the durable queue when the
    // browser is online; the order/ticket polls report server reachability.
    if (navigator.onLine) {
      setStatus('live');
      flushPending();
    } else {
      setStatus('error');
    }
  }, [tenantId]);

  return status;
}
