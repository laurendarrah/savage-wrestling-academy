// The typed word for a permanent delete (issue #388). The page asks the owner to type DELETE before the button works
// (public/delete-confirm.js); the server checks it again, so a delete never happens from a stray click or request.
export const DELETE_WORD = 'DELETE';
export const confirmsDelete = (v: unknown) => typeof v === 'string' && v.length <= 20 && v.trim().toLowerCase() === 'delete';
export const TYPE_DELETE = 'Type DELETE to confirm, then try again.';

// The phrase before the owner cancels a family's membership (issue #447; Justin, Dec 2: "have me type cancel membership
// before canceling"), checked here as well as on the page, in any capitals.
export const CANCEL_PHRASE = 'CANCEL MEMBERSHIP';
export const confirmsCancel = (v: unknown) => typeof v === 'string' && v.length <= 40 && v.trim().replace(/\s+/g, ' ').toLowerCase() === 'cancel membership';
export const TYPE_CANCEL = 'Type CANCEL MEMBERSHIP to confirm, then try again.';

// The word before the owner freezes a membership (issue #458; Justin, Dec 2: "also type freeze to freeze"), checked here
// as well as on the page, in any capitals. Changing the day back or ending a freeze needs no word.
export const FREEZE_WORD = 'FREEZE';
export const confirmsFreeze = (v: unknown) => typeof v === 'string' && v.length <= 20 && v.trim().toLowerCase() === 'freeze';
export const TYPE_FREEZE = 'Type FREEZE to confirm, then try again.';

// The word before a payment is voided (issue #483; Justin, Dec 3: "when voiding a payment type void"): Void on Payments
// and Undo cash on the roster. Checked here as well as on the page, in any capitals.
export const VOID_WORD = 'VOID';
export const confirmsVoid = (v: unknown) => typeof v === 'string' && v.length <= 20 && v.trim().toLowerCase() === 'void';
export const TYPE_VOID = 'Type VOID to confirm, then try again.';
