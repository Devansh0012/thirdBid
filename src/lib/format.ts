/** Display helpers. Money is integer paise; render in Indian grouping. */
export function formatINR(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: rupees % 1 === 0 ? 0 : 2 }).format(rupees);
}

export function formatLakh(paise: number): string {
  if (paise === 0) return "₹0";
  if (Math.abs(paise) < 1e5 * 100 / 10) return formatINR(paise); // under ₹10,000: show rupees, not "₹0.05 lakh"
  const lakh = paise / 100 / 1e5;
  return `₹${Number(lakh.toFixed(2)).toLocaleString("en-IN")} lakh`;
}

/** Parse a rupee string like "1,04,000" or "104000.50" into paise. */
export function rupeesInputToPaise(input: string): number | null {
  const clean = input.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function formatIST(iso: string | null | undefined, withSeconds = false): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}), hour12: true,
  }).format(new Date(iso)) + " IST";
}

export function formatDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(d);
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return "00:00";
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mmss = `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return h ? `${h}:${mmss}` : mmss;
}
