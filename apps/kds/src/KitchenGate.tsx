import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react';
import { authHeaders, pinLogin } from '@culinaryos/auth';
import { apiHeaders, getApiBase } from '@culinaryos/shared';

interface KitchenAccess {
  headers: typeof apiHeaders;
  native: boolean;
  lock?: (denied?: boolean) => void;
}

const KitchenContext = createContext<KitchenAccess>({ headers: apiHeaders, native: false });
export const useKitchen = () => useContext(KitchenContext);

// Each KDS window owns a memory-only session. Never borrow or replace a POS token.
export function KitchenGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<KitchenAccess | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lockStatus, setLockStatus] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = event.currentTarget.elements.namedItem('pin') as HTMLInputElement;
    const pin = input.value;
    input.value = '';
    setBusy(true);
    setError('');
    setLockStatus('');
    try {
      const apiBase = getApiBase();
      const { session, native } = await pinLogin({
        pin, apiBase, tenantId: import.meta.env.VITE_TENANT_ID ?? '', persist: false,
      });
      if (!session?.userId || !session.accessToken || !session.tenantId?.trim()) {
        setError('Could not sign in. Check the PIN and station connection.');
        return;
      }
      const { tenantId, accessToken } = session;
      const headers = () => authHeaders(tenantId, { accessToken });
      // PIN login proves identity. Only the station API can grant kitchen access.
      const res = await fetch(`${apiBase}/v1/kds/tickets`, {
        headers: headers(), cache: 'no-store', signal: AbortSignal.timeout(10000),
      });
      if (res.status === 401 || res.status === 403) {
        setError('Kitchen access denied.');
        return;
      }
      if (!res.ok || !Array.isArray((await res.json())?.data)) {
        setError('Cannot verify kitchen access. Try again.');
        return;
      }
      setAccess({
        headers, native: native === true,
        async lock(denied) {
          setAccess(null);
          if (denied) {
            setError('Kitchen access denied. Sign in again.');
            return;
          }
          if (!native) {
            setLockStatus('Kitchen locked on this device.');
            return;
          }
          setBusy(true);
          setLockStatus('Kitchen locked. Signing out on the server…');
          let confirmed = false;
          try {
            const result = await fetch(`${apiBase}/v1/kds/session/revoke`, {
              method: 'POST', headers: headers(), cache: 'no-store', redirect: 'error',
              signal: AbortSignal.timeout(5000),
            });
            if (result.ok) {
              const body = await result.json();
              confirmed = body?.ok === true && body.data?.revoked === true;
            }
          } catch {
            // Loss of connectivity or an acknowledgement cannot prove revocation.
          } finally {
            setLockStatus(confirmed
              ? 'Kitchen locked. Server sign-out confirmed.'
              : 'Kitchen locked locally. Server sign-out unconfirmed.');
            setBusy(false);
          }
        },
      });
    } catch {
      setError('Cannot verify kitchen access. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (access) return <KitchenContext.Provider value={access}>{children}</KitchenContext.Provider>;
  return (
    <main className="min-h-screen bg-black text-white grid place-items-center p-6">
      <form onSubmit={signIn} className="w-full max-w-sm grid gap-4">
        <h1 className="text-2xl font-bold">Kitchen sign-in</h1>
        {lockStatus && <p role="status" className="text-amber-300">{lockStatus}</p>}
        <label htmlFor="kitchen-pin" className="font-semibold">Kitchen PIN</label>
        <input id="kitchen-pin" name="pin" type="password" autoComplete="off" inputMode="numeric"
          pattern="[0-9]{4,8}" required maxLength={8} disabled={busy} autoFocus
          className="min-h-16 rounded-xl bg-slate-900 border border-slate-400 p-3 text-2xl focus-visible:ring-2 focus-visible:ring-amber-400" />
        {error && <p role="alert" className="text-amber-300">{error}</p>}
        <button type="submit" disabled={busy} aria-busy={busy}
          className="min-h-16 rounded-xl bg-amber-400 text-black font-bold hover:bg-amber-300 focus-visible:ring-2 focus-visible:ring-white active:scale-[0.97] disabled:opacity-50">
          {busy ? (lockStatus ? 'Signing out…' : 'Signing in…') : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
