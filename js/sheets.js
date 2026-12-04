// URL desplegada de Google Apps Script
const SAVE_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbyzDtB6uJqGGj4zLaFPdiRQ3Qtu-epjRkBUYE5FDu0QTFRDaa1OLMWjO9S7v6D_LMTv_g/exec";

/**
 * Función helper para realizar peticiones mediante JSONP (evita bloqueos de CORS)
 */
function callAppsScriptJSONP(paramsObj) {
  return new Promise((resolve, reject) => {
    const callbackName = 'cb_' + Math.round(1000000 * Math.random());
    const script = document.createElement('script');

    window[callbackName] = function(data) {
      delete window[callbackName];
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
      
      if (data && data.status === "error") {
        reject(new Error(data.message || "Error devuelto por Google Apps Script"));
      } else {
        resolve(data);
      }
    };

    script.onerror = function() {
      delete window[callbackName];
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
      reject(new Error("No se pudo conectar con Google Apps Script. Revisa la URL y los permisos de despliegue."));
    };

    const urlParams = new URLSearchParams(paramsObj);
    urlParams.append("callback", callbackName);

    script.src = `${SAVE_WEB_APP_URL}?${urlParams.toString()}`;
    document.body.appendChild(script);
  });
}

/**
 * Selecciona y bloquea/desbloquea el diseño experimental en la interfaz
 */
function aplicarDisenoDetectado(diseno) {
  const disenoSelect = document.getElementById("diseno-select");
  if (!disenoSelect) return;

  if (diseno === "DCA" || diseno === "DBCA") {
    disenoSelect.value = diseno;
    disenoSelect.disabled = true; // Bloquea para evitar cambios accidentales en días posteriores
    disenoSelect.title = `Diseño fijado automáticamente en ${diseno} según los registros existentes de esta hoja.`;
  } else {
    disenoSelect.disabled = false; // Libre si la hoja aún no tiene registros
    disenoSelect.title = "";
  }

  // Actualiza visibilidad de campos DCA vs DBCA
  if (typeof cambiarDisenoExperimental === "function") {
    cambiarDisenoExperimental();
  } else {
    const esDbca = disenoSelect.value === "DBCA";
    const camposDca = document.getElementById("campos-dca");
    const camposDbca = document.getElementById("campos-dbca");
    if (camposDca) camposDca.style.display = esDbca ? "none" : "block";
    if (camposDbca) camposDbca.style.display = esDbca ? "block" : "none";
  }
}

/**
 * Solicita la creación de la copia de la plantilla y retorna la URL del nuevo libro
 */
async function createSheetCopy() {
  if (!SAVE_WEB_APP_URL) {
    throw new Error("Falta configurar la URL de Apps Script.");
  }

  const result = await callAppsScriptJSONP({ action: "crear_copia" });

  if (result && (result.sheetUrl || result.url)) {
    const urlFinal = result.sheetUrl || result.url;

    const sheetUrlInput = document.getElementById("sheet-url");
    if (sheetUrlInput) {
      sheetUrlInput.value = urlFinal;
    }

    // Hoja nueva: desbloquear selector para elegir DCA o DBCA en el primer registro
    aplicarDisenoDetectado("");

    return { status: "success", sheetUrl: urlFinal };
  } else {
    throw new Error("No se pudo obtener la URL de la hoja creada.");
  }
}

/**
 * Carga las variables de la pestaña 'descriptores' y detecta automáticamente el diseño de 'registro'
 */
async function fetchDescriptorsVariables(sheetUrl) {
  if (!SAVE_WEB_APP_URL) {
    throw new Error("Falta configurar la URL de Apps Script.");
  }

  const result = await callAppsScriptJSONP({ sheetUrl: sheetUrl ? sheetUrl.trim() : "" });

  // Si la hoja ya tiene registros en DCA o DBCA, lo selecciona y bloquea automáticamente
  aplicarDisenoDetectado(result.disenoDetectado || "");

  return result.variables || [];
}

/**
 * Envía una lista masiva de variables a la pestaña 'descriptores'
 */
async function addMultipleVariablesToSheet(sheetUrl, listaVariables) {
  if (!sheetUrl) {
    throw new Error("Primero debes crear o ingresar la URL de la hoja de cálculo.");
  }

  if (!listaVariables || listaVariables.length === 0) {
    throw new Error("Escribe al menos una variable en el cuadro.");
  }

  return await callAppsScriptJSONP({
    action: "agregar_variables_lista",
    sheetUrl: sheetUrl.trim(),
    variablesJSON: JSON.stringify(listaVariables)
  });
}

/**
 * Guarda el registro en formato base de datos (DCA o DBCA) en la pestaña 'registro'
 */
async function saveRecordToSheets(data) {
  if (!SAVE_WEB_APP_URL) {
    throw new Error("Falta configurar la URL de Apps Script.");
  }

  if (!data.sheetUrl) {
    const copiaResult = await createSheetCopy();
    data.sheetUrl = copiaResult.sheetUrl;
  }

  const disenoEl = document.getElementById("diseno-select");
  const diseno = String(data.diseno || (disenoEl ? disenoEl.value : "DCA")).trim().toUpperCase();
  const esDbca = diseno === "DBCA";

  const elTratDca = document.getElementById("tratamiento-dca-input") || document.getElementById("tratamiento-input");
  const elTratDbca = document.getElementById("tratamiento-dbca-input") || document.getElementById("tratamiento-input");
  const elRep = document.getElementById("repeticion-input");
  const elBloque = document.getElementById("bloque-input");

  const tratamiento = String(
    data.tratamiento ||
    (esDbca ? (elTratDbca ? elTratDbca.value : "") : (elTratDca ? elTratDca.value : ""))
  ).trim();

  const repeticion = esDbca
    ? ""
    : String(data.repeticion || (elRep ? elRep.value : "")).trim();

  const bloque = esDbca
    ? String(data.bloque || (elBloque ? elBloque.value : "")).trim()
    : "";

  const accesion = String(data.accesion || "").trim();
  const variable = String(data.variable || "").trim();
  const medicion = String(data.medicion || "").trim();

  if (!accesion || !variable || !tratamiento || !medicion || (!esDbca && !repeticion) || (esDbca && !bloque)) {
    throw new Error(
      esDbca
        ? "Completa todos los campos obligatorios: Accesión, Variable, Tratamiento, Bloque y Medición."
        : "Completa todos los campos obligatorios: Accesión, Variable, Repetición, Tratamiento y Medición."
    );
  }

  const res = await callAppsScriptJSONP({
    action: "guardar_registro",
    sheetUrl: data.sheetUrl.trim(),
    diseno: diseno,
    accesion: accesion,
    variable: variable,
    tratamiento: tratamiento,
    repeticion: repeticion,
    bloque: bloque,
    medicion: medicion
  });

  // Tras guardar el primer registro, fija automáticamente el diseño en la interfaz
  if (res && res.disenoBloqueado) {
    aplicarDisenoDetectado(res.disenoBloqueado);
  }

  return res;
}