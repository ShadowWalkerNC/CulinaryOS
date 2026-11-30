// ============================================================
// CulinaryOS — Google Cast Receiver: Menu Board (Phase 1)
// Doubles as a plain browser URL (direct display / self-hosters) and as
// the Cast CAF receiver target. Pilot scope: menu board only.
// Cast hardware behavior is UNVERIFIED — see docs/CAST_MENU_BOARD.md
// for the mandatory physical acceptance trial before production use.
// ============================================================

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { DisplayClient } from '@culinaryos/display';
import {
  CAST_BOARD_NAMESPACE,
  CAST_RECEIVER_SDK_SRC,
  hasRegisteredCastAppId,
  loadCastScript,
  resolveCastAppId,
} from '@culinaryos/shared';
import { MenuBoard } from '../components/MenuBoard';

export const CastReceiverView: React.FC = () => {
  const [data, setData] = useState<any>({ categories: [], specialItem: null, updatedAt: null });
  const [online, setOnline] = useState<boolean>(true);
  const [castConnected, setCastConnected] = useState<boolean>(false);
  const client = useMemo(() => new DisplayClient(), []);
  const appId = useMemo(() => resolveCastAppId(), []);

  const loadData = useCallback(async () => {
    try {
      const res = await client.fetchProjection('guest', 'menu', 'culinaryos');
      setData(res);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, [client]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 15000);

    // Bring up the CAF receiver when the SDK loads; otherwise this page
    // simply runs as a direct browser display.
    let cancelled = false;
    void loadCastScript(CAST_RECEIVER_SDK_SRC, 'cast').then((ready) => {
      if (cancelled || !ready) return;
      try {
        const w = window as unknown as Record<string, any>;
        const context = w.cast?.framework?.CastReceiverContext?.getInstance?.();
        if (!context) return;
        context.addCustomMessageListener?.(CAST_BOARD_NAMESPACE, (event: any) => {
          // Phase 1 serves the menu board only; the sender may re-point the feed.
          // Sender input is untrusted: accept http(s) URLs only, never persist
          // anything else (C05r RISK: untrusted-feed redirect).
          const incoming = event?.data;
          if (typeof incoming?.api === 'string' && incoming.api.length > 0) {
            try {
              const parsed = new URL(incoming.api);
              if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                client.setApiBase(parsed.toString().replace(/\/$/, ''));
                void loadData();
              }
            } catch {
              // ignore malformed sender URLs; keep the current feed
            }
          }
        });
        context.addEventListener?.(
          w.cast?.framework?.system?.EventType?.SENDER_CONNECTED,
          () => setCastConnected(true)
        );
        context.addEventListener?.(
          w.cast?.framework?.system?.EventType?.SENDER_DISCONNECTED,
          () => setCastConnected(false)
        );
        context.start?.();
        // Connection state comes only from SENDER_CONNECTED events below;
        // never assume a sender from a started receiver (C05r NIT).
      } catch {
        // Receiver init is best-effort; direct display mode continues.
      }
    });

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [client, loadData]);

  const registered = hasRegisteredCastAppId(appId);

  return (
    <div className="relative min-h-screen">
      <MenuBoard
        categories={data.categories || []}
        specialItem={data.specialItem || null}
        updatedAt={data.updatedAt || null}
        online={online}
      />
      {/* Receiver status ribbon */}
      <div className="fixed bottom-2 right-3 text-[11px] font-sans text-slate-500 flex items-center gap-2">
        <span>{castConnected ? '● Cast connected' : '○ Direct display'}</span>
        {!registered && <span title="Set ?appId= or VITE_CAST_APP_ID">(unregistered app id)</span>}
      </div>
    </div>
  );
};
