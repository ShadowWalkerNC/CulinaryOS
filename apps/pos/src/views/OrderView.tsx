import { useState } from 'react';
import {
  useOrder,
  useFireOrder,
  useFireCourseByOrder,
  useVoidOrder,
  useVoidLineItem,
  useApplyDiscount,
  useOpenDrawer,
  useVerifyManagerPin,
} from '../lib/queries';
import { usePOSStore } from '../lib/store';
import { calculateMultiRateTax } from '@culinaryos/shared';
import { hardwarePrinter } from '../lib/hardware-printer';
import {
  Button,
  Flame,
  CreditCard,
  Trash2,
  Tag,
  ClipboardList,
  Plus,
  Minus,
  Percent,
  X,
  Check,
  ShieldAlert,
  Lock,
  KeyRound,
  RotateCcw,
  Sparkles,
} from '@culinaryos/ui';

export function OrderView() {
  const { activeOrderId, setView, setActiveOrder } = usePOSStore();
  const { data: order, isLoading } = useOrder(activeOrderId);
  const { mutate: fireOrder, isPending: firing } = useFireOrder();
  const { mutate: fireCourse, isPending: firingCourse } = useFireCourseByOrder();
  const { mutate: voidOrder, isPending: voiding } = useVoidOrder();
  const { mutate: voidLineItem, isPending: voidingItem } = useVoidLineItem();
  const { mutate: applyDiscount } = useApplyDiscount();
  const { mutate: openDrawer, isPending: openingDrawer } = useOpenDrawer();
  const { mutateAsync: verifyManagerPin } = useVerifyManagerPin();

  // Modals state
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [customPercentInput, setCustomPercentInput] = useState('');
  const [customFlatInput, setCustomFlatInput] = useState('');

  // Manager PIN Authorization Modal State
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinAction, setPinAction] = useState<'void_order' | 'void_item' | 'high_comp' | 'open_drawer' | null>(null);
  const [targetItemId, setTargetItemId] = useState<string | null>(null);
  const [managerPinInput, setManagerPinInput] = useState('');
  const [reasonCode, setReasonCode] = useState<string>('customer_change');
  const [isCooked, setIsCooked] = useState<boolean>(true);
  const [pinNotes, setPinNotes] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pendingDiscount, setPendingDiscount] = useState<{ pct: number; flat: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Quick Kitchen Note & Seat Shift Modal State
  const [editingItemNote, setEditingItemNote] = useState<any | null>(null);
  const [customKitchenNote, setCustomKitchenNote] = useState('');
  const [customItemSeat, setCustomItemSeat] = useState(1);

  function triggerToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }

  if (isLoading || !order) {
    return (
      <div className="flex justify-center items-center h-full">
        <div className="w-6 h-6 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const isPostSend = ['sent', 'in-progress', 'ready', 'served'].includes(order.status);
  const activeItems = (order.items || []).filter((i: any) => !i.is_voided);

  // Calculate Subtotal & Multi-Rate Tax
  const taxResult = calculateMultiRateTax(
    activeItems.map((i: any) => ({
      name: i.name,
      station: i.station,
      category: i.category,
      lineTotalCents: i.line_total || (i.unit_price * (i.quantity || 1)),
    }))
  );

  const subtotal = taxResult.subtotalCents;
  const discountPercent = order.discount_percent ?? 0;
  const discountFlat = order.discount_flat ?? 0;
  const discountAmount = Math.round(subtotal * (discountPercent / 100)) + discountFlat;
  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  
  // Effective multi-rate tax scaled to taxable subtotal
  const effectiveTaxRatio = subtotal > 0 ? taxableSubtotal / subtotal : 1;
  const tax = Math.round(taxResult.totalTaxCents * effectiveTaxRatio);
  const total = taxableSubtotal + tax;

  // --- Handlers for Actions & Manager PIN Gate ---

  function initiateVoidOrder() {
    if (!isPostSend) {
      voidOrder({ orderId: order.id, reason: 'un_sent_cancel', isCooked: false });
      triggerToast('Order voided');
      return;
    }
    setPinAction('void_order');
    setTargetItemId(null);
    setReasonCode('customer_change');
    setIsCooked(true);
    setManagerPinInput('');
    setPinNotes('');
    setPinError(null);
    setShowPinModal(true);
  }

  function initiateVoidItem(itemId: string) {
    if (!isPostSend) {
      voidLineItem({ orderId: order.id, itemId, reason: 'un_sent_remove', isCooked: false });
      triggerToast('Item removed');
      return;
    }
    setPinAction('void_item');
    setTargetItemId(itemId);
    setReasonCode('kitchen_error');
    setIsCooked(true);
    setManagerPinInput('');
    setPinNotes('');
    setPinError(null);
    setShowPinModal(true);
  }

  function initiateDrawerOpen() {
    setPinAction('open_drawer');
    setReasonCode('no_sale_open');
    setManagerPinInput('');
    setPinNotes('');
    setPinError(null);
    setShowPinModal(true);
  }

  function handleSetDiscount(pct: number, flat: number) {
    if (!order) return;
    // High discount threshold: > 20% or > $15 requires Manager PIN
    const isHighComp = pct > 20 || flat > 1500;
    if (isHighComp) {
      setPendingDiscount({ pct, flat });
      setPinAction('high_comp');
      setReasonCode('vip_comp');
      setManagerPinInput('');
      setPinNotes('');
      setPinError(null);
      setShowDiscountModal(false);
      setShowPinModal(true);
      return;
    }

    applyDiscount({ orderId: order.id, discountPercent: pct, discountFlat: flat });
    setShowDiscountModal(false);
    triggerToast(`Discount applied: ${pct > 0 ? `${pct}%` : `$${(flat / 100).toFixed(2)}`}`);
  }

  function handleApplyCustomDiscount() {
    const pct = parseFloat(customPercentInput || '0');
    const flat = Math.round(parseFloat(customFlatInput || '0') * 100);
    handleSetDiscount(isNaN(pct) ? 0 : pct, isNaN(flat) ? 0 : flat);
  }

  async function handleConfirmManagerPin() {
    if (!managerPinInput.trim()) {
      setPinError('Please enter a 4–8 digit Manager PIN');
      return;
    }

    try {
      const auth = await verifyManagerPin(managerPinInput.trim());
      if (!auth.authorized) {
        setPinError(auth.error || 'Invalid manager authorization PIN');
        return;
      }

      // Execute protected action
      if (pinAction === 'void_order') {
        voidOrder({
          orderId: order.id,
          managerPin: managerPinInput.trim(),
          reasonCode,
          isCooked,
          notes: pinNotes,
        });
        setShowPinModal(false);
        triggerToast(`Order voided by ${auth.managerName || 'Manager'}${isCooked ? ' (Waste Debited)' : ''}`);
      } else if (pinAction === 'void_item' && targetItemId) {
        voidLineItem({
          orderId: order.id,
          itemId: targetItemId,
          managerPin: managerPinInput.trim(),
          reasonCode,
          isCooked,
          notes: pinNotes,
        });
        setShowPinModal(false);
        triggerToast(`Item voided by ${auth.managerName || 'Manager'}${isCooked ? ' (Waste Debited)' : ''}`);
      } else if (pinAction === 'open_drawer') {
        openDrawer({
          managerPin: managerPinInput.trim(),
          reason: reasonCode,
          notes: pinNotes,
        });
        hardwarePrinter.kickCashDrawer().catch(() => {});
        setShowPinModal(false);
        triggerToast(`Cash drawer opened by ${auth.managerName || 'Manager'}`);
      } else if (pinAction === 'high_comp' && pendingDiscount) {
        applyDiscount({
          orderId: order.id,
          discountPercent: pendingDiscount.pct,
          discountFlat: pendingDiscount.flat,
        });
        setShowPinModal(false);
        triggerToast(`High Comp authorized by ${auth.managerName || 'Manager'}`);
      }
    } catch (err: any) {
      setPinError(err.message || 'Authorization failed');
    }
  }

  return (
    <div className="flex flex-col h-full bg-card relative">
      {/* Toast Notification Banner */}
      {toastMessage && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-[#0f172a] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold px-4 py-2 rounded-full shadow-lg z-50 animate-bounce">
          {toastMessage}
        </div>
      )}

      {/* Ticket Header */}
      <div className="p-3.5 border-b border-border flex items-center justify-between shrink-0 bg-muted/60">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-black text-foreground uppercase tracking-wider">
              {order.table_number ? `Table ${order.table_number}` : 'Takeaway'}
            </h2>
            <span
              className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                order.status === 'open'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                  : order.status === 'sent'
                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                  : order.status === 'in-progress'
                  ? 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300'
                  : order.status === 'ready'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : 'bg-gray-100 text-gray-800 dark:bg-slate-500/25 dark:text-slate-300'
              }`}
            >
              {order.status}
            </span>
          </div>
          {order.server_name && (
            <p className="text-[10px] text-muted-foreground font-bold mt-0.5">Server: {order.server_name}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={initiateDrawerOpen}
            title="Pop Cash Drawer"
            className="text-xs font-black uppercase gap-1.5 min-h-[44px] sm:min-h-[48px] px-3.5 rounded-xl active:scale-[0.97]"
          >
            <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Drawer</span>
          </Button>
          <Button
            variant="outline"
            onClick={() => setActiveOrder(null)}
            className="text-xs font-black uppercase min-h-[44px] sm:min-h-[48px] px-3 rounded-xl active:scale-[0.97] text-muted-foreground hover:text-foreground"
          >
            Close
          </Button>
        </div>
      </div>

      {/* Ticket Items (Scrollable) */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-card">
        {order.items?.length === 0 ? (
          <div className="text-center text-cos-text-dim mt-16 p-4">
            <p className="text-xs font-bold uppercase tracking-wider">Ticket Empty</p>
            <p className="text-[10px] text-muted-foreground mt-1 leading-normal">
              Tap items on the menu grid to add to this ticket.
            </p>
          </div>
        ) : (
          order.items?.map((item: any) => (
            <div
              key={item.id}
              className={`border-b border-border/60 pb-2 flex justify-between items-start text-xs ${
                item.is_voided ? 'opacity-40 line-through bg-rose-50/50 dark:bg-rose-500/10 p-1.5 rounded-lg' : ''
              }`}
            >
              <div className="flex-1 pr-2">
                <p className="text-foreground font-bold flex items-center gap-1">
                  {item.quantity > 1 && (
                    <span className="text-foreground font-black">{item.quantity}x</span>
                  )}
                  <span>{item.name}</span>
                  <span className="text-[9px] font-extrabold bg-muted text-muted-foreground px-1 py-0.2 rounded ml-1">
                    S{item.seat_number ?? 1}
                  </span>
                  <span className={`text-[9px] font-black px-1.5 py-0.2 rounded ml-1 ${
                    (item.course_number || 1) === 1
                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                      : (item.course_number || 1) === 2
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                  }`}>
                    C{item.course_number || 1}
                  </span>
                  {item.is_voided && (
                    <span className="text-[8px] font-black bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300 px-1 rounded uppercase">
                      VOIDED ({item.void_reason || 'mistake'})
                    </span>
                  )}
                </p>
                {item.modifiers?.map((m: any) => (
                  <p key={m.id || m.name} className="text-muted-foreground text-[10px] ml-3">
                    — {m.name}
                  </p>
                ))}
                {item.notes && (
                  <p className="text-[#b45309] dark:text-[#f59e0b] text-[10px] ml-3 italic">{item.notes}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <p className="text-foreground font-bold font-mono">
                  ${((item.line_total || item.unit_price * (item.quantity || 1)) / 100).toFixed(2)}
                </p>
                {!item.is_voided && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setEditingItemNote(item);
                        setCustomKitchenNote(item.notes || '');
                        setCustomItemSeat(item.seat_number || 1);
                      }}
                      title="Edit kitchen instructions or seat"
                      className="min-h-[44px] min-w-[44px] sm:min-h-[48px] sm:min-w-[48px] rounded-xl hover:bg-muted active:scale-[0.97]"
                    >
                      <Tag className="w-4 h-4 text-muted-foreground" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => initiateVoidItem(item.id)}
                      title="Void line item"
                      className="min-h-[44px] min-w-[44px] sm:min-h-[48px] sm:min-w-[48px] rounded-xl text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 active:scale-[0.97]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Ticket Totals & Operations */}
      <div className="p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t-2 border-border bg-muted/60 shrink-0 space-y-3 sticky bottom-0 z-10 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.25)]">
        <div className="space-y-1 text-[11px] text-muted-foreground">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-mono">${(subtotal / 100).toFixed(2)}</span>
          </div>

          {discountAmount > 0 && (
            <div className="flex justify-between text-red-500 font-semibold">
              <span>Discounts Applied</span>
              <span className="font-mono">-${(discountAmount / 100).toFixed(2)}</span>
            </div>
          )}

          {/* Multi-Rate Tax Breakdown */}
          {taxResult.breakdown.alcohol.taxAmountCents > 0 ? (
            <div className="space-y-0.5 border-t border-dashed border-border pt-1">
              <div className="flex justify-between text-[10px]">
                <span>Food Tax (8.25%)</span>
                <span className="font-mono">
                  ${(Math.round(taxResult.breakdown.preparedFood.taxAmountCents * effectiveTaxRatio) / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span>Alcohol Tax (10.0%)</span>
                <span className="font-mono">
                  ${(Math.round(taxResult.breakdown.alcohol.taxAmountCents * effectiveTaxRatio) / 100).toFixed(2)}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex justify-between">
              <span>Tax (8.25%)</span>
              <span className="font-mono">${(tax / 100).toFixed(2)}</span>
            </div>
          )}

          <div className="flex justify-between text-xs text-foreground font-black pt-1.5 border-t border-border uppercase">
            <span>Total</span>
            <span className="font-mono text-foreground">${(total / 100).toFixed(2)}</span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          {order.status === 'open' && (
            <Button
              onClick={() => {
                fireOrder(order.id, {
                  onSuccess: () => {
                    triggerToast('Order sent to kitchen');
                    if (order.table_number) {
                      setView('tables');
                    }
                  },
                });
              }}
              isLoading={firing}
              disabled={firing || !order.items?.length}
              variant="warning"
              className="col-span-3 min-h-[48px] py-3 uppercase tracking-wider gap-2"
            >
              <Flame className="w-4 h-4" />
              <span>SEND TO KITCHEN</span>
            </Button>
          )}

          {['sent', 'in-progress', 'ready'].includes(order.status) && (
            <>
              {/* Batch Course 2 / Course 3 Firing Triggers */}
              {order.items?.some((i: any) => (i.course_number || 1) >= 2) && (
                <div className="col-span-3 grid grid-cols-2 gap-2 mb-1">
                  <Button
                    type="button"
                    variant="warning"
                    onClick={() => {
                      fireCourse({ orderId: order.id, courseNumber: 2 });
                      triggerToast('Course 2 (Mains) fired to kitchen');
                    }}
                    disabled={firingCourse}
                    className="min-h-[48px] py-2.5 px-3 uppercase tracking-wider gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-sm"
                  >
                    <Flame className="w-3.5 h-3.5" />
                    <span>Fire Mains (C2)</span>
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      fireCourse({ orderId: order.id, courseNumber: 3 });
                      triggerToast('Course 3 (Desserts) fired to kitchen');
                    }}
                    disabled={firingCourse}
                    className="min-h-[48px] py-2.5 px-3 uppercase tracking-wider gap-1.5 bg-rose-500 hover:bg-rose-600 text-white shadow-sm"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Fire Desserts (C3)</span>
                  </Button>
                </div>
              )}

              <Button
                onClick={() => setView('checkout')}
                variant="warning"
                className="col-span-3 min-h-[48px] py-3 uppercase tracking-wider gap-2"
              >
                <CreditCard className="w-4 h-4" />
                <span>PROCEED TO PAY</span>
              </Button>
            </>
          )}

          <Button
            variant="ghost"
            onClick={initiateVoidOrder}
            disabled={voiding}
            className="min-h-[48px] bg-card hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-xl py-2.5 text-[11px] font-black uppercase border-2 border-rose-200 dark:border-rose-500/40 shadow-xs [&>span]:flex-col [&>span]:gap-1"
          >
            <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>{isPostSend ? 'Void (PIN)' : 'Void'}</span>
          </Button>

          <Button
            variant="ghost"
            onClick={() => setShowDiscountModal(true)}
            className="min-h-[48px] bg-card hover:bg-blue-50 dark:hover:bg-blue-500/15 text-foreground rounded-xl py-2.5 text-[11px] font-black uppercase border-2 border-border shadow-xs [&>span]:flex-col [&>span]:gap-1"
          >
            <Tag className="w-4 h-4 text-muted-foreground" />
            <span>Promo</span>
          </Button>

          <Button
            variant="ghost"
            onClick={() => setView('menu')}
            className="min-h-[48px] bg-card hover:bg-blue-50 dark:hover:bg-blue-500/15 text-foreground rounded-xl py-2.5 text-[11px] font-black uppercase border-2 border-border shadow-xs [&>span]:flex-col [&>span]:gap-1"
          >
            <ClipboardList className="w-4 h-4 text-muted-foreground" />
            <span>Menu</span>
          </Button>
        </div>
      </div>

      {/* Coupon Discounts & Promo Modal */}
      {showDiscountModal && (
        <div className="absolute inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-card border border-border rounded-2xl max-w-xs w-full p-5 shadow-2xl space-y-4">
            <div className="border-b border-border pb-2 flex justify-between items-center">
              <div>
                <span className="text-[9px] font-black text-foreground uppercase tracking-wider block">
                  Ticket Savings
                </span>
                <h3 className="text-sm font-black text-foreground uppercase">Coupon Discounts</h3>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setShowDiscountModal(false)}
                aria-label="Close discount modal"
                className="min-h-[44px] min-w-[44px] rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.97]"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            <div className="space-y-2">
              <span className="text-[10px] font-black text-muted-foreground uppercase block">Preset Promotions</span>
              <div className="grid grid-cols-1 gap-1.5">
                <Button
                  variant="ghost"
                  onClick={() => handleSetDiscount(10, 0)}
                  className="w-full bg-muted/60 hover:bg-muted border border-border hover:border-ring hover:text-inherit p-2.5 h-auto rounded-xl text-left [&>span]:w-full [&>span]:justify-between [&>span]:items-center"
                >
                  <span className="text-xs font-bold text-foreground">10% Senior / Military Off</span>
                  <span className="text-[10px] font-black text-foreground">10% OFF</span>
                </Button>

                <Button
                  variant="ghost"
                  onClick={() => handleSetDiscount(0, 500)}
                  className="w-full bg-muted/60 hover:bg-muted border border-border hover:border-ring hover:text-inherit p-2.5 h-auto rounded-xl text-left [&>span]:w-full [&>span]:justify-between [&>span]:items-center"
                >
                  <span className="text-xs font-bold text-foreground">$5.00 Off Coupon</span>
                  <span className="text-[10px] font-black text-foreground">-$5.00</span>
                </Button>

                <Button
                  variant="ghost"
                  onClick={() => handleSetDiscount(15, 0)}
                  className="w-full bg-muted/60 hover:bg-muted border border-border hover:border-ring hover:text-inherit p-2.5 h-auto rounded-xl text-left [&>span]:w-full [&>span]:justify-between [&>span]:items-center"
                >
                  <span className="text-xs font-bold text-foreground">15% VIP Patron Discount</span>
                  <span className="text-[10px] font-black text-foreground">15% OFF</span>
                </Button>

                <Button
                  variant="ghost"
                  onClick={() => handleSetDiscount(25, 0)}
                  className="w-full bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-500/40 hover:text-inherit p-2.5 h-auto rounded-xl text-left [&>span]:w-full [&>span]:justify-between [&>span]:items-center"
                >
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-amber-700 dark:text-amber-400" />
                    <span>25% Manager Comp</span>
                  </span>
                  <span className="text-[10px] font-black text-amber-800 dark:text-amber-300">PIN REQ</span>
                </Button>
              </div>
            </div>

            <div className="border-t border-border pt-3 space-y-2">
              <span className="text-[10px] font-black text-muted-foreground uppercase block">
                Custom Discount Override
              </span>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  placeholder="Discount %"
                  value={customPercentInput}
                  onChange={(e) => setCustomPercentInput(e.target.value)}
                  className="w-full bg-background border border-input rounded-lg p-2 text-xs font-mono text-foreground"
                />
                <input
                  type="number"
                  placeholder="Flat ($)"
                  value={customFlatInput}
                  onChange={(e) => setCustomFlatInput(e.target.value)}
                  className="w-full bg-background border border-input rounded-lg p-2 text-xs font-mono text-foreground"
                />
              </div>
              <Button
                variant="brand"
                onClick={handleApplyCustomDiscount}
                className="w-full text-[10px] font-black uppercase tracking-wider"
              >
                Apply Custom Promo
              </Button>
            </div>

            <div className="border-t border-border pt-2">
              <Button
                variant="outline"
                onClick={() => handleSetDiscount(0, 0)}
                className="w-full bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-600 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:hover:bg-red-500/25 dark:hover:text-red-300 dark:border-red-500/40 text-[10px] font-bold uppercase"
              >
                Clear / Remove Discounts
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* F3.1 & F3.2: Manager PIN Authorization & Void Governance Modal */}
      {/* ============================================================ */}
      {showPinModal && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-card border-2 border-border rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-left">
            <div className="border-b border-border pb-3 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-100 dark:bg-amber-500/20 rounded-xl">
                  <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-foreground uppercase tracking-wider">
                    {pinAction === 'void_order'
                      ? 'Post-Send Order Void'
                      : pinAction === 'void_item'
                      ? 'Post-Send Item Void'
                      : pinAction === 'open_drawer'
                      ? 'Manual Drawer Open'
                      : 'Manager Authorization'}
                  </h3>
                  <p className="text-[10px] text-muted-foreground font-medium">Security Gatekeeper & Audit Ledger</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setShowPinModal(false)}
                aria-label="Close authorization modal"
                className="min-h-[44px] min-w-[44px] rounded-xl text-muted-foreground hover:text-foreground active:scale-[0.97]"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            {pinError && (
              <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs p-2.5 rounded-xl font-bold flex items-center gap-1.5">
                <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{pinError}</span>
              </div>
            )}

            {/* Manager PIN Input */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider block">
                Manager Authorization PIN
              </label>
              <div className="relative">
                <input
                  type="password"
                  maxLength={8}
                  autoFocus
                  placeholder="Enter Manager PIN (Demo: 5678)"
                  value={managerPinInput}
                  onChange={(e) => {
                    setManagerPinInput(e.target.value);
                    setPinError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleConfirmManagerPin();
                  }}
                  className="w-full bg-background border-2 border-input focus:border-ring rounded-xl p-3 text-center text-base tracking-widest font-mono font-bold text-foreground outline-none"
                />
              </div>
            </div>

            {/* Reason Code Dropdown */}
            {pinAction !== 'open_drawer' && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider block">
                  Mandatory Reason Code
                </label>
                <select
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                  className="w-full bg-background border border-input rounded-xl p-2.5 text-xs font-semibold text-foreground"
                >
                  <option value="customer_change">Customer Changed Mind</option>
                  <option value="kitchen_error">Kitchen Error / Wrong Preparation</option>
                  <option value="damaged">Dropped or Damaged Plate</option>
                  <option value="spill">Spill Incident</option>
                  <option value="wrong_order">Server Entry Mistake</option>
                  <option value="cold_food">Customer Returned / Cold Food</option>
                  <option value="86d_after_order">86'd After Order Placed</option>
                  <option value="vip_comp">VIP Patron Courtesy Comp</option>
                  <option value="other">Other Manager Override</option>
                </select>
              </div>
            )}

            {/* F3.2 Automated Waste Debiting Checkbox */}
            {(pinAction === 'void_order' || pinAction === 'void_item') && (
              <div className="p-3 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/40 rounded-xl space-y-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isCooked}
                    onChange={(e) => setIsCooked(e.target.checked)}
                    className="w-4 h-4 text-rose-600 rounded border-input focus:ring-rose-500"
                  />
                  <span className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    Food was prepped/cooked (Auto-log waste)
                  </span>
                </label>
                <p className="text-[10px] text-rose-700 dark:text-rose-300 ml-6 leading-tight">
                  Automatically reduces inventory and writes scrap loss to the food cost variance ledger.
                </p>
              </div>
            )}

            {/* Notes */}
            <div className="space-y-1">
              <input
                type="text"
                placeholder="Audit notes (optional)..."
                value={pinNotes}
                onChange={(e) => setPinNotes(e.target.value)}
                className="w-full bg-background border border-input rounded-xl p-2 text-xs font-medium text-foreground"
              />
            </div>

            {/* Confirm & Cancel Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowPinModal(false)}
                className="w-full uppercase tracking-wider"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="brand"
                onClick={handleConfirmManagerPin}
                className="w-full uppercase tracking-wider"
              >
                Authorize & Log
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Special Kitchen Notes & Seat Assignment Modal */}
      {editingItemNote && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-card rounded-3xl max-w-sm w-full p-5 shadow-2xl space-y-4 border border-border text-foreground">
            <div className="border-b border-border pb-2.5 flex justify-between items-start">
              <div>
                <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block">Special Instructions</span>
                <h3 className="text-sm font-black text-foreground uppercase truncate max-w-[240px]">{editingItemNote.name}</h3>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setEditingItemNote(null)}
                aria-label="Close notes editor"
                className="min-h-[44px] min-w-[44px] rounded-full"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-muted-foreground block mb-1">Kitchen Note / Allergy Alert</label>
                <input
                  type="text"
                  value={customKitchenNote}
                  onChange={(e) => setCustomKitchenNote(e.target.value)}
                  placeholder="e.g. Extra crispy, dressing on side, gluten allergy..."
                  className="w-full bg-background border border-input rounded-xl p-2.5 text-xs font-semibold text-foreground outline-none focus:border-ring"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-muted-foreground block mb-1">Seat Number</label>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 0].map((s) => (
                    <Button
                      key={s}
                      type="button"
                      variant="ghost"
                      onClick={() => setCustomItemSeat(s)}
                      className={`py-2 h-auto rounded-lg text-xs font-black ${
                        customItemSeat === s
                          ? 'bg-amber-500 text-slate-950 shadow-xs hover:bg-amber-500 hover:text-slate-950'
                          : 'bg-card text-muted-foreground border border-border hover:text-foreground'
                      }`}
                    >
                      {s > 0 ? `S${s}` : 'All'}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-border flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingItemNote(null)}
                className="flex-1 py-2.5 h-auto"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="brand"
                onClick={() => {
                  editingItemNote.notes = customKitchenNote.trim() || undefined;
                  editingItemNote.seat_number = customItemSeat;
                  setEditingItemNote(null);
                  triggerToast(`Updated instructions for ${editingItemNote.name}`);
                }}
                className="flex-1 py-2.5 h-auto uppercase tracking-wider"
              >
                Save Notes
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default OrderView;
