// Local stand-in for the OpenAI Responses endpoint, for outage and recovery tests only. No network egress.
// Modes (POST /__mode {"mode": ...}): "fail" → 503, "ratelimit" → 429, "ok" → a schema-valid extraction
// that copies the rules reader's view (empty proposals), so the app runs its normal reconciliation.
import { createServer } from "node:http";

let mode = "fail";
const calls = [];
const extraction = { category: "IT hardware", title: null, item: null, quantity: null, specifications: [], deliveryCity: null, deliverBy: null, budget: null,
  maxAdvancePercent: null, requireWarranty: null, requireGstInvoice: null, minEligibleSuppliers: null, commercialTerms: [], missing: [], clarificationQuestions: [] };

export function startFakeOpenAI(port = 54400) {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (req.url === "/__mode") { mode = JSON.parse(body).mode; res.end(JSON.stringify({ mode })); return; }
    if (req.url === "/__calls") { res.end(JSON.stringify(calls)); return; }
    calls.push({ at: new Date().toISOString(), path: req.url, mode });
    if (mode === "fail") { res.writeHead(503, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: "local outage", type: "server_error" } })); return; }
    if (mode === "ratelimit") { res.writeHead(429, { "content-type": "application/json", "retry-after": "1" }); res.end(JSON.stringify({ error: { message: "local rate limit", type: "rate_limit_error" } })); return; }
    const model = (() => { try { return JSON.parse(body).model; } catch { return "local-model"; } })();
    const text = JSON.stringify(extraction);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "resp_local", object: "response", created_at: Math.floor(Date.now() / 1000), status: "completed", model,
      output: [{ id: "msg_local", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }],
      output_text: text, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } }));
  });
  return new Promise(r => server.listen(port, "127.0.0.1", () => r(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) { await startFakeOpenAI(Number(process.argv[2] ?? 54400)); console.log("fake OpenAI on :54400 (mode fail)"); }
