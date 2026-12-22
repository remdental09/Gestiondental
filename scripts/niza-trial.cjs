// Servidor de ensayo de escritorio sin backend, sesiones, claves ni acceso a D1.
const { buildHome, fixture } = require("./niza-trial-config.cjs");
const fs = require("node:fs");
const http = require("node:http");
const host = "127.0.0.1",
  port = Number(process.env.NIZA_TRIAL_PORT || 41825);
const cssDir = "dist/client/_next/static/css/";
const css = fs.readFileSync(
  cssDir + fs.readdirSync(cssDir).find((n) => n.endsWith(".css")),
);
const files = new Map([
  ["/niza-pcm.js", "public/niza-pcm.js"],
  ["/niza-local/vosk.js", "public/niza-local/vosk.js"],
  ["/niza-local/es-042-r2.tar.gz", "public/niza-local/es-042-r2.tar.gz"],
]);
// Solo ilustraciones clínicas incluidas con la aplicación.
for (const folder of ["dientes", "perio"]) {
  for (const name of fs.readdirSync("public/" + folder, { recursive: true })) {
    const asset = name.replaceAll("\\", "/");
    if (!/^[\w/-]+\.webp$/i.test(asset)) continue;
    const url = "/" + folder + "/" + asset;
    files.set(url, "public" + url);
  }
}
// Lecturas vacías exclusivas del ensayo interactivo. Los POST siguen bloqueados.
const trialReads = new Map([
  ["/api/anamnesis", { anamnesis: null }],
  ["/api/alertas", { alerts: [] }],
  ["/api/documentos", { documents: [] }],
  ["/api/productos", { products: [] }],
  ["/api/aranceles", { prices: {} }],
  ["/api/aranceles/custom", { items: [] }],
  ["/api/cadcam", { items: [] }],
  [
    "/api/cadcam/estado",
    {
      usedBytes: 0,
      quotaBytes: 0,
      pct: 0,
      warning: false,
      exceeded: false,
      drive: { connected: false, email: null, picker: false },
    },
  ],
]);
for (const file of files.values()) fs.accessSync(file);
for (const name of fs.readdirSync("dist/client/_next/static/media"))
  if (/\.woff2?$/.test(name))
    files.set(
      "/_next/static/media/" + name,
      "dist/client/_next/static/media/" + name,
    );
const html =
  '<!doctype html><html lang="es"><meta charset="utf-8"><title>SpeakDent · Prueba local de Niza</title><link rel="stylesheet" href="/app.css"><body><div id="app"></div><script src="/app.js"></script></body></html>';
buildHome(require("esbuild"), true).then((build) => {
  const js = build.outputFiles[0].contents;
  http
    .createServer((req, res) => {
      const send = (status, body = "", type = "text/plain") => {
        res.writeHead(status, { "Content-Type": type });
        res.end(body);
      };
      if (
        req.headers.host !== host + ":" + port ||
        (req.headers["sec-fetch-site"] === "cross-site" && req.url !== "/")
      )
        return send(403);
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-eval'; connect-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; form-action 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      );
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
      const path = req.url.split("?")[0];
      if (req.method !== "GET" || /^\/api\/(live|niza|openai)(\/|$)/.test(path))
        return send(
          403,
          '{"error":"Prueba local sin conexión a servicios"}',
          "application/json",
        );
      if (path === "/controles" || path === "/controles.js") {
        const script = path.endsWith(".js");
        const file = ".niza-audit/" + (script ? "controles.js" : "index.html");
        if (!fs.existsSync(file)) return send(404);
        return send(
          200,
          fs.readFileSync(file),
          script
            ? "application/javascript; charset=utf-8"
            : "text/html; charset=utf-8",
        );
      }
      if (path.startsWith("/api/")) {
        const data = fixture(path) ?? trialReads.get(path);
        return send(
          data ? 200 : 404,
          JSON.stringify(data ?? { error: "Sin datos de ensayo" }),
          "application/json",
        );
      }
      if (path === "/") return send(200, html, "text/html; charset=utf-8");
      if (path === "/app.js") return send(200, js, "application/javascript");
      if (path === "/app.css") return send(200, css, "text/css");
      if (path === "/favicon.ico") return send(204);
      if (!files.has(path)) return send(404);
      res.setHeader(
        "Content-Type",
        path.endsWith(".js")
          ? "application/javascript"
          : path.endsWith(".gz")
            ? "application/gzip"
            : path.endsWith(".webp")
              ? "image/webp"
              : path.endsWith(".woff2")
                ? "font/woff2"
                : "font/woff",
      );
      fs.createReadStream(files.get(path))
        .on("error", () => res.destroy())
        .pipe(res);
    })
    .listen(port, host, () => console.log("http://" + host + ":" + port));
});
