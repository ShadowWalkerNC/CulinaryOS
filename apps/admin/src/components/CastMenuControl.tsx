// ============================================================
// CulinaryOS Admin — Google Cast Menu-Board Sender (Pilot)
// Manager casts the published menu to one Cast-capable TV from
// desktop Chrome. Rendered ONLY when VITE_CAST_ENABLED=true.
// Cast hardware behavior is UNVERIFIED — see docs/CAST_MENU_BOARD.md.
// ============================================================

import React, { useEffect, useMemo, useState } from 'react';
import { Cast, Square, AlertTriangle } from 'lucide-react';
import {
  CAST_BOARD_NAMESPACE,
  CAST_SENDER_SDK_SRC,
  buildCastReceiverUrl,
  hasRegisteredCastAppId,
  isCastPilotEnabled,
  loadCastScript,
  resolveCastAppId,
} from '@culinaryos/shared';

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'google-cast-launcher': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
    }
  }
}

interface Props {
  displayBaseUrl: string;
  apiBaseUrl: string;
}

type SdkState = 'loading' | 'ready' | 'unavailable';

export function CastMenuControl({ displayBaseUrl, apiBaseUrl }: Props) {
  const enabled = useMemo(() => isCastPilotEnabled(), []);
  const appId = useMemo(() => resolveCastAppId(), []);
  const registered = hasRegisteredCastAppId(appId);
  const [sdkState, setSdkState] = useState<SdkState>('loading');
  const [sessionActive, setSessionActive] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const receiverUrl = useMemo(
    () => buildCastReceiverUrl(displayBaseUrl, 'menu', { api: apiBaseUrl, appId }),
    [displayBaseUrl, apiBaseUrl, appId]
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadCastScript(CAST_SENDER_SDK_SRC, 'cast').then((ready) => {
      if (cancelled) return;
      if (!ready) {
        setSdkState('unavailable');
        return;
      }
      try {
        const w = window as unknown as Record<string, any>;
        const framework = w.cast?.framework;
        const chromeCast = w.chrome?.cast;
        framework?.CastContext?.getInstance?.()?.setOptions?.({
          receiverApplicationId: registered ? appId : undefined,
          autoJoinPolicy: chromeCast?.AutoJoinPolicy?.ORIGIN_SCOPED,
        });
        const context = framework?.CastContext?.getInstance?.();
        const session = context?.getCurrentSession?.();
        if (session) {
          setSessionActive(true);
          setDeviceName(session?.getCastDevice?.()?.friendlyName ?? '');
        }
        context?.addEventListener?.(
          framework?.CastContextEventType?.SESSION_STATE_CHANGED,
          (event: any) => {
            const started =
              event?.sessionState === framework?.SessionState?.SESSION_STARTED;
            const ended =
              event?.sessionState === framework?.SessionState?.SESSION_ENDED ||
              event?.sessionState === framework?.SessionState?.NO_SESSION;
            if (started) {
              const current = context?.getCurrentSession?.();
              setSessionActive(true);
              setDeviceName(current?.getCastDevice?.()?.friendlyName ?? '');
            } else if (ended) {
              setSessionActive(false);
              setDeviceName('');
            }
          }
        );
        setSdkState('ready');
      } catch (err) {
        setSdkState('unavailable');
        setError(err instanceof Error ? err.message : 'Cast SDK init failed');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, appId, registered]);

  if (!enabled) return null;

  async function handleStart() {
    setError(null);
    if (!registered) {
      setError('Register a Cast receiver application ID first (VITE_CAST_APP_ID).');
      return;
    }
    setBusy(true);
    try {
      const w = window as unknown as Record<string, any>;
      const context = w.cast?.framework?.CastContext?.getInstance?.();
      if (!context) throw new Error('Cast SDK unavailable in this browser. Use desktop Chrome.');
      const session = await context.requestSession();
      await session?.sendMessage?.(CAST_BOARD_NAMESPACE, { board: 'menu', api: apiBaseUrl });
      setSessionActive(true);
      setDeviceName(session?.getCastDevice?.()?.friendlyName ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cast session failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleStop() {
    setError(null);
    setBusy(true);
    try {
      const w = window as unknown as Record<string, any>;
      await w.cast?.framework?.CastContext?.getInstance?.()?.endCurrentSession?.(true);
      setSessionActive(false);
      setDeviceName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop Cast session');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Cast className="w-5 h-5 text-slate-700" />
            Google Cast — Menu Board
            <span className="text-[11px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 px-2 py-0.5 rounded">
              Pilot
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-1 font-mono break-all">{receiverUrl}</p>
        </div>
        <div className="flex items-center gap-3">
          <google-cast-launcher className="w-12 h-12 min-h-[48px] min-w-[48px] cursor-pointer" />
          <button
            onClick={() => void handleStart()}
            disabled={busy || sdkState !== 'ready' || sessionActive}
            className="min-h-[48px] px-5 bg-slate-900 hover:bg-slate-800 text-amber-400 text-sm font-bold rounded-xl flex items-center gap-2 transition active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Cast className="w-4 h-4" />
            {busy ? 'Working…' : sessionActive ? 'Casting' : 'Cast Menu'}
          </button>
          <button
            onClick={() => void handleStop()}
            disabled={busy || !sessionActive}
            className="min-h-[48px] px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold rounded-xl flex items-center gap-2 transition active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Square className="w-4 h-4" />
            Stop
          </button>
        </div>
      </div>

      <div className="mt-3 text-xs font-semibold flex items-center gap-2 flex-wrap">
        <span
          className={
            sessionActive
              ? 'text-emerald-700'
              : sdkState === 'ready'
              ? 'text-slate-600'
              : 'text-amber-700'
          }
        >
          {sessionActive
            ? `● Casting to ${deviceName || 'TV'}`
            : sdkState === 'loading'
            ? '○ Loading Cast SDK…'
            : sdkState === 'unavailable'
            ? '○ Cast SDK unavailable (desktop Chrome + network required)'
            : '○ Idle — pick a TV from the Cast picker'}
        </span>
        {!registered && (
          <span className="inline-flex items-center gap-1 text-amber-700">
            <AlertTriangle className="w-3.5 h-3.5" />
            Unregistered app ID — sessions will fail until VITE_CAST_APP_ID is set
          </span>
        )}
      </div>

      {error && (
        <div className="mt-3 p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold">
          {error}
        </div>
      )}
    </div>
  );
}
