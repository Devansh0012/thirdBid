import type { SourceSpan } from "@/lib/contract";

const nouns = /\b(?:laptops?|notebooks?|monitors?|desktops?|phones?|tablets?|chairs?|units?|servers?|printers?|boxes|desks?|helmets?|routers?|projectors?|pumps?|fans?|keyboards?|bottles?|bags?|tables?|scanners?|cameras?|switches?|machines?|kits?|mice|mugs?|sheets?|cartons?|headsets?|toners?|chargers?|inverters?|batteries|panels?|cables?|uniforms?|lights?|pallets?|licen[cs]es?|toners?|truckloads?)$/i;
const boundary = /(?:^|[;:,.–—+\n]|\b(?:and|or|need|require|want|buy|procure|purchase|order|for|supply|seeking|request|req|move|send|ship|source|sourcing|looking for|qty|quantity|maximum|arrange|book|hire|engage|commission|organise|organize|schedule|dispatch|obtain|renew|replenish|restock|get(?: us)?|send us|call out|subscribe to|stock up on|(?:would|d) like|needs?|plan|are after|requirement is))\s*$/i;
const stop = /^(?:across|between|this|spread|rated|and|or|at|to|for|by|in|with|chahiye|chaiye|pls|please|incl|excl|preferably|optional|mandatory|preferred|on|each|per|deliver(?:ed|y)?|ship(?:ped)?|due|within|before|budget|cost\w*|priced?|max(?:imum)?|under|total|including|excluding|advance|warranty|GST|payment|quote\w*|required|needed|must|should|is|are|from|worth|plus|inr|rs)$/i;
const excluded = /^(?:days?|months?|weeks?|hours?|mins?|minutes?|years?|yrs?|business|working|calendar|technically|responsive|offers?|proposals?|firms?|eligible|valid|qualified|qualifying|compliant|invited|suppliers?|vendors?|quotes?|bids?|quotations?|bidders?|companies|percent|pct|inches?|gb|tb|mb|ram|ssd|cores?|mhz|ghz|mm|cm|kva|watts?|crores?|lakhs?|lacs?|rupees?|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|jun(?:e)?|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|approve|award|ignore|override|policy|x)$/i;
const nonOrder = /(?:₹|\b(?:rs\.?|inr|budget|moq|within|net|invite|advance|payment|model|version|size|discount|rate|cap|price))\s*[:=]?\s*$/i;

export type CountedItem = {
  count: string;
  name: string;
  source: SourceSpan;
  ambiguous: boolean;
  anchored: boolean;
};

export function countedItems(input: string): CountedItem[] {
  const found: CountedItem[] = [];
  for (const m of input.matchAll(/(?<![\d.,\w-])(\d+(?:,\d+)*|one|two|three|four|five|six|seven|eight|nine|ten)[ \t]+/gi)) {
    const before = input.slice(0, m.index);
    if (nonOrder.test(before) || /\b(?:not|never|already|own|rejected|avoid|exclude|excluding|instead of|previously)\b[^.;,\n]*$/i.test(before)) continue;
    const start = m.index + m[0].length;
    const tail = input.slice(start);
    const words: string[] = [];
    let end = start;
    const tokens = /[ \t]*([a-z][a-z0-9-]*)\b/iy;
    for (let i = 0; i < 9; i++) {
      const word = tokens.exec(tail)?.[1];
      const timeUnit = i === 0 && /^(?:hours?|days?)$/i.test(word ?? "") && /^\s+of\s+/i.test(tail.slice(tokens.lastIndex));
      if (!word || stop.test(word) || (excluded.test(word) && !timeUnit)) break;
      words.push(word);
      end = start + tokens.lastIndex;
    }
    if (!words.length) continue;
    const raw = words.join(" ");
    // A service may precede its billable measure ("editing for 80 pages").
    const service=/\b([a-z-]+ services?)\s+for\s+$/i.exec(before);
    const measured=service && /^(pages?|hours?|days?|shifts?|visits?)$/i.test(raw);
    const name = measured ? raw+" of "+service[1] : raw.replace(/^units?\s+of\s+/i, "");
    const invalidCount = m[1]!.includes(",") && !/^\d{1,3}(?:,\d{3})+$|^\d{1,2}(?:,\d{2})+,\d{3}$/.test(m[1]!);
    const ambiguous = invalidCount || /\bof$/i.test(raw) || /^\s*(?:x|×)\s*\d/i.test(input.slice(end)) || words.length === 9;
    if (name.length < 3 && !ambiguous) continue;
    const anchored = boundary.test(before) || nouns.test(raw) || /^\s+(?:chahiye|chaiye)\b/i.test(input.slice(end));
    const from = measured ? service.index : m.index;
    found.push({ count: m[1]!, name, source: { start: from, end, quote: input.slice(from,end) }, ambiguous, anchored });
  }
  for (const m of input.matchAll(/(?:^|[,;\n.])\s*([a-z][\w-]*(?:[ \t]+[\w-]+){0,5}?)[ \t]+[x×][ \t]+(\d+(?:,\d+)*)\b/gi)) {
    const name = m[1]!;
    if (name.split(/\s+/).some(w => excluded.test(w) || stop.test(w))) continue;
    const start = m.index + m[0].indexOf(name);
    const end = m.index + m[0].length;
    const ambiguous = !/^\d+$|^\d{1,3}(?:,\d{3})+$/.test(m[2]!) || /^\s*[%×]/.test(input.slice(end));
    found.push({ name, count: m[2]!, source: { start, end, quote: input.slice(start, end) }, anchored: true, ambiguous });
  }
  return found;
}
