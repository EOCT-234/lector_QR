/* =========================================================
   PANPA · Lector QR compartido (pantalla completa)
   Uso:  const texto = await QR.scan("Escanea la parcela");
   Devuelve null si el usuario cancela.
   ========================================================= */
const QR = (() => {
  let scanner = null;
  let resolver = null;

  const $ = (id) => document.getElementById(id);

  async function detener() {
    if (scanner) {
      try { if (scanner.isScanning) await scanner.stop(); scanner.clear(); } catch (e) { /* noop */ }
    }
    $("qr-modal").hidden = true;
    document.body.classList.remove("modal-open");
  }

  async function terminar(valor) {
    await detener();
    if (resolver) { resolver(valor); resolver = null; }
  }

  async function scan(titulo = "Escanear código QR") {
    if (resolver) await terminar(null);
    $("qr-modal-title").textContent = titulo;
    $("qr-modal-error").textContent = "";
    $("qr-modal").hidden = false;
    document.body.classList.add("modal-open");

    return new Promise(async (resolve) => {
      resolver = resolve;
      try {
        if (typeof Html5Qrcode === "undefined") throw new Error("lib");
        if (!scanner) scanner = new Html5Qrcode("qr-modal-reader");
        const lado = Math.min(260, Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.6));
        await scanner.start(
          { facingMode: "environment" },
          { fps: 12, qrbox: { width: lado, height: lado } },
          (texto) => {
            if (navigator.vibrate) navigator.vibrate(60);
            terminar(texto.trim());
          },
          () => {}
        );
      } catch (err) {
        $("qr-modal-error").textContent =
          "No se pudo abrir la cámara. Revisa los permisos del navegador (se requiere HTTPS) o escribe el código manualmente.";
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("qr-modal-cancel").addEventListener("click", () => terminar(null));
    $("qr-modal-manual").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = $("qr-modal-input").value.trim();
      $("qr-modal-input").value = "";
      if (v) terminar(v);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("qr-modal").hidden) terminar(null);
    });
  });

  return { scan, cancel: () => terminar(null) };
})();
