/* =========================================================
   PANPA · Shell de la app + Inicio + Trabajo + Continuar
   ========================================================= */
const Panpa = (() => {
  const $ = (id) => document.getElementById(id);

  function escapeHtml(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function setStatus(el, texto, tipo = "info") {
    if (typeof el === "string") el = $(el);
    if (!el) return;
    el.textContent = texto || "";
    el.className = "status" + (texto ? " " + tipo : "");
  }

  let toastTimer = null;
  function toast(texto, tipo = "info") {
    const t = $("toast");
    t.textContent = texto;
    t.className = "toast show " + tipo;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = "toast"), 2600);
  }

  /** Dibuja una matriz (fila 0 = encabezados). opciones: {columnas, filaActiva, colClave} */
  function renderTabla(wrapper, matriz, vacio, opciones = {}) {
    if (typeof wrapper === "string") wrapper = $(wrapper);
    if (!wrapper) return;
    if (!matriz || !matriz.length) {
      wrapper.innerHTML = `<p class="placeholder">${vacio}</p>`;
      return;
    }
    const cols = opciones.columnas || matriz[0].map((_, i) => i);
    let html = '<table class="table"><thead><tr>';
    cols.forEach((c) => (html += `<th>${escapeHtml(matriz[0][c]) || "–"}</th>`));
    html += "</tr></thead><tbody>";
    if (matriz.length === 1) {
      html += `<tr><td colspan="${cols.length}" class="muted center">Sin filas todavía</td></tr>`;
    }
    for (let i = 1; i < matriz.length; i++) {
      const activa = opciones.filaActiva === i ? ' class="active"' : "";
      html += `<tr data-row="${i}"${activa}>`;
      cols.forEach((c) => (html += `<td>${escapeHtml(matriz[i][c])}</td>`));
      html += "</tr>";
    }
    wrapper.innerHTML = html + "</tbody></table>";
  }

  function abrirUrl(url, msg) {
    if (!url) return toast(msg || "Primero ingresa un enlace.", "error");
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const store = {
    get(k, def) { try { const v = JSON.parse(localStorage.getItem("panpa." + k)); return v ?? def; } catch { return def; } },
    set(k, v) { localStorage.setItem("panpa." + k, JSON.stringify(v)); }
  };

  /* ---------------- navegación ---------------- */
  function irA(sectionId) {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.section === sectionId));
    document.querySelectorAll(".section").forEach((s) => s.classList.toggle("active", s.id === sectionId));
    const sec = $(sectionId);
    $("topbar-title").textContent = sec ? sec.dataset.title : "";
    document.querySelector(".content").scrollTop = 0;
    store.set("seccion", sectionId);
    window.dispatchEvent(new CustomEvent("panpa:section", { detail: sectionId }));
  }

  return { $, escapeHtml, setStatus, toast, renderTabla, abrirUrl, store, irA };
})();

document.addEventListener("DOMContentLoaded", () => {
  const { $, setStatus, toast, renderTabla, abrirUrl, store, irA } = Panpa;

  /* ======================= SHELL ======================= */
  document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => irA(b.dataset.section)));
  document.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => irA(b.dataset.goto)));
  irA(store.get("seccion", "section-info"));

  function actualizarRed() {
    const pill = $("net-pill");
    pill.classList.toggle("offline", !navigator.onLine);
    pill.querySelector(".net-text").textContent = navigator.onLine ? "En línea" : "Sin señal";
  }
  window.addEventListener("online", actualizarRed);
  window.addEventListener("offline", actualizarRed);
  actualizarRed();

  window.addEventListener("panpa:cola", (e) => {
    $("cola-pill").hidden = !e.detail;
    $("cola-count").textContent = e.detail;
  });
  window.addEventListener("panpa:cola-error", (e) => toast("Un registro pendiente falló: " + e.detail, "error"));
  $("cola-pill").addEventListener("click", () => {
    toast(navigator.onLine ? "Enviando registros pendientes…" : "Se enviarán al recuperar señal.");
    Cola.procesar();
  });
  Cola.notificar();
  Cola.procesar();


  /* ======================= APP INSTALABLE (PWA) ======================= */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("Service worker:", e));
  }
  const yaInstalada = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (yaInstalada) $("install-card").hidden = true;
  let promptInstalar = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    promptInstalar = e;
    $("btn-instalar").hidden = false;
  });
  $("btn-instalar").addEventListener("click", async () => {
    if (!promptInstalar) return;
    promptInstalar.prompt();
    const r = await promptInstalar.userChoice;
    promptInstalar = null;
    $("btn-instalar").hidden = true;
    if (r.outcome === "accepted") toast("Panpa instalada en tu pantalla de inicio", "success");
  });
  window.addEventListener("appinstalled", () => { $("install-card").hidden = true; });

  /* ======================= INICIO ======================= */
  $("tutorial-trabajo-url").value = store.get("tutorial", "");
  $("tutorial-trabajo-url").addEventListener("change", (e) => store.set("tutorial", e.target.value.trim()));
  $("btn-abrir-tutorial-trabajo").addEventListener("click", () =>
    abrirUrl($("tutorial-trabajo-url").value.trim(), "Pega el enlace del video tutorial."));

  /* ======================= TRABAJO ======================= */
  const inputEnlace = $("nuevo-enlace");
  const textarea = $("variables-textarea");
  inputEnlace.value = store.get("trabajo.url", "");
  inputEnlace.addEventListener("change", () => store.set("trabajo.url", inputEnlace.value.trim()));

  $("btn-crear-hoja").addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    setStatus("inicio-status", "Creando libro en Google Drive…");
    try {
      const r = await createSheetCopy();
      inputEnlace.value = r.sheetUrl;
      store.set("trabajo.url", r.sheetUrl);
      setStatus("inicio-status", "¡Libro creado! Ahora agrega tus variables.", "success");
    } catch (err) {
      setStatus("inicio-status", "Error: " + err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("btn-copiar-enlace").addEventListener("click", async () => {
    const url = inputEnlace.value.trim();
    if (!url) return toast("No hay enlace para copiar.", "error");
    try { await navigator.clipboard.writeText(url); } catch { inputEnlace.select(); document.execCommand("copy"); }
    toast("Enlace copiado", "success");
  });

  $("btn-compartir-enlace").addEventListener("click", async () => {
    const url = inputEnlace.value.trim();
    if (!url) return toast("Primero crea el libro.", "error");
    if (navigator.share) {
      try { await navigator.share({ title: "Libro de campo - Panpa", url }); } catch {}
    } else {
      await navigator.clipboard.writeText(url).catch(() => {});
      toast("Enlace copiado para compartir", "success");
    }
  });

  $("btn-abrir-enlace").addEventListener("click", () => abrirUrl(inputEnlace.value.trim(), "Primero crea el libro."));

  // Vista previa de abreviaturas mientras se escribe
  const abreviar = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]/g, "").substring(0, 4).toUpperCase();
  function previewVariables() {
    const lineas = textarea.value.split("\n").map((v) => v.trim()).filter(Boolean);
    const usados = {};
    $("variables-preview").innerHTML = lineas.map((l) => {
      let c = abreviar(l), base = c, n = 2;
      while (usados[c]) c = base + n++;
      usados[c] = true;
      return `<span class="chip"><b>${Panpa.escapeHtml(c)}</b> ${Panpa.escapeHtml(l)}</span>`;
    }).join("");
  }
  textarea.addEventListener("input", previewVariables);

  $("btn-subir-variables").addEventListener("click", async (ev) => {
    const url = inputEnlace.value.trim();
    const lista = textarea.value.split("\n").map((v) => v.trim()).filter(Boolean);
    if (!url) return setStatus("vars-status", "Primero crea o pega el enlace del libro.", "error");
    if (!lista.length) return setStatus("vars-status", "Escribe al menos una variable.", "error");
    const btn = ev.currentTarget;
    btn.disabled = true;
    setStatus("vars-status", "Subiendo variables…");
    try {
      const r = await addMultipleVariablesToSheet(url, lista);
      setStatus("vars-status", `¡${r.agregadas ?? lista.length} variables subidas!`, "success");
      textarea.value = "";
      previewVariables();
    } catch (err) {
      setStatus("vars-status", "Error: " + err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("btn-ir-registro").addEventListener("click", () => {
    const url = inputEnlace.value.trim();
    if (!url) return toast("Primero crea o pega el enlace del libro.", "error");
    $("cont-sheet-url").value = url;
    irA("section-continuar");
    sincronizarContinuar();
  });

  /* ======================= CONTINUAR ======================= */
  const contUrl = $("cont-sheet-url");
  contUrl.value = store.get("continuar.url", "");

  function aplicarDiseno(diseno, bloqueado) {
    const d = (diseno || "DCA").toUpperCase() === "DBCA" ? "DBCA" : "DCA";
    $("cont-diseno-select").value = d;
    $("cont-diseno-select").disabled = !!bloqueado;
    $("cont-diseno-badge").textContent = `${d}${bloqueado ? " · fijo" : ""}`;
    const dbca = d === "DBCA";
    $("cont-campo-rep").hidden = dbca;
    $("cont-campo-bloque").hidden = !dbca;
    $("cont-repeticion-input").required = !dbca;
    $("cont-bloque-input").required = dbca;
  }
  $("cont-diseno-select").addEventListener("change", (e) => aplicarDiseno(e.target.value, false));
  aplicarDiseno("DCA", false);

  async function sincronizarContinuar() {
    const url = contUrl.value.trim();
    if (!url) return setStatus("cont-sync-status", "Pega el enlace de Google Sheets.", "error");
    store.set("continuar.url", url);
    setStatus("cont-sync-status", "Sincronizando…");
    try {
      const data = await fetchLibroEstadoContinuar(url);
      const sel = $("cont-variable-select");
      const previa = sel.value;
      sel.innerHTML = '<option value="">Selecciona variable</option>';
      (data.variables || []).forEach((v) => {
        const cod = v.abreviatura || v.codigo || v.nombre;
        const o = new Option(`${cod} · ${v.nombre}`, cod);
        sel.add(o);
      });
      if (previa) sel.value = previa;
      aplicarDiseno(data.diseno, data.tieneMediciones);
      renderTabla("cont-matriz-wrapper", data.matriz,
        "Aún no hay hoja <strong>registro</strong>: se crea al guardar la primera medición.");
      setStatus("cont-sync-status", `Libro sincronizado · ${(data.variables || []).length} variables`, "success");
    } catch (err) {
      setStatus("cont-sync-status", err.message || "Error al sincronizar.", "error");
    }
  }
  $("btn-cont-sincronizar").addEventListener("click", sincronizarContinuar);
  $("btn-cont-abrir-enlace").addEventListener("click", () => abrirUrl(contUrl.value.trim()));
  if (contUrl.value) sincronizarContinuar();

  $("btn-cont-activar-qr").addEventListener("click", async () => {
    const v = await QR.scan("Escanea la unidad experimental");
    if (v) { $("cont-qr-accesion").value = v; $("cont-medicion-input").focus(); }
  });

  $("cont-evaluation-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = contUrl.value.trim();
    if (!url) return setStatus("cont-sheets-status", "Primero sincroniza el libro.", "error");
    const diseno = $("cont-diseno-select").value;
    const btn = $("btn-cont-guardar-registro");
    btn.disabled = true;
    setStatus("cont-sheets-status", "Guardando…");
    try {
      const r = await saveRecordToSheets({
        sheetUrl: url,
        accesion: $("cont-qr-accesion").value.trim(),
        diseno,
        variable: $("cont-variable-select").value,
        tratamiento: $("cont-tratamiento-input").value.trim(),
        repeticion: diseno === "DCA" ? $("cont-repeticion-input").value : "",
        bloque: diseno === "DBCA" ? $("cont-bloque-input").value.trim() : "",
        medicion: $("cont-medicion-input").value.trim()
      });
      setStatus("cont-sheets-status", r.message || "Medición guardada.", r.status === "queued" ? "warn" : "success");
      $("cont-medicion-input").value = "";
      $("cont-medicion-input").focus();
      if (r.status !== "queued") sincronizarContinuar();
    } catch (err) {
      setStatus("cont-sheets-status", err.message || "Error al guardar.", "error");
    } finally {
      btn.disabled = false;
    }
  });
});
