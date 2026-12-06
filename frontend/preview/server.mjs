// Design preview: serves public/ with backend.preview.js in place of backend.js, so every screen
// renders from canned data. Run with: node frontend/preview/server.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, "../public");
const previewBackend = fs.readFileSync(path.join(here, "backend.preview.js"));
const port = Number(process.env.PORT) || 4300;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".png": "image/png" };

const draftFile = path.join(here, "layout-draft.json");
const editor = '<script src="/preview/layout-editor.js"></script>';

http.createServer((request, response) => {
  const pathname = new URL(request.url, "http://x").pathname.replace(/\/$/, "/index.html");
  if (pathname === "/backend.js") {
    response.writeHead(200, { "content-type": "text/javascript" }).end(previewBackend);
    return;
  }
  if (pathname === "/preview/layout-editor.js") {
    response.writeHead(200, { "content-type": "text/javascript" })
      .end(fs.readFileSync(path.join(here, "layout-editor.js")));
    return;
  }
  if (pathname === "/preview/layout-draft.json") {
    if (!fs.existsSync(draftFile)) return response.writeHead(404).end();
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      .end(fs.readFileSync(draftFile));
    return;
  }
  if (pathname === "/preview/save" && request.method === "POST") {
    const chunks = [];
    request.on("data", chunk => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      try {
        fs.writeFileSync(draftFile, JSON.stringify(JSON.parse(body), null, 2) + "\n");
        console.log("Saved layout-draft.json");
        response.writeHead(204).end();
      } catch {
        response.writeHead(400).end("Bad draft");
      }
    });
    return;
  }
  const file = path.join(publicDir, pathname);
  if (!file.startsWith(publicDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.writeHead(404).end("Not found");
    return;
  }
  const extension = path.extname(file);
  const body = extension === ".html"
    ? fs.readFileSync(file, "utf8").replace("</body>", editor + "</body>")
    : fs.readFileSync(file);
  response.writeHead(200, { "content-type": types[extension] ?? "application/octet-stream" }).end(body);
}).listen(port, () => console.log(`Preview: http://localhost:${port}/`));
