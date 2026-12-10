/* =========================================================
   PANPA · Fotos y audio guardados en el propio dispositivo
   ---------------------------------------------------------
   - Cada archivo se guarda dentro de la app (IndexedDB): funciona sin señal
     y no usa Google Drive ni ninguna cuenta.
   - En la celda de 'fb' se escribe solo el NOMBRE del archivo
     (ej. INKAVERSE_2026-09_1001_FT_45_2.jpg).
   - "Descargar ZIP" baja todo a Descargas: al abrirlo aparece una carpeta
     con el nombre del libro y los archivos dentro.
   Nota: una página web no puede crear carpetas sueltas en el celular;
   por eso la carpeta va dentro del ZIP.
   ========================================================= */
const Fotos = (() => {
  const EXT = { "image/jpeg": "jpg", "image/png": "png", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3" };
  const idLibro = (url) => (String(url).match(/\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || String(url);
  const seguro = (s) => String(s).replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim();

  /* ------------------------- IndexedDB ------------------------- */
  let dbPromesa = null;
  function db() {
    if (!dbPromesa) dbPromesa = new Promise((ok, mal) => {
      const r = indexedDB.open("panpa-archivos", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("archivos", { keyPath: "id" }).createIndex("libro", "libroId");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
    });
    return dbPromesa;
  }
  async function tx(modo, fn) {
    const d = await db();
    return new Promise((ok, mal) => {
      const t = d.transaction("archivos", modo);
      const req = fn(t.objectStore("archivos"));
      t.oncomplete = () => ok(req && "result" in req ? req.result : undefined);
      t.onerror = () => mal(t.error || new Error("No se pudo guardar en el teléfono (¿memoria llena?)."));
    });
  }
  const listar = (sheetUrl) => tx("readonly", (s) => s.index("libro").getAll(idLibro(sheetUrl)));

  // Pedir al navegador que no borre estos datos al liberar espacio
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /** Guarda foto/audio en el teléfono. Devuelve el nombre del archivo (va a la celda de fb). */
  async function guardar({ sheetUrl, qr, col, blob, mime, carpeta }) {
    const nombre = seguro(`${qr}_${col}.${EXT[mime] || "bin"}`);
    await tx("readwrite", (s) => s.put({
      id: `${idLibro(sheetUrl)}|${qr}|${col}`, libroId: idLibro(sheetUrl), carpeta: seguro(carpeta || "Panpa"),
      qr, col, nombre, mime, blob, t: Date.now()
    }));
    avisar(sheetUrl);
    return nombre;
  }

  async function obtener(sheetUrl, qr, col) {
    return tx("readonly", (s) => s.get(`${idLibro(sheetUrl)}|${qr}|${col}`));
  }

  async function resumen(sheetUrl) {
    const l = await listar(sheetUrl);
    return { n: l.length, bytes: l.reduce((a, r) => a + (r.blob ? r.blob.size : 0), 0) };
  }

  async function borrarLibro(sheetUrl) {
    const l = await listar(sheetUrl);
    await tx("readwrite", (s) => { l.forEach((r) => s.delete(r.id)); return null; });
    avisar(sheetUrl);
    return l.length;
  }

  function avisar(sheetUrl) {
    window.dispatchEvent(new CustomEvent("panpa:archivos", { detail: { libroId: idLibro(sheetUrl) } }));
  }

  /* ------------------------- ZIP (sin librerías) ------------------------- */
  const TABLA = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  /** ZIP sin compresión (las fotos JPG ya vienen comprimidas). */
  async function crearZip(entradas) {
    const enc = new TextEncoder();
    const partes = [], central = [];
    let offset = 0;
    const ahora = new Date();
    const hora = (ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1);
    const fecha = ((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate();
    for (const e of entradas) {
      const nombre = enc.encode(e.ruta);
      const datos = new Uint8Array(await e.blob.arrayBuffer());
      const crc = crc32(datos);
      const loc = new DataView(new ArrayBuffer(30));
      loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true); // UTF-8
      loc.setUint16(8, 0, true); loc.setUint16(10, hora, true); loc.setUint16(12, fecha, true);
      loc.setUint32(14, crc, true); loc.setUint32(18, datos.length, true); loc.setUint32(22, datos.length, true);
      loc.setUint16(26, nombre.length, true); loc.setUint16(28, 0, true);
      partes.push(loc.buffer, nombre, datos);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true); cen.setUint16(12, hora, true); cen.setUint16(14, fecha, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, datos.length, true); cen.setUint32(24, datos.length, true);
      cen.setUint16(28, nombre.length, true); cen.setUint32(42, offset, true);
      central.push(cen.buffer, nombre);
      offset += 30 + nombre.length + datos.length;
    }
    const tamCentral = central.reduce((a, p) => a + p.byteLength, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, entradas.length, true); fin.setUint16(10, entradas.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true);
    return new Blob([...partes, ...central, fin.buffer], { type: "application/zip" });
  }

  /** Descarga todas las fotos/audios del libro en un ZIP con una carpeta del nombre del libro. */
  async function descargarZip(sheetUrl, carpeta) {
    const l = await listar(sheetUrl);
    if (!l.length) throw new Error("No hay fotos ni audios guardados en este teléfono para este libro.");
    const nombreCarpeta = seguro(carpeta || l[0].carpeta || "Panpa");
    const zip = await crearZip(l.map((r) => ({ ruta: `${nombreCarpeta}/${r.nombre}`, blob: r.blob })));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(zip);
    a.download = `${nombreCarpeta}.zip`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    return { n: l.length, archivo: a.download };
  }

  return { guardar, obtener, listar, resumen, borrarLibro, descargarZip, crearZip, crc32 };
})();
