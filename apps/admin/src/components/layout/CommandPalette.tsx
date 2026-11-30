import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Search } from '@culinaryos/ui';

type PaletteRole = 'manager' | 'owner';

interface PaletteItem {
  to: string;
  label: string;
  hint: string;
  minRole: PaletteRole;
}

const ITEMS: PaletteItem[] = [
  { to: '/dashboard', label: 'Executive Dashboard', hint: 'Pulse', minRole: 'manager' },
  { to: '/operations', label: 'Checklists & Approvals', hint: 'Tasks', minRole: 'manager' },
  { to: '/scheduling', label: 'Shift Roster & Labor', hint: 'Roster', minRole: 'manager' },
  { to: '/reservations', label: 'Reservations Book', hint: 'Bookings', minRole: 'manager' },
  { to: '/menu', label: 'Menu & Recipes', hint: 'Catalog', minRole: 'manager' },
  { to: '/pantry', label: 'Pantry & Par Levels', hint: 'Inventory', minRole: 'manager' },
  { to: '/purchasing', label: 'Purchasing & Vendors', hint: 'Orders', minRole: 'manager' },
  { to: '/campaigns', label: 'Campaign Studio', hint: 'Marketing', minRole: 'manager' },
  { to: '/tools', label: 'Extensions & Marketplace', hint: 'Addons', minRole: 'manager' },
  { to: '/displays', label: 'Displays & Signage', hint: 'Screens', minRole: 'manager' },
  { to: '/staff', label: 'Staff & Talent ATS', hint: 'Team', minRole: 'manager' },
  { to: '/reports', label: 'Financials & P&L', hint: 'Reports', minRole: 'manager' },
  { to: '/intelligence', label: "Chef's Intelligence", hint: 'AI', minRole: 'manager' },
  { to: '/data', label: 'Bulk Data Actions', hint: 'Data', minRole: 'manager' },
  { to: '/health', label: 'System Health & Repair', hint: 'System', minRole: 'manager' },
  { to: '/integrations', label: 'Integrations Hub', hint: 'Links', minRole: 'manager' },
  { to: '/interagency/consent', label: 'Data Sharing Consents', hint: 'Privacy', minRole: 'manager' },
  { to: '/roles', label: 'RBAC Roles & Matrix', hint: 'Access', minRole: 'owner' },
  { to: '/settings', label: 'Settings & Tax Routing', hint: 'Config', minRole: 'owner' },
];

const ROLE_RANK: Record<string, number> = { owner: 2, manager: 1 };

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

// M01-05 Global Command Palette. Navigation-only: destructive commands are
// intentionally absent here — mutations stay behind the Manager-PIN gates on
// their destination pages, so no destructive path can run from the palette.
export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { role } = useAuth();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const rank = ROLE_RANK[role ?? ''] ?? 1;
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ITEMS.filter(
      (i) =>
        (ROLE_RANK[i.minRole] ?? 1) <= rank &&
        (q === '' || i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q))
    );
  }, [query, rank]);

  useEffect(() => {
    if (open) {
      openerRef.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setActive(0);
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => {
        clearTimeout(t);
        openerRef.current?.focus?.();
      };
    }
  }, [open ]);

  useEffect(() => {
    setActive(0);
  }, [query ]);

  useEffect(() => {
    listRef.current
      ?.querySelector('[data-palette-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [active ]);

  if (!open) return null;

  function go(to: string) {
    onClose();
    navigate(to);
  }

  // Dialog-level keys: arrows/enter/escape work from anywhere inside the
  // overlay (input or options), and Tab cycles within the dialog.
  function onDialogKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Tab') {
      const root = containerRef.current;
      if (!root) return;
      const focusables = Array.from(root.querySelectorAll<HTMLElement>('input, button'));
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      const idx = focusables.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      if (e.shiftKey) {
        if (idx <= 0) last.focus();
        else focusables[idx - 1]?.focus();
      } else {
        if (idx === -1 || idx >= focusables.length - 1) first.focus();
        else focusables[idx + 1]?.focus();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (items.length === 0 ? 0 : (a + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (items.length === 0 ? 0 : (a - 1 + items.length) % items.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = items[active];
      if (item) go(item.to);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh] bg-slate-950/70 backdrop-blur-xs animate-fadeIn">
      <div className="absolute inset-0" onClick={onClose} />
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onDialogKeyDown}
        className="relative w-full max-w-lg bg-[#121824] border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden animate-scaleUp"
      >
        <div className="flex items-center gap-2.5 px-4 border-b border-slate-800">
          <Search className="w-4 h-4 text-amber-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a module..."
            aria-label="Command palette search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-listbox"
            aria-activedescendant={items.length > 0 ? `palette-option-${active}` : undefined}
            className="flex-1 min-h-[52px] bg-transparent text-sm font-semibold text-slate-100 placeholder:text-slate-500 outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-[#1c2028] border border-slate-700 text-slate-400 text-[10px] font-mono font-bold shrink-0">
            ESC
          </kbd>
        </div>
        <div ref={listRef} id="palette-listbox" role="listbox" aria-label="Admin modules" className="max-h-[50vh] overflow-y-auto p-2 space-y-2">
          {items.length === 0 && (
            <p className="text-xs text-slate-500 font-semibold text-center py-6">
              No modules match “{query.trim()}”.
            </p>
          )}
          {items.map((item, idx) => (
            <button
              key={item.to}
              type="button"
              role="option"
              id={`palette-option-${idx}`}
              aria-selected={idx === active}
              data-palette-active={idx === active}
              onClick={() => go(item.to)}
              onMouseEnter={() => setActive(idx)}
              className={`w-full min-h-[48px] px-3 rounded-xl flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99] ${
                idx === active ? 'bg-amber-500 text-slate-950' : 'text-slate-200 hover:bg-slate-800/70'
              }`}
            >
              <span className="text-xs font-black uppercase tracking-wider truncate">{item.label}</span>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                  idx === active
                    ? 'bg-slate-950/15 border-slate-950/20 text-slate-900'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {item.hint}
              </span>
            </button>
          ))}
        </div>
        <div className="px-4 py-2.5 border-t border-slate-800 flex items-center gap-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
          <span>↑↓ Navigate</span>
          <span>Enter Open</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}
