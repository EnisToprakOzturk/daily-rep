// The PC shows the code in groups (abcd-ef01-…) so it can be typed; dashes, spaces and case don't count.
// Must match backend/app/pairing.py normalize().
export function normalizePairingCode(input: string): string {
  return input.toLowerCase().replace(/[^0-9a-f]/g, '');
}

export const PAIRING_CODE_LENGTH = 32;
