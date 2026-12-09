/* =========================================
   1. CONFIGURACIÓN DE ENDPOINT
   ========================================= */
const SAVE_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbw_aKO8q4UpbXJHsgX9C45G8um2jrBb-lrbHU0i2xCyd_OqRSnA0x5LhkLQz2gxGE53/exec";

/* =========================================
   2. CLIENTE JSONP (EVITA BLOQUEOS CORS)
   ========================================= */
function callAppsScriptJSONP(paramsObj) {
  return new Promise((resolve, reject) => {
    const callbackName = "cb_" + Math.round(1000000 * Math.random());
    const script = document.createElement("script");

    // Callback global de respuesta
    window[callbackName] = function (data) {
      delete window[callbackName];
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }

      if (data && data.status === "error") {
        reject(new Error(data.message || "Error devuelto por Google Apps Script."));
      } else {
        resolve(data);
      }
    };

    // Manejo de errores de red o fallo de conexión
    script.onerror = function () {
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

/* =========================================
   3. CREAR LIBRO DE TRABAJO EN DRIVE
   ========================================= */
async function createSheetCopy() {
  if (!SAVE_WEB_APP_URL) {
    throw new Error("Falta configurar la URL de Apps Script.");
  }

  const result = await callAppsScriptJSONP({ action: "crear_copia" });

  if (result && (result.sheetUrl || result.url)) {
    const urlFinal = result.sheetUrl || result.url;

    // Autocompleta la URL de la hoja en el bloque 3 (Google Sheets)
    const sheetUrlInput = document.getElementById("sheet-url");
    if (sheetUrlInput) {
      sheetUrlInput.value = urlFinal;
    }

    return { status: "success", sheetUrl: urlFinal };
  } else {
    throw new Error("No se pudo obtener la URL del libro creado.");
  }
}

/* =========================================
   4. SINCRONIZAR VARIABLES ('descriptores')
   ========================================= */
async function fetchDescriptorsVariables(sheetUrl) {
  if (!SAVE_WEB_APP_URL) {
    throw new Error("Falta configurar la URL de Apps Script.");
  }

  const result = await callAppsScriptJSONP({
    action: "cargarVariables",
    sheetUrl: sheetUrl ? sheetUrl.trim() : ""
  });

  return result.variables || [];
}

/* =========================================
   5. SUBIR VARIABLES MASIVAS ('descriptores')
   ========================================= */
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

/* =========================================
   6. GUARDAR REGISTRO EN 'registro' (DCA / DBCA)
   ========================================= */
async function saveRecordToSheets(data) {
  if (!SAVE_WEB_APP_URL) {
    throw new Error("Falta configurar la URL de Apps Script.");
  }

  if (!data.sheetUrl) {
    const copiaResult = await createSheetCopy();
    data.sheetUrl = copiaResult.sheetUrl;
  }

  return await callAppsScriptJSONP({
    action: "guardar_registro",
    sheetUrl: data.sheetUrl.trim(),
    accesion: data.accesion || "",
    diseno: data.diseno || "DCA",
    variable: data.variable || "",
    repeticion: data.repeticion || "",
    tratamiento: data.tratamiento || "",
    bloque: data.bloque || "",
    medicion: data.medicion || ""
  });
}