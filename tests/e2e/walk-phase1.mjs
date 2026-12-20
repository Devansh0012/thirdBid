// Phase 1 baseline walk: sign up → onboarding → new request (starter cases) → supplier invite page.
import puppeteer from "puppeteer-core";
import { mkdirSync, readFileSync } from "node:fs";
const base = "http://localhost:3000", out = "tests/e2e/artifacts/before-walk";
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const log = (...a) => console.log(...a);
try {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(base + "/sign-up", { waitUntil: "networkidle0" });
  const inputs = await page.$$("input");
  log("signup inputs", inputs.length);
  const email = `walker${Date.now()}@quotient.example`;
  for (const el of inputs) {
    const t = await el.evaluate(e => e.type + ":" + (e.autocomplete || ""));
    if (t.startsWith("email")) await el.type(email); else if (t.startsWith("password")) await el.type("Walker-pass-1234"); else await el.type("Pilot Walker");
  }
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), page.click('button[type="submit"]')]);
  log("after signup", page.url());
  await page.screenshot({ path: out + "/01-after-signup.png" });
  if (page.url().includes("onboarding")) {
    const fields = await page.$$("input");
    log("onboarding inputs", fields.length);
    await fields[0].type("Walker Foods Pvt Ltd");
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), page.click('button[type="submit"]')]);
    log("after onboarding", page.url());
  }
  await page.goto(base + "/app/rfqs/new", { waitUntil: "networkidle0" });
  const cases = ["20 laptops at ₹65k each, Pune, advance up to 20%", "Budget ₹10L. Finance capped it at ₹9L.", "10 laptops and 4 monitors, budget ₹8 lakh", "Quotes by Friday. Deliver within 10 days of approval.", "GST invoice not required. No advance."];
  for (const [i, text] of cases.entries()) {
    await page.$eval("textarea", el => { el.value = ""; });
    await page.click("textarea", { clickCount: 3 });
    await page.keyboard.press("Backspace");
    await page.type("textarea", text);
    const parse = page.waitForResponse(r => r.url().includes("/api/requests/parse"));
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent.includes("Extract"))?.click());
    const res = await parse; const body = await res.json();
    await new Promise(r => setTimeout(r, 400));
    const form = await page.evaluate(() => [...document.querySelectorAll("input")].filter(i => i.type !== "hidden").map(i => i.type === "checkbox" ? i.checked : i.value));
    log(`case ${i}`, JSON.stringify({ fields: body.fields, missing: body.missing, questions: body.questions }), "form:", JSON.stringify(form));
    await page.screenshot({ path: `${out}/02-case${i}.png`, fullPage: true });
  }
  // Supplier view through a seeded invitation (mobile)
  const creds = JSON.parse(readFileSync(".demo-credentials.json", "utf8"));
  const sctx = await browser.createBrowserContext();
  const sp = await sctx.newPage();
  await sp.setViewport({ width: 390, height: 844 });
  await sp.goto(creds.invitations[0].url, { waitUntil: "networkidle0" });
  await new Promise(r => setTimeout(r, 1500));
  log("supplier at", sp.url());
  await sp.screenshot({ path: out + "/03-supplier-390.png", fullPage: true });
} finally { await browser.close(); }
