import { parseUnits } from "viem";

/**
 * Reads an 18-decimal amount as typed. A lone comma is a decimal comma, because phone keypads offer
 * one in many regions. An amount that could be read two ways, such as 1,000, is refused, not guessed.
 */
export function parseAmount(text: string): bigint | undefined {
  const typed = text.trim();
  if (/^[1-9]\d{0,2},\d{3}$/.test(typed)) return undefined;
  const [, whole = "", fraction = ""] = /^(\d*)(?:[.,](\d*))?$/.exec(typed) ?? [];
  if (!(whole + fraction) || fraction.length > 18) return undefined;
  const value = parseUnits(`${whole || "0"}.${fraction || "0"}`, 18);
  return value < 2n ** 127n ? value : undefined;
}
