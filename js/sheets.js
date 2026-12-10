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
