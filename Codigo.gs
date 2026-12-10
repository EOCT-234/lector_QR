/* =====================================================================
   PANPA · Backend Google Apps Script
   ---------------------------------------------------------------------
   Despliegue: Implementar > Nueva implementación > Aplicación web
     - Ejecutar como: Yo
     - Quién tiene acceso: Cualquier usuario
   Después de pegar este archivo, crea una NUEVA versión del despliegue
   (o "Gestionar implementaciones > Editar > Nueva versión") para que la
   URL /exec existente sirva este código.

   Acciones GET (JSONP, parámetro ?action=...):
     crear_copia               -> crea libro de trabajo nuevo
     agregar_variables_lista   -> agrega variables a 'descriptores'
     cargarVariables           -> lista variables de 'descriptores'
     obtenerEstadoLibro        -> variables + diseño + matriz 'registro'
     guardar_registro          -> guarda una medición en 'registro'
     obtenerEstadoTarpuy       -> traits + matriz 'fb' (libro TARPUY)
     guardarRegistroTarpuy     -> escribe UNA celda en 'fb'
     guardarLoteTarpuy         -> escribe VARIAS celdas de una parcela en 'fb'
   Acciones POST (fetch, body JSON en text/plain):
     guardarFotoTarpuy         -> sube foto/audio a Drive y escribe el enlace en 'fb'
                                  (carpeta con el MISMO NOMBRE del Sheet, junto al Sheet)
     guardarLoteTarpuy         -> igual que GET, para lotes grandes
   ===================================================================== */

// Plantilla opcional para "crear_copia". Si no es accesible se crea un libro en blanco.
const ID_PLANTILLA_ORIGINAL = "1Jufv2cunUgPpIKFADwijAQZ4XEN7e_XWztXH5hYypoY";
const HEADERS_REGISTRO_BASE = ["Accesión", "Diseño", "Tratamiento", "Repetición", "Bloque"];

/* ---------------------------------------------------------------------
   ENRUTADORES
   --------------------------------------------------------------------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    const accion = p.action || "cargarVariables";
    const handler = ACCIONES[accion];
    if (!handler) throw new Error("Acción no reconocida: " + accion);
    return responderJSON(handler(p), e);
  } catch (err) {
    return responderJSON({ status: "error", message: String(err.message || err) }, e);
  }
}

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    // Compatibilidad con el formato antiguo (sin 'action')
    const accion = data.action || "guardar_registro";
    const handler = ACCIONES[accion];
    if (!handler) throw new Error("Acción no reconocida: " + accion);
    return responderJSON(handler(data), null);
  } catch (err) {
    return responderJSON({ status: "error", message: String(err.message || err) }, null);
  }
}

const ACCIONES = {
  crear_copia: crearCopia,
  agregar_variables_lista: agregarVariablesLista,
  cargarVariables: cargarVariables,
  obtenerEstadoLibro: obtenerEstadoLibro,
  guardar_registro: guardarRegistro,
  obtenerEstadoTarpuy: obtenerEstadoTarpuy,
  guardarRegistroTarpuy: guardarRegistroTarpuy,
  guardarLoteTarpuy: guardarLoteTarpuy,
  guardarFotoTarpuy: guardarFotoTarpuy
};

/* ---------------------------------------------------------------------
   UTILIDADES
   --------------------------------------------------------------------- */
function abrirLibro(url) {
  if (!url) throw new Error("Falta la URL del libro de Google Sheets.");
  return SpreadsheetApp.openByUrl(String(url).trim());
}

function limpiar(v) {
  return String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim();
}

function abreviar(nombre) {
  return limpiar(nombre)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .substring(0, 4)
    .toUpperCase();
}

function conBloqueo(fn) {
  const lock = LockService.getDocumentLock() || LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function asegurarDescriptores(ss) {
  let h = ss.getSheetByName("descriptores");
  if (!h) {
    h = ss.insertSheet("descriptores");
    h.getRange("A1:B1").setValues([["Variables", "Código"]]);
  } else {
    if (!h.getRange("A1").getValue()) h.getRange("A1").setValue("Variables");
    if (!h.getRange("B1").getValue()) h.getRange("B1").setValue("Código");
  }
  return h;
}

function leerDescriptores(ss) {
  const h = ss.getSheetByName("descriptores");
  if (!h || h.getLastRow() < 2) return [];
  return h.getRange(2, 1, h.getLastRow() - 1, 2).getValues()
    .map(f => ({ nombre: limpiar(f[0]), abreviatura: limpiar(f[1]) || abreviar(f[0]) }))
    .filter(v => v.nombre);
}

function asegurarRegistro(ss) {
  let h = ss.getSheetByName("registro");
  if (!h) {
    h = ss.insertSheet("registro");
    h.getRange(1, 1, 1, HEADERS_REGISTRO_BASE.length).setValues([HEADERS_REGISTRO_BASE]);
    h.setFrozenRows(1);
  }
  return h;
}

/** Devuelve el índice (0-based) de la columna; la crea al final si no existe. */
function columnaPorNombre(hoja, nombre, crear) {
  const ultimaCol = Math.max(hoja.getLastColumn(), 1);
  const headers = hoja.getRange(1, 1, 1, ultimaCol).getValues()[0].map(limpiar);
  let idx = headers.findIndex(x => x.toLowerCase() === limpiar(nombre).toLowerCase());
  if (idx === -1 && crear) {
    idx = headers.filter(Boolean).length === 0 ? 0 : ultimaCol;
    hoja.getRange(1, idx + 1).setValue(nombre);
  }
  return idx;
}

/* ---------------------------------------------------------------------
   TRABAJO / CONTINUAR
   --------------------------------------------------------------------- */
function crearCopia() {
  const nombre = "Panpa - Registro " + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
  let ss;
  try {
    const copia = DriveApp.getFileById(ID_PLANTILLA_ORIGINAL).makeCopy(nombre);
    ss = SpreadsheetApp.openById(copia.getId());
  } catch (err) {
    ss = SpreadsheetApp.create(nombre); // plantilla no accesible: libro en blanco
    const primera = ss.getSheets()[0];
    primera.setName("descriptores");
  }
  asegurarDescriptores(ss);
  asegurarRegistro(ss);
  try {
    DriveApp.getFileById(ss.getId()).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.EDIT);
  } catch (err) { /* dominios que no permiten compartir públicamente */ }
  return { status: "success", sheetUrl: ss.getUrl() };
}

function agregarVariablesLista(p) {
  if (!p.sheetUrl || !p.variablesJSON) throw new Error("Falta la URL de la hoja o la lista de variables.");
  const lista = JSON.parse(p.variablesJSON);
  const ss = abrirLibro(p.sheetUrl);
  const h = asegurarDescriptores(ss);
  const existentes = new Set(leerDescriptores(ss).map(v => v.abreviatura));

  const filas = [];
  lista.forEach(item => {
    const nombre = limpiar(typeof item === "object" && item ? item.variable : item);
    if (!nombre) return;
    let cod = limpiar(typeof item === "object" && item ? item.codigo : "") || abreviar(nombre);
    // Evita códigos duplicados (ALTU, ALTU2, ...)
    let base = cod, n = 2;
    while (existentes.has(cod)) cod = base + (n++);
    existentes.add(cod);
    filas.push([nombre, cod]);
  });

  if (filas.length) h.getRange(h.getLastRow() + 1, 1, filas.length, 2).setValues(filas);
  return { status: "success", agregadas: filas.length, variables: filas.map(f => ({ nombre: f[0], abreviatura: f[1] })) };
}

function cargarVariables(p) {
  const ss = abrirLibro(p.sheetUrl);
  return { status: "success", variables: leerDescriptores(ss).map(v => ({ nombre: v.nombre, codigo: v.abreviatura })) };
}

function obtenerEstadoLibro(p) {
  const ss = abrirLibro(p.sheetUrl);
  const variables = leerDescriptores(ss);
  const h = ss.getSheetByName("registro");
  let matriz = [], diseno = "DCA", tieneMediciones = false;
  if (h && h.getLastRow() >= 1) {
    matriz = h.getDataRange().getDisplayValues();
    const iDis = matriz[0].map(limpiar).indexOf("Diseño");
    if (matriz.length > 1) {
      tieneMediciones = true;
      if (iDis >= 0 && limpiar(matriz[1][iDis])) diseno = limpiar(matriz[1][iDis]).toUpperCase();
    }
  }
  return { status: "success", variables: variables, diseno: diseno, tieneMediciones: tieneMediciones, matriz: matriz };
}

/** Matriz ancha: una fila por unidad experimental, una columna por variable. */
function guardarRegistro(p) {
  const accesion = limpiar(p.accesion);
  const variable = limpiar(p.variable);
  if (!accesion) throw new Error("Falta la accesión.");
  if (!variable) throw new Error("Falta la variable.");

  return conBloqueo(() => {
    const ss = abrirLibro(p.sheetUrl);
    const h = asegurarRegistro(ss);
    HEADERS_REGISTRO_BASE.forEach(n => columnaPorNombre(h, n, true));
    const cVar = columnaPorNombre(h, variable, true);

    const datos = h.getDataRange().getValues();
    const head = datos[0].map(limpiar);
    const col = n => head.indexOf(n);
    const diseno = limpiar(p.diseno || "DCA").toUpperCase();
    const trat = limpiar(p.tratamiento);
    const rep = limpiar(p.repeticion);
    const bloq = limpiar(p.bloque);

    // Busca la fila de la misma unidad (accesión + tratamiento + rep/bloque)
    let fila = -1;
    for (let i = 1; i < datos.length; i++) {
      const r = datos[i];
      if (limpiar(r[col("Accesión")]) === accesion &&
          limpiar(r[col("Tratamiento")]) === trat &&
          limpiar(r[col("Repetición")]) === rep &&
          limpiar(r[col("Bloque")]) === bloq) { fila = i + 1; break; }
    }
    let previo = "";
    if (fila === -1) {
      fila = h.getLastRow() + 1;
      const nueva = new Array(h.getLastColumn()).fill("");
      nueva[col("Accesión")] = accesion;
      nueva[col("Diseño")] = diseno;
      nueva[col("Tratamiento")] = trat;
      nueva[col("Repetición")] = rep;
      nueva[col("Bloque")] = bloq;
      h.getRange(fila, 1, 1, nueva.length).setValues([nueva]);
    } else {
      previo = limpiar(h.getRange(fila, cVar + 1).getDisplayValue());
    }
    h.getRange(fila, cVar + 1).setValue(p.medicion);
    return { status: "success", fila: fila, previo: previo,
      message: previo ? `Actualizado (antes: ${previo})` : "Medición guardada" };
  });
}

/* ---------------------------------------------------------------------
   TARPUY  (hojas 'traits' y 'fb')
   traits: variable | {trait} | {when} | {samples} | {format} | units | details | categories
   fb:     qrcode | plots | ... | {trait}_{when}_{sample} ...
   --------------------------------------------------------------------- */
function leerTraits(ss) {
  const h = ss.getSheetByName("traits");
  if (!h) throw new Error("No se encontró la hoja 'traits'.");
  const v = h.getDataRange().getValues();
  const head = v[0].map(x => limpiar(x).toLowerCase().replace(/[{}]/g, ""));
  const c = n => head.indexOf(n);
  const traits = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const abrev = limpiar(r[c("trait")]);
    const nombre = limpiar(r[c("variable")]);
    // Filas de ejemplo de la plantilla TARPUY ("X") o vacías se ignoran
    if (!abrev || abrev.toUpperCase() === "X" || !nombre || nombre.toUpperCase() === "X") continue;
    const cats = c("categories") >= 0 ? limpiar(r[c("categories")]) : "";
    traits.push({
      nombre: nombre,
      trait: abrev,
      when: limpiar(r[c("when")]),
      samples: parseInt(r[c("samples")], 10) || 1,
      format: limpiar(r[c("format")]).toLowerCase() || "numeric",
      units: c("units") >= 0 ? limpiar(r[c("units")]) : "",
      details: c("details") >= 0 ? limpiar(r[c("details")]) : "",
      categories: cats ? cats.split(/[,;]/).map(limpiar).filter(Boolean) : []
    });
  }
  return traits;
}

function obtenerEstadoTarpuy(p) {
  const ss = abrirLibro(p.sheetUrl);
  const traits = leerTraits(ss);
  const fb = ss.getSheetByName("fb");
  if (!fb) throw new Error("No se encontró la hoja 'fb'.");
  const matriz = fb.getDataRange().getDisplayValues();
  const headers = (matriz[0] || []).map(limpiar);
  const colQrcodeIndex = Math.max(0, headers.findIndex(h => h.toLowerCase() === "qrcode"));

  return {
    status: "success",
    version: 2,
    nombre: ss.getName(),
    traits: traits,
    encabezados: headers.map((n, i) => ({ index: i, nombre: n })),
    colQrcodeIndex: colQrcodeIndex,
    matriz: matriz,
    // compatibilidad con el frontend antiguo
    variables: traits.map(t => ({ codigo: t.trait + "_" + t.when, nombre: t.nombre }))
  };
}

function escribirCeldasFb(sheetUrl, colClaveIndex, valorClave, valores) {
  return conBloqueo(() => {
    const ss = abrirLibro(sheetUrl);
    const fb = ss.getSheetByName("fb");
    if (!fb) throw new Error("No se encontró la hoja 'fb'.");
    const datos = fb.getDataRange().getDisplayValues();
    const head = datos[0].map(limpiar);
    const ci = parseInt(colClaveIndex, 10) || 0;
    const clave = limpiar(valorClave);

    let fila = -1;
    for (let i = 1; i < datos.length; i++) {
      if (limpiar(datos[i][ci]) === clave) { fila = i + 1; break; }
    }
    if (fila === -1) throw new Error(`No existe la parcela "${clave}" en la columna '${head[ci]}' de fb.`);

    const resultado = [];
    Object.keys(valores).forEach(colNombre => {
      const c = head.indexOf(limpiar(colNombre));
      if (c === -1) throw new Error(`La columna '${colNombre}' no existe en fb.`);
      const previo = limpiar(datos[fila - 1][c]);
      fb.getRange(fila, c + 1).setValue(valores[colNombre]);
      resultado.push({ columna: colNombre, previo: previo });
    });
    return { fila: fila, celdas: resultado };
  });
}

function guardarRegistroTarpuy(p) {
  if (!p.variable) throw new Error("Selecciona la variable/columna.");
  const v = {}; v[p.variable] = p.medicion;
  const r = escribirCeldasFb(p.sheetUrl, p.colClaveIndex, p.valorQr, v);
  const previo = r.celdas[0].previo;
  return { status: "success", fila: r.fila, message: previo ? `Actualizado (antes: ${previo})` : "Guardado en fb" };
}

function guardarLoteTarpuy(p) {
  const valores = typeof p.valoresJSON === "string" ? JSON.parse(p.valoresJSON) : (p.valores || {});
  if (!Object.keys(valores).length) throw new Error("No hay valores para guardar.");
  const r = escribirCeldasFb(p.sheetUrl, p.colClaveIndex, p.valorQr, valores);
  return { status: "success", fila: r.fila, celdas: r.celdas, message: `${r.celdas.length} valor(es) guardado(s)` };
}

/**
 * Carpeta de fotos/audio del libro: se llama igual que el Sheet y se crea en la
 * misma carpeta de Drive donde está el Sheet (si no hay permiso ahí, en "Mi unidad").
 * Se recuerda por ID del libro, así que sigue usándose aunque renombres el Sheet.
 */
function carpetaDelLibro(ss) {
  const props = PropertiesService.getScriptProperties();
  const clave = "carpeta_" + ss.getId();
  const guardada = props.getProperty(clave);
  if (guardada) {
    try {
      const c = DriveApp.getFolderById(guardada);
      if (!c.isTrashed()) return c;
    } catch (e) { /* borrada o sin acceso: se crea otra */ }
  }

  const nombre = limpiar(ss.getName()) || "Panpa - Fotos";
  let padre = null;
  try {
    const padres = DriveApp.getFileById(ss.getId()).getParents();
    if (padres.hasNext()) padre = padres.next();
  } catch (e) { /* sin acceso al archivo en Drive */ }

  let carpeta = null;
  for (const base of [padre, DriveApp.getRootFolder()]) {
    if (!base) continue;
    try {
      const existentes = base.getFoldersByName(nombre);
      carpeta = existentes.hasNext() ? existentes.next() : base.createFolder(nombre);
      break;
    } catch (e) { /* sin permiso para crear aquí: probar en Mi unidad */ }
  }
  if (!carpeta) throw new Error("No se pudo crear la carpeta de fotos en Drive.");
  props.setProperty(clave, carpeta.getId());
  return carpeta;
}

function guardarFotoTarpuy(p) {
  if (!p.base64) throw new Error("No se recibió la imagen.");
  const carpeta = carpetaDelLibro(abrirLibro(p.sheetUrl));
  const mime = p.mimeType || "image/jpeg";
  const ext = { "image/jpeg": "jpg", "image/png": "png", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3" }[mime] || "bin";
  const nombre = `${limpiar(p.valorQr)}_${limpiar(p.variable)}.${ext}`;
  const blob = Utilities.newBlob(Utilities.base64Decode(p.base64), mime, nombre);
  const archivo = carpeta.createFile(blob);
  try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  const v = {}; v[p.variable] = archivo.getUrl();
  escribirCeldasFb(p.sheetUrl, p.colClaveIndex, p.valorQr, v);
  return { status: "success", url: archivo.getUrl(), carpeta: carpeta.getName(), carpetaUrl: carpeta.getUrl(), message: "Foto guardada" };
}

/* ---------------------------------------------------------------------
   RESPUESTA JSON / JSONP
   --------------------------------------------------------------------- */
function responderJSON(objeto, e) {
  const output = JSON.stringify(objeto);
  const callback = e && e.parameter && e.parameter.callback;
  if (callback && /^[A-Za-z0-9_]+$/.test(callback)) {
    return ContentService.createTextOutput(callback + "(" + output + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(output).setMimeType(ContentService.MimeType.JSON);
}
