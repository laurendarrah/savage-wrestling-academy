// How a phone number is shown (issue #521): a 10-digit US number, or 11 digits starting with 1, reads (570) 709-9105.
// Anything else is shown as the family typed it. Stored numbers are never changed.
export function displayPhone(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  const digits = raw.replace(/\D/g, ''), ten = digits.length === 11 && digits[0] === '1' ? digits.slice(1) : digits;
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : raw;
}
