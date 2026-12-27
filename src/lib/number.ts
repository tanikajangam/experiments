// Typed numbers: up to 4 digits, then two decimals at most, with a point or a comma.
export function parseNumber(typed: string): { text: string; value: number | null } {
  const m = /^(\d{0,4})\d*(\.\d{0,2})?/.exec(typed.replace(/,/g, '.').replace(/[^\d.]/g, ''))!
  const text = m[1] + (m[2] ?? '')
  return { text, value: /\d/.test(text) ? Number(text) : null }
}

/** Two decimals, so 2.1 + 1 is 3.1 and not 3.1000000000000001. */
export const round2 = (n: number) => Math.round(n * 100) / 100
