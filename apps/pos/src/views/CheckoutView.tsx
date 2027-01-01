import { useEffect, useState } from 'react';
import { useOrder, useSeatSplitProgress, useVerifyManagerPin, type SeatCashReceipt } from '../lib/queries';
import { usePOSStore } from '../lib/store';
import { useQueryClient } from '@tanstack/react-query';
import {
  apiHeaders,
  getApiBase,
  enqueueDurableDelta,
  OfflineConflictError,
  flushDurableQueue,
  getPendingDurableQueue,
  markDurableDeltasSynced,
  getPosDeviceId,
  ReceiptPayload,
  calculateDualPricing,
  calculateMultiRateTax,
  loadLocalSettings,
} from '@culinaryos/shared';
import { hardwarePrinter } from '../lib/hardware-printer';
import { CheckoutDrawer } from '../components/CheckoutDrawer';
import {
  CreditCard,
  Smartphone,
  QrCode,
  Banknote,
  Gift,
  CheckCircle2,
  Clock,
  Printer,
  Send,
  Check,
  X,
  Mail,
  MessageSquare,
  Split,
  Usb,
  Bluetooth,
  Wifi,
  KeypadModal,
} from '@culinaryos/ui';

const METHODS = ['card', 'tap', 'scan', 'cash', 'comp'] as const;

export function CheckoutView() {
  const { activeOrderId, setActiveOrder, setView } = usePOSStore();
  const { data: order } = useOrder(activeOrderId);
  const [method, setMethod] = useState<string>('card');
  const [tipPercent, setTipPercent] = useState<number | 'custom'>(0);
  const [customTip, setCustomTip] = useState('0');
  const [customTipModalOpen, setCustomTipModalOpen] = useState(false);
  const [cashTendered, setCashTendered] = useState<string>('');
  const [processing, setProcessing] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const [drawerFeedback, setDrawerFeedback] = useState<{ kicked: boolean; message: string } | null>(null);
  // Local cash/comp records await server reconciliation. Card settlement
  // requires the processor-backed checkout and never uses offline replay.
  const [paymentQueued, setPaymentQueued] = useState(false);
  const [queuedDeltaCount, setQueuedDeltaCount] = useState(0);
  const [receiptSent, setReceiptSent] = useState(false);
  const [receiptChoice, setReceiptChoice] = useState<'none' | 'email' | 'text' | null>(null);
  const [contactInput, setContactInput] = useState('');
  
  // Stripe Terminal Simulator State
  const [stripeSimState, setStripeSimState] = useState<'idle' | 'waiting' | 'authorizing' | 'declined' | 'timeout'>('idle');
  
  // Comp tender requires a verified manager PIN before it can complete
  const [showCompPinModal, setShowCompPinModal] = useState(false);
  const [compPinInput, setCompPinInput] = useState('');
  const [compPinError, setCompPinError] = useState<string | null>(null);
  const [compAuthorizer, setCompAuthorizer] = useState<string | null>(null);
  const { mutateAsync: verifyManagerPin } = useVerifyManagerPin();

  // Split Check Wizard Modal State
  const [showSplitModal, setShowSplitModal] = useState(false);
  const [showCardCheckout, setShowCardCheckout] = useState(false);
  const [selectedSeatFilter, setSelectedSeatFilter] = useState<number | null>(null);
  const [seatReceipt, setSeatReceipt] = useState<SeatCashReceipt | null>(null);
  const [showSplitCancelModal, setShowSplitCancelModal] = useState(false);
  const [splitCancelPin, setSplitCancelPin] = useState('');
  const [splitCancelReason, setSplitCancelReason] = useState('Guest cancelled split check');
  const [splitCancelError, setSplitCancelError] = useState<string | null>(null);
  const [splitCancelDone, setSplitCancelDone] = useState<{ refundedCents: number } | null>(null);

  const qc = useQueryClient();
  // The native split plan requires at least two distinct seats.
  const rawItems = order?.items ?? [];
  const seatTotals: Record<number, number> = {};
  rawItems.forEach((item: any) => {
    const s = item.seat_number ?? 1;
    seatTotals[s] = (seatTotals[s] ?? 0) + item.line_total;
  });
  const { data: seatSplitProgress } = useSeatSplitProgress(
    order?.id ?? null,
    Boolean(order && order.status !== 'paid' && order.status !== 'voided' && Object.keys(seatTotals).length >= 2)
  );

  useEffect(() => {
    setSelectedSeatFilter(null);
    setSeatReceipt(null);
    setShowSplitCancelModal(false);
    setSplitCancelPin('');
    setSplitCancelError(null);
    setSplitCancelDone(null);
  }, [order?.id]);

  const [printStatus, setPrintStatus] = useState<string | null>(null);
  if (!order) return null;

  const isSeatPreview = selectedSeatFilter != null;
  const selectedServerSeat =
    selectedSeatFilter != null
      ? seatSplitProgress?.plan.seats.find((s) => s.seat === selectedSeatFilter) ?? null
      : null;
  const selectedSeatPaid =
    selectedSeatFilter != null && (seatSplitProgress?.paidSeats.includes(selectedSeatFilter) ?? false);
  const hasPartialSplit =
    (seatSplitProgress?.paidSeats.length ?? 0) > 0 &&
    (seatSplitProgress?.remainingCents ?? 0) > 0 &&
    !seatSplitProgress?.cancelled;
  const filteredItems = selectedSeatFilter != null 
    ? rawItems.filter((i: any) => (i.seat_number ?? 1) === selectedSeatFilter)
    : rawItems;

  const subtotal = filteredItems.reduce((s: number, i: any) => s + i.line_total, 0);
  const discountPercent = order.discount_percent ?? 0;
  const discountFlat = selectedSeatFilter == null ? (order.discount_flat ?? 0) : 0;
  const discountAmount = Math.round(subtotal * (discountPercent / 100)) + discountFlat;
  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  const taxResult = calculateMultiRateTax(
    filteredItems.map((i: any) => ({
      name: i.name,
      station: i.station,
      category: i.category,
      lineTotalCents: i.line_total || (i.unit_price * (i.quantity || 1)),
    }))
  );
  const effectiveTaxRatio = subtotal > 0 ? taxableSubtotal / subtotal : 1;
  // Seat tax includes the server's allocation of any remainder cent.
  const tax = selectedServerSeat?.taxCents ?? Math.round(taxResult.totalTaxCents * effectiveTaxRatio);
  
  let tipAmount = 0;
  if (tipPercent === 'custom') {
    tipAmount = Math.round(parseFloat(customTip || '0') * 100);
  } else {
    tipAmount = Math.round(taxableSubtotal * (tipPercent / 100));
  }
  
  const baseBillTotal = taxableSubtotal + tax + tipAmount;
  const localSettings = loadLocalSettings();
  const pricingConfig = localSettings.pricingProgram;

  const dualPricing = calculateDualPricing({
    amountCents: baseBillTotal,
    method,
    config: pricingConfig,
  });

  const total = method === 'cash'
    ? (selectedServerSeat?.totalCents ?? dualPricing.cashAmountCents)
    : dualPricing.cardAmountCents;
  const cashAmount = Math.round(parseFloat(cashTendered || '0') * 100);
  const changeDue = Math.max(0, cashAmount - total);

  const sufficientSeatCash = selectedServerSeat != null && Number.isSafeInteger(cashAmount)
    && cashAmount >= selectedServerSeat.totalCents;

  async function kickCashDrawer() {
    try {
      const result = await hardwarePrinter.kickCashDrawer();
      setDrawerFeedback({ kicked: result.success, message: result.message });
    } catch (error) {
      setDrawerFeedback({
        kicked: false,
        message: error instanceof Error ? error.message : 'Cash drawer unavailable.',
      });
    }
  }

  async function finalizePayment(authorizedBy?: string) {
    if (isSeatPreview) return;
    setDrawerFeedback(null);
    setPaymentError(null);
    setProcessing(true);
    const tenantId = order.tenant_id ?? usePOSStore.getState().tenantId;
    const API = getApiBase();
    const headers = apiHeaders(tenantId);

    const nativeCash = method === 'cash' && order.siteId != null;
    const payload = {
      amount: nativeCash ? cashAmount : total,
      ...(nativeCash && { shiftId: order.shiftId }),
      method,
      tip_amount: tipAmount,
      tip_cents: tipAmount,
      total,
      manager_name: authorizedBy ?? null,
    };

    try {
      if (nativeCash) {
        const { employee } = usePOSStore.getState();
        if (!employee || employee.tenantId !== order.siteId || tenantId !== order.siteId ||
            headers.Authorization !== `Bearer ${employee.accessToken}`) {
          throw new Error('Sign in at the order site before taking cash.');
        }
        if (typeof order.shiftId !== 'string' || !order.shiftId.trim()) {
          throw new Error('Missing cash shift. Reload the order before taking cash.');
        }
        if (!Number.isSafeInteger(cashAmount) || cashAmount < total) {
          throw new Error('Enter enough cash to cover the check.');
        }
      }
      if (method === 'card' || method === 'tap' || method === 'scan') {
        throw new Error('Card payments require verified processor settlement. Offline card payment is unavailable.');
      }
      // Tenant/device-partitioned durable queue (R4/P4a). The device ID and
      // every enqueue below are awaited: persistence failure throws before
      // any paid/queued state is set, so nothing reports success unsaved.
      // The durable layer additionally rejects non-cash/comp methods and
      // card-data fields before any write.
      let deviceId: string;
      try {
        deviceId = getPosDeviceId();
      } catch (err: any) {
        throw new Error('Payment could not be saved on this device. No payment was recorded.');
      }
      const scope = { tenantId, deviceId };
      const stableDeltaId = `delta-pay-${order.id}`;
      if (!navigator.onLine) {
        let delta;
        try {
          delta = await enqueueDurableDelta(
            {
              id: stableDeltaId,
              tenant_id: tenantId,
              device_id: deviceId,
              order_id: order.id,
              action: 'finalize_payment',
              payload,
            },
            scope,
          );
        } catch (err: unknown) {
          if (err instanceof OfflineConflictError) {
            throw new Error('A different payment is already recorded for this order. Reconcile it before accepting another tender.');
          }
          throw new Error('Payment could not be saved on this device. No payment was recorded.');
        }
        const pendingAfterEnqueue = await getPendingDurableQueue(scope).catch(() => null);
        if (!pendingAfterEnqueue?.some((entry) => entry.id === delta.id)) {
          throw new Error('Payment could not be saved on this device. No payment was recorded.');
        }
        const mockDb = await import('../lib/mockDb');
        const orders = mockDb.getMockOrders();
        const mockOrder = orders.find((o: any) => o.id === order.id);
        if (mockOrder) {
          mockOrder.status = 'paid';
          mockOrder.paid_at = new Date().toISOString();
          mockOrder.total = total;
          mockDb.saveMockOrders(orders);
        }
        qc.invalidateQueries({ queryKey: ['orders'] });
        // Cash/comp is recorded locally; replay acknowledgement remains pending.
        setPaymentQueued(true);
        setQueuedDeltaCount(pendingAfterEnqueue.length);
        setPaid(true);
        if (method === 'cash') {
          await kickCashDrawer();
        }
        return;
      }

      // Online cash/comp: server is source of truth via sync-deltas
      let delta;
      try {
        delta = await enqueueDurableDelta(
          {
            id: stableDeltaId,
            tenant_id: tenantId,
            device_id: deviceId,
            order_id: order.id,
            action: 'finalize_payment',
            payload,
          },
          scope,
        );
      } catch (err: unknown) {
        if (err instanceof OfflineConflictError) {
          throw new Error('A different payment is already recorded for this order. Reconcile it before accepting another tender.');
        }
        throw new Error('Payment could not be saved on this device. No payment was recorded.');
      }

      const flushResult = await flushDurableQueue(scope, API, headers);
      if (!flushResult.acked.includes(delta.id)) {
        const res = await fetch(`${API}/v1/pos/sync-deltas`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ deltas: [delta] }),
        });
        if (!res.ok) throw new Error('Payment sync failed');
        const result = await res.json();
        const confirmedIds = result?.data?.confirmedIds;
        if (!Array.isArray(confirmedIds) || !confirmedIds.includes(delta.id)) {
          throw new Error('Payment was not confirmed. Reconcile the pending payment before retrying.');
        }
        // Ack only this submitted known ID for this tenant; the durable
        // layer ignores any unknown IDs and never deletes queue evidence.
        await markDurableDeltasSynced(scope, [delta.id]);
      }

      const mockDb = await import('../lib/mockDb');
      const orders = mockDb.getMockOrders();
      const mockOrder = orders.find((o: any) => o.id === order.id);
      if (mockOrder) {
        mockOrder.status = 'paid';
        mockOrder.paid_at = new Date().toISOString();
        mockOrder.total = total;
        mockDb.saveMockOrders(orders);
      }

      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['order', order.id] });
      window.dispatchEvent(new Event('culinaryos:order-status-changed'));
      setPaid(true);

      // Automatically kick cash drawer on cash tender
      if (method === 'cash') {
        await kickCashDrawer();
      }
    } catch (err: any) {
      setPaymentError('Payment not confirmed: ' + (err?.message ?? err));
    } finally {
      setProcessing(false);
      setStripeSimState('idle');
    }
  }

  async function settleSelectedSeatCash() {
    if (!order || selectedSeatFilter == null || !seatSplitProgress || !sufficientSeatCash) return;
    setDrawerFeedback(null);
    setPaymentError(null);
    setProcessing(true);
    const tenantId = order.tenant_id ?? usePOSStore.getState().tenantId;
    const API = getApiBase();
    try {
      const res = await fetch(
        `${API}/v1/orders/${encodeURIComponent(order.id)}/seat-split/settle-cash`,
        {
          method: 'POST',
          headers: apiHeaders(tenantId),
          body: JSON.stringify({
            operationId: `seat-cash-${order.id}-${seatSplitProgress.plan.orderRevision}-s${selectedSeatFilter}`,
            orderRevision: seatSplitProgress.plan.orderRevision,
            seat: selectedSeatFilter,
            tenderedCents: cashAmount,
          }),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error?.message ?? `Seat settlement failed (${res.status})`);
      }
      const data = body?.data ?? body;
      const receipt = data.receipt as SeatCashReceipt;
      setSeatReceipt(receipt);
      await qc.invalidateQueries({ queryKey: ['seat-split', order.id] });
      await qc.invalidateQueries({ queryKey: ['order', order.id] });
      await qc.invalidateQueries({ queryKey: ['orders'] });
      window.dispatchEvent(new Event('culinaryos:order-status-changed'));
      await kickCashDrawer();
      if (receipt.remainingCents === 0) {
        setPaid(true);
      } else {
        setCashTendered('');
      }
    } catch (err: any) {
      setPaymentError('Seat payment not confirmed: ' + (err?.message ?? err));
    } finally {
      setProcessing(false);
    }
  }

  async function handleConfirmSplitCancel() {
    if (!order || !seatSplitProgress) return;
    const pin = splitCancelPin.trim();
    if (!pin) {
      setSplitCancelError('Enter a manager PIN to cancel the partial split');
      return;
    }
    setSplitCancelError(null);
    setProcessing(true);
    const tenantId = order.tenant_id ?? usePOSStore.getState().tenantId;
    const API = getApiBase();
    try {
      const res = await fetch(
        `${API}/v1/orders/${encodeURIComponent(order.id)}/seat-split/cancel`,
        {
          method: 'POST',
          headers: apiHeaders(tenantId),
          body: JSON.stringify({
            operationId: `seat-cancel-${order.id}-${seatSplitProgress.plan.orderRevision}`,
            orderRevision: seatSplitProgress.plan.orderRevision,
            managerPin: pin,
            reason: splitCancelReason.trim() || 'Guest cancelled split check',
          }),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error?.message ?? `Cancel failed (${res.status})`);
      }
      const data = body?.data ?? body;
      setSplitCancelDone({ refundedCents: data.cancellation?.refundedCents ?? 0 });
      setShowSplitCancelModal(false);
      setSplitCancelPin('');
      await qc.invalidateQueries({ queryKey: ['seat-split', order.id] });
      await qc.invalidateQueries({ queryKey: ['order', order.id] });
      await qc.invalidateQueries({ queryKey: ['orders'] });
      window.dispatchEvent(new Event('culinaryos:order-status-changed'));
    } catch (err: any) {
      setSplitCancelError(err?.message ?? 'Partial split cancellation failed');
    } finally {
      setProcessing(false);
    }
  }

  function startPaymentFlow() {
    if (isSeatPreview) return;
    if (method === 'comp') {
      // Comp tender is a manager-gated action: verify a manager PIN against
      // the server before the comp can complete. Never auto-authorize.
      setCompPinInput('');
      setCompPinError(null);
      setShowCompPinModal(true);
      return;
    }
    if (method === 'card') {
      // Real Stripe Elements checkout (confirm → capture)
      setShowCardCheckout(true);
    } else {
      finalizePayment();
    }
  }

  async function handleConfirmCompPin() {
    const pin = compPinInput.trim();
    if (!pin) {
      setCompPinError('Enter a manager PIN to authorize this comp');
      return;
    }
    try {
      const auth = await verifyManagerPin(pin);
      if (!auth?.authorized) {
        setCompPinError(auth?.error || 'Invalid manager PIN');
        return;
      }
      const name = auth.managerName || auth.manager_name || 'Manager';
      setCompAuthorizer(name);
      setCompPinInput('');
      setShowCompPinModal(false);
      await finalizePayment(name);
    } catch (err: any) {
      const offline = err instanceof TypeError;
      setCompPinError(
        offline
          ? 'Manager authorization unavailable offline — reconnect to authorize a comp'
          : (err?.message || 'Authorization failed')
      );
    }
  }


  function buildReceiptPayload(): ReceiptPayload {
    return {
      restaurantName: 'CulinaryOS Bistro',
      restaurantAddress: '100 Restaurant Row, Suite 100',
      restaurantPhone: '(555) 123-4567',
      restaurantTaxId: 'US-99482104-K',
      receiptNumber: order.id.slice(-8).toUpperCase(),
      orderId: order.id,
      tableNumber: order.table_number || 'Quick Order',
      sectionName: 'Main Dining',
      serverName: order.server_name ?? 'Server',
      guestCount: order.guest_count ?? 1,
      timestamp: new Date(),
      items: filteredItems.map((item: any) => ({
        name: item.name,
        quantity: item.quantity,
        unitPriceCents: item.unit_price,
        totalCents: item.line_total,
        seatNumber: item.seat_number,
        modifiers: item.modifiers?.map((m: any) => m.name),
      })),
      subtotalCents: subtotal,
      taxCents: tax,
      tipCents: tipAmount,
      discountCents: discountAmount,
      totalCents: total,
      paymentMethod: method,
      cardLast4: method === 'card' || method === 'tap' ? '4242' : undefined,
      authCode: '994821',
      cashTenderedCents: method === 'cash' ? cashAmount : undefined,
      changeDueCents: method === 'cash' ? changeDue : undefined,
      footerMessage: 'Thank you for dining with us! Please come again.',
      qrCodeData: `https://culinaryos.org/receipt/${order.id}`,
    };
  }

  function handleCloseCheckout() {
    setDrawerFeedback(null);
    setSeatReceipt(null);
    setSplitCancelDone(null);
    setSelectedSeatFilter(null);
    setActiveOrder(null);
    setView('tables');
  }

  async function triggerPrint() {
    setPrintStatus('Sending to receipt printer...');
    const payload = buildReceiptPayload();
    const res = await hardwarePrinter.printReceipt(payload);
    setPrintStatus(res.message);
    setTimeout(() => setPrintStatus(null), 4500);
  }

  if (paid) {
    return (
      <div className="flex h-full bg-background p-6 gap-6 animate-fadeIn overflow-y-auto">
        {/* Left Side: Success Message & Options */}
        <div className="flex-1 bg-card border border-border rounded-3xl p-8 text-center flex flex-col justify-between shadow-sm">
          <div className="space-y-6">
            <div className="space-y-3">
              {paymentQueued ? (
                <>
                  <div className="w-16 h-16 bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 rounded-full flex items-center justify-center mx-auto border-2 border-amber-300 dark:border-amber-500/40">
                    <Clock className="w-9 h-9" />
                  </div>
                  <h2 className="text-xl font-black text-foreground uppercase tracking-wider">
                    Payment Queued
                  </h2>
                  <p className="text-xs text-amber-700 dark:text-amber-300 font-bold">
                    Recorded on this device. Server reconciliation is pending.
                  </p>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto border-2 border-emerald-200 dark:border-emerald-500/40">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                  <h2 className="text-xl font-black text-foreground uppercase tracking-wider">
                    {selectedSeatFilter ? `Seat ${selectedSeatFilter} Paid` : 'Transaction Approved'}
                  </h2>
                  <p className="text-xs text-muted-foreground font-bold">Paid ${((seatReceipt?.paidCents ?? total) / 100).toFixed(2)} via {method.toUpperCase()}</p>
                  {method === 'comp' && compAuthorizer && (
                    <p className="text-xs text-amber-700 dark:text-amber-300 font-bold">Comp authorized by {compAuthorizer}</p>
                  )}
                </>
              )}
            </div>

            {paymentQueued && (
              <div className="bg-amber-50 dark:bg-amber-500/15 border-2 border-amber-300 dark:border-amber-500/40 rounded-2xl p-4 max-w-md mx-auto text-left" role="status">
                <p className="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Queued offline payment
                </p>
                <p className="text-sm font-bold text-amber-900 dark:text-amber-200 mt-1">
                  ${(total / 100).toFixed(2)} via {method.toUpperCase()} — pending reconciliation
                </p>
                <p className="text-[11px] text-amber-700 dark:text-amber-300/90 mt-1 leading-relaxed">
                  {queuedDeltaCount} unsynced transaction{queuedDeltaCount === 1 ? '' : 's'} in the offline queue.
                  This is a local cash/comp record, not a card authorization.
                </p>
              </div>
            )}

            {method === 'cash' && drawerFeedback && !drawerFeedback.kicked && (
              <div role="status" data-testid="manual-drawer-fallback" className="bg-amber-50 dark:bg-amber-500/15 border-2 border-amber-300 dark:border-amber-500/40 rounded-2xl p-4 max-w-md mx-auto text-amber-900 dark:text-amber-200">
                <p className="font-bold">Open the cash drawer manually.</p>
                <p className="text-sm">{drawerFeedback.message}</p>
              </div>
            )}

            {method === 'cash' && cashAmount > 0 && (
              <div className="bg-muted p-4 rounded-2xl border border-border max-w-xs mx-auto">
                <p className="text-[10px] text-muted-foreground uppercase font-black tracking-wider">Change Due</p>
                <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 font-mono mt-1">${(changeDue / 100).toFixed(2)}</p>
              </div>
            )}

            {/* Receipt Options */}
            <div className="space-y-3 text-left border-t border-border pt-6 max-w-md mx-auto">
              <span className="text-[10px] text-muted-foreground font-black tracking-wider uppercase block text-center">
                Select Receipt Output
              </span>
              {!receiptChoice ? (
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    onClick={() => { setReceiptChoice('none'); setReceiptSent(true); }}
                    className="bg-muted text-foreground hover:bg-muted/70 rounded-xl py-3 text-xs font-black uppercase tracking-wider transition-all border border-border flex flex-col items-center justify-center gap-1 shadow-xs min-h-[48px]"
                  >
                    <X className="w-4 h-4 text-muted-foreground" />
                    <span>No Receipt</span>
                  </button>
                  <button
                    onClick={() => setReceiptChoice('email')}
                    className="bg-muted text-foreground hover:bg-muted/70 rounded-xl py-3 text-xs font-black uppercase tracking-wider transition-all border border-border flex flex-col items-center justify-center gap-1 shadow-xs min-h-[48px]"
                  >
                    <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Email</span>
                  </button>
                  <button
                    onClick={() => setReceiptChoice('text')}
                    className="bg-muted text-foreground hover:bg-muted/70 rounded-xl py-3 text-xs font-black uppercase tracking-wider transition-all border border-border flex flex-col items-center justify-center gap-1 shadow-xs min-h-[48px]"
                  >
                    <MessageSquare className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    <span>SMS/Text</span>
                  </button>
                </div>
              ) : receiptChoice !== 'none' && !receiptSent ? (
                <div className="space-y-2.5 animate-fadeIn">
                  <input
                    value={contactInput}
                    onChange={(e) => setContactInput(e.target.value)}
                    placeholder={receiptChoice === 'email' ? 'customer@example.com' : '(555) 000-0000'}
                    className="w-full bg-background border-2 border-input focus:border-ring focus:bg-card outline-none rounded-xl p-3 text-xs text-foreground font-semibold"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => setReceiptChoice(null)}
                      className="bg-muted text-muted-foreground rounded-xl px-4 py-2.5 text-xs font-bold uppercase min-h-[48px]"
                    >
                      Back
                    </button>
                    <button
                      onClick={() => setReceiptSent(true)}
                      className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl py-2.5 text-xs font-black uppercase flex items-center justify-center gap-1.5 shadow-md min-h-[48px]"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Receipt</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/40 rounded-xl text-center text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-2 animate-fadeIn">
                  <Check className="w-4 h-4" />
                  <span>Receipt Dispatched Successfully</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-3 max-w-md mx-auto w-full mt-8">
            <button
              onClick={triggerPrint}
              className="flex-1 bg-muted hover:bg-muted/70 text-foreground font-bold py-3.5 rounded-xl text-xs uppercase tracking-wider transition-colors border border-border flex items-center justify-center gap-2 shadow-xs min-h-[48px]"
            >
              <Printer className="w-4 h-4" />
              <span>Print Receipt</span>
            </button>
            <button
              onClick={handleCloseCheckout}
              className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground font-black py-3.5 rounded-xl text-xs uppercase tracking-wider transition-colors flex items-center justify-center gap-2 shadow-md active:scale-[0.99] min-h-[48px]"
            >
              <Check className="w-4 h-4" />
              <span>Done</span>
            </button>
          </div>
        </div>

        {/* Right Side: Virtual Thermal Receipt Roll */}
        <div className="w-96 bg-card border border-border rounded-3xl p-6 shadow-sm flex flex-col items-center overflow-hidden h-full shrink-0">
          <div className="w-full flex items-center justify-between mb-3">
            <span className="text-[11px] text-muted-foreground font-black tracking-wider uppercase flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5 text-muted-foreground" />
              <span>Receipt Tape Preview</span>
            </span>
            <span className="text-[9px] font-black uppercase font-mono px-2 py-0.5 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded-md border border-emerald-200 dark:border-emerald-500/40">
              {hardwarePrinter.getConnectionStatus().transport}
            </span>
          </div>

          {printStatus && (
            <div className="w-full mb-3 p-2.5 bg-slate-900 text-white text-[11px] font-bold rounded-xl text-center animate-fadeIn flex items-center justify-center gap-1.5 shadow-sm">
              <Printer className="w-3.5 h-3.5 animate-pulse text-emerald-400" />
              <span>{printStatus}</span>
            </div>
          )}

          <div id="print-area" className="flex-1 w-full bg-[#fdfdfd] border-2 border-dashed border-[#cbd5e1] rounded-2xl p-4 font-mono text-[11px] text-black overflow-y-auto space-y-4 shadow-inner">
            <div className="text-center space-y-1">
              <h3 className="font-black text-sm uppercase tracking-wider">CULINARYOS BISTRO</h3>
              <p className="text-[10px] text-gray-500">100 RESTAURANT ROW</p>
              <p className="text-[10px] text-gray-500">TEL: (555) 123-4567</p>
            </div>
            
            <div className="border-t border-b border-dashed border-gray-400 py-2 space-y-1 text-[10px]">
              <p className="font-bold">CHECK: {order.id.slice(-8).toUpperCase()} {selectedSeatFilter ? `(SEAT ${selectedSeatFilter})` : ''}</p>
              <p>DATE: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
              <p>SERVER: {order.server_name ?? 'Server'}</p>
            </div>

            <div className="space-y-2">
              {filteredItems.map((item: any) => (
                <div key={item.id} className="space-y-0.5">
                  <div className="flex justify-between font-bold">
                    <span>{item.quantity}x {item.name} (S{item.seat_number ?? 1})</span>
                    <span>${(item.line_total / 100).toFixed(2)}</span>
                  </div>
                  {item.modifiers?.map((m: any) => <p key={m.id} className="text-[10px] pl-3 text-gray-500">— {m.name}</p>)}
                </div>
              ))}
            </div>

            <div className="border-t border-dashed border-gray-400 pt-2 space-y-1.5 text-right">
              <div className="flex justify-between"><span>SUBTOTAL</span><span>${(subtotal/100).toFixed(2)}</span></div>
              {discountAmount > 0 && <div className="flex justify-between text-rose-600"><span>DISCOUNT</span><span>-${(discountAmount/100).toFixed(2)}</span></div>}
              <div className="flex justify-between"><span>TAX (10%)</span><span>${(tax/100).toFixed(2)}</span></div>
              {tipAmount > 0 && <div className="flex justify-between"><span>TIP</span><span>${(tipAmount/100).toFixed(2)}</span></div>}
              <div className="flex justify-between font-black text-xs border-t border-dashed border-gray-400 pt-1.5">
                <span>TOTAL</span><span>${(total/100).toFixed(2)}</span>
              </div>
            </div>

            <div className="text-center pt-4 space-y-1.5 border-t border-dashed border-gray-400">
              <p className="font-black text-xs">THANK YOU FOR DINING WITH US!</p>
              <p className="text-[9px] text-gray-400">CulinaryOS Cloud POS Platform</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const paymentMethods = [
    { id: 'card', name: 'Credit / Debit', icon: CreditCard, desc: 'Swipe, Insert, Chip' },
    { id: 'tap', name: 'Tap to Pay', icon: Smartphone, desc: 'Apple Pay, Google Pay, NFC' },
    { id: 'scan', name: 'Scan to Pay', icon: QrCode, desc: 'QR Code on Guest Phone' },
    { id: 'cash', name: 'Cash Tender', icon: Banknote, desc: 'Exact & Change Math' },
    { id: 'comp', name: 'Comp / House', icon: Gift, desc: 'Requires Manager PIN' },
  ];

  return (
    <div className="flex h-full bg-background relative">
      {/* Left panel: Bill details */}
      <div className="flex-1 p-6 overflow-y-auto border-r border-border flex flex-col justify-between bg-card">
        <div>
          <div className="flex justify-between items-center mb-5 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-black text-foreground uppercase tracking-wider">
                {selectedSeatFilter ? `Seat ${selectedSeatFilter} Summary` : 'Ticket Summary'}
              </h2>
              {selectedSeatFilter != null && (
                <button onClick={() => setSelectedSeatFilter(null)} className="text-[10px] font-black text-foreground uppercase underline min-h-[48px]">
                  Show All Seats
                </button>
              )}
            </div>
            <button
              onClick={() => setShowSplitModal(true)}
              className="bg-muted hover:bg-muted/70 text-foreground border border-border px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-colors shadow-xs flex items-center gap-1.5 min-h-[48px]"
            >
              <Split className="w-3.5 h-3.5" />
              <span>Split Check Wizard</span>
            </button>
          </div>

          <div className="space-y-3">
            {filteredItems.map((item: any) => (
              <div key={item.id} className="flex justify-between items-start text-xs border-b border-border/60 pb-2.5">
                <div>
                  <p className="text-foreground font-bold">
                    {item.quantity}x {item.name} <span className="text-[9px] font-extrabold text-muted-foreground bg-muted px-1.5 py-0.5 rounded ml-1">S{item.seat_number ?? 1}</span>
                  </p>
                  {item.modifiers?.map((m: any) => <p key={m.id} className="text-muted-foreground text-[10px] ml-3">— {m.name}</p>)}
                </div>
                <span className="font-mono text-foreground font-bold">${(item.line_total / 100).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-muted border border-border rounded-2xl p-5 mt-6 space-y-2 text-xs shadow-xs">
          <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span className="font-mono">${(subtotal/100).toFixed(2)}</span></div>
          {discountAmount > 0 && (
            <div className="flex justify-between text-red-500 font-semibold"><span>Discount</span><span className="font-mono">-${(discountAmount/100).toFixed(2)}</span></div>
          )}
          <div className="flex justify-between text-muted-foreground"><span>Tax (10%)</span><span className="font-mono">${(tax/100).toFixed(2)}</span></div>
          {tipAmount > 0 && (
            <div className="flex justify-between text-muted-foreground"><span>Tip Amount</span><span className="font-mono">${(tipAmount/100).toFixed(2)}</span></div>
          )}

          {pricingConfig?.mode !== 'standard' && (
            <div className="pt-2 border-t border-dashed border-border space-y-1.5 font-bold">
              <div className="flex justify-between text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-500/40">
                <span className="flex items-center gap-1.5">
                  <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  Cash Tender Price
                </span>
                <span className="font-mono">${(dualPricing.cashAmountCents / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground bg-card px-2.5 py-1.5 rounded-lg border border-border">
                <span className="flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                  Card Tender Price ({pricingConfig?.programFeePercent ?? 3.8}%)
                </span>
                <span className="font-mono">${(dualPricing.cardAmountCents / 100).toFixed(2)}</span>
              </div>
            </div>
          )}

          {selectedServerSeat && (
            <div className="flex justify-between items-center text-xs bg-card border border-border rounded-lg px-2.5 py-1.5 font-bold text-foreground">
              <span>
                Server Seat #{selectedServerSeat.seat} ({selectedSeatPaid ? 'PAID' : 'DUE'})
              </span>
              <span className="font-mono">${(selectedServerSeat.totalCents / 100).toFixed(2)}</span>
            </div>
          )}

          {seatSplitProgress && seatSplitProgress.paidSeats.length > 0 && (
            <div className="flex justify-between items-center text-xs text-emerald-700 dark:text-emerald-300 font-bold">
              <span>Remaining Check Balance</span>
              <span className="font-mono">${(seatSplitProgress.remainingCents / 100).toFixed(2)}</span>
            </div>
          )}

          <div className="flex justify-between text-foreground font-black text-sm border-t border-border pt-2.5 uppercase">
            <span>Tender Total ({method.toUpperCase()})</span><span className="font-mono text-foreground text-base">${(total/100).toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Right panel: Payment Dashboard */}
      <div className="w-[480px] p-6 overflow-y-auto space-y-6 bg-card border-l border-border flex flex-col justify-between shrink-0 h-full shadow-lg">
        <div className="space-y-6">
          {/* Tender Type Selection */}
          <div className="space-y-3">
            <span className="text-xs font-black text-foreground tracking-wider uppercase block">
              1. Select Payment Method
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {paymentMethods.map((pm) => {
                const isSelected = method === pm.id;
                const IconComponent = pm.icon;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setMethod(pm.id as any)}
                    className={`p-3.5 rounded-2xl text-left border-2 transition-all flex flex-col justify-between h-20 min-h-[48px] ${
                      isSelected
                        ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-md scale-[1.02]'
                        : 'border-border bg-muted/60 text-foreground hover:border-ring hover:bg-muted'
                    } ${pm.id === 'comp' ? 'col-span-2' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      <IconComponent className={`w-4 h-4 ${isSelected ? 'text-slate-950' : 'text-muted-foreground'}`} />
                      <span className="font-black text-xs uppercase tracking-wide truncate">{pm.name}</span>
                    </div>
                    <span className={`text-[10px] font-bold truncate ${isSelected ? 'text-slate-800' : 'text-muted-foreground'}`}>
                      {pm.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tap to Pay NFC Card / Phone Flow */}
          {method === 'tap' && (
            <div className="space-y-3 animate-fadeIn bg-gradient-to-b from-blue-50/50 dark:from-blue-500/10 to-card p-5 rounded-2xl border-2 border-blue-200 dark:border-blue-500/40 text-center shadow-xs">
              <div className="w-14 h-14 bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 rounded-full flex items-center justify-center mx-auto animate-pulse">
                <Smartphone className="w-7 h-7" />
              </div>
              <div>
                <h4 className="text-sm font-black text-foreground uppercase tracking-wider">Contactless / Tap to Pay</h4>
                <p className="text-xs text-muted-foreground mt-1">Hold Apple Pay, Google Pay, or contactless chip card near the terminal.</p>
              </div>
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 py-2 px-4 rounded-xl border border-emerald-200 dark:border-emerald-500/40">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                NFC Contactless Sensor Active
              </div>
            </div>
          )}

          {/* Scan to Pay QR Code Flow */}
          {method === 'scan' && (
            <div className="space-y-3 animate-fadeIn bg-gradient-to-b from-muted/60 to-card p-5 rounded-2xl border-2 border-border text-center shadow-xs">
              {/* QR placeholder stays on paper white in both themes for contrast; the icon is decorative with no payment payload, so scan fidelity is unverified. */}
              <div className="bg-white p-3.5 border border-[#e5e7eb] rounded-2xl inline-block shadow-inner">
                <QrCode className="w-32 h-32 text-[#0f172a]" />
              </div>
              <div>
                <h4 className="text-sm font-black text-foreground uppercase tracking-wider">Scan to Pay QR</h4>
                <p className="text-xs text-muted-foreground mt-1">Guest scans QR code using phone camera, Apple Pay, or Cash App.</p>
              </div>
              <p className="text-xs font-mono font-bold text-foreground bg-muted py-1.5 px-3 rounded-lg border border-border">
                pay.culinaryos.com/o/{order.id.slice(-6)}
              </p>
            </div>
          )}

          {/* Preset Tips Selection */}
          <div className="space-y-2.5">
            <span className="text-xs font-black text-foreground tracking-wider uppercase block">
              2. Add Gratuity / Tip
            </span>
            <div className="grid grid-cols-5 gap-2">
              {([0, 15, 18, 20] as const).map((pct) => {
                const tipCents = pct === 0 ? 0 : Math.round(taxableSubtotal * (pct / 100));
                const isSelected = tipPercent === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setTipPercent(pct)}
                    className={`min-h-[48px] py-3 px-1.5 rounded-xl font-bold transition-all border-2 flex flex-col items-center justify-center gap-0.5 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                      isSelected
                        ? 'bg-amber-500 border-amber-500 text-slate-950 shadow-md'
                        : 'bg-muted/60 border-border text-muted-foreground hover:border-ring hover:bg-muted'
                    }`}
                  >
                    <span className="text-xs font-black">{pct === 0 ? 'No Tip' : `${pct}%`}</span>
                    <span className={`text-[10px] font-mono ${isSelected ? 'text-slate-800' : 'text-muted-foreground'}`}>
                      ${(tipCents / 100).toFixed(2)}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setTipPercent('custom');
                  setCustomTipModalOpen(true);
                }}
                className={`min-h-[48px] py-3 px-1.5 rounded-xl font-bold transition-all border-2 flex flex-col items-center justify-center active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                  tipPercent === 'custom'
                    ? 'bg-amber-500 border-amber-500 text-slate-950 shadow-md'
                    : 'bg-muted/60 border-border text-muted-foreground hover:border-ring hover:bg-muted'
                }`}
              >
                <span className="text-xs font-black">Custom</span>
                <span className="text-[10px] font-mono opacity-80">
                  {tipPercent === 'custom' && parseFloat(customTip || '0') > 0 ? `$${parseFloat(customTip).toFixed(2)}` : '$$'}
                </span>
              </button>
            </div>
            {tipPercent === 'custom' && (
              <div className="pt-2 animate-fadeIn flex gap-2">
                <button
                  type="button"
                  onClick={() => setCustomTipModalOpen(true)}
                  className="flex-1 min-h-[48px] bg-muted/60 hover:bg-muted border-2 border-input hover:border-ring rounded-xl p-3 text-xs text-foreground font-mono font-bold shadow-inner flex items-center justify-between text-left cursor-pointer transition-colors active:scale-[0.98]"
                >
                  <span className="text-muted-foreground font-sans font-semibold">Custom Tip Keypad:</span>
                  <span className="text-sm font-black font-mono text-foreground">
                    ${parseFloat(customTip || '0').toFixed(2)}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Cash calculator helper */}
          {method === 'cash' && (
            <div className="space-y-3 animate-fadeIn bg-amber-50/60 dark:bg-amber-500/10 p-4 rounded-2xl border-2 border-amber-200 dark:border-amber-500/30">
              <span className="text-xs font-black text-foreground tracking-wider uppercase block border-b border-amber-200 dark:border-amber-500/30 pb-2">
                Fast Cash Tender Hotkeys
              </span>
              <div className="grid grid-cols-4 gap-2 pt-1">
                {[total / 100, 20, 50, 100].map((val, idx) => {
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCashTendered(val.toString())}
                      className="min-h-[48px] bg-card border-2 border-border hover:border-amber-500 hover:bg-amber-500 hover:text-slate-950 text-foreground font-black py-2.5 px-3 rounded-xl text-xs transition-all shadow-xs active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {idx === 0 ? 'Exact' : `$${val}`}
                    </button>
                  );
                })}
              </div>
              <input
                type="number"
                value={cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
                placeholder="Or input custom cash amount ($)"
                className="w-full bg-card border-2 border-input focus:border-ring outline-none rounded-xl p-3 text-xs text-foreground font-mono font-bold shadow-inner"
              />
              {cashAmount > 0 && (
                <div className="flex justify-between items-center bg-emerald-50 dark:bg-emerald-500/15 p-4 rounded-xl border-2 border-emerald-300 dark:border-emerald-500/40">
                  <span className="text-xs font-black uppercase text-emerald-950 dark:text-emerald-200">Change to Return:</span>
                  <span className="text-3xl font-black font-mono text-emerald-700 dark:text-emerald-300">
                    ${(changeDue / 100).toFixed(2)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {seatReceipt && !paid && (
          <div role="status" className="w-full bg-emerald-50 dark:bg-emerald-500/15 border-2 border-emerald-300 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200 text-xs font-bold px-4 py-3 rounded-2xl mt-4 space-y-1">
            <p className="font-black uppercase tracking-wider">
              Seat {seatReceipt.seat} Cash Paid • ${(seatReceipt.paidCents / 100).toFixed(2)}
            </p>
            <p>
              Remaining balance: ${(seatReceipt.remainingCents / 100).toFixed(2)}
              {seatReceipt.changeCents ? ` • Change due: $${(seatReceipt.changeCents / 100).toFixed(2)}` : ''}
            </p>
            {drawerFeedback && !drawerFeedback.kicked && (
              <p data-testid="manual-drawer-fallback" className="text-amber-800 dark:text-amber-300">
                Open the cash drawer manually: {drawerFeedback.message}
              </p>
            )}
          </div>
        )}

        {splitCancelDone && (
          <div role="status" className="w-full bg-amber-50 dark:bg-amber-500/15 border-2 border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs font-bold px-4 py-3 rounded-2xl mt-4 space-y-2">
            <p className="font-black uppercase tracking-wider">
              Partial Split Cancelled • Refunded ${(splitCancelDone.refundedCents / 100).toFixed(2)}
            </p>
            <p>Check has been voided and drawer cash movement reversed.</p>
            <button
              type="button"
              onClick={handleCloseCheckout}
              className="min-h-[48px] px-4 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-black uppercase tracking-wider"
            >
              Return to Tables
            </button>
          </div>
        )}

        {paymentError && (
          <div role="alert" className="w-full bg-red-50 dark:bg-red-500/15 border-2 border-red-200 dark:border-red-500/40 text-red-800 dark:text-red-300 text-xs font-bold px-4 py-3 rounded-2xl mt-6 flex items-center justify-between gap-3">
            <span>{paymentError}</span>
            <button type="button" onClick={() => setPaymentError(null)} aria-label="Dismiss payment error" className="min-w-[44px] min-h-[44px] -my-2 -mr-2 px-3 rounded-xl hover:bg-red-100 dark:hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 font-black">×</button>
          </div>
        )}
        {/* Charge and Submit */}
        {isSeatPreview && method === 'cash' && selectedServerSeat && !selectedSeatPaid && !seatSplitProgress?.cancelled && (
          <button
            type="button"
            disabled={processing || !sufficientSeatCash}
            onClick={() => void settleSelectedSeatCash()}
            className="w-full min-h-[48px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black py-3.5 px-4 rounded-2xl text-sm uppercase tracking-wider transition-all shadow-lg active:scale-[0.97] disabled:opacity-50 mt-4 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Banknote className="w-5 h-5" />
            <span>Pay Seat {selectedSeatFilter} Cash • ${(selectedServerSeat.totalCents / 100).toFixed(2)}</span>
          </button>
        )}
        {hasPartialSplit && (
          <button
            type="button"
            disabled={processing}
            onClick={() => {
              setSplitCancelPin('');
              setSplitCancelError(null);
              setShowSplitCancelModal(true);
            }}
            className="w-full min-h-[48px] bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-900 dark:text-amber-200 border-2 border-amber-300 dark:border-amber-500/40 font-black py-3 px-4 rounded-2xl text-xs uppercase tracking-wider transition-all active:scale-[0.97] disabled:opacity-50 mt-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
          >
            Cancel Partial Split (Manager PIN)
          </button>
        )}
        {isSeatPreview && (
          <p className="mt-6 text-sm text-muted-foreground">
            Seat totals are for reference. Choose Show All Seats to pay the full check.
          </p>
        )}
        <button
          type="button"
          onClick={startPaymentFlow}
          disabled={processing || isSeatPreview}
          aria-busy={processing ? true : undefined}
          className="relative w-full min-h-[56px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black py-4.5 rounded-2xl text-base uppercase tracking-wider transition-all shadow-xl active:scale-[0.98] disabled:opacity-50 mt-6 mb-[env(safe-area-inset-bottom)] flex items-center justify-center gap-2.5 border-2 border-amber-400 sticky bottom-4 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <span className={processing ? 'invisible' : 'inline-flex items-center justify-center gap-2.5'}>
            <Check className="w-6 h-6" />
            <span>
              {method === 'tap'
                ? `Tap Terminal • $${(total / 100).toFixed(2)}`
                : method === 'scan'
                ? `Confirm QR Paid • $${(total / 100).toFixed(2)}`
                : `Finalize Payment • $${(total / 100).toFixed(2)}`}
            </span>
          </span>
          {processing && (
            <span className="absolute inset-0 flex items-center justify-center gap-2.5">
              <svg className="w-6 h-6 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span>Authorizing Transaction...</span>
            </span>
          )}
        </button>
      </div>

      {/* Stripe Elements card checkout */}
      {showCardCheckout && !isSeatPreview && (
        <CheckoutDrawer
          orderId={order.id}
          totalCents={taxableSubtotal + tax}
          onSuccess={({ mode }) => {
            setShowCardCheckout(false);
            if (mode === 'demo') {
              setPaymentError('Demo checkout preview finished. No card was charged and this ticket remains open.');
              return;
            }
            setPaid(true);
            qc.invalidateQueries({ queryKey: ['orders'] });
          }}
          onClose={() => setShowCardCheckout(false)}
        />
      )}

      {/* Split Checks Wizard Modal */}
      {showSplitModal && (
        <div className="absolute inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6 z-50 animate-fadeIn">
          <div className="bg-card border border-border rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-6">
            <div className="border-b border-border pb-3">
              <span className="text-[10px] text-foreground font-black tracking-wider uppercase block">Checkout Wizard</span>
              <h3 className="text-base font-black text-foreground uppercase mt-0.5">Split Check Options</h3>
              <p className="text-xs text-muted-foreground mt-1">Preview even splits or individual seat totals.</p>
            </div>

            <div className="space-y-4">
              {/* Split Evenly */}
              <div className="space-y-2">
                <span className="text-[10px] font-black text-foreground uppercase block">Split Evenly</span>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[2, 3, 4].map(num => (
                    <div key={num} className="bg-muted/60 border border-border p-3 rounded-xl">
                      <span className="text-[10px] text-muted-foreground font-bold block">{num}-Way Split</span>
                      <span className="font-mono text-xs font-black text-foreground mt-1 block">
                        ${((total / num) / 100).toFixed(2)} / ea
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Split By Seat */}
              <div className="space-y-2 border-t border-border pt-4">
                <span className="text-[10px] font-black text-foreground uppercase block">Preview By Seat</span>
                <div className="space-y-2">
                  {Object.entries(seatTotals).map(([seatNumStr, seatSubtotal]) => {
                    const seatNum = parseInt(seatNumStr, 10);
                    const serverAlloc = seatSplitProgress?.plan.seats.find((s) => s.seat === seatNum);
                    const isSeatPaid = seatSplitProgress?.paidSeats.includes(seatNum) ?? false;
                    return (
                      <button key={seatNum}
                        type="button"
                        onClick={() => { setSelectedSeatFilter(seatNum); setShowSplitModal(false); }}
                        className="w-full min-h-[48px] bg-card border border-border hover:border-ring p-3 rounded-xl flex justify-between items-center text-xs transition-colors">
                        <span className="font-black text-foreground flex items-center gap-2">
                          <span>Seat {seatNum} Check</span>
                          {serverAlloc && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${isSeatPaid ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'}`}>
                              {isSeatPaid ? 'PAID' : 'DUE'}
                            </span>
                          )}
                        </span>
                        <span className="font-mono font-bold text-foreground">
                          ${((serverAlloc?.totalCents ?? seatSubtotal) / 100).toFixed(2)} {serverAlloc ? 'total' : 'subtotal'} →
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex gap-2 border-t border-border pt-4">
              <button onClick={() => { setSelectedSeatFilter(null); setShowSplitModal(false); }}
                className="w-full bg-muted text-foreground rounded-xl py-3 text-xs font-black uppercase min-h-[48px]">
                Reset to Full Check
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager PIN gate for Comp tender */}
      {showCompPinModal && (
        <div className="absolute inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6 z-50 animate-fadeIn">
          <div className="bg-card border border-border rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-5">
            <div className="border-b border-border pb-3">
              <span className="text-[10px] text-amber-700 dark:text-amber-400 font-black tracking-wider uppercase block">Manager Authorization Required</span>
              <h3 className="text-base font-black text-foreground uppercase mt-0.5">Authorize Comp</h3>
              <p className="text-xs text-muted-foreground mt-1">
                Comping ${(total / 100).toFixed(2)} writes off the check. A verified manager PIN is required.
              </p>
            </div>

            {compPinError && (
              <div className="p-3 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 rounded-xl text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-2" role="alert">
                <X className="w-4 h-4 shrink-0" />
                <span>{compPinError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider block">
                Manager Authorization PIN
              </label>
              <input
                type="password"
                maxLength={8}
                autoFocus
                inputMode="numeric"
                placeholder="Enter Manager PIN"
                value={compPinInput}
                onChange={(e) => {
                  setCompPinInput(e.target.value);
                  setCompPinError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmCompPin();
                }}
                className="w-full min-h-[48px] bg-background border-2 border-input focus:border-ring rounded-xl p-3 text-center text-base tracking-widest font-mono font-bold text-foreground outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCompPinModal(false)}
                className="w-full min-h-[48px] bg-muted hover:bg-muted/70 text-muted-foreground font-black rounded-xl py-3 text-xs uppercase tracking-wider transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCompPin}
                className="w-full min-h-[48px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl py-3 text-xs uppercase tracking-wider transition-colors shadow-md"
              >
                Authorize Comp
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager PIN gate for Partial Seat Split Cancellation */}
      {showSplitCancelModal && (
        <div className="absolute inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6 z-50 animate-fadeIn">
          <div className="bg-card border border-border rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-4">
            <div className="border-b border-border pb-3">
              <span className="text-[10px] text-amber-700 dark:text-amber-400 font-black tracking-wider uppercase block">Manager Authorization Required</span>
              <h3 className="text-base font-black text-foreground uppercase mt-0.5">Cancel Partial Split</h3>
              <p className="text-xs text-muted-foreground mt-1">
                Reverses settled seat cash in the drawer and voids this check so end-of-day shift close can complete.
              </p>
            </div>

            {splitCancelError && (
              <div className="p-3 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 rounded-xl text-xs font-bold text-red-700 dark:text-red-300" role="alert">
                {splitCancelError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider block">
                Cancellation Reason
              </label>
              <input
                type="text"
                maxLength={500}
                value={splitCancelReason}
                onChange={(e) => setSplitCancelReason(e.target.value)}
                className="w-full min-h-[48px] bg-background border-2 border-input focus:border-ring rounded-xl px-3 py-2 text-xs font-bold text-foreground outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider block">
                Manager Authorization PIN
              </label>
              <input
                type="password"
                maxLength={8}
                autoFocus
                inputMode="numeric"
                placeholder="Enter Manager PIN"
                value={splitCancelPin}
                onChange={(e) => {
                  setSplitCancelPin(e.target.value);
                  setSplitCancelError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleConfirmSplitCancel();
                }}
                className="w-full min-h-[48px] bg-background border-2 border-input focus:border-ring rounded-xl p-3 text-center text-base tracking-widest font-mono font-bold text-foreground outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSplitCancelModal(false)}
                className="w-full min-h-[48px] bg-muted hover:bg-muted/70 text-muted-foreground font-black rounded-xl py-3 text-xs uppercase tracking-wider transition-colors"
              >
                Keep Split
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleConfirmSplitCancel()}
                className="w-full min-h-[48px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl py-3 text-xs uppercase tracking-wider transition-colors shadow-md disabled:opacity-50"
              >
                Confirm Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stripe Terminal Simulator Modal Overlay */}
      {stripeSimState !== 'idle' && (
        <div className="absolute inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6 z-50 animate-fadeIn">
          <div className="bg-card border border-border rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-6 text-center">
            <div className="space-y-2">
              <span className="text-[9px] text-foreground font-black tracking-wider uppercase block">Stripe Terminal Simulator</span>
              {stripeSimState === 'waiting' && (
                <>
                  <h3 className="text-base font-black text-foreground uppercase">Tap, Insert, or Swipe</h3>
                  <p className="text-xs text-muted-foreground px-4 leading-relaxed">Please present customer card to the terminal reader.</p>
                  <div className="w-12 h-12 border-4 border-t-transparent border-foreground rounded-full animate-spin mx-auto mt-4" />
                </>
              )}
              {stripeSimState === 'authorizing' && (
                <>
                  <h3 className="text-base font-black text-foreground uppercase">Authorizing Charge</h3>
                  <p className="text-xs text-muted-foreground">Connecting to Stripe processing networks...</p>
                  <div className="w-12 h-12 border-4 border-t-transparent border-[#22c55e] rounded-full animate-spin mx-auto mt-4" />
                </>
              )}
              {stripeSimState === 'declined' && (
                <>
                  <h3 className="text-base font-black text-red-600 dark:text-red-400 uppercase">Card Declined</h3>
                  <p className="text-xs text-muted-foreground px-4 leading-relaxed">The bank returned a decline code. Try another tender method.</p>
                </>
              )}
              {stripeSimState === 'timeout' && (
                <>
                  <h3 className="text-base font-black text-amber-700 dark:text-amber-400 uppercase">Reader Timeout</h3>
                  <p className="text-xs text-muted-foreground px-4 leading-relaxed">No card was presented in time. Try triggering checkout again.</p>
                </>
              )}
            </div>

            {/* Simulating control buttons */}
            <div className="space-y-2 pt-4 border-t border-border">
              {stripeSimState === 'waiting' && (
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => { setStripeSimState('authorizing'); setTimeout(finalizePayment, 1500); }}
                    className="bg-[#22c55e] hover:bg-[#16a34a] text-white text-[10px] font-black rounded-lg py-2.5 uppercase transition-colors min-h-[48px]">
                    Simulate Success
                  </button>
                  <button onClick={() => setStripeSimState('declined')}
                    className="bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-600 dark:text-red-300 text-[10px] font-bold rounded-lg py-2.5 uppercase transition-colors min-h-[48px]">
                    Simulate Decline
                  </button>
                  <button onClick={() => setStripeSimState('timeout')}
                    className="col-span-2 bg-muted hover:bg-muted/70 text-muted-foreground text-[10px] font-bold rounded-lg py-2.5 uppercase transition-colors min-h-[48px]">
                    Simulate Timeout
                  </button>
                </div>
              )}
              {['declined', 'timeout'].includes(stripeSimState) && (
                <button onClick={() => setStripeSimState('idle')}
                  className="w-full bg-muted hover:bg-muted/70 text-foreground text-xs font-black rounded-lg py-2.5 uppercase transition-colors min-h-[48px]">
                  Cancel Checkout
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 48px Tactile Custom Tip Keypad Modal */}
      <KeypadModal
        open={customTipModalOpen}
        onOpenChange={setCustomTipModalOpen}
        title="Enter Custom Tip"
        subtitle="Add gratuity for server staff"
        mode="currency"
        subtotalCents={taxableSubtotal}
        presets={[15, 18, 20, 25]}
        presetUnit="%"
        value={customTip ? String(Math.round(parseFloat(customTip || '0') * 100)) : ''}
        onConfirm={(_val, cents) => {
          const tipDollars = ((cents ?? 0) / 100).toFixed(2);
          setCustomTip(tipDollars);
        }}
      />
    </div>
  );
}
