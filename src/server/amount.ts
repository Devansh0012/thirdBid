const scales: Record<string, number> = {
  rupee: 2, k: 5, thousand: 5, l: 7, lakh: 7, lac: 7, crore: 9, cr: 9,
};

/** Shift the decimal point exactly. Reject fractions of a paise and unsafe integers. */
export function rupeesToPaise(amount: string, unit = "rupees"): number | undefined {
  const places = scales[unit.toLowerCase().replace(/s$/, "")];
  if (places === undefined || !/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/.test(amount)) return;
  const [integer, fraction = ""] = amount.replaceAll(",", "").split(".");
  if (/[1-9]/.test(fraction.slice(places))) return;
  const paise = Number(integer + fraction.slice(0, places).padEnd(places, "0"));
  return Number.isSafeInteger(paise) && paise > 0 ? paise : undefined;
}

export const perUnit = /^\s*\(?\s*(?:per\b(?:\s+[a-z]+)?|each\b|apiece\b|a\s+(?:unit|piece|pc|set|chair|item)\b|\/\s*[a-z]+)/i;
export function isPerUnit(after: string) {
  return perUnit.test(after);
}
