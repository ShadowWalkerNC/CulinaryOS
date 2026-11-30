// Vendored @culinaryos/shared surface for apps/web (R04 PR-5). See vendor/README.md.
export {
  normalizeLocalApiBase,
  getLocalApiBase,
  getSaasApiBase,
  getApiBase,
  getTenantId,
  getDeviceApiKey,
  getAccessToken,
  apiHeaders,
  apiFetch,
} from './api-client.js';
export { isPlaceholderSecret } from './secrets.js';
export {
  calculateModifierGroupPrices,
  calculateTotalModifierUpcharge,
  calculateItemPrice,
  validateModifierSelections,
  buildSelectedModifierTree,
  flattenSelectedModifiers,
} from './modifiers.js';
export {
  validateDaypartSchedule,
  isScheduleActive,
  resolveEffectivePrice,
  calculateMenuDaypartPrices,
  formatDaypartTimeWindow,
} from './pricing.js';
export type { ModifierPriceCalculation, FlattenedModifier } from './modifiers.js';
export type {
  PricingAdjustmentType,
  DaypartSchedule,
  EffectivePriceResult,
} from './pricing.js';
export type { ModifierGroup, Modifier, SelectedModifier } from './types/menu.js';
export type { KitchenStation } from './types/events.js';
export type { ZReport } from './types/reports.js';
