/* =========================================================
   PANPA · Colector TARPUY
   ---------------------------------------------------------
   'traits' define cada variable:  {trait} {when} {samples} {format}
   'fb' tiene una columna por muestra:  TRAIT_WHEN_SAMPLE  (AP_45_1 … AP_45_5)
   El usuario navega Parcela -> Evaluación (día) -> Variable -> Muestra
   y cada valor se escribe en su celda exacta de 'fb'.
   ========================================================= */
document.addEventListener("DOMContentLoaded", () => {
  const { $, escapeHtml, setStatus, toast, renderTabla, abrirUrl, store } = Panpa;

  const COL_RE = /^(.+)_([^_]+)_(\d+)$/;
  const FORMATOS_TECLADO = ["numeric", "counter", "percent"];

  const S = {
    url: "",
    matriz: [],          // fila 0 = encabezados de fb
    headers: [],
    keyCol: 0,
    traits: [],          // [{key, trait, when, nombre, format, units, categories, details, cols:[{idx,name,sample}]}]
    whens: [],
    when: null,
    traitKey: null,
    row: 1,              // fila actual en matriz (1..n)
    sample: 0,           // índice de muestra dentro del trait
    buffer: "",          // entrada en curso
    multi: new Set(),    // selección mcategorical
    pending: store.get("tarpuy.pending", {}), // { url: { qrcode: {col: val} } }
    estado: {},          // "qrcode|col" -> enviando | ok | cola | error
    timers: {},          // guardado diferido por parcela
    cadena: Promise.resolve(), // los envíos salen en orden (no se pisan)
    ultimoData: null,
    inactivos: new Set(),  // variables ocultas por el evaluador (trait_when)
    mOff: new Set(),       // muestras ocultas (nombre de columna, ej. AP_45_3)
    orden: store.get("tarpuy.orden", "variable") // "variable" (por todo el campo) | "parcela"
  };

  /* ------------------------- helpers ------------------------- */
  const filas = () => S.matriz.length - 1;
  const traitActual = () => S.traits.find((t) => t.key === S.traitKey);
  /* Variables elegidas para evaluar (las demás se ocultan; sus datos no se tocan) */
  const activos = () => S.traits.filter((t) => !S.inactivos.has(t.key));
  const whensActivos = () => S.whens.filter((w) => activos().some((t) => t.when === w));
  const traitsDelDia = () => activos().filter((t) => t.when === S.when);
  /** Orden completo de evaluación: por momento y luego por orden de columnas en fb. */
  const ordenTraits = () => whensActivos().flatMap((w) => activos().filter((t) => t.when === w));
  const guardarInactivos = () => {
    const todos = store.get("tarpuy.inactivos", {});
    todos[S.url] = [...S.inactivos];
    store.set("tarpuy.inactivos", todos);
  };
  /* t.todas = todas las columnas de muestra de fb; t.cols = solo las muestras elegidas */
  function aplicarMuestras() {
    S.traits.forEach((t) => {
      t.cols = t.todas.filter((c) => !S.mOff.has(c.name));
      if (!t.cols.length) { t.todas.forEach((c) => S.mOff.delete(c.name)); t.cols = t.todas.slice(); }
    });
  }
  const guardarMuestras = () => {
    const todos = store.get("tarpuy.muestras", {});
    todos[S.url] = [...S.mOff];
    store.set("tarpuy.muestras", todos);
  };
  /** Si la variable o el momento actual quedaron ocultos, salta al primero visible. */
  function asegurarSeleccion() {
    const ws = whensActivos();
    if (!ws.includes(S.when)) S.when = ws[0] ?? null;
    const lista = traitsDelDia();
    if (!lista.some((t) => t.key === S.traitKey)) S.traitKey = (lista[0] || {}).key || null;
  }
  const claveFila = (r) => String((S.matriz[r] || [])[S.keyCol] || "").trim();
  const pendLibro = () => (S.pending[S.url] = S.pending[S.url] || {});
  const guardarPend = () => store.set("tarpuy.pending", S.pending);
  const colIdx = (nombre) => S.headers.indexOf(nombre);

  function valor(r, colName) {
    const p = pendLibro()[claveFila(r)];
    if (p && colName in p) return p[colName];
    const i = colIdx(colName);
    return i >= 0 ? (S.matriz[r][i] ?? "") : "";
  }
  const esPendiente = (r, colName) => { const p = pendLibro()[claveFila(r)]; return !!(p && colName in p); };
  const esCelular = () => window.matchMedia("(max-width: 767px)").matches;

  /** Línea de estado fija bajo el teclado (no mueve la pantalla). */
  function linea(texto, tipo = "") {
    const el = $("tp-save-line");
    el.textContent = texto || "";
    el.className = "save-line " + tipo;
  }

  /** Copia local del libro: permite abrir y seguir evaluando sin señal. */
  function guardarCache() {
    if (!S.ultimoData) return;
    try { store.set("tarpuy.cache", { url: S.url, t: Date.now(), data: { ...S.ultimoData, matriz: S.matriz } }); }
    catch (e) { /* almacenamiento lleno: se omite la copia */ }
  }

  function progresoFila(r, t) {
    if (!t) return 0;
    return t.cols.filter((c) => String(valor(r, c.name)).trim() !== "").length;
  }

  function persistirPosicion() {
    store.set("tarpuy.pos", { url: S.url, row: S.row, traitKey: S.traitKey, when: S.when, keyCol: S.keyCol });
  }

  /* ------------------ construir modelo desde fb ------------------ */
  function construirModelo(data) {
    S.matriz = data.matriz || [];
    S.headers = (S.matriz[0] || []).map((h) => String(h).trim());

    const info = {};
    (data.traits || []).forEach((t) => (info[`${t.trait}_${t.when}`] = t));
    // backend antiguo: variables [{codigo: "DG_1_5", nombre}] -> nombre por abreviatura
    const nombres = {};
    (data.variables || []).forEach((v) => {
      const ab = String(v.codigo || "").split("_")[0];
      if (ab && ab.toUpperCase() !== "X") nombres[ab] = String(v.nombre || "").trim();
    });

    const grupos = new Map();
    S.headers.forEach((h, idx) => {
      const m = h.match(COL_RE);
      if (!m) return;
      const [, trait, when, sample] = m;
      const key = `${trait}_${when}`;
      if (!grupos.has(key)) {
        const i = info[key] || {};
        grupos.set(key, {
          key, trait, when,
          nombre: i.nombre || nombres[trait] || trait,
          format: formatoEfectivo(i),
          units: i.units || "",
          details: i.details || "",
          categories: i.categories || [],
          cols: []
        });
      }
      grupos.get(key).cols.push({ idx, name: h, sample: parseInt(sample, 10) });
    });

    S.traits = [...grupos.values()];
    S.verificacion = verificarTraits(data, grupos);
    S.traits.forEach((t) => { t.cols.sort((a, b) => a.sample - b.sample); t.todas = t.cols.slice(); });
    const num = (w) => (isNaN(parseFloat(w)) ? Infinity : parseFloat(w));
    S.whens = [...new Set(S.traits.map((t) => t.when))].sort((a, b) => num(a) - num(b) || String(a).localeCompare(b));

    // Columna identificadora
    const sel = $("tarpuy-col-clave-select");
    const metaCols = S.headers.map((h, i) => ({ h, i })).filter((c) => !COL_RE.test(c.h));
    sel.innerHTML = metaCols.map((c) => `<option value="${c.i}">${escapeHtml(c.h || "Col " + (c.i + 1))}</option>`).join("");
    const pos = store.get("tarpuy.pos", {});
    const def = typeof data.colQrcodeIndex === "number" ? data.colQrcodeIndex : Math.max(0, S.headers.findIndex((h) => h.toLowerCase() === "qrcode"));
    S.keyCol = pos.url === S.url && pos.keyCol !== undefined ? pos.keyCol : def;
    sel.value = S.keyCol;

    // Restaurar posición
    if (pos.url === S.url) {
      S.row = Math.min(Math.max(1, pos.row || 1), Math.max(1, filas()));
      S.when = S.whens.includes(pos.when) ? pos.when : S.whens[0];
      S.traitKey = S.traits.some((t) => t.key === pos.traitKey) ? pos.traitKey : null;
    } else {
      S.row = 1; S.when = S.whens[0]; S.traitKey = null;
    }
    const guardados = (store.get("tarpuy.inactivos", {})[S.url] || []).filter((k) => S.traits.some((t) => t.key === k));
    S.inactivos = new Set(guardados.length >= S.traits.length ? [] : guardados);
    const todasCols = new Set(S.traits.flatMap((t) => t.todas.map((c) => c.name)));
    S.mOff = new Set((store.get("tarpuy.muestras", {})[S.url] || []).filter((n) => todasCols.has(n)));
    aplicarMuestras();
    asegurarSeleccion();
    if (!S.traitKey || traitActual().when !== S.when) S.traitKey = (traitsDelDia()[0] || {}).key || null;
    S.sample = primeraMuestraVacia();
  }

  /**
   * Formato a usar en pantalla. Si el trait tiene categorías (columna 'categories',
   * separadas por coma) se muestran como botones aunque {format} esté vacío o diga otra cosa.
   */
  function formatoEfectivo(i) {
    const f = String(i.format || "").toLowerCase().trim();
    const tieneCats = Array.isArray(i.categories) && i.categories.length > 0;
    if (tieneCats && f !== "mcategorical") return "scategorical";
    if (!f) return "numeric";
    return f;
  }

  /**
   * Compara 'traits' ({trait}, {when}, {samples}) con las columnas de 'fb'.
   * Cada trait debe tener las columnas TRAIT_WHEN_1 … TRAIT_WHEN_{samples}.
   */
  function verificarTraits(data, grupos) {
    let esperados = (data.traits || []).map((t) => ({ trait: t.trait, when: String(t.when), samples: t.samples, nombre: t.nombre }));
    if (!esperados.length) {
      // backend antiguo: codigo = TRAIT_WHEN_SAMPLES
      esperados = (data.variables || []).map((v) => {
        const m = String(v.codigo || "").match(COL_RE);
        return m && m[1].toUpperCase() !== "X" ? { trait: m[1], when: m[2], samples: parseInt(m[3], 10), nombre: String(v.nombre || "").trim() } : null;
      }).filter(Boolean);
    }
    const problemas = [];
    const vistos = new Set();
    esperados.forEach((e) => {
      const key = `${e.trait}_${e.when}`;
      vistos.add(key);
      const g = grupos.get(key);
      if (!g) return problemas.push(`${e.nombre} (${key}): no tiene columnas en fb. Regenera fb en TARPUY.`);
      const nums = g.cols.map((c) => c.sample);
      const faltan = [];
      for (let i = 1; i <= e.samples; i++) if (!nums.includes(i)) faltan.push(`${key}_${i}`);
      const sobran = nums.filter((n) => n > e.samples).map((n) => `${key}_${n}`);
      if (faltan.length) problemas.push(`${key}: traits pide ${e.samples} muestras, faltan en fb ${faltan.join(", ")}`);
      if (sobran.length) problemas.push(`${key}: fb tiene columnas de más (${sobran.join(", ")}) que traits no indica`);
    });
    if (esperados.length) {
      grupos.forEach((g, key) => { if (!vistos.has(key)) problemas.push(`${key}: columnas en fb sin trait en la hoja traits`); });
    }
    return { total: esperados.length, problemas };
  }

  function primeraMuestraVacia() {
    const t = traitActual();
    if (!t) return 0;
    const i = t.cols.findIndex((c) => String(valor(S.row, c.name)).trim() === "");
    return i === -1 ? 0 : i;
  }

  /* --------------------------- render --------------------------- */
  function render() {
    renderPlot();
    renderWhen();
    renderTrait();
    renderSamples();
    renderEntry();
    renderPlotList();
    renderMatriz();
    persistirPosicion();
  }

  function renderPlot() {
    const r = S.row;
    const iPlots = S.headers.findIndex((h) => h.toLowerCase() === "plots");
    const usaPlots = iPlots >= 0 && iPlots !== S.keyCol && String(S.matriz[r]?.[iPlots] ?? "") !== "";
    // Grande: número de parcela (corto y legible en campo). Pequeño: código QR completo.
    $("tp-plot-id").textContent = usaPlots ? S.matriz[r][iPlots] : (claveFila(r) || "—");
    $("tp-plot-id").classList.toggle("long", !usaPlots);
    $("tp-plot-key").textContent = usaPlots ? claveFila(r) : "";
    const meta = ["factor1", "rep", "rows", "cols"]
      .map((n) => ({ n, i: S.headers.findIndex((h) => h.toLowerCase() === n) }))
      .filter((x) => x.i >= 0 && x.i !== S.keyCol && String(S.matriz[r]?.[x.i] ?? "") !== "");
    const etiquetas = { plots: "Parcela", factor1: "Trat.", rep: "Rep", ntreat: "N° trat", rows: "Fila", cols: "Col", design: "Diseño" };
    $("tp-plot-meta").innerHTML =
      `<span class="tag strong">${r} / ${filas()}</span>` +
      meta.map((x) => `<span class="tag">${etiquetas[x.n]} <b>${escapeHtml(S.matriz[r][x.i])}</b></span>`).join("");
    $("tp-prev-plot").disabled = r <= 1;
    $("tp-next-plot").disabled = r >= filas();
  }

  function renderWhen() {
    const nAct = activos().length;
    $("tp-vars-count").textContent = `${nAct}/${S.traits.length}`;
    $("tp-btn-variables").classList.toggle("filtrado", nAct < S.traits.length);
    $("tp-when-tabs").innerHTML = whensActivos().map((w) => {
      const n = activos().filter((t) => t.when === w).length;
      return `<button type="button" role="tab" class="when-tab${w === S.when ? " active" : ""}" data-when="${escapeHtml(w)}" aria-selected="${w === S.when}">Momento ${escapeHtml(w)}<small>${n} var</small></button>`;
    }).join("");
  }

  const ETQ_FORMATO = {
    numeric: "Numérico", text: "Texto", photo: "Foto", scategorical: "Categoría", mcategorical: "Multi-categoría",
    location: "GPS", date: "Fecha", counter: "Contador", boolean: "Sí / No", audio: "Audio"
  };

  function renderTrait() {
    const t = traitActual();
    const lista = traitsDelDia();
    const i = lista.findIndex((x) => x.key === S.traitKey);
    $("tp-trait-name").textContent = t ? t.nombre : "Sin variables";
    $("tp-trait-meta").innerHTML = t
      ? `<span class="code" title="Columna en fb">${escapeHtml((t.cols[S.sample] || t.cols[0]).name)}</span> · ${ETQ_FORMATO[t.format] || escapeHtml(t.format)}${t.units && t.units !== "scale" ? " · " + escapeHtml(t.units) : ""} · ${t.cols.length < t.todas.length ? t.cols.length + " de " + t.todas.length + " muestras" : t.cols.length + " muestra" + (t.cols.length > 1 ? "s" : "")}`
      : "";
    $("tp-prev-trait").disabled = i <= 0;
    $("tp-next-trait").disabled = i === -1 || i >= lista.length - 1;
    $("tp-trait-chips").innerHTML = lista.map((x) => {
      const done = progresoFila(S.row, x);
      const estado = done === 0 ? "" : done >= x.cols.length ? " done" : " partial";
      return `<button type="button" class="trait-chip${x.key === S.traitKey ? " active" : ""}${estado}" data-trait="${escapeHtml(x.key)}" title="${escapeHtml(x.nombre)}">${escapeHtml(x.trait)}<small>${done}/${x.cols.length}</small></button>`;
    }).join("");
  }

  function renderSamples() {
    const t = traitActual();
    if (!t) { $("tp-samples").innerHTML = ""; $("tp-sample-progress").textContent = ""; return; }
    $("tp-sample-progress").textContent = `${progresoFila(S.row, t)} / ${t.cols.length}`;
    $("tp-samples").innerHTML = t.cols.map((c, i) => {
      let v = String(valor(S.row, c.name));
      const lleno = v.trim() !== "";
      const pend = esPendiente(S.row, c.name);
      const est = S.estado[`${claveFila(S.row)}|${c.name}`] || (pend ? "enviando" : "");
      let mostrar = escapeHtml(v);
      if (t.format === "photo" && lleno) mostrar = "📷";
      if (i === S.sample && S.buffer.trim() !== "") mostrar = `<span class="typing">${escapeHtml(S.buffer)}</span>`;
      return `<button type="button" class="sample${i === S.sample ? " active" : ""}${lleno ? " filled" : ""}${est ? " st-" + est : ""}" data-sample="${i}" title="${escapeHtml(c.name)}">
        <span class="sample-n">${c.sample}</span><span class="sample-v">${mostrar || "·"}</span></button>`;
    }).join("");
  }

  function renderEntry() {
    const t = traitActual();
    const box = $("tp-entry");
    if (!t) { box.innerHTML = ""; return; }
    const col = t.cols[S.sample];
    const actual = String(valor(S.row, col.name));
    const unidades = t.units && t.units !== "scale" ? escapeHtml(t.units) : "";
    const f = t.format;

    if (FORMATOS_TECLADO.includes(f) || !ETQ_FORMATO[f]) {
      const contador = f === "counter";
      box.innerHTML = `
        <div class="display${contador ? "" : " simple"}">
          ${contador ? '<button type="button" class="key round" data-key="dec">−</button>' : ""}
          <div class="display-val"><span id="tp-display">${escapeHtml(S.buffer || actual) || '<span class="muted">0</span>'}</span><small>${unidades}</small></div>
          ${contador ? '<button type="button" class="key round" data-key="inc">+</button>' : ""}
        </div>
        <div class="keypad">
          ${["7", "8", "9", "back", "4", "5", "6", "-", "1", "2", "3", ".", "0"].map((k) => k === "back"
            ? '<button type="button" class="key fn" data-key="back" title="Borrar dígito">⌫</button>'
            : `<button type="button" class="key" data-key="${k}">${k === "-" ? "±" : k}</button>`).join("")}
          <button type="button" class="key ok" data-key="ok" title="Confirmar (Enter)">OK<svg><use href="#i-right"/></svg></button>
        </div>`;
    } else if (f === "scategorical" || f === "mcategorical") {
      const multi = f === "mcategorical";
      if (multi && S.buffer === "") S.multi = new Set(actual.split(",").map((s) => s.trim()).filter(Boolean));
      const cats = t.categories.length ? t.categories : [];
      box.innerHTML = cats.length
        ? `<div class="cats">${cats.map((c) => {
            const on = multi ? S.multi.has(c) : actual === c;
            return `<button type="button" class="cat${on ? " on" : ""}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`;
          }).join("")}</div>${multi ? '<button type="button" class="btn primary block" data-key="ok-multi">Confirmar selección</button>' : ""}`
        : textoLibre(actual);
    } else if (f === "boolean") {
      box.innerHTML = `<div class="cats two">
        <button type="button" class="cat${actual.toUpperCase() === "TRUE" ? " on" : ""}" data-cat="TRUE">Sí</button>
        <button type="button" class="cat${actual.toUpperCase() === "FALSE" ? " on" : ""}" data-cat="FALSE">No</button></div>`;
    } else if (f === "date") {
      const hoy = new Date().toISOString().slice(0, 10);
      box.innerHTML = `<div class="row"><input type="date" id="tp-date" value="${escapeHtml(actual || hoy)}">
        <button type="button" class="btn primary" data-key="ok-input" data-input="tp-date">OK</button></div>`;
    } else if (f === "text") {
      box.innerHTML = textoLibre(actual);
    } else if (f === "photo") {
      box.innerHTML = `${vistaArchivo(actual, col.name, true)}
        <label class="btn primary block lg photo-btn"><svg><use href="#i-camera"/></svg>${actual ? "Reemplazar foto" : "Tomar foto"}
          <input type="file" id="tp-photo" accept="image/*" capture="environment" hidden></label>`;
    } else if (f === "audio") {
      const grabando = !!(S.rec && S.rec.state === "recording");
      box.innerHTML = `${vistaArchivo(actual, col.name, false)}
        <button type="button" class="btn ${grabando ? "rec" : "primary"} block lg" data-key="rec">${grabando ? "■ Detener y guardar" : actual ? "● Grabar de nuevo" : "● Grabar audio"}</button>
        ${grabando ? '<p class="muted small center">Grabando… habla cerca del micrófono</p>' : ""}`;
    } else if (f === "location") {
      box.innerHTML = `${actual ? `<p class="muted">Actual: ${escapeHtml(actual)}</p>` : ""}
        <button type="button" class="btn primary block lg" data-key="gps">Capturar ubicación GPS</button>`;
    }
  }

  function textoLibre(actual) {
    return `<div class="row"><input type="text" id="tp-text" value="${escapeHtml(actual)}" placeholder="Escribe el valor">
      <button type="button" class="btn primary" data-key="ok-input" data-input="tp-text">OK</button></div>`;
  }

  function renderPlotList() {
    const t = traitActual();
    const q = $("tp-plot-search").value.trim().toLowerCase();
    $("tp-plots-count").textContent = filas();
    const iPlots = S.headers.findIndex((h) => h.toLowerCase() === "plots");
    const iTrat = S.headers.findIndex((h) => h.toLowerCase() === "factor1");
    let html = "";
    for (let r = 1; r <= filas(); r++) {
      const k = claveFila(r);
      if (q && !k.toLowerCase().includes(q)) continue;
      const etiqueta = iPlots >= 0 && iPlots !== S.keyCol
        ? `${escapeHtml(S.matriz[r][iPlots])}${iTrat >= 0 ? ` <small>${escapeHtml(S.matriz[r][iTrat])}</small>` : ""}`
        : escapeHtml(k);
      const done = progresoFila(r, t);
      const total = t ? t.cols.length : 0;
      const estado = done === 0 ? "" : done >= total ? " done" : " partial";
      const pend = pendLibro()[k] ? " pending" : "";
      html += `<li><button type="button" class="plot-item${r === S.row ? " active" : ""}${estado}${pend}" data-row="${r}" title="${escapeHtml(k)}">
        <span class="plot-item-id">${etiqueta}</span>
        <span class="bar"><span style="width:${total ? (100 * done) / total : 0}%"></span></span>
        <span class="plot-item-n">${done}/${total}</span></button></li>`;
    }
    const list = $("tp-plot-list");
    list.innerHTML = html || '<li class="muted small">Sin resultados</li>';
    const act = list.querySelector(".plot-item.active");
    // Desplaza SOLO la lista (no la pantalla): scrollIntoView movía toda la vista en celular/tablet
    if (act) {
      const arriba = act.offsetTop; // .plot-list es position:relative
      const abajo = arriba + act.offsetHeight;
      if (arriba < list.scrollTop) list.scrollTop = arriba;
      else if (abajo > list.scrollTop + list.clientHeight) list.scrollTop = abajo - list.clientHeight;
    }
  }

  function renderMatriz() {
    const t = traitActual();
    const meta = ["plots", "factor1", "rep"].map((n) => S.headers.findIndex((h) => h.toLowerCase() === n)).filter((i) => i >= 0 && i !== S.keyCol);
    const cols = [S.keyCol, ...meta, ...(t ? t.cols.map((c) => c.idx) : [])];
    // Vista con valores pendientes superpuestos
    const vista = S.matriz.map((fila, r) => (r === 0 ? fila : fila.map((v, i) => (COL_RE.test(S.headers[i]) ? valor(r, S.headers[i]) : v))));
    renderTabla("tarpuy-matriz-wrapper", vista, "La hoja <strong>fb</strong> está vacía.", { columnas: cols, filaActiva: S.row });
    $("tarpuy-vars-badge").textContent = `${S.traits.length} variables`;
  }

  /* ------------------------- acciones ------------------------- */
  function irFila(r, opts = {}) {
    if (!filas()) return;
    r = Math.min(Math.max(1, r), filas());
    if (r !== S.row) guardarFila(S.row);
    S.row = r;
    S.buffer = "";
    S.sample = primeraMuestraVacia();
    render();
    if (opts.flash) { const el = $("tp-plot-id"); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
  }

  function siguienteFila(dir = 1) {
    const t = traitActual();
    let r = S.row + dir;
    if ($("tp-solo-pendientes").checked && t) {
      while (r >= 1 && r <= filas() && progresoFila(r, t) >= t.cols.length) r += dir;
    }
    if (r < 1 || r > filas()) { toast(dir > 0 ? "Última parcela de la lista" : "Primera parcela"); return false; }
    irFila(r, { flash: true });
    return true;
  }

  function irTrait(key) {
    S.traitKey = key;
    S.buffer = "";
    S.sample = primeraMuestraVacia();
    render();
  }

  /** Busca, en esta parcela, la siguiente variable elegida que aún tenga muestras vacías. */
  function siguienteVariablePendiente() {
    const lista = ordenTraits();
    const i = lista.findIndex((x) => x.key === S.traitKey);
    const sig = lista.slice(i + 1).find((x) => progresoFila(S.row, x) < x.cols.length);
    if (!sig) return false;
    S.when = sig.when;
    irTrait(sig.key);
    linea(I18N.t(`Siguiente variable: ${sig.nombre}`), "info");
    return true;
  }
  /** En la parcela nueva, abre la primera variable elegida con muestras vacías (o la primera). */
  function irTraitPendienteDesde(desde) {
    const lista = ordenTraits();
    const t = lista.slice(desde).find((x) => progresoFila(S.row, x) < x.cols.length) || lista[0];
    S.when = t.when;
    irTrait(t.key);
  }

  /* ---------------- selector de variables a evaluar ---------------- */
  function renderSelectorVariables() {
    const grupos = S.whens.map((w) => {
      const ts = S.traits.filter((t) => t.when === w);
      const marcadas = ts.filter((t) => !S.inactivos.has(t.key)).length;
      const estado = marcadas === ts.length ? "checked" : "";
      return `<fieldset class="vars-grupo">
        <legend><label class="vars-check"><input type="checkbox" data-vgrupo="${escapeHtml(w)}" ${estado} ${marcadas && marcadas < ts.length ? 'data-mixto="1"' : ""}>
          <b>Momento ${escapeHtml(w)}</b> <small>${marcadas}/${ts.length}</small></label></legend>
        ${ts.map((t) => `<div class="vars-item${S.inactivos.has(t.key) ? " off" : ""}">
          <label class="vars-check item"><input type="checkbox" data-vtrait="${escapeHtml(t.key)}" ${S.inactivos.has(t.key) ? "" : "checked"}>
          <span class="code">${escapeHtml(t.trait)}</span><span class="vars-nombre" data-no-i18n>${escapeHtml(t.nombre)}</span>
          <small>${t.cols.length < t.todas.length ? t.cols.length + " de " + t.todas.length + " muestras" : t.cols.length + " muestra" + (t.cols.length > 1 ? "s" : "")} · ${ETQ_FORMATO[t.format] || escapeHtml(t.format)}</small></label>
          ${t.todas.length > 1 ? `<div class="m-chips" role="group" aria-label="Muestras a evaluar">${t.todas.map((c) => `<button type="button" class="m-chip${S.mOff.has(c.name) ? "" : " on"}" data-vmuestra="${escapeHtml(c.name)}" data-vt="${escapeHtml(t.key)}" aria-pressed="${!S.mOff.has(c.name)}" title="${escapeHtml(c.name)}">${c.sample}</button>`).join("")}</div>` : ""}
        </div>`).join("")}
      </fieldset>`;
    }).join("");
    $("tp-vars-list").innerHTML = grupos;
    $("tp-vars-list").querySelectorAll("[data-mixto]").forEach((c) => (c.indeterminate = true));
    $("tp-vars-resumen").textContent = I18N.t(`${activos().length} de ${S.traits.length} variables elegidas`);
    document.querySelectorAll('input[name="tp-orden"]').forEach((r) => (r.checked = r.value === S.orden));
  }

  function cambiarSeleccion(keys, activar) {
    keys.forEach((k) => (activar ? S.inactivos.delete(k) : S.inactivos.add(k)));
    if (S.inactivos.size >= S.traits.length) {
      keys.forEach((k) => S.inactivos.delete(k)); // nunca dejar todo oculto
      toast("Debe quedar al menos una variable", "error");
    }
    guardarInactivos();
    asegurarSeleccion();
    S.buffer = "";
    S.sample = primeraMuestraVacia();
    renderSelectorVariables();
    render();
  }

  function moverTrait(dir) {
    const lista = traitsDelDia();
    const i = lista.findIndex((x) => x.key === S.traitKey);
    const n = lista[i + dir];
    if (n) irTrait(n.key);
  }

  /** Registra el valor de la muestra activa (queda pendiente hasta guardar la parcela). */
  function confirmar(v) {
    const t = traitActual();
    if (!t) return;
    const col = t.cols[S.sample];
    const k = claveFila(S.row);
    const libro = pendLibro();
    libro[k] = libro[k] || {};
    libro[k][col.name] = v;
    guardarPend();
    S.estado[`${k}|${col.name}`] = "enviando";
    programarGuardado(S.row);
    S.buffer = "";
    S.multi = new Set();
    if (navigator.vibrate) navigator.vibrate(15);

    const auto = $("tp-auto-avance").checked;
    const siguienteVacia = t.cols.findIndex((c, i) => i > S.sample && String(valor(S.row, c.name)).trim() === "");
    if (auto && siguienteVacia !== -1) {
      S.sample = siguienteVacia;
      render();
    } else if (auto && S.sample < t.cols.length - 1) {
      S.sample++;
      render();
    } else if (auto && S.orden === "parcela") {
      // Modo "por parcela": terminar todas las variables elegidas de esta parcela antes de seguir
      if (!siguienteVariablePendiente()) {
        const primero = ordenTraits()[0];
        if (siguienteFila(1) && primero) { S.when = primero.when; irTraitPendienteDesde(0); }
        else render();
      }
    } else if (auto) {
      // Modo "por variable": misma variable, siguiente parcela
      if (!siguienteFila(1)) render();
    } else {
      render();
    }
  }

  /** Envía la parcela 350 ms después del último valor (agrupa muestras ingresadas seguidas). */
  function programarGuardado(r) {
    const k = claveFila(r);
    clearTimeout(S.timers[k]);
    S.timers[k] = setTimeout(() => guardarFila(r), 350);
  }

  /** Envía lo pendiente de una parcela. Los envíos van en cola, uno tras otro. */
  function guardarFila(r) {
    const k = claveFila(r);
    clearTimeout(S.timers[k]);
    const libro = pendLibro();
    const valores = libro[k];
    if (!k || !valores || !Object.keys(valores).length) return S.cadena;
    delete libro[k];
    guardarPend();
    // se refleja de inmediato en la matriz local
    Object.entries(valores).forEach(([c, v]) => {
      const i = colIdx(c);
      if (i >= 0) S.matriz[r][i] = v;
      S.estado[`${k}|${c}`] = "enviando";
    });
    const cols = Object.keys(valores);
    const etiqueta = cols.length === 1 ? `${cols[0]} = ${valores[cols[0]] || "(vacío)"}` : `${cols.length} valores`;
    linea(`Enviando ${etiqueta}…`, "info");

    S.cadena = S.cadena.then(async () => {
      try {
        const res = await saveLoteTarpuy({ sheetUrl: S.url, colClaveIndex: S.keyCol, valorQr: k, valores });
        const enCola = res.status === "queued";
        cols.forEach((c) => (S.estado[`${k}|${c}`] = enCola ? "cola" : "ok"));
        const sobrescritos = (res.celdas || []).filter((c) => c.previo).length;
        linea(enCola
          ? `☁ Sin señal · ${k}: ${etiqueta} guardado en el teléfono, se enviará al reconectar`
          : `✓ ${k}: ${etiqueta} guardado${sobrescritos ? " (reemplazó un valor)" : ""}`, enCola ? "warn" : "ok");
        guardarCache();
      } catch (err) {
        // se devuelve a pendientes para no perder el dato
        libro[k] = { ...valores, ...(libro[k] || {}) };
        guardarPend();
        cols.forEach((c) => (S.estado[`${k}|${c}`] = "error"));
        linea(`⚠ ${k}: ${err.message} · toca el valor y confirma de nuevo para reintentar`, "error");
        toast("No se pudo guardar " + k, "error");
      }
      if (claveFila(S.row) === k) { renderSamples(); renderTrait(); }
      renderPlotList();
    });
    return S.cadena;
  }

  async function subirFoto(file) {
    try {
      const blob = await comprimirImagen(file, 1280, 0.72);
      await subirArchivo(blob, "image/jpeg", "Foto");
    } catch (err) {
      linea("⚠ Foto: " + err.message, "error");
    }
  }

  /* ---------------- fotos y audio guardados en el teléfono ---------------- */
  const idCorto = () => ((S.url.match(/\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || "").slice(0, 10);
  /** Nombre de la carpeta: el que escribió el usuario, o el del libro (hoja info), o uno genérico. */
  const carpetaFotos = () => store.get("tarpuy.carpetas", {})[S.url] || S.nombreLibro || store.get("tarpuy.nombres", {})[S.url] || `Panpa_${idCorto()}`;

  /** Vista previa de lo guardado en la muestra activa (se llena después, leyendo del teléfono). */
  let urlPrevia = null;
  function vistaArchivo(actual, colName, esFoto) {
    if (!actual) return `<p class="drive-aviso">Se guarda en este teléfono · carpeta «<span data-no-i18n>${escapeHtml(carpetaFotos())}</span>»</p>`;
    if (/^https?:\/\//i.test(actual)) {
      return `<a class="photo-link" href="${escapeHtml(actual)}" target="_blank" rel="noopener">${esFoto ? "Ver foto guardada" : "Escuchar audio guardado"}</a>`;
    }
    const k = claveFila(S.row);
    Fotos.obtener(S.url, k, colName).then((rec) => {
      const box = $("tp-media-prev");
      if (!box || box.dataset.celda !== `${k}|${colName}`) return;
      if (urlPrevia) URL.revokeObjectURL(urlPrevia);
      if (!rec) { box.innerHTML = `<p class="drive-aviso">Este archivo se tomó en otro dispositivo.</p>`; return; }
      urlPrevia = URL.createObjectURL(rec.blob);
      box.innerHTML = esFoto
        ? `<a href="${urlPrevia}" target="_blank" rel="noopener"><img class="media-prev" src="${urlPrevia}" alt=""></a>`
        : `<audio class="media-prev" controls src="${urlPrevia}"></audio>`;
    }).catch(() => {});
    return `<div id="tp-media-prev" class="media-box" data-celda="${escapeHtml(k)}|${escapeHtml(colName)}"></div>
      <p class="drive-aviso" data-no-i18n>${escapeHtml(actual)}</p>`;
  }

  /** Panel en ajustes: cuántos archivos hay en el teléfono, nombre de carpeta, descargar ZIP, borrar. */
  async function renderFotosLocal() {
    const box = $("tp-fotos-local");
    if (!box || !S.url) return;
    const r = await Fotos.resumen(S.url).catch(() => ({ n: 0, bytes: 0 }));
    box.innerHTML = `<p class="label">Fotos y audio guardados en este teléfono</p>
      <label class="small muted" for="tp-carpeta">Nombre de la carpeta</label>
      <input id="tp-carpeta" value="${escapeHtml(carpetaFotos())}">
      <p class="small muted">${r.n} archivo(s) · ${r.bytes < 1048576 ? Math.round(r.bytes / 1024) + " KB" : (r.bytes / 1048576).toFixed(1) + " MB"}</p>
      <div class="btn-row">
        <button type="button" class="btn sm" id="tp-zip" ${r.n ? "" : "disabled"}><svg><use href="#i-download"/></svg>Descargar fotos (ZIP)</button>
        <button type="button" class="btn sm ghost" id="tp-borrar-fotos" ${r.n ? "" : "disabled"}>Borrar del teléfono</button>
      </div>`;
  }
  window.addEventListener("panpa:archivos", () => renderFotosLocal());
  document.addEventListener("change", (e) => {
    if (e.target.id !== "tp-carpeta") return;
    const c = store.get("tarpuy.carpetas", {});
    const v = e.target.value.trim();
    if (v) c[S.url] = v; else delete c[S.url];
    store.set("tarpuy.carpetas", c);
    renderFotosLocal();
  });
  document.addEventListener("click", async (e) => {
    if (e.target.closest("#tp-zip")) {
      try {
        const r = await Fotos.descargarZip(S.url, carpetaFotos());
        toast(I18N.t(`${r.n} archivo(s) descargados en ${r.archivo}`), "success");
      } catch (err) { toast(err.message, "error"); }
    } else if (e.target.closest("#tp-borrar-fotos")) {
      const { n } = await Fotos.resumen(S.url);
      if (!confirm(I18N.t(`¿Borrar ${n} foto(s) y audio(s) de este teléfono? Descárgalos antes en ZIP. Las celdas de fb no cambian.`))) return;
      await Fotos.borrarLibro(S.url);
      toast(I18N.t(`${n} archivo(s) borrados del teléfono`));
      if (S.traits.length) renderEntry();
    }
  });

  /** Foto/audio -> se guarda en el teléfono y el nombre del archivo va a la celda de fb. */
  async function subirArchivo(blob, mimeType, etiqueta) {
    const t = traitActual();
    const col = t.cols[S.sample];
    const k = claveFila(S.row);
    try {
      const nombre = await Fotos.guardar({ sheetUrl: S.url, qr: k, col: col.name, blob, mime: mimeType, carpeta: carpetaFotos() });
      if (claveFila(S.row) !== k || traitActual().cols[S.sample].name !== col.name) return; // el usuario se movió
      confirmar(nombre);
    } catch (err) {
      linea(`⚠ ${etiqueta}: ${err.message}`, "error");
    }
  }

  async function alternarGrabacion() {
    if (S.rec && S.rec.state === "recording") { S.rec.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast("Este navegador no permite grabar audio", "error");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const partes = [];
      rec.ondataavailable = (e) => e.data.size && partes.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        S.rec = null;
        renderEntry();
        const blob = new Blob(partes, { type: rec.mimeType || "audio/webm" });
        subirArchivo(blob, blob.type.split(";")[0], "Audio");
      };
      S.rec = rec;
      rec.start();
      renderEntry();
    } catch (err) {
      toast("Micrófono: " + err.message, "error");
    }
  }

  function comprimirImagen(file, max, calidad) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const esc = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * esc);
        c.height = Math.round(img.height * esc);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("Imagen no válida"))), "image/jpeg", calidad);
      };
      img.onerror = () => reject(new Error("Imagen no válida"));
      img.src = URL.createObjectURL(file);
    });
  }

  function tecla(k) {
    const t = traitActual();
    if (!t) return;
    const actual = String(valor(S.row, t.cols[S.sample].name));
    if (k === "back") S.buffer = S.buffer.slice(0, -1);
    else if (k === "ok") { const v = S.buffer !== "" ? S.buffer : actual; if (v === "") return toast("Ingresa un valor"); if (isNaN(Number(v))) return toast("Valor no numérico", "error"); confirmar(v); return; }
    else if (k === "inc" || k === "dec") { const base = Number(S.buffer || actual || 0); S.buffer = String(base + (k === "inc" ? 1 : -1)); }
    else if (k === "-") S.buffer = S.buffer.startsWith("-") ? S.buffer.slice(1) : "-" + S.buffer;
    else if (k === ".") { if (!S.buffer.includes(".")) S.buffer = (S.buffer || "0") + "."; }
    else S.buffer += k;
    renderSamples();
    const d = $("tp-display");
    if (d) d.innerHTML = escapeHtml(S.buffer) || escapeHtml(actual) || '<span class="muted">0</span>';
  }

  /* -------------------------- sincronizar -------------------------- */
  async function sincronizar() {
    const url = $("tarpuy-sheet-url").value.trim();
    if (!url) return setStatus("tarpuy-sync-status", "Pega el enlace del libro de TARPUY.", "error");
    const btn = $("btn-tarpuy-sincronizar");
    btn.classList.add("spin");
    setStatus("tarpuy-sync-status", "Leyendo traits y fb…");
    $("tp-btn-resync").classList.add("spin");
    try {
      let data, desdeCache = false;
      try {
        data = await fetchTarpuyEstado(url);
      } catch (err) {
        const cache = store.get("tarpuy.cache", null);
        if (err instanceof NetworkError && cache && cache.url === url) {
          data = cache.data; desdeCache = true;
        } else throw err;
      }
      // El backend desplegado antiguo no envía {format} ni categories: se leen directo de 'traits'
      let origenTraits = "backend";
      if (desdeCache) origenTraits = "cache";
      else if (!Array.isArray(data.traits) || !data.traits.length) {
        try {
          data.traits = await fetchTraitsDirecto(url);
          origenTraits = "hoja";
        } catch (e) {
          origenTraits = "ninguno";
          data.errorTraits = e.message;
        }
      }
      S.url = url;
      store.set("tarpuy.url", url);
      S.ultimoData = data;
      // Nombre del libro para la carpeta de fotos (backend nuevo o hoja 'info')
      const guardarNombre = (n) => {
        if (!n) return;
        S.nombreLibro = n;
        const ns = store.get("tarpuy.nombres", {}); ns[url] = n; store.set("tarpuy.nombres", ns);
        renderFotosLocal();
      };
      if (S.urlNombre !== url) { S.nombreLibro = ""; S.urlNombre = url; }
      if (data.nombre) guardarNombre(data.nombre);
      else if (!desdeCache) fetchNombreLibro(url).then(guardarNombre);
      construirModelo(data);
      if (!desdeCache) guardarCache();
      if (!S.traits.length) throw new Error("No se encontraron columnas TRAIT_WHEN_SAMPLE en 'fb'.");
      if (!filas()) throw new Error("La hoja 'fb' no tiene parcelas.");
      $("tp-empty").hidden = true;
      $("tp-workspace").hidden = false;
      const aviso = origenTraits === "ninguno"
        ? ` · ⚠ sin formatos ni categorías (todo numérico): ${data.errorTraits}`
        : "";
      const v = S.verificacion;
      const muestras = S.traits.reduce((a, t) => a + t.todas.length, 0);
      const resumen = `${filas()} parcelas · ${S.traits.length} variables · ${S.whens.length} momentos · ${muestras} columnas de muestra`
        + (desdeCache ? ` · sin señal: copia local del ${new Date(store.get("tarpuy.cache", {}).t).toLocaleString(I18N.lang)}` : "");
      setStatus("tarpuy-sync-status", resumen + aviso, v.problemas.length || origenTraits === "ninguno" ? "warn" : "success");
      const box = $("tp-verificacion");
      box.hidden = false;
      box.className = "verif " + (v.problemas.length ? "bad" : "good");
      box.innerHTML = v.problemas.length
        ? `<summary>traits ↔ fb: ${v.problemas.length} diferencia(s)</summary><ul>${v.problemas.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>`
        : `<summary>traits ↔ fb verificado: ${v.total} traits, cada uno con sus columnas {trait}_{when}_1…{samples}</summary>
           <ul>${S.traits.map((t) => `<li><b>${escapeHtml(t.trait)}</b> ${escapeHtml(t.nombre)} · momento ${escapeHtml(t.when)} · ${t.todas.length} muestra(s): ${escapeHtml(t.todas[0].name)}${t.todas.length > 1 ? " … " + escapeHtml(t.todas[t.todas.length - 1].name) : ""}</li>`).join("")}</ul>`;
      $("tp-compact-text").textContent = `${filas()} parcelas · ${S.traits.length} variables${desdeCache ? " · copia local" : ""}`;
      $("tp-compact").classList.toggle("warn", !!(v.problemas.length || origenTraits === "ninguno" || desdeCache));
      mostrarSetup(false);
      renderFotosLocal();
      render();
      if (desdeCache) toast("Sin señal: usando la copia guardada en el teléfono");
    } catch (err) {
      setStatus("tarpuy-sync-status", err.message || "Error al sincronizar.", "error");
      if (S.url) toast(err.message || "Error al sincronizar", "error");
    } finally {
      btn.classList.remove("spin");
      $("tp-btn-resync").classList.remove("spin");
    }
  }

  async function escanear() {
    const v = await QR.scan("Escanea el QR de la parcela");
    if (!v) return;
    let r = -1;
    for (let i = 1; i <= filas(); i++) if (claveFila(i) === v) { r = i; break; }
    if (r === -1) { // tolerancia: el QR trae solo el número de parcela o termina igual
      for (let i = 1; i <= filas(); i++) { const k = claveFila(i); if (k.endsWith("_" + v) || k.endsWith(v)) { r = i; break; } }
    }
    if (r === -1) return toast(`"${v}" no está en la columna ${S.headers[S.keyCol]}`, "error");
    irFila(r, { flash: true });
    toast("Parcela " + claveFila(r), "success");
  }

  /* --------------------------- eventos --------------------------- */
  $("tarpuy-sheet-url").value = store.get("tarpuy.url", "");
  $("btn-tarpuy-sincronizar").addEventListener("click", sincronizar);
  $("btn-tarpuy-abrir-enlace").addEventListener("click", () => abrirUrl($("tarpuy-sheet-url").value.trim()));
  /* barra compacta, configuración y paneles deslizables (celular) */
  function mostrarSetup(ver) {
    const conectado = !$("tp-workspace").hidden;
    $("tp-compact").hidden = !conectado;
    $("tp-setup").hidden = conectado && !ver;
    $("tp-btn-libro").setAttribute("aria-expanded", String(!!ver));
  }
  function abrirSheet(id) {
    cerrarSheets();
    $(id).classList.add("open");
    $("tp-backdrop").hidden = false;
    document.body.classList.add("sheet-abierta");
    if (id === "tp-sheet-parcelas") renderPlotList();
  }
  function cerrarSheets() {
    document.querySelectorAll(".sheet.open").forEach((x) => x.classList.remove("open"));
    $("tp-backdrop").hidden = true;
    document.body.classList.remove("sheet-abierta");
  }
  $("tp-btn-libro").addEventListener("click", () => mostrarSetup($("tp-setup").hidden));
  $("tp-btn-resync").addEventListener("click", () => { Cola.procesar(); sincronizar(); });
  $("tp-btn-parcelas").addEventListener("click", () => abrirSheet("tp-sheet-parcelas"));
  $("tp-btn-matriz").addEventListener("click", () => abrirSheet("tp-sheet-matriz"));
  $("tp-backdrop").addEventListener("click", cerrarSheets);
  document.querySelectorAll("[data-cerrar-sheet]").forEach((b) => b.addEventListener("click", cerrarSheets));
  window.addEventListener("resize", () => { if (!esCelular() && !$("tp-sheet-variables").classList.contains("open")) cerrarSheets(); });
  $("tp-btn-variables").addEventListener("click", () => { renderSelectorVariables(); abrirSheet("tp-sheet-variables"); });
  $("tp-vars-list").addEventListener("change", (e) => {
    const c = e.target;
    if (c.dataset.vtrait) cambiarSeleccion([c.dataset.vtrait], c.checked);
    else if (c.dataset.vgrupo !== undefined) cambiarSeleccion(S.traits.filter((t) => t.when === c.dataset.vgrupo).map((t) => t.key), c.checked);
  });
  $("tp-vars-todas").addEventListener("click", () => { S.mOff.clear(); guardarMuestras(); aplicarMuestras(); cambiarSeleccion(S.traits.map((t) => t.key), true); });
  $("tp-vars-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-vmuestra]");
    if (!b) return;
    const t = S.traits.find((x) => x.key === b.dataset.vt);
    const n = b.dataset.vmuestra;
    if (!S.mOff.has(n) && t.cols.length <= 1) { toast("Debe quedar al menos una muestra", "error"); return; }
    S.mOff.has(n) ? S.mOff.delete(n) : S.mOff.add(n);
    guardarMuestras();
    aplicarMuestras();
    cambiarSeleccion([], true);
  });
  $("tp-vars-momento").addEventListener("click", () => {
    const actual = S.when;
    S.traits.forEach((t) => (t.when === actual ? S.inactivos.delete(t.key) : S.inactivos.add(t.key)));
    cambiarSeleccion([], true);
  });
  document.querySelectorAll('input[name="tp-orden"]').forEach((r) => r.addEventListener("change", () => {
    S.orden = r.value;
    store.set("tarpuy.orden", S.orden);
  }));
  ["tp-auto-avance", "tp-solo-pendientes"].forEach((id) => {
    const el = $(id);
    el.checked = store.get("tarpuy." + id, el.checked);
    el.addEventListener("change", () => store.set("tarpuy." + id, el.checked));
  });
  $("tarpuy-col-clave-select").addEventListener("change", (e) => {
    guardarFila(S.row);
    S.keyCol = parseInt(e.target.value, 10) || 0;
    render();
  });

  $("tp-prev-plot").addEventListener("click", () => siguienteFila(-1));
  $("tp-next-plot").addEventListener("click", () => siguienteFila(1));
  $("tp-prev-trait").addEventListener("click", () => moverTrait(-1));
  $("tp-next-trait").addEventListener("click", () => moverTrait(1));
  $("btn-tarpuy-activar-qr").addEventListener("click", escanear);
  $("tp-clear").addEventListener("click", () => {
    const t = traitActual();
    if (!t) return;
    if (!String(valor(S.row, t.cols[S.sample].name))) return;
    if (!confirm(I18N.t(`¿Borrar ${t.cols[S.sample].name} de ${claveFila(S.row)}?`))) return;
    const k = claveFila(S.row);
    const libro = pendLibro();
    libro[k] = libro[k] || {};
    libro[k][t.cols[S.sample].name] = "";
    guardarPend();
    S.estado[`${k}|${t.cols[S.sample].name}`] = "enviando";
    guardarFila(S.row);
    S.buffer = "";
    render();
  });
  $("tp-plot-search").addEventListener("input", renderPlotList);

  $("tp-when-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-when]");
    if (!b) return;
    S.when = b.dataset.when;
    irTrait((traitsDelDia()[0] || {}).key || null);
  });
  $("tp-trait-chips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-trait]");
    if (b) irTrait(b.dataset.trait);
  });
  $("tp-samples").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sample]");
    if (!b) return;
    S.sample = parseInt(b.dataset.sample, 10);
    S.buffer = "";
    render();
  });
  $("tp-plot-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-row]");
    if (!b) return;
    irFila(parseInt(b.dataset.row, 10), { flash: true });
    if (esCelular()) cerrarSheets();
  });
  $("tarpuy-matriz-wrapper").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-row]");
    if (!tr) return;
    irFila(parseInt(tr.dataset.row, 10), { flash: true });
    if (esCelular()) cerrarSheets();
  });

  $("tp-entry").addEventListener("click", (e) => {
    const t = traitActual();
    const key = e.target.closest("[data-key]");
    const cat = e.target.closest("[data-cat]");
    if (cat) {
      if (t.format === "mcategorical") {
        const c = cat.dataset.cat;
        S.multi.has(c) ? S.multi.delete(c) : S.multi.add(c);
        S.buffer = " "; // marca edición en curso
        cat.classList.toggle("on");
      } else confirmar(cat.dataset.cat);
      return;
    }
    if (!key) return;
    const k = key.dataset.key;
    if (k === "ok-multi") { if (!S.multi.size) return toast("Selecciona al menos una opción"); confirmar([...S.multi].join(", ")); }
    else if (k === "ok-input") { const v = $(key.dataset.input).value.trim(); if (v) confirmar(v); }
    else if (k === "rec") alternarGrabacion();
    else if (k === "gps") {
      if (!navigator.geolocation) return toast("GPS no disponible", "error");
      key.disabled = true; key.textContent = "Obteniendo ubicación…";
      navigator.geolocation.getCurrentPosition(
        (p) => confirmar(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`),
        (err) => { toast("GPS: " + err.message, "error"); renderEntry(); },
        { enableHighAccuracy: true, timeout: 20000 });
    } else tecla(k);
  });
  $("tp-entry").addEventListener("change", (e) => {
    if (e.target.id === "tp-photo" && e.target.files[0]) subirFoto(e.target.files[0]);
  });
  $("tp-entry").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.target.id === "tp-text" || e.target.id === "tp-date")) { e.preventDefault(); const v = e.target.value.trim(); if (v) confirmar(v); }
  });

  // Teclado físico (laptop / tablet con teclado)
  document.addEventListener("keydown", (e) => {
    if (!$("section-tarpuy").classList.contains("active") || $("tp-workspace").hidden) return;
    if (!$("qr-modal").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") return cerrarSheets();
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    const t = traitActual();
    const teclado = t && (FORMATOS_TECLADO.includes(t.format) || !ETQ_FORMATO[t.format]);
    if (teclado && /^[0-9.\-]$/.test(e.key)) { tecla(e.key); e.preventDefault(); }
    else if (teclado && e.key === "Backspace") { tecla("back"); e.preventDefault(); }
    else if (teclado && e.key === "Enter") { tecla("ok"); e.preventDefault(); }
    else if (e.key === "ArrowRight") { siguienteFila(1); e.preventDefault(); }
    else if (e.key === "ArrowLeft") { siguienteFila(-1); e.preventDefault(); }
    else if (e.key === "ArrowDown") { moverTrait(1); e.preventDefault(); }
    else if (e.key === "ArrowUp") { moverTrait(-1); e.preventDefault(); }
  });

  // Al salir de la pestaña TARPUY se guarda lo pendiente de la parcela actual
  window.addEventListener("panpa:section", (e) => { if (e.detail !== "section-tarpuy" && S.url) guardarFila(S.row); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && S.url) guardarFila(S.row); });

  if ($("tarpuy-sheet-url").value) sincronizar();
});
