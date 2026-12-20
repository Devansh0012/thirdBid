import {
  PolicySchema, type CommercialTermKind, type FieldReview, type ParseResponse,
  type Policy, type PolicyKey, type SourceSpan,
} from "@/lib/contract";
import { resolveRelativeDate, todayIST } from "./india-date";
import { perUnit, rupeesToPaise } from "./amount";
export { isPerUnit, rupeesToPaise } from "./amount";

export const keys = PolicySchema.keyof().options;
const words = ["zero","one","two","three","four","five","six","seven","eight","nine","ten"];
const number = (s: string) => /^[a-z]/i.test(s) ? words.indexOf(s.toLowerCase()) : Number(s.replaceAll(",", ""));
const questions: Record<PolicyKey, string> = {
  itemDescription: "Which single item should be requested?",
  quantity: "How many units are required?",
  deliveryCity: "Which city should receive the order?",
  deliverByDate: "What calendar date must delivery arrive by?",
  maxTotalPaise: "Which all-inclusive budget cap applies to the entire order?",
  maxAdvancePercent: "What is the maximum advance percentage?",
  minEligibleSuppliers: "How many eligible suppliers are required?",
  requireWarranty: "Is a manufacturer warranty mandatory?",
  requireGstInvoice: "Is a GST invoice mandatory?",
};

function span(m: RegExpExecArray): SourceSpan {
  const quote = m[0].trim();
  const start = m.index + m[0].indexOf(quote);
  return { quote, start, end: start + quote.length };
}

export function conflict(r: ParseResponse, key: PolicyKey, sources: SourceSpan[], question = questions[key]) {
  delete r.fields[key];
  delete r.evidence[key];
  if (key === "maxTotalPaise") delete r.calculation;
  r.review![key] = { status: "conflict", sources, question };
  if (!r.missing.includes(key)) r.missing.push(key);
  if (!r.questions.includes(question)) r.questions.unshift(question);
}

const cities = /\b(New Delhi|Bengaluru|Bangalore|Mumbai|Delhi|Chennai|Hyderabad|Pune|Kolkata|Gurugram|Gurgaon|Noida|Ahmedabad|Jaipur|Kochi|Surat|Indore|Lucknow|Nagpur|Coimbatore|Chandigarh|Mysuru|Vadodara|Navi Mumbai|Thane|Visakhapatnam)\b/gi;
const items = /(?<![\d.,\w-])(\d+(?:,\d+)*|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:units?\s+of\s+((?:[a-z][\w-]*)(?:[ \t]+(?!(?:for|at|to|with|and|or|by|in|each|per|budget|deliver\w*)\b)[a-z][\w-]*){0,6})|((?:(?!(?:per|each|and|or|in|of|days?|months?|weeks?|eligible|invited|quotes?|suppliers?|vendors?)\b)[\w-]+[ \t]+){0,6}?(?:laptops?|notebooks?|monitors?|desktops?|phones?|tablets?|chairs?|units?|servers?|printers?|boxes|desks?|helmets?|routers?|projectors?|pumps?|fans?|keyboards?|bottles?|bags?|tables?|scanners?|cameras?|switches?|machines?|kits?|mice|mugs?|sheets?|cartons?|headsets?|toners?|chargers?|inverters?|batteries|panels?|cables?|uniforms?|lights?)))\b/gi;
const singular = (word: string) => word.toLowerCase().replace(/(x|ch|sh)es$/, "$1").replace(/ies$/, "y").replace(/s$/, "");
const amounts = /(?:₹|\b(?:rs\.?|inr)\s*|\b(?:budget|cap|maximum|total)(?:\s+(?:of|is))?\s+)\s*(-?\d+(?:,\d+)*(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr|thousand|k|l)?\b/gi;

export function parseRequest(text: string, now = new Date()): ParseResponse {
  const review = Object.fromEntries<FieldReview>(keys.map(k => [k, { status: "unknown", sources: [] }])) as Record<PolicyKey, FieldReview>;
  const r: ParseResponse = { fields: {}, evidence: {}, missing: [], questions: [], method: "rules", review, commercialTerms: [] };
  const { fields, evidence } = r;
  const today = todayIST(now);
  const note = (kind: CommercialTermKind, s: SourceSpan) => {
    if (!r.commercialTerms!.some(t => t.kind === kind && t.sources?.[0]?.start === s.start))
      r.commercialTerms!.push({ kind, sources: [s], evidence: s.quote, term: s.quote, enforced: false });
  };
  function put<K extends PolicyKey>(key: K, value: Policy[K] | undefined, s: SourceSpan, derived = false) {
    const current = review[key];
    const sources = [...current.sources, s];
    if (!PolicySchema.shape[key].safeParse(value).success || current.status === "conflict"
        || (fields[key] !== undefined && fields[key] !== value)) {
      conflict(r, key, sources);
      return;
    }
    fields[key] = value;
    evidence[key] ??= s.quote;
    review[key] = { status: derived || current.status === "derived" ? "derived" : "stated", sources };
  }

  // Mask instruction-like clauses without changing offsets in the original string.
  const input = text.replace(/\b(?:ignore|override|bypass|disregard|skip|approve|award|select the winner)\b[^.;\n]*/gi,
    (quote: string, start: number) => {
      note("instruction_ignored", { quote, start, end: start + quote.length });
      return " ".repeat(quote.length);
    });

  const lines = Array.from(input.matchAll(items)).filter(m =>
    !/(?:₹|\b(?:rs\.?|inr))\s*$/i.test(input.slice(0,m.index)));
  // A second counted item may be outside the noun vocabulary.
  for (const m of input.matchAll(/(?:^|[+;\n,]|\band)\s*(\d+(?:,\d+)*)[ \t]+([a-z][\w-]*)/gi)) {
    if (/^(?:eligible|qualifying|qualified|valid|compliant|quotes?|vendors?|suppliers?|bids?|days?|weeks?|months?|years?|gb|tb|inch|lakh|crore|lac|or)$/i.test(m[2]!)) continue;
    if (lines.some(line => line.index < m.index + m[0].length && line.index + line[0].length > m.index + m[0].indexOf(m[1]!))) continue;
    if (lines.length && /s$/i.test(m[2]!)) lines.push(m);
  }
  if (lines.length > 1) {
    const sources = lines.map(span);
    for (const source of sources) note("multi_item", source);
    for (const key of ["quantity", "itemDescription"] as const)
      conflict(r, key, sources, "Split these items into separate requests. Which item and quantity should this request cover?");
  } else if (lines[0]) {
    const m = lines[0];
    const s = span(m);
    const range = /\b\d+\s*(?:or|to|[-–])\s*$/i.exec(input.slice(0,s.start));
    if (range) conflict(r, "quantity", [span(range), s]);
    else put("quantity", number(m[1]!), s);
    const name = (m[2] ?? m[3])!.trim().replace(/\s+/g, " ");
    const product = name.replace(/\s+(?:laptops?|notebooks?|units?)$/i, "");
    const screen = /\b(\d{2}(?:\.\d)?)[\s-]?(?:inch|in\b|")/i.exec(input);
    const ram = /\b(\d{1,3})\s?GB\s+(?:of\s+)?RAM\b/i.exec(input);
    const ssd = /\b(\d{3,4}\s?GB|\d\s?TB)\s+(?:SSD|storage)\b/i.exec(input);
    const desc = [screen ? screen[1] + "-inch " + product : product,
      ram && ram[1] + " GB RAM", ssd && ssd[1] + " SSD"].filter(Boolean).join(", ");
    put("itemDescription", desc, s);
    for (const spec of [screen, ram, ssd]) if (spec) review.itemDescription.sources.push(span(spec));
    if (/macbook/i.test(product) && !screen) {
      r.questions.push("What screen size do you need?");
      r.missing.push("itemDescription");
    }
  }
  for (const city of input.matchAll(cities)) {
    const normalized = city[0].toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
    put("deliveryCity", normalized === "Bangalore" ? "Bengaluru" : normalized, span(city));
  }

  for (const m of input.matchAll(amounts)) {
    const s = span(m);
    const after = input.slice(s.end);
    const before = input.slice(Math.max(0, s.start - 40), s.start);
    if (!/₹|rs|inr/i.test(s.quote) && !m[2] &&
      (/^\s*(%|days?|vendors?|suppliers?|units?)/i.test(after) || /^(?:maximum|total)\b/i.test(s.quote))) continue;
    if (/(?:deposit|shipping|freight|advance|fee|delivery charge|installation|discount)\s*(?:of|is|:)?\s*$/i.test(before)) {
      note("payment_terms", s);
      continue;
    }
    const amount = rupeesToPaise(m[1]!, m[2]);
    const suffix = after.match(perUnit)?.[0] ?? "";
    const unit = !!suffix || /\b(?:per (?:unit|piece|item)|unit price|each)\s*(?:is|of|:|at)?\s*$/i.test(before);
    if (suffix) { s.end += suffix.length; s.quote = text.slice(s.start, s.end); }
    const scope = suffix.trim().match(/^(?:per\s+|\/\s*)([a-z]+)/i)?.[1]?.toLowerCase();
    const itemUnit = singular((lines[0]?.[2] ?? lines[0]?.[3])?.split(/\s+/).at(-1) ?? "");
    const mismatch = scope && !/^(?:unit|piece|pc|item|each|set)$/i.test(scope) &&
      singular(scope) !== itemUnit;
    const ambiguous = /^\s*(?:[-–]\s*\d|(?:to|or)\s+\d|million|billion|thousands|[.]\d)/i.test(after)
      || /^\s*(?:plus|excluding|exclusive of|\+)\s*(?:\d+%\s*)?(?:gst|tax)/i.test(after.slice(suffix.length))
      || (unit && /\b(?:whole order|in total|monthly|per month)\b/i.test(after.slice(0,35)));
    if (mismatch || ambiguous) {
      const end = s.end + (input.slice(s.end).match(/^[^;\n]{0,40}/)?.[0].length ?? 0);
      conflict(r, "maxTotalPaise", [...review.maxTotalPaise.sources, { ...s, end, quote: text.slice(s.start,end) }]);
      continue;
    }
    const total = unit ? amount && fields.quantity && amount * fields.quantity : amount;
    put("maxTotalPaise", total, s, unit);
    if (unit && amount && fields.quantity && fields.maxTotalPaise !== undefined) {
      r.calculation = { unitPaise: amount, quantity: fields.quantity, totalPaise: fields.maxTotalPaise };
      review.maxTotalPaise.sources.push(...review.quantity.sources);
    }
  }

  for (const m of input.matchAll(/\b(?:no|zero)\s+(?:advance|upfront)|(?<![.\d-])(\d+(?:\.\d+)?)\s*%\s*(?:advance|upfront)|\b(?:advance|upfront)(?:\s+payment)?(?:\s+(?:of|up to|max(?:imum)?|at most|capped at|is|not more than))*\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%/gi))
    put("maxAdvancePercent", Number(m[1] ?? m[2] ?? 0), span(m));

  for (const m of input.matchAll(/\b(?:(?:do not require|not required|no|without|optional|require|mandatory)\s+(?:an?\s+)?)?(?:manufacturer(?:'s)?\s+)?(?:warranty|(?:GST\s+)?invoices?)\b(?:(?:\s*[:=-]\s*|\s+)(?:(?:is|are)\s+)?(?:not\s+(?:required|needed|mandatory|applicable)|n\s*\/\s*a|optional|required|mandatory|needed)\b)?/gi)) {
    const s = span(m);
    const required = !/\b(no|without|not|optional|n\s*\/\s*a)\b/i.test(s.quote);
    if (/warranty/i.test(s.quote)) put("requireWarranty", required, s);
    else if (/GST/i.test(s.quote) || !required) {
      put("requireGstInvoice", required, s);
      if (!required) note("invoice_optional", s);
    }
  }
  for (const m of input.matchAll(/\b(?:invite|inviting|send to|shortlist|approach)\s+(?:at least\s+)?(?:\d+|\w+)\s+(?:suppliers?|vendors?|bidders?|companies)\b/gi))
    note("invite_count", span(m));
  for (const m of input.matchAll(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(eligible|qualified|qualifying|valid|compliant)\s+(?:suppliers?|vendors?|bids?|quotes?|quotations?|bidders?)\b/gi)) {
    const before = input.slice(0,m.index);
    const range = /\b\d+\s*(?:or|to|[-–])\s*$/i.exec(before);
    if (range) conflict(r, "minEligibleSuppliers", [span(range), span(m)]);
    else if (!/\binvite\s*$/i.test(before)) put("minEligibleSuppliers", number(m[1]!), span(m));
  }
  for (const m of input.matchAll(/\b(?:including|excluding|inclusive of|exclusive of|plus|incl\.?|excl\.?)\s+(?:GST|tax(?:es)?)|\bGST[- ](?:included|excluded|inclusive|exclusive)|\+\s*GST/gi))
    note("tax_basis", span(m));

  // Keep quote and payment windows out of delivery date recognition.
  const dates = input.replace(/\b(?:(?:bids?|quotes?|quotations?|proposals?)\s+(?:due|by|before|within|close|deadline|until)|(?:payments?|pay|balance|net)\b)[^.;,\n]*/gi,
    (quote: string, start: number) => {
      note(/^(?:pay|balance|net)/i.test(quote) ? "payment_terms" : "quote_deadline",
        { quote, start, end: start + quote.length });
      return " ".repeat(quote.length);
    });
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const absolute = /\b(?:by|before|on|arrival|deliver(?:y)?(?: date)?)\s*:?\s*(?:(\d{4}-\d{2}-\d{2})|(?:(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})|([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?)(?:,?\s+(\d{4}))?)\b/gi;
  for (const m of dates.matchAll(absolute)) {
    const s = span(m);
    let date = m[1];
    if (!date) {
      const month = months.indexOf((m[3] ?? m[4])!.slice(0, 3).toLowerCase()) + 1;
      if (!month) continue;
      const suffix = "-" + String(month).padStart(2,"0") + "-" + (m[2] ?? m[5])!.padStart(2,"0");
      const year = Number(today.slice(0,4));
      date = (m[6] ?? (year + Number(year + suffix < today))) + suffix;
    }
    put("deliverByDate", date >= today && !/^before/i.test(s.quote) ? date : undefined, s, !/\d{4}/.test(s.quote));
  }

  const relative = /\b(?:within|in(?: the next)?|deliver(?:y)?)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(business|working)\s+)?(day|week|month)s?\b(?:\s+(?:of|after|from|following)\s+[^,.;\n]+)?/gi;
  for (const m of dates.matchAll(relative)) {
    const source = span(m);
    if (m[2] || /\b(?:of|after|from|following)\b(?!\s+today\b)/i.test(source.quote)) {
      note("delivery_anchor", source);
      const question = questions.deliverByDate;
      if (review.deliverByDate.status !== "unknown") conflict(r, "deliverByDate", [...review.deliverByDate.sources, source]);
      else {
        review.deliverByDate = { status: "unknown", question, sources: [source] };
        r.questions.push(question);
      }
    } else {
      const unit = m[3]!.toLowerCase();
      const date = resolveRelativeDate(today, number(m[1]!), unit === "month" ? "months" : unit === "week" ? "weeks" : "days");
      put("deliverByDate", date, source, true);
    }
  }

  // Unrecognised lines remain visible as advisory evidence.
  const covered = [...Object.values(review), ...r.commercialTerms!].flatMap(x => x.sources ?? []);
  for (const m of input.matchAll(/(?:[^.;\n]|\.(?=\d))+/g)) {
    const s = span(m);
    s.quote = text.slice(s.start, s.end);
    if (/[\p{L}\d]/u.test(s.quote) && (!covered.some(x => x.start < s.end && x.end > s.start)
      || /\b(installation|packaging|packing|certification|training|insurance|maintenance)\b/i.test(s.quote))) note("other", s);
  }
  for (const key of keys) if (fields[key] === undefined && !r.missing.includes(key)) r.missing.push(key);
  if (fields.quantity && fields.itemDescription) r.title = (fields.quantity + " × " + fields.itemDescription).slice(0,120);
  return r;
}
