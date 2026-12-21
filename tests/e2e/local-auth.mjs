// Local stand-in for the Supabase Auth (GoTrue) endpoints this app uses. Local QA only: no email is sent,
// signups are confirmed on creation, and keys live in memory. Never point a deployed app at this server.
import { createServer } from "node:http";
import { createHash, generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign, timingSafeEqual } from "node:crypto";

const b64 = value => Buffer.from(value).toString("base64url");

export function startLocalAuth({ port = 54321, pool, onLog = () => {}, secret, appOrigin = "http://localhost:3000" } = {}) {
  if (!secret) throw new Error("Local auth needs a secret for admin and QA endpoints");
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const kid = randomBytes(8).toString("hex");
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
  const users = new Map(); // id -> user
  const refresh = new Map(); // token -> { userId, revoked }
  const recovery = []; // local recovery links, exposed at /__local/recovery for QA
  const codes = new Map(); // PKCE auth codes for recovery links

  const hash = password => { const salt = randomBytes(16); return salt.toString("hex") + ":" + scryptSync(password, salt, 32).toString("hex"); };
  const verify = (password, stored) => { const [salt, key] = stored.split(":"); return timingSafeEqual(scryptSync(password, Buffer.from(salt, "hex"), 32), Buffer.from(key, "hex")); };
  const publicUser = u => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.confirmedAt, confirmed_at: u.confirmedAt,
    app_metadata: { provider: "email", providers: ["email"], ...u.app_metadata }, user_metadata: u.user_metadata, identities: [], created_at: u.createdAt, updated_at: u.updatedAt, is_anonymous: false });

  function jwt(user, sessionId) {
    const now = Math.floor(Date.now() / 1000);
    const header = b64(JSON.stringify({ alg: "ES256", typ: "JWT", kid }));
    const payload = b64(JSON.stringify({ iss: `http://127.0.0.1:${port}/auth/v1`, sub: user.id, aud: "authenticated", exp: now + 3600, iat: now,
      email: user.email, phone: "", role: "authenticated", aal: "aal1", session_id: sessionId, is_anonymous: false,
      app_metadata: { provider: "email", providers: ["email"], ...user.app_metadata }, user_metadata: user.user_metadata }));
    const signature = sign("sha256", Buffer.from(header + "." + payload), { key: privateKey, dsaEncoding: "ieee-p1363" });
    return `${header}.${payload}.${b64(signature)}`;
  }
  // Mirrors Supabase: one auth.sessions row per sign-in; the JWT carries its id as session_id.
  function session(user, existingSessionId) {
    const token = randomBytes(24).toString("base64url");
    const sessionId = existingSessionId ?? randomUUID();
    if (!existingSessionId && pool) pool.query("INSERT INTO auth.sessions(id,user_id,created_at) VALUES ($1,$2,now())", [sessionId, user.id]).catch(() => {});
    refresh.set(token, { userId: user.id, sessionId, revoked: false });
    return { access_token: jwt(user, sessionId), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: token, user: publicUser(user) };
  }
  function bearer(req) {
    const raw = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
    try {
      const payload = JSON.parse(Buffer.from(raw.split(".")[1] ?? "", "base64url").toString());
      return users.get(payload.sub) ?? null;
    } catch { return null; }
  }
  async function createUser({ email, password, user_metadata = {}, app_metadata = {} }) {
    const normalized = String(email ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) return [422, { code: 422, error_code: "validation_failed", msg: "Unable to validate email address: invalid format" }];
    if ([...users.values()].some(u => u.email === normalized)) return [422, { code: 422, error_code: "user_already_exists", msg: "User already registered" }];
    if (!password || String(password).length < 6) return [422, { code: 422, error_code: "weak_password", msg: "Password should be at least 6 characters." }];
    const now = new Date().toISOString();
    const user = { id: randomUUID(), email: normalized, password: hash(String(password)), user_metadata, app_metadata, confirmedAt: now, createdAt: now, updatedAt: now };
    if (pool) await pool.query("INSERT INTO auth.users(id) VALUES ($1) ON CONFLICT DO NOTHING", [user.id]);
    users.set(user.id, user);
    return [200, user];
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    let body = "";
    for await (const chunk of req) body += chunk;
    let data = {};
    try { data = body ? JSON.parse(body) : {}; } catch { /* leave empty */ }
    const send = (status, value) => {
      res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": appOrigin, "access-control-allow-credentials": "true",
        "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" });
      res.end(value === undefined ? "" : JSON.stringify(value));
    };
    if (req.method === "OPTIONS") return send(204);
    if (req.headers.origin && req.headers.origin !== appOrigin) return send(403, { msg: "Origin not allowed by the local auth stand-in" });
    const privileged = url.pathname.includes("/admin/") || url.pathname.includes("/__local/");
    if (privileged && (req.headers.authorization ?? "") !== `Bearer ${secret}`) return send(401, { msg: "Local QA secret required" });
    onLog(`${req.method} ${url.pathname}`);
    const path = url.pathname.replace(/^\/auth\/v1/, "");
    try {
      if (path === "/.well-known/jwks.json") return send(200, { keys: [jwk] });
      if (path === "/settings") return send(200, { external: { email: true }, mailer_autoconfirm: true, disable_signup: false });
      if (path === "/health") return send(200, { name: "local-auth" });
      if (path === "/signup" && req.method === "POST") {
        const [status, user] = await createUser({ email: data.email, password: data.password, user_metadata: data.data ?? {} });
        return status === 200 ? send(200, session(user)) : send(status, user);
      }
      if (path === "/token") {
        const grant = url.searchParams.get("grant_type");
        if (grant === "password") {
          const user = [...users.values()].find(u => u.email === String(data.email ?? "").trim().toLowerCase());
          if (!user || !verify(String(data.password ?? ""), user.password)) return send(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
          return send(200, session(user));
        }
        if (grant === "refresh_token") {
          const entry = refresh.get(data.refresh_token);
          if (!entry || entry.revoked || !users.has(entry.userId)) return send(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
          entry.revoked = true;
          const alive = !pool || (await pool.query("SELECT 1 FROM auth.sessions WHERE id=$1", [entry.sessionId])).rowCount === 1;
          if (!alive) return send(400, { code: 400, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" });
          return send(200, session(users.get(entry.userId), entry.sessionId));
        }
        if (grant === "pkce") {
          const entry = codes.get(data.auth_code);
          const challenge = data.code_verifier && createHash("sha256").update(String(data.code_verifier)).digest("base64url");
          if (!entry || entry.used || entry.expires < Date.now() || (entry.challenge && entry.challenge !== challenge)) return send(400, { code: 400, error_code: "flow_state_not_found", msg: "invalid flow state, no valid flow state found" });
          entry.used = true;
          return send(200, session(users.get(entry.userId)));
        }
        return send(400, { msg: "unsupported grant" });
      }
      if (path === "/user") {
        const user = bearer(req);
        if (!user) return send(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
        if (req.method === "PUT") {
          if (data.password) user.password = hash(String(data.password));
          if (data.data) user.user_metadata = { ...user.user_metadata, ...data.data };
          user.updatedAt = new Date().toISOString();
        }
        return send(200, publicUser(user));
      }
      if (path === "/logout") {
        // scope=global (default in supabase-js signOut) ends every session of the user; scope=local only this one.
        const user = bearer(req);
        const scope = url.searchParams.get("scope") ?? "global";
        const sid = (() => { try { return JSON.parse(Buffer.from((req.headers.authorization ?? "").split(".")[1] ?? "", "base64url").toString()).session_id; } catch { return null; } })();
        if (user) {
          for (const entry of refresh.values()) if (entry.userId === user.id && (scope === "global" || entry.sessionId === sid)) entry.revoked = true;
          if (pool) await (scope === "global" ? pool.query("DELETE FROM auth.sessions WHERE user_id=$1", [user.id]) : pool.query("DELETE FROM auth.sessions WHERE id=$1", [sid]));
        }
        return send(204);
      }
      if (path === "/recover" && req.method === "POST") {
        const user = [...users.values()].find(u => u.email === String(data.email ?? "").trim().toLowerCase());
        if (user) {
          const code = randomUUID();
          codes.set(code, { userId: user.id, challenge: data.code_challenge, used: false, expires: Date.now() + 3600_000 });
          const redirect = url.searchParams.get("redirect_to") ?? "http://localhost:3000/auth/callback";
          recovery.push({ email: user.email, at: new Date().toISOString(), link: redirect + (redirect.includes("?") ? "&" : "?") + "code=" + code, note: "Local stand-in: no email sent." });
        }
        return send(200, {});
      }
      if (path === "/__local/recovery") return send(200, recovery);
      if (path.startsWith("/admin/users")) {
        const id = path.split("/")[3];
        if (req.method === "GET" && !id) return send(200, { users: [...users.values()].map(publicUser), aud: "authenticated" });
        if (req.method === "POST") {
          const [status, user] = await createUser(data);
          return send(status, status === 200 ? publicUser(user) : user);
        }
        const user = users.get(id);
        if (!user) return send(404, { msg: "User not found" });
        if (req.method === "PUT") {
          if (data.password) user.password = hash(String(data.password));
          if (data.user_metadata) user.user_metadata = { ...user.user_metadata, ...data.user_metadata };
          user.updatedAt = new Date().toISOString();
        }
        return send(200, publicUser(user));
      }
      return send(404, { msg: "Not found in local auth stand-in" });
    } catch (error) {
      onLog("local auth error " + (error?.code ?? "unknown"));
      return send(500, { msg: "Local auth error" });
    }
  });
  return new Promise(resolve => server.listen(port, "127.0.0.1", () => resolve({ server, users, digest: v => createHash("sha256").update(v).digest("hex") })));
}
