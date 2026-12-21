import {
  PolicySchema, type CommercialTermKind, type FieldReview, type ParseResponse,
  type Policy, type PolicyKey, type SourceSpan,
} from "@/lib/contract";
import { resolveRelativeDate, todayIST } from "./india-date";
import { countedItems } from "./items";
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
function singular(word:string) {
  const unit=word.toLowerCase().replace(/(x|ch|sh)es$/, "$1").replace(/ies$/, "y").replace(/s$/, "");
  if (/^(m|metre|meter)$/.test(unit)) return "metre";
  if (/^licen[sc]e$/.test(unit)) return "licence";
  return unit;
}
const amounts = /(?:\beach\s+(?:should\s+)?cost\s+(?:under|up to|at most)\s*(?:₹|rs\.?|inr)?|₹|\b(?:rs\.?|inr)\s*|\b(?:budget|cap|maximum|total)(?:\s+(?:of|is|around|approx\.?))?\s+|(?<![\w.,-])(?=\d+(?:,\d+)*(?:\.\d+)?\s*(?:INR|rupees?)\b)|(?<![\w.,-])(?=\d+(?:\.\d+)?\s*(?:k|lakh|lacs?|cr|crore|l)\b\s*(?:each|per\b|\/|incl\b)))\s*(-?\d+(?:,\d+)*(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr|thousand|k|l)?\b(?:\s*(?:INR|rupees?)\b)?/gi;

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
    if ((current.status === "unknown" && current.sources.length > 0) || !PolicySchema.shape[key].safeParse(value).success || current.status === "conflict"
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

  for (const m of input.matchAll(/\bMOQ\s*[:=]?\s*[\d,]+\s+\w+/gi)) note("other",span(m));
  const candidates = countedItems(input);
  const lines = candidates.filter(c => c.anchored);
  if (lines.length > 1) {
    const sources = lines.map(line => line.source);
    for (const source of sources) note("multi_item", source);
    for (const key of ["quantity", "itemDescription"] as const)
      conflict(r, key, sources, "Split these items into separate requests. Which item and quantity should this request cover?");
  } else if (lines[0]?.ambiguous) {
    for (const key of ["quantity", "itemDescription"] as const)
      conflict(r, key, [lines[0].source], "Which item and quantity should suppliers price per unit?");
  } else if (lines[0]) {
    const { name, count, source: s } = lines[0];
    const range = /\b\d+\s*(?:or|to|[-–])\s*$/i.exec(input.slice(0,s.start));
    if (range) conflict(r, "quantity", [span(range), s]);
    else put("quantity", number(count), s);
    const product = name.replace(/\s+(?:laptops?|notebooks?|units?)$/i, "");
    const specs:SourceSpan[] = [];
    const details:string[] = [];
    let description = product;
    function include(m: RegExpExecArray|null) {
      if (!m) return false;
      const q = span(m);
      const prior = input.slice(Math.max(0,q.start-24),q.start);
      const after = input.slice(q.end);
      const opt = /^\s*(?:is\s+)?(?:optional|preferred|not (?:needed|required|mandatory)|nice to have)\b/i.exec(after);
      if (opt || /\b(?:no|not|without|optional|preferred|nice to have)\s*:?\s*$/i.test(prior)) {
        const end=q.end+(opt?.[0].length??0);
        note("other",{...q,end,quote:text.slice(q.start,end)});
        return false;
      }
      specs.push(q);
      return true;
    }
    const screen = /\b(\d{2}(?:\.\d)?)[\s-]?(?:inch|in\b|")/i.exec(input);
    const ram = /\b(\d{1,3})\s?GB\s+(?:of\s+)?RAM\b/i.exec(input);
    const ssd = /\b(\d{3,4}\s?GB|\d\s?TB)\s+(?:SSD|storage)\b/i.exec(input);
    if (screen && include(screen)) description=screen[1]+"-inch "+product;
    const capacity=/\(\d+(?:\.\d+)?\s*(?:kVA|kW|HP|TR)\)/i.exec(input);
    if (capacity && include(capacity)) description+=" "+capacity[0];
    if (ram && include(ram)) details.push(ram[1]+" GB RAM");
    if (ssd && include(ssd)) details.push(ssd[1]+" SSD");
    for (const pattern of [
      /\b(?:i[3579]|Ryzen\s+[3579])\s*\/\s*\d+\s*GB\s*\/\s*\d+\s*(?:GB|TB)\b/i,
      /\b[A-Z][\w-]*(?:\s+or\s+[A-Z][\w-]*)*\s+or equivalent\b/,
      /\b\d+[ -]?(?:yr|year|month)s?\s+(?:(?:onsite|on-site|manufacturer)\s+)?warranty\b/i,
    ]) {
      const match=pattern.exec(input);
      if (match && include(match) && !product.includes(match[0])) details.push(match[0]);
    }
    put("itemDescription", [description,...details].join(", "), s);
    review.itemDescription.sources.push(...specs);
    if (/macbook/i.test(product) && !screen) {
      r.questions.push("What screen size do you need?");
      r.missing.push("itemDescription");
    }
  }
  for (const city of input.matchAll(cities)) {
    if (/\b(?:from|route\s*:)\s+$/i.test(input.slice(0,city.index)) && /^\s+to\s+/i.test(input.slice(city.index+city[0].length))) continue;
    const normalized = city[0].toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
    put("deliveryCity", normalized === "Bangalore" ? "Bengaluru" : normalized, span(city));
  }

  // A tax-exclusive figure or periodic rate cannot be an all-in order cap.
  // Keep the original basis as evidence even when it precedes the amount.
  const exclusive = [...input.matchAll(/(?:\b(?:excl(?:uding|usive(?: of)?)?\.?|plus|before)|\+)\s*(?:\d+(?:\.\d+)?\s*%\s*)?(?:(?:applicable|all|additional)\s+)?(?:gst|tax(?:es)?)\b(?!\s+(?:bill|invoice)s?\b)|\b(?:gst|tax(?:es)?)\s*(?:is\s+)?(?:extra|excluded|exclusive|additional)\b/gi)].map(span);
  for (const q of exclusive) note("tax_basis",q);
  const recurring = [...input.matchAll(/\b(?:monthly|quarterly|annually|annual fee|p\.m\.)|(?:\bper\s+|\/\s*)(?:month|mo|year|annum|quarter)\b/gi)].map(span);
  for (const q of recurring) note("payment_terms",q);
  for (const m of input.matchAll(amounts)) {
    const s = span(m);
    const after = input.slice(s.end);
    const before = input.slice(Math.max(0, s.start - 40), s.start);
    if (!/₹|rs|inr/i.test(s.quote) && !m[2] &&
      (/^\s*(%|days?|vendors?|suppliers?|units?)/i.test(after) || /^(?:maximum|total)\b/i.test(s.quote))) continue;
    const basis = [...exclusive,...recurring].filter(b=>{
      const gap = b.end<=s.start ? input.slice(b.end,s.start) : input.slice(s.end,b.start);
      return exclusive.includes(b) || gap.length<=80 && !/[;\n]|\.(?:\s|$)/.test(gap);
    });
    const suffix = after.match(perUnit)?.[0] ?? "";
    if (suffix) { s.end += suffix.length; s.quote = text.slice(s.start, s.end); }
    if (basis.length || /\b(?:approx(?:imately)?|around|about)\b/i.test(s.quote)) {
      conflict(r,"maxTotalPaise",[...review.maxTotalPaise.sources,s,...basis]);
      continue;
    }
    if (/(?:deposit|shipping|freight|advance|fee|delivery charge|installation|discount)\s*(?:of|is|:)?\s*$/i.test(before)) {
      note("payment_terms", s);
      continue;
    }
    const amount = rupeesToPaise(m[1]!, m[2]);
    const each = /^each\b/i.test(s.quote);
    if (each && /\bunder\b/i.test(s.quote)) note("other", s);
    const prior=/\b(?:per\s+([a-z-]+)|unit price|each)\s*(?:is|of|:|at)?\s*$/i.exec(before);
    const unit = each || !!suffix || !!prior;
    if (prior) { s.start -= prior[0].length; s.quote=text.slice(s.start,s.end); }
    const product=lines[0]?.name.split(/\s+of\s+/i)[0] ?? "";
    const itemUnit=singular(/^dozen\s/i.test(product)?"dozen":product.split(/\s+/).at(-1) ?? "");
    const scopes=[prior?.[1],suffix.trim().match(/^(?:per\s+|a\s+|\/\s*)([a-z-]+)/i)?.[1]];
    const mismatch = scopes.some(scope=>scope && !/^(?:unit|piece|pc|item|each)$/i.test(scope)
      && singular(scope)!==itemUnit);
    const ambiguous = /^\s*(?:[-–]\s*\d|(?:to|or)\s+\d|million|billion|thousands|[.]\d)/i.test(after)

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

  for (const m of input.matchAll(/\b(?:advance|upfront)\s+(?:nahi|nahin|nhi)\b|\badv\.?\s*(?:max\.?\s*)?[:=]?\s*(\d+)\s*%/gi))
    put("maxAdvancePercent",Number(m[1]??0),span(m));
  for (const m of input.matchAll(/\b\d+%\s+(?:on|after|upon|at)\s+[^,.;\n]+/gi)) note("payment_terms",span(m));
  for (const m of input.matchAll(/\b(?:no|zero)\s+(?:advance|upfront)|\b(?:advance|upfront)\s*[:=-]?\s*none\b|(?<![.\d-])(\d+(?:\.\d+)?)\s*(?:%|percent\b)\s*(?:advance|upfront)|\b(?:advance|upfront)(?:\s+payment)?(?:\s+(?:of|up to|max(?:imum)?|at most|capped at|limited to|is|not more than))*\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi))
    put("maxAdvancePercent", Number(m[1] ?? m[2] ?? 0), span(m));

  for (const m of input.matchAll(/\b(?:(?:do not require|not required|no|without|optional|require|mandatory)\s+(?:an?\s+)?)?(?:(?:\d+[ -]?(?:yr|year|month)s?\s+)?(?:onsite|on-site|manufacturer(?:'s)?)?\s*warranty|(?:GST\s+)?invoices?|GST\s+bills?)\b(?:(?:\s*[:=-]\s*|\s+)(?:(?:is|are)\s+)?(?:not\s+(?:required|needed|mandatory|applicable)|n\s*\/\s*a|optional|preferred|required|mandatory|needed|compulsory)\b)?/gi)) {
    const s = span(m);
    const required = !/\b(no|without|not|optional|preferred|n\s*\/\s*a)\b/i.test(s.quote);
    if (/warranty/i.test(s.quote)) put("requireWarranty", required, s);
    else if (/GST/i.test(s.quote) || !required) {
      put("requireGstInvoice", required, s);
      if (!required) note("invoice_optional", s);
    }
  }
  for (const m of input.matchAll(/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:suppliers?|vendors?|bidders?)\s+to be invited\b/gi))
    note("invite_count", span(m));
  for (const m of input.matchAll(/\b(?:invite|inviting|send to|shortlist|approach)\s+(?:at least\s+)?(?:\d+|\w+)\s+(?:suppliers?|vendors?|bidders?|companies|agencies)\b/gi))
    note("invite_count", span(m));
  // Require explicit qualification, independently of invitation counts.
  const count=String.raw`(\d+|${words.slice(1).join("|")})`;
  const qualifier=String.raw`(?:technically\s+)?(?:eligible|qualified|qualifying|valid|compliant|responsive)`;
  const bids=String.raw`(?:suppliers?|vendors?|bids?|quotes?|quotations?|bidders?|proposals?|offers?)`;
  const threshold=String.raw`(?:minimum(?:\s+of)?|at\s+least|no\s+(?:fewer|less)\s+than)`;
  for(const form of [
    String.raw`${count}\s+(?:or\s+more\s+)?${qualifier}\s+${bids}`,
    String.raw`${count}\s+${bids}[, ]+\s*(?:all\s+)?must\s+be\s+${qualifier}`,
    String.raw`${bids}\s+from\s+\d+\s+(?:firms|suppliers|vendors)\s+but\s+${count}\s+must\s+be\s+${qualifier}`,
    String.raw`(?:minimum(?:\s+number\s+of)?\s+)?${qualifier}\s+${bids}(?:\s+count)?(?:\s+(?:required|must be|is|from a))?\s*:?\s*(?:${threshold}\s*:?\s*)?${count}(?:\s+suppliers?)?`,
  ]) {
    for(const m of input.matchAll(new RegExp(String.raw`\b${form}\b`,"gi"))) {
      const before=input.slice(0,m.index);
      const range=/\b\d+\s*(?:or|to|[-–])\s*$/i.exec(before);
      if(range) conflict(r,"minEligibleSuppliers",[span(range),span(m)]);
      else if(!/\b(?:invite|inviting|contact|shortlist|approach|up to|maximum|no more than)(?:\s+(?:at least|a minimum of))?\s*$/i.test(before)
        && !/^\s+to be invited\b/i.test(input.slice(m.index+m[0].length)))
        put("minEligibleSuppliers",number(m[1]!),span(m));
    }
  }
  if (review.minEligibleSuppliers.status==="unknown") {
    const m=/\b(?:at least|min(?:imum)?|need|get)\s+(?:\d+|two|three|four|five)\s+(?:quotes?|quotations?|bids?)\b/i.exec(input);
    if (m) {
      const question="How many eligible quotes are required, separate from invitations?";
      review.minEligibleSuppliers={status:"unknown",sources:[span(m)],question};
      r.questions.push(question);
    }
  }
  for (const m of input.matchAll(/\b(?:including|excluding|inclusive of|exclusive of|plus|incl\.?|excl\.?)\s+(?:GST|tax(?:es)?)|\bGST[- ](?:included|excluded|inclusive|exclusive)|\+\s*GST\b(?!\s+(?:bill|invoice)s?\b)/gi))
    note("tax_basis", span(m));

  // Keep quote and payment windows out of delivery date recognition.
  const dates = input.replace(/\b(?:(?:bids?|quotes?|quotations?|proposals?)\s+(?:due|by|before|within|close|deadline|until)|(?:payments?|pay|balance|net)\b)[^.;,\n]*/gi,
    (quote: string, start: number) => {
      note(/^(?:pay|balance|net)/i.test(quote) ? "payment_terms" : "quote_deadline",
        { quote, start, end: start + quote.length });
      return " ".repeat(quote.length);
    });
  for (const m of dates.matchAll(/\b(?:by|on|delivery|deliver)\s*:?\s*(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/gi)) {
    const day=Number(m[1]), month=Number(m[2]);
    if (day<=12 && month<=12 && day!==month) {
      const question="Which delivery date did you mean? Write the month in words.";
      if (review.deliverByDate.sources.length) conflict(r,"deliverByDate",[...review.deliverByDate.sources,span(m)],question);
      else { review.deliverByDate={status:"unknown",sources:[span(m)],question}; r.questions.push(question); }
    } else {
      const date=m[3]+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
      put("deliverByDate",date>=today?date:undefined,span(m));
    }
  }
  for (const m of dates.matchAll(/\b(?:within|in|delivery)\s+\d+\s*(?:-|–|or|to)\s*\d+\s+(?:days?|weeks?|months?)\b/gi))
    conflict(r,"deliverByDate",[span(m)]);
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  for (const m of dates.matchAll(/\bby\s+(?:the\s+)?end of\s+([a-z]{3,9})\s+(\d{4})\b/gi)) {
    const month = months.indexOf(m[1]!.slice(0,3).toLowerCase()) + 1;
    if (!month) continue;
    const date = new Date(Date.UTC(Number(m[2]), month, 0)).toISOString().slice(0,10);
    put("deliverByDate", date >= today ? date : undefined, span(m), true);
  }
  const absolute = /\b(?:on or before|by|before|on|arrival|deliver(?:y)?(?: date)?)\s*:?\s*(?:(\d{4}-\d{2}-\d{2})|(?:(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})|([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?)(?:,?\s+(\d{4}))?)\b/gi;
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

  const alternative=/\b(?:or|alternatively)\s+(?:by\s+)?\d{4}-\d{2}-\d{2}\b/i.exec(dates);
  if (alternative && fields.deliverByDate) conflict(r,"deliverByDate",[...review.deliverByDate.sources,span(alternative)]);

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
