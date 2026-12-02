// When a membership is frozen for an injury (issue #443): the day checks shared by the roster, a wrestler's sessions,
// booking and attendance. Frozen from start_date up to the day before end_date (the day the wrestler is back). No imports,
// so any module can use it. Freezing and changing a freeze are in lib/membership-freeze.ts.
export type FreezeDays = {order_id: string; start_date: string; end_date: string};
export const frozenOn = (freezes: FreezeDays[], orderId: string, date: string) =>
  freezes.some(f => f.order_id === orderId && f.start_date <= date && date < f.end_date);
// The same test in SQL over orders (alias o or orders): binds the date twice.
export const NOT_FROZEN = (alias: string) => `NOT EXISTS (SELECT 1 FROM membership_freezes z WHERE z.order_id=${alias}.id AND z.start_date<=? AND ?<z.end_date)`;
