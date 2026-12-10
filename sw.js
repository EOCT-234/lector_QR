/* =========================================================
   PANPA · Service worker
   - La app (HTML, CSS, JS, logos) queda guardada en el teléfono:
     abre aunque no haya señal en el campo.
   - Red primero para los archivos propios (siempre la versión más
     nueva si hay internet), copia local si no la hay.
   - Las llamadas a Google (Apps Script / Sheets) NO se interceptan.
   Al publicar cambios grandes, sube VERSION.
   ========================================================= */
const VERSION = "panpa-v40";
const LIB_QR = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";

const PRECACHE = [
  "./",
  "./index.html",
  "./style.css?v=39",
  "./js/i18n.js?v=39",
  "./js/sheets.js?v=39",
  "./js/fotos.js?v=39",
  "./js/qrScanner.js?v=39",
  "./js/main.js?v=39",
  "./js/tarpuy.js?v=39",
  "./manifest.webmanifest",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./logos/UNTRM.png",
  "./logos/INDES-CES.png",
  "./logos/CEIGRAS.png",
  "./logos/LaCiTeS.png",
  LIB_QR
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(VERSION).then((c) =>
      // allSettled: si un archivo falla, igual se instala con el resto
      Promise.allSettled(PRECACHE.map((u) => c.add(new Request(u, { cache: "reload" }))))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Librería del lector QR: copia local primero
  if (req.url === LIB_QR) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => guardar(req, res))));
    return;
  }
  // Solo archivos de la propia app
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(req)
      .then((res) => guardar(req, res))
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((r) =>
          r || (req.mode === "navigate" ? caches.match("./index.html") : Response.error())
        )
      )
  );
});

function guardar(req, res) {
  if (res && (res.ok || res.type === "opaque")) {
    const copia = res.clone();
    caches.open(VERSION).then((c) => c.put(req, copia));
  }
  return res;
}
