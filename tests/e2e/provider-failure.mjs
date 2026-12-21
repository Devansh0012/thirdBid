// Provider failure and recovery through the real UI. Needs the app started with
//   OPENAI_API_KEY=local-fake OPENAI_BASE_URL=http://127.0.0.1:54400/v1  and  node tests/e2e/fake-openai.mjs running.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { signIn } from "./shots.mjs";
const base = "http://localhost:3000", out = "tests/e2e/artifacts/provider";
mkdirSync(out, { recursive: true });
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} | ${n}${d ? " | " + String(d).slice(0, 200) : ""}`); };
const mode = m => fetch("http://127.0.0.1:54400/__mode", { method: "POST", body: JSON.stringify({ mode: m }) });
const clickText = (page, t) => page.evaluate(t => { const b = [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(t) && !b.disabled); b?.click(); return !!b; }, t);
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await signIn(page, base, "admin");
  await page.goto(base + "/app/rfqs/new", { waitUntil: "networkidle0" });
  await page.evaluate(() => Object.keys(sessionStorage).forEach(k => sessionStorage.removeItem(k)));
  await page.reload({ waitUntil: "networkidle0" });
  const text = "We need 12 office chairs for Pune by 30 January 2027. Budget ₹1.2 lakh. No advance. GST invoice required.";
  await page.type("#request-text", text);

  const callsBefore = (await (await fetch("http://127.0.0.1:54400/__calls")).json()).length;
  await mode("fail");
  let parsed = page.waitForResponse(r => r.url().endsWith("/api/requests/parse"));
  await clickText(page, "Read request");
  let res = await parsed; let body = await res.json();
  await page.waitForSelector("#rules");
  let note = await page.evaluate(() => document.body.innerText.match(/AI reading was unavailable[^\n]*/)?.[0] ?? "");
  check("OpenAI 503: request still read by rules, buyer told why", res.status() === 200 && body.method === "rules" && body.fallbackReason === "http_error" && /unavailable/.test(note), `${body.fallbackReason} · ${note}`);
  const calls = await (await fetch("http://127.0.0.1:54400/__calls")).json();
  check("OpenAI 503: values still proposed with sources, and the fake provider was really called", body.fields.quantity === 12 && body.fields.maxTotalPaise === 12_000_000 && body.review?.quantity?.sources?.length > 0 && body.review?.maxTotalPaise?.sources?.length > 0 && calls.slice(callsBefore).some(c => c.mode === "fail"), `${JSON.stringify(body.fields)} · provider calls ${calls.length}`);
  await page.screenshot({ path: `${out}/openai-503-1440.png`, fullPage: true });

  await mode("ratelimit");
  await clickText(page, "Edit text");
  parsed = page.waitForResponse(r => r.url().endsWith("/api/requests/parse"));
  await clickText(page, "Read again");
  body = await (await parsed).json();
  check("OpenAI 429: falls back with the rate_limit reason", body.method === "rules" && body.fallbackReason === "rate_limit", body.fallbackReason);

  await mode("ok");
  await clickText(page, "Edit text");
  parsed = page.waitForResponse(r => r.url().endsWith("/api/requests/parse"));
  await clickText(page, "Read again");
  body = await (await parsed).json();
  await new Promise(r => setTimeout(r, 300));
  note = await page.evaluate(() => document.body.innerText.match(/cross-checked by AI[^\n]*/)?.[0] ?? "");
  check("provider recovered: reading marked as AI, values still corroborated", body.method === "model" && !body.fallbackReason && body.fields.quantity === 12 && /cross-checked by AI/.test(note), `${body.method} · ${note}`);

  // Quotient's own API refusing (rate limit) keeps the text and offers retry.
  let limited = null;
  for (let i = 0; i < 14 && !limited; i++) {
    const r = await page.evaluate(async t => { const me = await fetch("/api/me").then(r => r.json()); const r = await fetch("/api/requests/parse", { method: "POST", headers: { "content-type": "application/json", "x-quotient-org": me.activeOrgId, "x-quotient-user": me.user.id }, body: JSON.stringify({ text: t }) }); return r.status; }, text);
    if (r === 429) limited = i;
  }
  check("Quotient parse rate limit returns 429", limited !== null, `after ${limited} extra calls`);
  await clickText(page, "Edit text");
  await clickText(page, "Read again");
  await page.waitForSelector('[role="alert"]', { timeout: 10000 }).catch(() => null);
  const ui = await page.evaluate(() => ({ alert: document.querySelector('[role="alert"]')?.textContent ?? "", text: document.querySelector("#request-text")?.value ?? "", retry: [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Try again") }));
  check("UI keeps the text and offers retry after a refused read", /Too many requests/.test(ui.alert) && ui.text.length > 50 && ui.retry, ui.alert);
  await page.screenshot({ path: `${out}/rate-limited-1440.png`, fullPage: true });
} catch (e) { check("script error", false, e.stack); }
finally { await browser.close(); console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exitCode = results.every(Boolean) ? 0 : 1; }
