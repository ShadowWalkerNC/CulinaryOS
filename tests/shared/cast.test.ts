import { describe, expect, it } from 'bun:test';
import {
  CAST_PLACEHOLDER_APP_ID,
  buildCastReceiverUrl,
  hasRegisteredCastAppId,
  isCastPilotEnabled,
  resolveCastAppId,
} from '../../packages/shared/src/cast.ts';

describe('Cast helpers (Phase 1 menu board)', () => {
  it('resolves an explicit app id first, placeholder when unconfigured', () => {
    expect(resolveCastAppId('ABCDEF12')).toBe('ABCDEF12');
    // NOTE: import.meta.env is undefined under node, so the VITE_ middle
    // path is browser-only and asserted by code inspection (C05r NIT).
    expect(resolveCastAppId()).toBe(CAST_PLACEHOLDER_APP_ID);
  });

  it('prefers ?appId= and ?cast= query params over env defaults', () => {
    const previousWindow = (globalThis as any).window;
    try {
      (globalThis as any).window = { location: { search: '?appId=QUERYAPP1&cast=true' } };
      expect(resolveCastAppId()).toBe('QUERYAPP1');
      expect(isCastPilotEnabled()).toBe(true);
      (globalThis as any).window = { location: { search: '' } };
      expect(resolveCastAppId()).toBe(CAST_PLACEHOLDER_APP_ID);
      expect(isCastPilotEnabled()).toBe(false);
    } finally {
      if (previousWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = previousWindow;
    }
  });

  it('detects registered vs placeholder app ids', () => {
    expect(hasRegisteredCastAppId(CAST_PLACEHOLDER_APP_ID)).toBe(false);
    expect(hasRegisteredCastAppId('')).toBe(false);
    expect(hasRegisteredCastAppId('ABCDEF12')).toBe(true);
  });

  it('keeps the pilot flag off unless explicitly enabled', () => {
    expect(isCastPilotEnabled()).toBe(false);
    expect(isCastPilotEnabled('false')).toBe(false);
    expect(isCastPilotEnabled('TRUE')).toBe(true);
    expect(isCastPilotEnabled('true')).toBe(true);
  });

  it('builds receiver URLs with board scope and optional params', () => {
    expect(buildCastReceiverUrl('http://tv.local:5181/', 'menu')).toBe(
      'http://tv.local:5181/cast/receiver?board=menu'
    );
    expect(
      buildCastReceiverUrl('http://tv.local:5181', 'menu', {
        api: 'http://api.local:3000',
        tenant: 't-1',
        appId: 'ABCDEF12',
      })
    ).toBe(
      'http://tv.local:5181/cast/receiver?board=menu&api=http%3A%2F%2Fapi.local%3A3000&tenant=t-1&appId=ABCDEF12'
    );
  });

  it('rejects unsupported boards instead of building a dead URL', () => {
    expect(() => buildCastReceiverUrl('http://tv.local:5181', 'pickup' as never)).toThrow(
      /Unsupported Cast board/
    );
  });
});
