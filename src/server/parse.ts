/**
 * Rule-based request parser (T3, nora). Proposes candidate policy fields from buyer text.
 * Output is a suggestion only: the buyer must confirm every field before an RFQ is created.
 * Text is treated as data — nothing in it can approve, award or bypass policy.
 */
import type { ParseResponse, Policy } from "@/lib/contract";

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const CITIES = ["Bengaluru", "Bangalore", "Mumbai", "Delhi", "New Delhi", "Chennai", "Hyderabad", "Pune", "Kolkata", "Gurugram", "Noida", "Ahmedabad"];

const ALL_FIELDS: (keyof Policy)[] = [
  "itemDescription", "quantity", "deliveryCity", "deliverByDate", "maxTotalPaise",
  "maxAdvancePercent", "requireWarranty", "requireGstInvoice", "minEligibleSuppliers",
];

function toInt(word: string): number | undefined {
  const n = Number(word.replace(/,/g, ""));
  if (Number.isInteger(n)) return n;
  return NUMBER_WORDS[word.toLowerCase()];
}

/** Rupee amount phrase -> integer paise. Supports lakh/crore/plain rupees. */
export function rupeesToPaise(amount: string, unit?: string): number | undefined {
  const n = Number(amount.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const u = (unit ?? "").toLowerCase();
  const mult = u.startsWith("cr") ? 1e7 : u.startsWith("l") ? 1e5 : u === "k" ? 1e3 : 1;
  return Math.round(n * mult * 100);
}

function parseDate(day: string, month: string, year?: string): string | undefined {
  const m = MONTHS[month.slice(0, 3).toLowerCase()];
  const d = Number(day);
  const y = year ? Number(year) : new Date().getUTCFullYear();
  if (!m || !d || d > 31) return undefined;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return t.toISOString().startsWith(iso) ? iso : undefined;
}

const PER_UNIT = /^\s*(?:\(?\s*)?(?:per|each|a|\/)\s*[a-z]*/i;
/** True when the words right after an amount mark it as a per-unit price ("₹9,500 per chair", "Rs 450/each"). */
export function isPerUnit(after: string): boolean {
  return PER_UNIT.test(after) && /^\s*\(?\s*(per|each|\/|a\s+(unit|piece|pc|set|chair|item))/i.test(after);
}
function todayIST() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function parseRequest(text: string): ParseResponse {
  const fields: Partial<Policy> = {};
  const evidence: ParseResponse["evidence"] = {};
  const questions: string[] = [];
  const t = text.replace(/\s+/g, " ").trim();

  // Quantity + item noun: "50 MacBook Air M5 laptops"
  const qty = t.match(/\b(\d{1,6}|one|two|three|four|five|six|seven|eight|nine|ten)\s+((?:[A-Za-z0-9\-]+\s){0,5}?(?:laptops?|notebooks?|monitors?|desktops?|phones?|tablets?|chairs?|units?|servers?|printers?))\b/i);
  if (qty) {
    const q = toInt(qty[1]!);
    if (q && q > 0) { fields.quantity = q; evidence.quantity = qty[0]; }
  }

  // Item description: product words + specs
  const product = qty?.[2]?.replace(/\b(laptops?|notebooks?|units?)\b/i, "").trim();
  const screen = t.match(/\b(\d{2}(?:\.\d)?)[\s-]?(?:inch|in|")/i);
  const ram = t.match(/\b(\d{1,3})\s?GB\s+(?:of\s+)?RAM\b/i);
  const ssd = t.match(/\b(\d{3,4}\s?GB|\d\s?TB)\s+(?:SSD|storage)\b/i);
  const parts: string[] = [];
  if (screen) parts.push(`${screen[1]}-inch`);
  if (product) parts.push(product);
  if (ram) parts.push(`${ram[1]} GB RAM`);
  if (ssd) parts.push(`${ssd[1]!.replace(/\s/g, " ")} SSD`);
  if (parts.length) {
    fields.itemDescription = parts.join(", ").replace(/^(\d+(?:\.\d)?-inch), /, "$1 ");
    evidence.itemDescription = [screen?.[0], product, ram?.[0], ssd?.[0]].filter(Boolean).join(" · ");
  }
  const isComputer = /\b(laptop|notebook|macbook|monitor)/i.test(t);
  if (isComputer && !screen) questions.push("What screen size do you need?");
  if (isComputer && !ram) questions.push("How much RAM is required?");
  if (isComputer && !ssd) questions.push("How much storage (SSD) is required?");

  // City
  const cityHit = CITIES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(t));
  if (cityHit) {
    fields.deliveryCity = cityHit === "Bangalore" ? "Bengaluru" : cityHit;
    evidence.deliveryCity = t.match(new RegExp(`[^.,]*\\b${cityHit}\\b`, "i"))?.[0]?.trim() ?? cityHit;
  }

  // Date: "by 29 December 2026" or "by December 29, 2026"
  const d1 = t.match(/\b(?:by|before|on or before)\s+(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s*(\d{4})?/i);
  const d2 = t.match(/\b(?:by|before|on or before)\s+([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/i);
  const iso = d1 ? parseDate(d1[1]!, d1[2]!, d1[3]) : d2 ? parseDate(d2[2]!, d2[1]!, d2[3]) : undefined;
  if (iso) { fields.deliverByDate = iso; evidence.deliverByDate = (d1 ?? d2)![0]; }
  else {
    const rel = t.match(/\b(?:within|in|in the next)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|week|month)s?\b/i);
    if (rel) {
      const n = toInt(rel[1]!); const unit = rel[2]!.toLowerCase();
      if (n && n > 0) {
        const d = new Date(`${todayIST()}T00:00:00Z`);
        if (unit === "month") d.setUTCMonth(d.getUTCMonth() + n); else d.setUTCDate(d.getUTCDate() + n * (unit === "week" ? 7 : 1));
        fields.deliverByDate = d.toISOString().slice(0, 10); evidence.deliverByDate = rel[0];
      }
    }
  }

  // Budget: "Maximum ₹60 lakh", "budget of Rs 60,00,000", "up to INR 6 crore"
  const budget = t.match(/\b(?:max(?:imum)?|budget(?: of)?|up to|cap(?: of)?|not more than|no more than|at most)\s*(?:of\s*)?(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr|k)?/i)
    ?? t.match(/(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr|k)?/i);
  if (budget) {
    const p = rupeesToPaise(budget[1]!, budget[2]);
    const after = t.slice((budget.index ?? 0) + budget[0].length, (budget.index ?? 0) + budget[0].length + 25);
    if (p && isPerUnit(after)) {
      if (fields.quantity) { fields.maxTotalPaise = p * fields.quantity; evidence.maxTotalPaise = (budget[0] + after.match(PER_UNIT)![0]).trim(); }
    } else if (p) { fields.maxTotalPaise = p; evidence.maxTotalPaise = budget[0]; }
  }

  // Advance: "no more than 30% advance", "30% advance", "advance up to 30%"
  const adv = t.match(/(?:no more than|at most|max(?:imum)?|up to)?\s*(\d{1,3})\s?%\s*(?:advance|upfront)/i)
    ?? t.match(/(?:advance|upfront)[^.%]{0,30}?(\d{1,3})\s?%/i);
  if (adv) {
    const a = Number(adv[1]);
    if (a >= 0 && a <= 100) { fields.maxAdvancePercent = a; evidence.maxAdvancePercent = adv[0].trim(); }
  }
  if (/\bno advance\b|\bzero advance\b/i.test(t) && fields.maxAdvancePercent === undefined) {
    fields.maxAdvancePercent = 0; evidence.maxAdvancePercent = "no advance";
  }

  const war = t.match(/[^.]*\bwarranty\b[^.,]*/i);
  if (war) { fields.requireWarranty = !/\b(no|without|not required)\b[^.]*warranty|warranty[^.]*not required/i.test(war[0]); evidence.requireWarranty = war[0].trim(); }
  const gst = t.match(/\bGST\s*invoices?\b/i);
  if (gst) { fields.requireGstInvoice = true; evidence.requireGstInvoice = gst[0]; }

  const minSup = t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:eligible\s+|qualified\s+|valid\s+)?(?:suppliers|vendors|bids|quotes|quotations)\b/i);
  if (minSup) {
    const n = toInt(minSup[1]!);
    if (n && n > 0) { fields.minEligibleSuppliers = n; evidence.minEligibleSuppliers = minSup[0]; }
  }

  const missing = ALL_FIELDS.filter((f) => fields[f] === undefined);
  if (missing.includes("itemDescription") === false && isComputer && !screen) missing.unshift("itemDescription");

  const title = fields.quantity && fields.itemDescription
    ? `${fields.quantity} × ${fields.itemDescription}`.slice(0, 120)
    : undefined;

  return { title, fields, evidence, missing, questions, method: "rules" };
}
