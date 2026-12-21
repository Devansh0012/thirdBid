// R5c B3: damaged or older drafts must never crash the review or count as reviewed; their text is kept.
import puppeteer from "puppeteer-core";
import { signIn } from "./shots.mjs";
const base = "http://localhost:3000";
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} | ${n}${d ? " | " + d : ""}`); };
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await signIn(page, base, "manager");
  await page.goto(base + "/app/rfqs/new", { waitUntil: "networkidle0" });
  const key = await page.evaluate(() => fetch("/api/me").then(r => r.json()).then(m => `quotient:draft:new-request:${m.user.id}:${m.activeOrgId}`));
  const cases = {
    "v2 with empty review": { v: 2, text: "Damaged draft A", title: "", corrections: {}, reopened: [], pinned: [], proposals: {}, read: { text: "Damaged draft A", at: "x", response: { fields: {}, review: {} } } },
    "pre-fix draft without version": { text: "Old draft B", title: "", corrections: { maxAdvancePercent: { source: "org_default", raw: "30" } }, read: { text: "Old draft B", at: "x", response: { fields: {}, evidence: {}, missing: [], questions: [], method: "rules" } } },
    "correction without raw": { v: 2, text: "Damaged draft C", title: "", corrections: { quantity: { source: "buyer_edit" } }, reopened: [], pinned: [], proposals: {}, read: null },
  };
  for (const [name, draft] of Object.entries(cases)) {
    errors.length = 0;
    await page.evaluate((k, d) => sessionStorage.setItem(k, JSON.stringify(d)), key, draft);
    await page.reload({ waitUntil: "networkidle0" });
    const state = await page.evaluate(() => ({ text: document.querySelector("#request-text")?.value ?? null, confirm: !!document.querySelector('input[type="checkbox"]:not([disabled])'), rules: !!document.querySelector("#rules") }));
    check(`${name}: no crash, text kept, nothing counts as reviewed`, errors.length === 0 && state.text === draft.text && !state.rules && !state.confirm, JSON.stringify({ errors, ...state }));
  }
} catch (e) { check("script error", false, e.stack); }
finally { await browser.close(); console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exitCode = results.every(Boolean) ? 0 : 1; }
