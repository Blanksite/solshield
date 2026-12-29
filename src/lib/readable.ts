/** "1234.56789" becomes "1,234.57", and dust stays visible as "<0.0001". */
export function readable(value: string | number): string {
  const number = Math.abs(Number(value));
  if (!Number.isFinite(number)) return "some";
  if (number === 0) return "0";
  if (number < 0.0001) return "<0.0001";
  if (number >= 1e15) return "some";
  return number.toLocaleString("en-US", { maximumFractionDigits: number >= 1000 ? 0 : number >= 1 ? 2 : 4 });
}
