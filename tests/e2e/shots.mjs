// Screenshot pages at several widths. Usage:
//   node tests/e2e/shots.mjs <label> [--widths 390,1440] [--as manager|finance|admin|orbit] [--routes /,/sign-in] [--base http://localhost:3000]
// Signs in through the real form with .demo-credentials.json (local stack only). Writes tests/e2e/artifacts/<label>/.
import { mkdirSync, readFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const label = args[0] ?? "shots";
const opt = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : fallback; };
const base = opt("base", "http://localhost:3000");
const widths = opt("widths", "390,1440").split(",").map(Number);
const who = opt("as", "");
const routes = opt("routes", "/").split(",");
const out = `tests/e2e/artifacts/${label}`;
mkdirSync(out, { recursive: true });

export async function signIn(page, base, key) {
  // Fixture credentials go only to a local app; never to a deployed origin.
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error(`Refusing to sign in fixtures at ${base}`);
  const creds = JSON.parse(readFileSync(".demo-credentials.json", "utf8"));
  const user = creds.users.find(u => u.key === key);
  if (!user) throw new Error("No local demo user " + key);
  await page.goto(base + "/sign-in?next=/app", { waitUntil: "networkidle0" });
  await page.type('input[type="email"]', user.email);
  await page.type('input[type="password"]', user.password);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), page.click('button[type="submit"]')]);
  const me = await page.evaluate(() => fetch("/api/me").then(r => r.ok ? r.json() : null));
  if (new URL(page.url()).pathname === "/sign-in" || me?.user?.email !== user.email) throw new Error(`Sign-in as ${key} did not take effect`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    if (who) await signIn(page, base, who);
    for (const width of widths) {
      await page.setViewport({ width, height: width < 600 ? 844 : 900 });
      for (const route of routes) {
        await page.goto(base + route, { waitUntil: "networkidle0" }).catch(() => {});
        await new Promise(r => setTimeout(r, 400));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        const name = `${out}/${(route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home")}-${width}.png`;
        await page.screenshot({ path: name, fullPage: true });
        console.log(`${name}${overflow > 0 ? `  horizontal overflow ${overflow}px` : ""}`);
      }
    }
  } finally { await browser.close(); }
}
