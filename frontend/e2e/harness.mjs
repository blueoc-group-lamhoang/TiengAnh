// Test harness: serves public/ with the real Firebase headers (CSP included) and answers the
// Supabase network calls with canned data, so the UI runs without a database.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = fs.readFileSync(path.join(root, "public/config.js"), "utf8");
export const SUPABASE_URL = config.match(/SUPABASE_URL = "([^"]+)"/)[1];
const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
const supabaseScript = fs.readFileSync(path.join(root, "e2e/node_modules/@supabase/supabase-js/dist/umd/supabase.js"));
const headers = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8")).hosting.headers[0].headers;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wav": "audio/wav" };

export async function startServer() {
  const server = http.createServer((req, res) => {
    const file = path.join(root, "public", new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html"));
    if (!file.startsWith(path.join(root, "public")) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream",
      ...Object.fromEntries(headers.map(h => [h.key, h.value])) });
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

export const launchBrowser = () => chromium.launch(process.env.CHROME_PATH ?
  { executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] } : { channel: "chrome", args: ["--no-sandbox"] });

export const student = { id: "33333333-3333-3333-3333-333333333333", email: "s1@example.com" };
export const teacher = { id: "11111111-1111-1111-1111-111111111111", email: "t1@example.com" };
export const profile = { full_name: "S One", class_name: "IELTS A", class_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" };

const cors = (req) => ({
  "access-control-allow-origin": "*",
  "access-control-allow-headers": req.headers()["access-control-request-headers"] ?? "*",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS"
});

/**
 * Opens a page signed in as `user` with Supabase answered by `rpc` and `tables`.
 * A handler can be a value or a function of the arguments; return {status, body} for an error.
 * `auth` answers Supabase Auth endpoints by their last path part (token, user); the rest get 204.
 * Returns { page, calls, problems } where problems collects CSP violations and page errors.
 */
export async function openPage(browser, baseUrl, { user, rpc = {}, tables = {}, auth = {}, route = "" }) {
  const context = await browser.newContext();
  const session = { access_token: "test-token", token_type: "bearer", expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "test-refresh",
    user: { id: user.id, aud: "authenticated", role: "authenticated", email: user.email,
      app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value),
    [`sb-${projectRef}-auth-token`, JSON.stringify(session)]);

  const calls = [];
  const reply = (route, request, result) => {
    const { status = 200, body } = result?.status ? result : { body: result };
    return route.fulfill({ status, contentType: "application/json", headers: cors(request), body: JSON.stringify(body ?? null) });
  };
  await context.route(url => url.href.startsWith(SUPABASE_URL), async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(request) });
    const name = url.pathname.split("/").pop();
    if (url.pathname.startsWith("/auth/v1/")) {
      const args = request.postDataJSON() ?? {};
      if (auth[name] === undefined) return reply(route, request, { status: 204 });
      calls.push({ name: "auth/" + name, args });
      return reply(route, request, typeof auth[name] === "function" ? auth[name](args) : auth[name]);
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const args = request.postDataJSON() ?? {};
      calls.push({ name, args });
      const handler = rpc[name];
      if (handler === undefined) return reply(route, request, { status: 404, body: { code: "PGRST202", message: "no stub for " + name } });
      return reply(route, request, typeof handler === "function" ? handler(args) : handler);
    }
    const handler = tables[name] ?? [];
    const rows = typeof handler === "function" ? handler(url) : handler;
    const single = (request.headers().accept ?? "").includes("vnd.pgrst.object");
    return reply(route, request, single && Array.isArray(rows) ? rows[0] ?? null : rows);
  });
  await context.route("https://cdn.jsdelivr.net/**", route =>
    route.fulfill({ contentType: "text/javascript", body: supabaseScript }));
  await context.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await context.route("https://www.youtube-nocookie.com/**", route => route.fulfill({ contentType: "text/html", body: "" }));

  const page = await context.newPage();
  const problems = [];
  page.on("console", message => {
    if (/Content Security Policy/i.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  await page.goto(baseUrl + "#" + route);
  return { page, calls, problems };
}
