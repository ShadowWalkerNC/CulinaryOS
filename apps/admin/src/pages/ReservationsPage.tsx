import React, { useState, useEffect, useCallback } from 'react';
import {
  Button,
  Card,
  Badge,
  Input,
  Label,
  CheckCircle2,
  AlertCircle,
  Plus,
  X,
  RefreshCw,
  Users,
} from '@culinaryos/ui';
import { apiHeaders, getApiBase } from '@culinaryos/shared';

const API = getApiBase();

interface Reservation {
  id: string;
  guest_name?: string;
  guestName?: string;
  party_size?: number;
  partySize?: number;
  reservation_time?: string;
  reservationTime?: string;
  status: string;
  table_id?: string;
  tableId?: string;
  tableNumber?: string;
  notes?: string;
}

function guestOf(r: Reservation): string {
  return r.guest_name ?? r.guestName ?? 'Guest';
}

function partyOf(r: Reservation): number {
  return r.party_size ?? r.partySize ?? 2;
}

function timeOf(r: Reservation): string {
  return r.reservation_time ?? r.reservationTime ?? '';
}

function tableOf(r: Reservation): string {
  return r.table_id ?? r.tableId ?? r.tableNumber ?? '—';
}

function nextStatus(status: string): string | null {
  if (status === 'confirmed') return 'seated';
  if (status === 'seated') return 'completed';
  return null;
}

export function ReservationsPage() {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const [guestName, setGuestName] = useState('');
  const [partySize, setPartySize] = useState('2');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [tableId, setTableId] = useState('');
  const [notes, setNotes] = useState('');

  const fetchReservations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/v1/reservations`, { headers: apiHeaders() });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const body = await res.json();
      setReservations(Array.isArray(body?.data) ? body.data : []);
    } catch (err: any) {
      setError(err?.message ?? 'Could not reach the workstation. Showing no cached data.');
      setReservations([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchReservations();
  }, [fetchReservations]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!guestName.trim() || !date || !time) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${API}/v1/reservations`, {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          guest_name: guestName.trim(),
          party_size: Math.max(1, parseInt(partySize || '2', 10)),
          reservation_time: new Date(`${date}T${time}`).toISOString(),
          table_id: tableId.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `Server returned ${res.status}`);
      setNotice(`Reservation confirmed for ${guestName.trim()}.`);
      setGuestName('');
      setPartySize('2');
      setDate('');
      setTime('');
      setTableId('');
      setNotes('');
      setShowCreate(false);
      await fetchReservations();
    } catch (err: any) {
      setError(err?.message ?? 'Reservation was not saved.');
    } finally {
      setCreating(false);
    }
  }

  async function handleAdvance(r: Reservation) {
    const status = nextStatus(r.status);
    if (!status) return;
    setActingId(r.id);
    setError(null);
    try {
      const res = await fetch(`${API}/v1/reservations/${encodeURIComponent(r.id)}/status`, {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ status }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `Server returned ${res.status}`);
      await fetchReservations();
    } catch (err: any) {
      setError(err?.message ?? 'Status was not updated.');
    } finally {
      setActingId(null);
    }
  }

  async function handleCancel(id: string) {
    setActingId(id);
    setError(null);
    try {
      const res = await fetch(`${API}/v1/reservations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: apiHeaders(),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `Server returned ${res.status}`);
      setConfirmCancelId(null);
      await fetchReservations();
    } catch (err: any) {
      setError(err?.message ?? 'Reservation was not cancelled.');
    } finally {
      setActingId(null);
    }
  }

  function statusBadge(status: string) {
    if (status === 'seated') return 'bg-blue-500/15 text-blue-300 border-blue-500/40';
    if (status === 'completed') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
    if (status === 'cancelled') return 'bg-slate-500/15 text-slate-400 border-slate-500/40';
    return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-foreground uppercase tracking-wider">Reservations Book</h1>
          <p className="text-xs text-muted-foreground mt-1 font-medium">
            Showing {reservations.length} booking{reservations.length === 1 ? '' : 's'} on file at the local workstation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void fetchReservations()} className="gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
          <Button type="button" variant="warning" size="sm" onClick={() => setShowCreate((v) => !v)} className="gap-1.5 uppercase">
            <Plus className="w-3.5 h-3.5" />
            <span>New Reservation</span>
          </Button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl border flex items-center justify-between text-xs font-semibold bg-emerald-500/10 border-emerald-500/30 text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <Button variant="link" className="h-auto px-0 py-0 text-inherit min-h-[48px]" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-xl border flex items-center justify-between text-xs font-semibold bg-destructive/10 border-destructive/30 text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="link" className="h-auto px-0 py-0 text-inherit min-h-[48px]" onClick={() => void fetchReservations()}>
            Retry
          </Button>
        </div>
      )}

      {showCreate && (
        <Card className="p-5 space-y-4">
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="res-guest">Guest Name *</Label>
              <Input id="res-guest" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="e.g. Rivera Party" className="mt-1 font-bold" autoFocus />
            </div>
            <div>
              <Label htmlFor="res-party">Party Size *</Label>
              <Input id="res-party" type="number" min={1} value={partySize} onChange={(e) => setPartySize(e.target.value)} className="mt-1 font-mono font-bold" />
            </div>
            <div>
              <Label htmlFor="res-date">Date *</Label>
              <Input id="res-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 font-bold" />
            </div>
            <div>
              <Label htmlFor="res-time">Time *</Label>
              <Input id="res-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-1 font-mono font-bold" />
            </div>
            <div>
              <Label htmlFor="res-table">Table (optional)</Label>
              <Input id="res-table" value={tableId} onChange={(e) => setTableId(e.target.value)} placeholder="e.g. T12" className="mt-1 font-bold" />
            </div>
            <div>
              <Label htmlFor="res-notes">Notes (optional)</Label>
              <Input id="res-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="High chair, allergies..." className="mt-1" />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="warning" disabled={creating || !guestName.trim() || !date || !time} isLoading={creating} className="w-full uppercase tracking-wider">
                Confirm Reservation
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-0 overflow-hidden">
        {loading ? (
          <p className="text-xs text-muted-foreground font-bold text-center py-10">Loading reservations from the workstation…</p>
        ) : error ? (
          <p className="text-xs text-muted-foreground font-bold text-center py-10">The book could not be loaded.</p>
        ) : reservations.length === 0 ? (
          <p className="text-xs text-muted-foreground font-bold text-center py-10">
            No reservations on file. Create the first booking above.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {reservations.map((r) => {
              const advance = nextStatus(r.status);
              const confirming = confirmCancelId === r.id;
              const busy = actingId !== null;
              return (
                <div key={r.id} className="p-4 flex flex-col md:flex-row md:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-foreground truncate">{guestOf(r)}</span>
                      <Badge variant="outline" className={`text-[10px] font-black uppercase ${statusBadge(r.status)}`}>
                        {r.status}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-semibold mt-1 flex items-center gap-1.5 flex-wrap">
                      <Users className="w-3 h-3" />
                      <span>Party of {partyOf(r)}</span>
                      <span>•</span>
                      <span className="font-mono">{timeOf(r) ? new Date(timeOf(r)).toLocaleString() : 'Unscheduled'}</span>
                      <span>•</span>
                      <span>Table {tableOf(r)}</span>
                    </p>
                    {r.notes && <p className="text-[11px] text-muted-foreground italic mt-0.5 truncate">{r.notes}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {advance && !confirming && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        isLoading={busy}
                        onClick={() => void handleAdvance(r)}
                        className="uppercase min-h-[48px]"
                      >
                        Mark {advance}
                      </Button>
                    )}
                    {!confirming ? (
                      r.status !== 'cancelled' && r.status !== 'completed' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirmCancelId(r.id)}
                          className="uppercase min-h-[48px] text-destructive border-destructive/30"
                        >
                          Cancel
                        </Button>
                      )
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmCancelId(null)}
                          className="uppercase min-h-[48px]"
                        >
                          Keep
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          isLoading={busy}
                          onClick={() => void handleCancel(r.id)}
                          className="uppercase min-h-[48px]"
                        >
                          Confirm Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
