/* =========================================================
   PANPA · Capa de datos (Google Apps Script)
   - JSONP para lecturas y escrituras pequeñas (sin CORS)
   - POST (fetch text/plain) para fotos
   - Cola offline: si no hay señal, la medición se guarda en el
     teléfono y se envía sola cuando vuelve la conexión.
   ========================================================= */
const SAVE_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbw_aKO8q4UpbXJHsgX9C45G8um2jrBb-lrbHU0i2xCyd_OqRSnA0x5LhkLQz2gxGE53/exec";
const JSONP_TIMEOUT_MS = 30000;

function callAppsScriptJSONP(paramsObj) {
  return new Promise((resolve, reject) => {
    const cb = "cb_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const script = document.createElement("script");
    let done = false;

    const cleanup = () => {
      done = true;
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    };
    const timer = setTimeout(() => {
      if (done) return;
      cleanup();
      reject(new NetworkError("Tiempo de espera agotado. Revisa tu conexión."));
    }, JSONP_TIMEOUT_MS);

    window[cb] = (data) => {
      cleanup();
      if (data && data.status === "error") reject(new Error(data.message || "Error en Google Apps Script."));
      else resolve(data);
    };
    script.onerror = () => {
      if (done) return;
      cleanup();
      reject(new NetworkError("Sin conexión con Google Apps Script."));
    };

    const qs = new URLSearchParams(paramsObj);
    qs.append("callback", cb);
    script.src = `${SAVE_WEB_APP_URL}?${qs.toString()}`;
    document.body.appendChild(script);
  });
}

async function callAppsScriptPOST(body) {
  let res;
  try {
    res = await fetch(SAVE_WEB_APP_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
      redirect: "follow"
    });
  } catch (e) {
    throw new NetworkError("Sin conexión con Google Apps Script.");
  }
  const data = await res.json().catch(() => ({}));
  if (data.status === "error") throw new Error(data.message);
  return data;
}

class NetworkError extends Error {}

/* ------------------ Trabajo / Continuar ------------------ */
async function createSheetCopy() {
  const r = await callAppsScriptJSONP({ action: "crear_copia" });
  const url = r.sheetUrl || r.url;
  if (!url) throw new Error("No se pudo obtener la URL del libro creado.");
  return { status: "success", sheetUrl: url };
}

async function fetchDescriptorsVariables(sheetUrl) {
  const r = await callAppsScriptJSONP({ action: "cargarVariables", sheetUrl: (sheetUrl || "").trim() });
  return r.variables || [];
}

async function addMultipleVariablesToSheet(sheetUrl, lista) {
  if (!sheetUrl) throw new Error("Primero crea o pega la URL del libro.");
  if (!lista || !lista.length) throw new Error("Escribe al menos una variable.");
  return callAppsScriptJSONP({
    action: "agregar_variables_lista",
    sheetUrl: sheetUrl.trim(),
    variablesJSON: JSON.stringify(lista)
  });
}

async function fetchLibroEstadoContinuar(sheetUrl) {
  if (!sheetUrl || !sheetUrl.trim()) throw new Error("Pega el enlace de Google Sheets.");
  return callAppsScriptJSONP({ action: "obtenerEstadoLibro", sheetUrl: sheetUrl.trim() });
}

function saveRecordToSheets(data) {
  return enviarOEncolar({ action: "guardar_registro", ...data });
}

/* ------------------------- TARPUY ------------------------ */
async function fetchTarpuyEstado(sheetUrl) {
  if (!sheetUrl || !sheetUrl.trim()) throw new Error("Pega el enlace del libro TARPUY.");
  return callAppsScriptJSONP({ action: "obtenerEstadoTarpuy", sheetUrl: sheetUrl.trim() });
}

/**
 * Lee la hoja 'traits' directamente desde Google Sheets (endpoint gviz, JSONP).
 * Se usa cuando el Apps Script desplegado no envía {format} ni categories.
 * Requiere que el libro esté compartido como "cualquier persona con el enlace".
 */
function fetchTraitsDirecto(sheetUrl) {
  const m = String(sheetUrl || "").match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) return Promise.reject(new Error("URL de Google Sheets no válida."));
  return new Promise((resolve, reject) => {
    const cb = "gviz_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const script = document.createElement("script");
    const fin = () => { clearTimeout(timer); delete window[cb]; script.remove(); };
    const timer = setTimeout(() => { fin(); reject(new Error("No se pudo leer 'traits' (tiempo agotado).")); }, 20000);
    window[cb] = (resp) => {
      fin();
      if (!resp || resp.status !== "ok") return reject(new Error("No se pudo leer 'traits': comparte el libro con enlace o actualiza Codigo.gs."));
      const cols = resp.table.cols.map((c) => String(c.label || "").toLowerCase().replace(/[{}\s]/g, ""));
      const celda = (fila, nombre) => {
        const i = cols.indexOf(nombre);
        const c = i >= 0 ? fila.c[i] : null;
        if (!c) return "";
        return String(c.f !== undefined && c.f !== null ? c.f : c.v !== null && c.v !== undefined ? c.v : "").replace(/\s+/g, " ").trim();
      };
      const traits = resp.table.rows.map((f) => ({
        nombre: celda(f, "variable"),
        trait: celda(f, "trait"),
        when: celda(f, "when"),
        samples: parseInt(celda(f, "samples"), 10) || 1,
        format: celda(f, "format").toLowerCase(),
        units: celda(f, "units"),
        details: celda(f, "details"),
        categories: celda(f, "categories").split(/[,;]/).map((s) => s.trim()).filter(Boolean)
      })).filter((t) => t.trait && t.trait.toUpperCase() !== "X" && t.nombre && t.nombre.toUpperCase() !== "X");
      resolve(traits);
    };
    script.onerror = () => { fin(); reject(new Error("No se pudo leer 'traits': comparte el libro con enlace o actualiza Codigo.gs.")); };
    script.src = `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:json;responseHandler:${cb}&sheet=traits&headers=1`;
    document.body.appendChild(script);
  });
}

/**
 * Nombre del libro para la carpeta de fotos, leído de la hoja 'info' de TARPUY
 * (SHORT TITLE, TITLE o PROJECT). Devuelve "" si no se puede leer.
 */
function fetchNombreLibro(sheetUrl) {
  const m = String(sheetUrl || "").match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) return Promise.resolve("");
  return new Promise((resolve) => {
    const cb = "gvizi_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const script = document.createElement("script");
    const fin = (v) => { clearTimeout(timer); delete window[cb]; script.remove(); resolve(v); };
    const timer = setTimeout(() => fin(""), 15000);
    window[cb] = (resp) => {
      if (!resp || resp.status !== "ok") return fin("");
      const filas = {};
      [{ c: resp.table.cols.map((c) => ({ v: c.label })) }, ...resp.table.rows].forEach((f) => {
        const k = f.c && f.c[0] && f.c[0].v, v = f.c && f.c[1] && f.c[1].v;
        if (k && v !== null && v !== undefined && String(v).trim()) filas[String(k).trim().toUpperCase()] = String(v).trim();
      });
      fin(filas["SHORT TITLE"] || filas["TITLE"] || filas["PROJECT"] || "");
    };
    script.onerror = () => fin("");
    script.src = `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:json;responseHandler:${cb}&sheet=info&headers=0`;
    document.body.appendChild(script);
  });
}

/**
 * Guarda varias celdas de una parcela. Si el backend desplegado aún no
 * tiene 'guardarLoteTarpuy' (versión antigua) cae a una llamada por celda.
 */
async function saveLoteTarpuy({ sheetUrl, colClaveIndex, valorQr, valores }) {
  return enviarOEncolar({
    action: "guardarLoteTarpuy",
    sheetUrl, colClaveIndex, valorQr,
    valoresJSON: JSON.stringify(valores)
  });
}

async function saveFotoTarpuy({ sheetUrl, colClaveIndex, valorQr, variable, base64, mimeType }) {
  return callAppsScriptPOST({ action: "guardarFotoTarpuy", sheetUrl, colClaveIndex, valorQr, variable, base64, mimeType });
}

async function ejecutarAccion(params) {
  try {
    return await callAppsScriptJSONP(params);
  } catch (err) {
    // Backend antiguo: no conoce el lote -> una petición por celda
    if (params.action === "guardarLoteTarpuy" && /no reconocida/i.test(err.message)) {
      const valores = JSON.parse(params.valoresJSON);
      for (const [col, val] of Object.entries(valores)) {
        await callAppsScriptJSONP({
          action: "guardarRegistroTarpuy",
          sheetUrl: params.sheetUrl, colClaveIndex: params.colClaveIndex,
          valorQr: params.valorQr, variable: col, medicion: val
        });
      }
      return { status: "success", message: `${Object.keys(valores).length} valor(es) guardado(s)` };
    }
    throw err;
  }
}

/* ---------------------- Cola offline --------------------- */
const COLA_KEY = "panpa.cola.v1";
const Cola = {
  leer() { try { return JSON.parse(localStorage.getItem(COLA_KEY)) || []; } catch { return []; } },
  escribir(items) { localStorage.setItem(COLA_KEY, JSON.stringify(items)); Cola.notificar(); },
  agregar(params) { const c = Cola.leer(); c.push({ id: Date.now() + Math.random(), params, t: Date.now() }); Cola.escribir(c); },
  notificar() { window.dispatchEvent(new CustomEvent("panpa:cola", { detail: Cola.leer().length })); },
  procesando: false,
  async procesar() {
    if (Cola.procesando || !navigator.onLine) return;
    Cola.procesando = true;
    try {
      let items = Cola.leer();
      while (items.length) {
        try {
          await ejecutarAccion(items[0].params);
        } catch (err) {
          if (err instanceof NetworkError) break; // sigue sin señal
          console.warn("Registro descartado de la cola:", err.message, items[0]);
          window.dispatchEvent(new CustomEvent("panpa:cola-error", { detail: err.message }));
        }
        items = Cola.leer().slice(1);
        Cola.escribir(items);
      }
    } finally {
      Cola.procesando = false;
    }
  }
};

async function enviarOEncolar(params) {
  if (!navigator.onLine) {
    Cola.agregar(params);
    return { status: "queued", message: "Sin señal: guardado en el dispositivo, se enviará al reconectar." };
  }
  try {
    return await ejecutarAccion(params);
  } catch (err) {
    if (err instanceof NetworkError) {
      Cola.agregar(params);
      return { status: "queued", message: "Sin señal: guardado en el dispositivo, se enviará al reconectar." };
    }
    throw err;
  }
}

window.addEventListener("online", () => Cola.procesar());
setInterval(() => Cola.procesar(), 30000);
