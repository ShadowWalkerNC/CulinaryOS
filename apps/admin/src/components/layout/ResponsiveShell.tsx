import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useDevice } from '../../context/DeviceContext';
import { useAuth } from '../../context/AuthContext';
import { DesktopSidebar } from './DesktopSidebar';
import { TabletHeaderNav } from './TabletHeaderNav';
import { MobileBottomNav } from './MobileBottomNav';
import { MobileQuickActionsSheet } from './MobileQuickActionsSheet';
import { CommandPalette } from './CommandPalette';
import { CulinaryAppLauncher, Bell, Sparkles, LogOut, Search, Store } from '@culinaryos/ui';

interface ResponsiveShellProps {
  children: React.ReactNode;
  onOpenOnboarding?: () => void;
}

export function ResponsiveShell({ children, onOpenOnboarding }: ResponsiveShellProps) {
  const { effectiveDevice, previewMode } = useDevice();
  const { session, logout } = useAuth();
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();

  // M01-05: global Cmd/Ctrl+K toggles the command palette on every device.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeProfile = typeof window !== 'undefined' ? (localStorage.getItem('culinaryos_active_profile') || 'cheezies') : 'cheezies';
  const locationName = activeProfile === 'cheezies' ? 'Cheezies Gourmet — Ohio Pilot Unit #01' : 'Alley Katz & Half Baked — Unit #01 Downtown';

  // Desktop Shell Layout
  if (effectiveDevice === 'desktop') {
    return (
      <div className="flex h-screen bg-[#0f131c] text-slate-100 overflow-hidden font-sans antialiased select-none">
        <DesktopSidebar />

        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {/* Desktop Top Administrative Header (PRD 1440px+ Workstation Layout) */}
          <header className="bg-[#181c24] border-b border-slate-800 px-6 h-16 flex items-center justify-between shrink-0 shadow-[0_1px_8px_rgba(0,0,0,0.3)] z-20">
            {/* Left: Location & Unit Switcher */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#262a33] border border-slate-700/60 text-left">
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">
                    Location
                  </span>
                  <span className="text-xs font-bold text-slate-100 mt-0.5">
                    {locationName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 ml-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span className="text-[10px] font-bold text-emerald-400">Online</span>
                </div>
              </div>
            </div>

            {/* Center: Command Bar Quick Jump (⌘K) */}
            <div className="flex-1 max-w-md mx-6">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command palette"
                className="relative flex items-center w-full h-12 min-h-[48px] pl-9 pr-14 rounded-lg bg-[#0a0e16] border border-slate-800 hover:border-amber-500/60 text-slate-500 text-xs transition-colors active:scale-[0.99] cursor-pointer"
              >
                <Search className="w-4 h-4 absolute left-3 text-slate-400 pointer-events-none" />
                <span className="font-medium">Search modules...</span>
                <kbd className="absolute right-2.5 px-1.5 py-0.5 rounded bg-[#1c2028] border border-slate-700 text-slate-400 text-[10px] font-mono font-bold">
                  ⌘K
                </kbd>
              </button>
            </div>

            {/* Right: Station Mode, Apps Launcher & User Profile */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#262a33] border border-slate-700/60 text-left">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">
                    Station Mode
                  </span>
                  <span className="text-xs font-semibold text-slate-200 mt-0.5">
                    Shift: Lunch Service
                  </span>
                </div>
              </div>

              <CulinaryAppLauncher activeApp="admin" tone="dark" />

              <div className="flex items-center gap-2.5 pl-2 border-l border-slate-800">
                <div className="flex flex-col text-right">
                  <span className="text-xs font-bold text-slate-100 leading-tight">
                    {session?.displayName || 'Chef Gabriel M.'}
                  </span>
                  <span className="text-[10px] font-semibold text-amber-400 leading-none mt-0.5">
                    {session?.role === 'owner' ? 'Owner / Operator' : 'Executive Chef & GM'}
                  </span>
                </div>
                <div
                  className="w-8 h-8 rounded-full bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center ring-2 ring-amber-400/50 shadow-sm"
                  title={`Signed in as ${session?.displayName || 'Manager'}`}
                >
                  {session?.role === 'owner' ? 'OW' : 'GM'}
                </div>
              </div>

              <button
                type="button"
                onClick={logout}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 border border-slate-700/60 hover:border-red-500/30 transition-all active:scale-[0.96] cursor-pointer"
                title="Sign out of Admin console"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Subheader Breadcrumb & Operational Nav Ribbon */}
          <div className="bg-[#0f131c] border-b border-slate-800/80 px-6 h-12 flex items-center justify-between shrink-0 z-10 text-xs">
            <div className="flex items-center gap-2 text-slate-400">
              <span className="font-bold uppercase tracking-wider text-[11px] text-slate-500">
                Admin Workspace
              </span>
              <span className="text-slate-600">/</span>
              <span className="font-bold text-slate-200 capitalize">
                {location.pathname.replace('/', '') || 'Dashboard'}
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenOnboarding}
              className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Setup Assistant</span>
            </button>
          </div>

          {/* Desktop Main Content Canvas */}
          <main className="flex-1 overflow-y-auto p-6 lg:p-8 bg-[#0f131c]">
            <div className="max-w-7xl mx-auto">{children}</div>
          </main>
        </div>
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      </div>
    );
  }

  // Tablet Shell Layout
  if (effectiveDevice === 'tablet') {
    const isSimulated = previewMode === 'tablet';

    const content = (
      <div className="min-h-screen bg-[#0f131c] text-slate-100 flex flex-col font-sans antialiased select-none">
        <TabletHeaderNav onOpenPalette={() => setPaletteOpen(true)} />
        <main className="flex-1 p-5 md:p-6 max-w-5xl w-full mx-auto overflow-y-auto">
          {children}
        </main>
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      </div>
    );

    if (isSimulated) {
      return (
        <div className="min-h-[calc(100vh-38px)] bg-slate-950 p-4 md:p-8 flex justify-center items-start overflow-y-auto">
          <div className="w-full max-w-[834px] bg-[#0f131c] rounded-3xl shadow-2xl border-4 border-slate-800 overflow-hidden ring-1 ring-slate-700/50 min-h-[900px]">
            {content}
          </div>
        </div>
      );
    }

    return content;
  }

  // Mobile Shell Layout: unlocked <768px admin per D12 Defect 1 —
  // compact header + full module content + bottom nav + quick actions.
  return (
    <div className="min-h-screen bg-[#0f131c] text-slate-100 flex flex-col font-sans antialiased select-none">
      <header className="bg-[#181c24] border-b border-slate-800 px-4 py-2.5 flex items-center justify-between sticky top-0 z-30 shadow-md">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="font-extrabold text-xs text-slate-100 truncate">{locationName}</p>
            <p className="text-[10px] text-slate-400 font-medium">Admin Mobile</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
            className="min-h-[48px] min-w-[48px] rounded-xl bg-[#262a33] hover:bg-[#323742] text-slate-200 border border-slate-700/60 flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer"
          >
            <Search className="w-5 h-5 text-amber-400" />
          </button>
          <button
            type="button"
            onClick={logout}
            aria-label="Sign out"
            className="min-h-[48px] min-w-[48px] rounded-xl bg-[#262a33] hover:bg-red-500/20 text-slate-300 hover:text-red-400 border border-slate-700 hover:border-red-500/40 flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-4 pb-24 w-full">
        {children}
      </main>
      <MobileBottomNav onOpenQuickActions={() => setQuickActionsOpen(true)} />
      <MobileQuickActionsSheet isOpen={quickActionsOpen} onClose={() => setQuickActionsOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
