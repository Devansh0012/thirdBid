/** IST "today" for relative date resolution. */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function resolveRelativeDate(today: string, amount: number, unit: "days" | "weeks" | "months") {
  if (!Number.isInteger(amount) || amount <= 0 || amount > 3650) return undefined;
  const d = new Date(today + "T00:00:00Z");
  if (unit === "months") {
    const day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + amount, 1);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    d.setUTCDate(Math.min(day, last.getUTCDate()));
  } else d.setUTCDate(d.getUTCDate() + amount * (unit === "weeks" ? 7 : 1));
  return d.toISOString().slice(0, 10);
}
