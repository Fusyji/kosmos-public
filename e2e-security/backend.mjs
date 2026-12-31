import { createServer } from "node:http";

const user = { id: "34acb2b2-adf2-4b5c-a173-8159939fc844", email: "test@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
// Emula Supabase Auth/PostgREST. Los tokens son JWT con forma real (supabase-js y el proxy leen su exp).
const b64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: 4102444800, sub: user.id, role: "authenticated" })}.c2ln`;
const sessionBody = () => ({ access_token: jwt, refresh_token: "local-refresh", expires_in: 3600, token_type: "bearer", user });
let profile;
let sessions;
function reset() {
  profile = { secret: null, pending_secret: null, pending_expires_at: null, blocked: false };
  sessions = [true, false].map((current, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`, current,
    user_agent: current ? "Chrome · Linux" : "Chrome · Android",
    created_at: "2026-10-27T12:00:00Z", last_seen_at: "2026-10-27T12:00:00Z", expires_at: "2030-01-01T00:00:00Z",
  }));
}
reset();

createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const path = new URL(req.url, "http://localhost").pathname;
  let data = {};
  let status = 200;
  if (path === "/__reset") reset();
  else if (path === "/auth/v1/user") data = user;
  else if (path === "/auth/v1/token") {
    await new Promise(resolve => setTimeout(resolve, 400));
    if (body.password === "test-password" || body.refresh_token) data = sessionBody();
    else { status = 400; data = { error_code: "invalid_credentials", msg: "Invalid login credentials" }; }
  } else if (path === "/auth/v1/logout" || path === "/") { data = {}; status = path === "/" ? 200 : 204; }
  else if (path === "/rest/v1/rpc/get_snapshot") data = {
    accounts: [], categories: [], investments: [], budgets: [], transactions: [], settings: { mainCurrency: "USD", hideAmounts: false },
  };
  else if (path === "/rest/v1/rpc/kosmos_security") {
    switch (body.operation) {
      case "validate_session": data = { user_id: user.id }; break;
      case "profile": case "attempt": data = profile; break;
      case "sessions": data = sessions; break;
      case "setup":
        profile.pending_secret = body.payload.secret;
        profile.pending_expires_at = new Date(Date.now() + 600_000).toISOString();
        data = true; break;
      case "enable": profile.secret = profile.pending_secret; sessions = sessions.filter(s => s.current); data = true; break;
      case "consume": case "create_session": data = true; break;
      case "disable": profile.secret = null; data = true; break;
      case "revoke": sessions = sessions.filter(s => body.payload.others ? s.current : s.id !== body.payload.id); data = true; break;
      default: status = 400;
    }
  } else if (path === "/rest/v1/rpc/kosmos_pin") {
    // Candado PIN: sesión sana, sin PIN activo (el proxy llama a «status» en cada petición protegida).
    switch (body.operation) {
      case "status": data = { valid: true, locked: false, user_id: user.id }; break;
      case "activity": data = { valid: true, locked: false, enabled: false }; break;
      case "enable": case "disable": case "unlock": case "lock": data = { valid: true }; break;
      default: status = 400;
    }
  } else if (path === "/rest/v1/rpc/kosmos_login_device") {
    // Dispositivos de confianza del acceso (30 días): ninguno registrado.
    data = body.operation === "list" ? [] : body.operation === "verify" ? false : true;
  } else if (path === "/rest/v1/rpc/kosmos_auth_gate") {
    // Límite de intentos del acceso: nunca bloquea en los e2e (la lógica real se prueba en SQL y vitest).
    data = body.operation === "hit" ? { blocked: false } : true;
  } else if (path === "/rest/v1/rpc/kosmos_device") {
    data = body.operation === "list" ? [] : true;
  } else status = 404;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}).listen(3222, "127.0.0.1");
