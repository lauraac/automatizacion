import http from "http";
import fs from "fs";
import path from "path";
import url from "url";
import { spawn } from "child_process";

const PORT = 3399;
const ROOT = process.cwd();
const EXPORTS_DIR = path.join(ROOT, "exports");

// ---------- helpers ----------
function latestJsonForAccount(account) {
  const dir = path.join(EXPORTS_DIR, account);
  if (!fs.existsSync(dir)) return null;

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const full = path.join(dir, f);
      return { full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  return files[0]?.full ?? null;
}

function send(res, code, body, type = "text/plain; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 2 * 1024 * 1024) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { shell: true });

    let out = "";
    p.stdout.on("data", (d) => (out += d.toString()));
    p.stderr.on("data", (d) => (out += d.toString()));

    p.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(out || `Exit code ${code}`));
    });
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname || "/";
  const method = (req.method || "GET").toUpperCase();

  // Static: viewer
  if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    const file = path.join(ROOT, "viewer", "index.html");
    return send(res, 200, fs.readFileSync(file, "utf8"), "text/html; charset=utf-8");
  }

  if (method === "GET" && pathname === "/app.js") {
    const file = path.join(ROOT, "viewer", "app.js");
    return send(res, 200, fs.readFileSync(file, "utf8"), "application/javascript; charset=utf-8");
  }

  // (opcional) si tienes styles.css en /viewer
  if (method === "GET" && pathname === "/styles.css") {
    const file = path.join(ROOT, "viewer", "styles.css");
    if (!fs.existsSync(file)) return send(res, 404, "styles.css not found");
    return send(res, 200, fs.readFileSync(file, "utf8"), "text/css; charset=utf-8");
  }

  // API: latest
  if (method === "GET" && pathname === "/api/latest") {
    const account = String(parsed.query.account || "U1").toUpperCase();
    const latest = latestJsonForAccount(account);
    if (!latest) return send(res, 404, `No hay JSON para ${account}`);

    const json = fs.readFileSync(latest, "utf8");
    return send(res, 200, json, "application/json; charset=utf-8");
  }

  // ✅ API: run pipeline (descarga + convierte)
// ✅ API: run pipeline (descarga + convierte) y regresa el JSON final
if (method === "POST" && pathname === "/api/run") {
  try {
    const raw = await readBody(req);
    const body = raw ? JSON.parse(raw) : {};
    const account = String(body.account || "U1").toUpperCase();

    const allowed = new Set(["U1", "U2", "U3"]);
    if (!allowed.has(account)) {
      return send(
        res,
        400,
        JSON.stringify({ ok: false, error: `Cuenta no permitida: ${account}` }),
        "application/json; charset=utf-8"
      );
    }

    // 1) Corre tu pipeline (descarga + convierte)
    const log = await runCommand("node", ["tools/run-pipeline.mjs", account]);

    // 2) Busca el JSON MÁS RECIENTE generado
    const latest = latestJsonForAccount(account);
    if (!latest) {
      return send(
        res,
        500,
        JSON.stringify({ ok: false, error: `No se generó JSON para ${account}`, log }),
        "application/json; charset=utf-8"
      );
    }

    // 3) Regresa el JSON (columns/rows) para que el frontend lo pinte
    const json = fs.readFileSync(latest, "utf8");
    return send(res, 200, json, "application/json; charset=utf-8");
  } catch (e) {
    return send(
      res,
      500,
      JSON.stringify({ ok: false, error: e.message }),
      "application/json; charset=utf-8"
    );
  }
}

  if (method === "GET" && pathname === "/health") return send(res, 200, "ok");

  return send(res, 404, "Not Found");
});

server.listen(PORT, () => {
  console.log(`✅ Viewer listo: http://localhost:${PORT}`);
});