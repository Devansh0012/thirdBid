// First-use walk as a new procurement manager. Captures screenshots for review: node tests/e2e/first-use.mjs <label>
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
const base = "http://localhost:3000", label = process.argv[2] ?? "first-use", out = `tests/e2e/artifacts/${label}`;
mkdirSync(out, { recursive: true });
const clickText = (page, t) => page.evaluate(t => { const b = [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(t) && !b.disabled); b?.click(); return !!b; }, t);
const TEXT = `Hi team, need quotes for 25 laptops for the new Pune sales team — i5/16GB/512GB, Dell or HP or equivalent. Budget around 65k per laptop incl GST, but finance said total must not cross ₹15 lakh. Need them before 20th Jan. Vendor should give 3 yr onsite warranty + GST bill. We can pay max 20% advance, rest after delivery. Pls get at least 3 quotes.`;
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} | ${n}${d ? " | " + String(d).slice(0, 160) : ""}`); };
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
try {
  for (const width of [1440, 390]) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width, height: width < 600 ? 844 : 900 });
    await page.goto(base + "/sign-up", { waitUntil: "networkidle0" });
    const email = `buyer${Date.now()}@quotient.example`;
    for (const el of await page.$$("input")) { const t = await el.evaluate(e => e.type); await el.type(t === "email" ? email : t === "password" ? "First-use-pass-1234" : "Anita Deshpande"); }
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), page.click('button[type="submit"]')]);
    await page.screenshot({ path: `${out}/01-onboarding-${width}.png`, fullPage: true });
    await (await page.$("input")).type("Deshpande Agro Foods Pvt Ltd");
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), page.click('button[type="submit"]')]);
    await page.screenshot({ path: `${out}/02-empty-dashboard-${width}.png`, fullPage: true });
    await page.goto(base + "/app/rfqs/new", { waitUntil: "networkidle0" });
    await page.screenshot({ path: `${out}/03-new-${width}.png`, fullPage: true });
    await page.type("#request-text", TEXT);
    await clickText(page, "Read request");
    await page.waitForSelector("#rules");
    await page.screenshot({ path: `${out}/04-review-${width}.png`, fullPage: true });
    const summary = await page.evaluate(() => ({
      decisions: [...document.querySelectorAll("#decisions + ol > li")].map(li => li.innerText.replace(/\s+/g, " ").slice(0, 160)),
      rules: [...document.querySelectorAll("#rules ~ ul > li")].map(li => li.innerText.replace(/\s+/g, " ").slice(0, 160)),
      recorded: document.querySelector("#recorded")?.parentElement?.innerText.replace(/\s+/g, " ").slice(0, 400) ?? null,
      note: document.body.innerText.match(/Read by[^\n]*/)?.[0],
    }));
    console.log(width, JSON.stringify(summary, null, 1));
    // Assertions for the first-use review (C7).
    const unusedText = await page.evaluate(() => document.querySelector("#unused")?.parentElement?.innerText ?? "");
    check(`${width}: specifications the rules did not use are surfaced`, /i5\/16GB\/512GB/.test(unusedText), unusedText.slice(0, 120));
    await page.evaluate(() => { const li = [...document.querySelectorAll("#unused ~ ul > li")].find(l => l.textContent.includes("i5/16GB")); [...li.querySelectorAll("button")].find(b => b.textContent.startsWith("Add to item"))?.click(); });
    await new Promise(r => setTimeout(r, 200));
    const item = await page.$eval("#field-itemDescription", el => el.value);
    const still = await page.evaluate(() => (document.querySelector("#unused")?.parentElement?.innerText ?? "").includes("i5/16GB"));
    check(`${width}: one click adds them to the item specification`, item.includes("i5/16GB/512GB") && !still, item);
    check(`${width}: organisation defaults line says none apply`, /no default rules/.test(await page.evaluate(() => document.body.innerText)));
    check(`${width}: budget input uses Indian grouping`, (await page.$eval("#field-maxTotalPaise", el => el.value)) === "15,00,000");
    await ctx.close();
  }
} finally { await browser.close(); console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exitCode = results.every(Boolean) ? 0 : 1; }
