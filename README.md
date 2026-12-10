# Escáner de Código QR a Google Sheets

Página web responsiva para escanear códigos QR utilizando la cámara del dispositivo, copiar el texto detectado al portapapeles y registrar automáticamente la información en una hoja de cálculo de Google Sheets.

## Demo
Puedes probar la aplicación en vivo desde el siguiente enlace:
> *https://eoct-234.github.io/lector_QR/*

## Tecnologías Utilizadas
* **HTML5**: Estructura semántica del sitio.
* **CSS3**: Diseño moderno, limpio y adaptable a celulares.
* **JavaScript (Vanilla)**: Lógica modular para manejo de eventos.
* **[html5-qrcode](https://github.com/mebjas/html5-qrcode)**: Librería para el escaneo de códigos QR mediante la cámara.
* **Google Apps Script**: Backend serverless (API / Webhook) para conectar la app con Google Sheets.

## Estructura del Proyecto

```text
lector_QR/
├── index.html        # Shell de la app (Inicio · Trabajo · Continuar · TARPUY)
├── manifest.webmanifest / sw.js / icons/   # App instalable (PWA) que abre sin internet
├── style.css         # Diseño responsivo: celular (barra inferior), tablet (riel), laptop (3 columnas)
├── Codigo.gs         # Backend Google Apps Script (copiar al proyecto de Apps Script y redesplegar)
├── logos/            # Logos institucionales
└── js/
    ├── i18n.js       # Español / English (diccionario + plantillas)
    ├── sheets.js     # API Apps Script (JSONP/POST) + cola offline
    ├── qrScanner.js  # Lector QR compartido (modal a pantalla completa)
    ├── main.js       # Navegación, Trabajo y Continuar
    └── tarpuy.js     # Colector para libros TARPUY (traits + fb)
```

## TARPUY
- Lee `traits` ({trait}, {when}, {samples}, {format}, categories) e ignora las filas de ejemplo "X".
- Cada muestra se escribe en su columna exacta de `fb` (`AP_45_1 … AP_45_5`).
- Navegación: Parcela (◀ ▶ o QR) → Evaluación (Día) → Variable → Muestra.
- Entrada según formato: teclado numérico, contador, categorías, sí/no, fecha, texto, foto (Drive) y GPS.
- Sin señal: los registros se guardan en el dispositivo y se envían al reconectar.
- Teclado (laptop): dígitos + Enter, ←/→ parcela, ↑/↓ variable.
- Botón de filtro (ej. "3/11"): elegir qué variables evaluar (por momento o una por una); las demás se ocultan sin tocar sus datos.
- En el mismo panel, los números debajo de cada variable eligen qué muestras evaluar (ej. solo 1 y 2 de 5).
- Orden al completar una variable: "siguiente parcela, misma variable" o "siguiente variable, misma parcela".
- Fotos y audio se guardan en el propio celular (sin Drive ni cuenta); en `fb` va el nombre del archivo.
  En ⚙ → "Descargar fotos (ZIP)" baja todo en una carpeta con el nombre del libro.
- Cada valor se guarda al instante (✓ guardado · ☁ en cola sin señal · ! error).
- Celular: parcela fija arriba, teclado fijo abajo; lista de parcelas y matriz en paneles deslizables.

## App instalable e idiomas
- Android (Chrome): menú ⋮ → Instalar app. iPhone (Safari): Compartir → Agregar a inicio.
- Abre sin internet y usa la última copia del libro TARPUY guardada en el teléfono.
- Botón **ES / EN** arriba a la derecha. Los datos de la hoja no se traducen.
- Al publicar cambios grandes, sube `VERSION` en `sw.js` para renovar la copia guardada.
