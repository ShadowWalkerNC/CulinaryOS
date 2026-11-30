// ============================================================
// CulinaryOS — Menu Board (shared direct + Cast receiver visual)
// Presentational only: categories, prices, sold-out sync, freshness.
// ============================================================

import React from 'react';
import { DisplayShell, StatusChip } from '@culinaryos/display';

export interface MenuBoardCategoryItem {
  id?: string;
  name: string;
  priceCents?: number;
  description?: string;
  available?: boolean;
  isSoldOut?: boolean;
  is86?: boolean;
  isFeatured?: boolean;
}

export interface MenuBoardCategory {
  name: string;
  items?: MenuBoardCategoryItem[];
}

export interface MenuBoardSpecial {
  name: string;
  description?: string;
  priceCents?: number;
}

export interface MenuBoardProps {
  categories: MenuBoardCategory[];
  specialItem?: MenuBoardSpecial | null;
  updatedAt?: string | null;
  online: boolean;
  headerTitle?: string;
}

export const MenuBoard: React.FC<MenuBoardProps> = ({
  categories,
  specialItem,
  updatedAt,
  online,
  headerTitle = 'OUR MENU',
}) => {
  return (
    <DisplayShell
      brand="culinaryos"
      online={online}
      headerProps={{
        title: headerTitle,
        subtitle: 'FRESH LOCALLY SOURCED INGREDIENTS • PREPARED TO ORDER',
        stationLabel: 'MAIN DINING',
      }}
      remoteHints={['Prices include local sales tax where applicable', 'Ask server about dietary modifications']}
    >
      <div className="flex-1 flex flex-col justify-between font-mono gap-6">
        {/* Categories Grid */}
        <div className="grid grid-cols-2 gap-8 flex-1">
          {categories.map((cat, cIdx) => (
            <div
              key={cIdx}
              className="bg-[#0b121e] border-2 border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-col"
            >
              <div className="pb-3 border-b border-amber-400/40 mb-4 flex items-center justify-between">
                <h3 className="text-2xl font-black text-amber-400 uppercase tracking-widest">
                  {cat.name}
                </h3>
                <span className="text-xs uppercase bg-slate-800 text-slate-300 font-bold px-2 py-0.5 rounded">
                  Craft Kitchen
                </span>
              </div>

              <div className="space-y-4 flex-1">
                {(cat.items || []).map((item, iIdx) => {
                  const isSoldOut = item.isSoldOut || item.is86 || item.available === false;
                  const priceStr =
                    typeof item.priceCents === 'number' ? `$${(item.priceCents / 100).toFixed(0)}` : '';

                  return (
                    <div
                      key={item.id || iIdx}
                      className={`p-3.5 rounded-2xl border transition-all ${
                        isSoldOut
                          ? 'bg-zinc-900/40 border-zinc-800 opacity-50'
                          : item.isFeatured
                          ? 'bg-amber-950/20 border-amber-500/40'
                          : 'bg-slate-900/60 border-slate-800'
                      }`}
                    >
                      <div className="flex items-baseline justify-between">
                        <div className="flex items-center gap-3">
                          <span
                            className={`text-xl font-black tracking-tight ${
                              isSoldOut ? 'line-through text-slate-400' : 'text-white'
                            }`}
                          >
                            {item.name}
                          </span>
                          {item.isFeatured && !isSoldOut && (
                            <StatusChip label="FEATURED" variant="cooking" size="sm" />
                          )}
                          {isSoldOut && (
                            <span className="text-xs font-black uppercase tracking-wider bg-rose-600 text-white px-2 py-0.5 rounded">
                              SOLD OUT
                            </span>
                          )}
                        </div>

                        {priceStr && (
                          <span className="text-2xl font-black text-amber-400 font-mono">
                            {priceStr}
                          </span>
                        )}
                      </div>

                      {item.description && (
                        <p className="text-sm font-sans text-slate-400 font-medium mt-1">
                          {item.description}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Featured Daily Special Strip */}
        {specialItem && (
          <div className="bg-gradient-to-r from-amber-950/60 via-[#181102] to-amber-950/60 border-2 border-amber-400/60 rounded-2xl px-8 py-3.5 flex items-center justify-between shadow-2xl">
            <div className="flex items-center gap-4">
              <span className="bg-amber-400 text-black font-black uppercase px-3 py-1 rounded text-sm tracking-widest">
                TODAY'S SPECIAL
              </span>
              <div>
                <span className="text-xl font-black text-white">{specialItem.name}</span>
                <span className="text-slate-400 font-sans text-sm ml-3">
                  {specialItem.description}
                </span>
              </div>
            </div>

            {typeof specialItem.priceCents === 'number' && (
              <span className="text-3xl font-black text-amber-400 font-mono">
                ${(specialItem.priceCents / 100).toFixed(0)}
              </span>
            )}
          </div>
        )}

        {/* Freshness footer */}
        <div className="flex items-center justify-between text-xs font-sans text-slate-500 px-1">
          <span>
            {online
              ? updatedAt
                ? `Updated ${new Date(updatedAt).toLocaleTimeString()}`
                : 'Live'
              : 'Offline — showing last synced menu'}
          </span>
          {!online && (
            <span className="font-bold uppercase tracking-wider text-amber-500">
              Reconnecting…
            </span>
          )}
        </div>
      </div>
    </DisplayShell>
  );
};
