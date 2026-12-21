// Accessibility and layout sweep: axe-core WCAG 2.1 A/AA rules, keyboard focus visibility, 200% zoom reflow,
// reduced motion, long organisation names and large INR amounts. Usage: node tests/e2e/a11y.mjs
import puppeteer from "puppeteer-core";
import { readFileSync, mkdirSync } from "node:fs";
import { signIn } from "./shots.mjs";
const base = "http://localhost:3000", out = "tests/e2e/artifacts/a11y";
mkdirSync(out, { recursive: true });
const axe = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} | ${n}${d ? " | " + String(d).slice(0, 400) : ""}`); };
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
async function audit(page, label) {
  await page.addScriptTag({ content: axe });
  const r = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations.map(v => `${v.id}(${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target?.join(" ")}`));
  check(`axe ${label}`, r.length === 0, r.join(" ; "));
}
try {
  const pub = await browser.newPage();
  await pub.setViewport({ width: 1440, height: 900 });
  for (const r of ["/", "/try", "/sign-in", "/sign-up", "/forgot-password"]) { await pub.goto(base + r, { waitUntil: "networkidle0" }); await audit(pub, r); }
  // Review page with a decision open
  await pub.goto(base + "/try", { waitUntil: "networkidle0" });
  await pub.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.startsWith("Read request"))?.click());
  await pub.waitForSelector("#decisions");
  await audit(pub, "/try after reading");
  // Keyboard: every focused element shows a visible outline or ring
  await pub.goto(base + "/", { waitUntil: "networkidle0" });
  const invisible = [];
  for (let i = 0; i < 14; i++) {
    await pub.keyboard.press("Tab");
    const f = await pub.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { tag: e.tagName + ":" + (e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24), visible: s.outlineStyle !== "none" && s.outlineWidth !== "0px" || s.boxShadow !== "none" }; });
    if (f && !f.visible) invisible.push(f.tag);
  }
  check("keyboard focus visible on homepage controls", invisible.length === 0, invisible.join(", "));
  // 200% zoom ≈ 720 px CSS width at 1440: no horizontal scroll
  for (const r of ["/", "/try"]) {
    await pub.setViewport({ width: 720, height: 900, deviceScaleFactor: 2 });
    await pub.goto(base + r, { waitUntil: "networkidle0" });
    const o = await pub.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`200% zoom reflow ${r}`, o <= 0, `${o}px`);
  }
  // Reduced motion honoured
  await pub.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await pub.goto(base + "/sign-in", { waitUntil: "networkidle0" });
  const dur = await pub.evaluate(() => { const d = document.createElement("div"); d.className = "animate-spin"; document.body.append(d); return getComputedStyle(d).animationDuration; });
  check("reduced motion shortens animations", dur === "0.01ms" || dur === "1e-05s", dur);

  // Signed-in screens
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await signIn(page, base, "manager");
  await page.goto(base + "/app/rfqs", { waitUntil: "networkidle0" });
  const rfq = await page.$eval('a[href^="/app/rfqs/"][href*="-"]', a => a.getAttribute("href")).catch(() => null);
  for (const r of ["/app", "/app/rfqs", "/app/rfqs/new", rfq, "/app/approvals", "/app/orders"].filter(Boolean)) { await page.goto(base + r, { waitUntil: "networkidle0" }); await audit(page, r); }

  // Long organisation name and large INR amounts at 390 px
  const ctx = await browser.createBrowserContext();
  const p2 = await ctx.newPage();
  await p2.setViewport({ width: 390, height: 844 });
  await p2.goto(base + "/sign-up", { waitUntil: "networkidle0" });
  const email = `long${Date.now()}@quotient.example`;
  for (const el of await p2.$$("input")) { const t = await el.evaluate(e => e.type); await el.type(t === "email" ? email : t === "password" ? "Long-name-pass-1234" : "Lakshmi Narayanan Subramaniam"); }
  await Promise.all([p2.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), p2.click('button[type="submit"]')]);
  const org = "Sri Lakshmi Venkateswara Agro Processing and Cold Chain Logistics Private Limited, Unit II";
  if (p2.url().includes("onboarding")) { await (await p2.$("input")).type(org); await Promise.all([p2.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), p2.click('button[type="submit"]')]); }
  const d = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const created = await p2.evaluate(async d => (await fetch("/api/rfqs", { method: "POST", headers: await fetch("/api/me").then(r => r.json()).then(me => ({ "content-type": "application/json", "x-quotient-org": me.activeOrgId, "x-quotient-user": me.user.id })), body: JSON.stringify({ title: "Cold storage compressors for the Nashik and Aurangabad facilities, phase two expansion", policy: { itemDescription: "Industrial cold-storage compressor, 40 TR, with installation", quantity: 12, deliveryCity: "Nashik", deliverByDate: d, maxTotalPaise: 98_76_54_321_00, maxAdvancePercent: 25, requireWarranty: true, requireGstInvoice: true, minEligibleSuppliers: 3 } }) })).json(), d);
  for (const r of ["/app", `/app/rfqs/${created.id}`, "/app/rfqs"]) {
    await p2.goto(base + r, { waitUntil: "networkidle0" });
    const o = await p2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const amount = await p2.evaluate(() => document.body.innerText.includes("98,76,54,321"));
    await p2.screenshot({ path: `${out}/long-${r.split("/").length}-390.png`, fullPage: true });
    check(`long names + ₹98,76,54,321 at 390 px ${r.replace(/[0-9a-f-]{36}/, ":id")}`, o <= 0 && (r !== `/app/rfqs/${created.id}` || amount), `overflow ${o}px, amount shown ${amount}`);
  }
} catch (e) { check("script error", false, e.stack); }
finally { await browser.close(); console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exitCode = results.every(Boolean) ? 0 : 1; }
