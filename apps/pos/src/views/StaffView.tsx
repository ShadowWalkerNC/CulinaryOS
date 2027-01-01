import { useState, useEffect, useCallback } from 'react';
import { pinLogin } from '@culinaryos/auth';
import { getApiBase } from '@culinaryos/shared';
import { usePOSStore } from '../lib/store';
import { UserCheck, ShieldCheck, Lock, Button } from '@culinaryos/ui';

export function StaffView() {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setEmployee = usePOSStore((s) => s.setEmployee);
  const tenantId = usePOSStore((s) => s.tenantId);

  function handleKeyPress(num: string) {
    if (pin.length < 4) {
      setPin((prev) => (prev.length < 4 ? prev + num : prev));
      setError(null);
    }
  }

  function handleClear() {
    setPin('');
    setError(null);
  }

  const handleLogin = useCallback(async (inputPin?: string) => {
    const targetPin = inputPin || pin;
    if (targetPin.length < 4 || busy) return;
    setBusy(true);
    setError(null);
    const result = await pinLogin({
      pin: targetPin,
      tenantId,
      apiBase: getApiBase(),
    });
    setBusy(false);
    if (!result.ok || !result.session?.tenantId?.trim() || !result.session.userId || !result.session.accessToken) {
      setError(result.error ?? 'Invalid PIN');
      setPin('');
      return;
    }
    setEmployee({
      tenantId: result.session.tenantId,
      name: result.session.displayName ?? 'Staff',
      role: result.session.role,
      userId: result.session.userId,
      accessToken: result.session.accessToken,
      clockedInAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  }, [pin, busy, tenantId, setEmployee]);

  // Auto-submit when 4 digits entered
  useEffect(() => {
    if (pin.length === 4) {
      void handleLogin(pin);
    }
  }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key >= '0' && e.key <= '9') {
        if (pin.length < 4) {
          setPin((prev) => prev + e.key);
          setError(null);
        }
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter') {
        if (pin.length >= 4) void handleLogin(pin);
      } else if (e.key === 'Escape') {
        setPin('');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pin, handleLogin]);

  return (
    <div className="flex flex-col items-center justify-center h-full bg-[#090D16] text-slate-100 animate-fadeIn p-6">
      <div className="bg-[#121824] border border-[#263248] rounded-3xl p-8 max-w-md w-full shadow-2xl text-center space-y-6">
        <div>
          <span className="font-black text-xs tracking-wider text-amber-400 uppercase block">
            Amber OS POS Terminal
          </span>
          <h2 className="text-2xl font-black text-white mt-1">Enter Employee PIN</h2>
          <p className="text-xs text-slate-400 mt-1 font-bold">
            Enter your 4-digit security PIN to unlock the station.
          </p>
        </div>

        {/* PIN Indicators */}
        <div className="flex justify-center gap-4 py-2">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`w-5 h-5 rounded-full border-2 transition-all ${
                pin.length > idx
                  ? 'bg-amber-500 border-amber-400 scale-110 shadow-sm shadow-amber-500/40'
                  : 'border-[#263248] bg-[#1A2233]'
              }`}
            />
          ))}
        </div>

        {error && <p className="text-xs font-bold text-red-400 animate-pulse">{error}</p>}
        {busy && <p className="text-xs font-bold text-amber-400">Verifying credentials…</p>}

        {/* Fast Helper Demo Buttons — aligned with LocalStore roles (1234 Owner, 5678 Server) */}
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleLogin('1234')}
            className="flex-1 bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300 gap-2"
          >
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span>Owner (1234)</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleLogin('5678')}
            className="flex-1 bg-[#1A2233] hover:bg-[#1E283D] border-[#263248] text-slate-200 gap-2"
          >
            <UserCheck className="w-4 h-4 text-emerald-400" />
            <span>Server (5678)</span>
          </Button>
        </div>

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
            <Button
              key={num}
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => handleKeyPress(num)}
              className="h-16 rounded-2xl text-2xl font-black bg-[#1A2233] hover:bg-[#1E283D] border-[#263248] text-white"
            >
              {num}
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={handleClear}
            disabled={busy}
            className="h-16 rounded-2xl text-xs font-black uppercase bg-[#1A2233] hover:bg-rose-950/60 border-[#263248] text-rose-400 hover:text-rose-300"
          >
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => handleKeyPress('0')}
            className="h-16 rounded-2xl text-2xl font-black bg-[#1A2233] hover:bg-[#1E283D] border-[#263248] text-white"
          >
            0
          </Button>
          <Button
            type="button"
            variant="brand"
            disabled={busy || pin.length < 4}
            onClick={() => void handleLogin()}
            className="h-16 rounded-2xl text-xs font-black uppercase bg-amber-500 hover:bg-amber-400 border-amber-500 text-[#090D16]"
          >
            Unlock
          </Button>
        </div>
      </div>
    </div>
  );
}
