// ============================================================
// CulinaryOS — Google Cast helpers (Phase 1: menu board)
// Pure, dependency-free helpers shared by the display receiver,
// the admin sender control, and the display cast CLI.
// Cast hardware behavior is NOT verified here; see docs/CAST_MENU_BOARD.md
// for the mandatory physical acceptance trial.
// ============================================================

/** Custom Cast message namespace for CulinaryOS board control. */
export const CAST_BOARD_NAMESPACE = 'urn:x-cast:com.culinaryos.board';

/** Placeholder until the operator registers a receiver with Google. */
export const CAST_PLACEHOLDER_APP_ID = 'CULINARYOS_CAST_APP_ID_UNREGISTERED';

/** Boards supported by the Cast receiver in this phase. */
export type CastBoard = 'menu';

export const CAST_SUPPORTED_BOARDS: readonly CastBoard[] = ['menu'];

function readQueryParam(name: string): string | undefined {
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const value = new URLSearchParams(window.location.search).get(name);
      if (value && value.length > 0) return value;
    }
  } catch {
    // ignore
  }
  return undefined;
}

function readViteEnv(name: string): string | undefined {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const value = env?.[name];
    if (typeof value === 'string' && value.length > 0) return value;
  } catch {
    // ignore (non-Vite runtimes)
  }
  return undefined;
}

/**
 * Resolve the Cast receiver application ID.
 * Precedence: explicit argument > ?appId= query > VITE_CAST_APP_ID > placeholder.
 * The placeholder keeps builds working but cannot start a real Cast session.
 */
export function resolveCastAppId(explicit?: string): string {
  if (explicit && explicit.length > 0) return explicit;
  return readQueryParam('appId') ?? readViteEnv('VITE_CAST_APP_ID') ?? CAST_PLACEHOLDER_APP_ID;
}

/** True only when an operator registered a real Cast receiver application ID. */
export function hasRegisteredCastAppId(appId: string): boolean {
  return appId.length > 0 && appId !== CAST_PLACEHOLDER_APP_ID;
}

/**
 * Pilot flag for manager-facing Cast sender controls.
 * Explicit opt-in: only the string 'true' (case-insensitive) enables it.
 */
export function isCastPilotEnabled(explicit?: string): boolean {
  const value = explicit ?? readQueryParam('cast') ?? readViteEnv('VITE_CAST_ENABLED') ?? '';
  return value.trim().toLowerCase() === 'true';
}

/**
 * Build the receiver URL for a board. The receiver page doubles as a plain
 * browser URL (direct display / self-hosters) and as the Cast receiver target.
 */
export function buildCastReceiverUrl(
  displayBaseUrl: string,
  board: CastBoard,
  opts: { api?: string; tenant?: string; appId?: string } = {}
): string {
  if (!CAST_SUPPORTED_BOARDS.includes(board)) {
    throw new Error(`Unsupported Cast board '${board}'. Supported: ${CAST_SUPPORTED_BOARDS.join(', ')}`);
  }
  const base = displayBaseUrl.replace(/\/$/, '');
  const params = new URLSearchParams();
  params.set('board', board);
  if (opts.api) params.set('api', opts.api);
  if (opts.tenant) params.set('tenant', opts.tenant);
  if (opts.appId) params.set('appId', opts.appId);
  return `${base}/cast/receiver?${params.toString()}`;
}

/**
 * Load an external Cast SDK script exactly once. Resolves true when the
 * global it provides is present, false when the load fails or is blocked
 * (offline site, CSP) so callers can fall back to direct display mode.
 */
const loadedScripts = new Set<string>();

export function loadCastScript(src: string, globalName: 'cast' | 'chrome'): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  const w = window as unknown as Record<string, unknown>;
  if (w[globalName]) return Promise.resolve(true);
  if (loadedScripts.has(src)) {
    return Promise.resolve(Boolean(w[globalName]));
  }
  loadedScripts.add(src);
  return new Promise((resolve) => {
    const fail = () => {
      // Allow a later retry after transient failures (C05r NIT).
      loadedScripts.delete(src);
      resolve(false);
    };
    try {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => {
        if ((window as unknown as Record<string, unknown>)[globalName]) {
          resolve(true);
        } else {
          fail();
        }
      };
      script.onerror = () => fail();
      document.head.appendChild(script);
    } catch {
      fail();
    }
  });
}

export const CAST_SENDER_SDK_SRC =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
export const CAST_RECEIVER_SDK_SRC =
  'https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js';
