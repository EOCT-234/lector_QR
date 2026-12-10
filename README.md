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
├── style.css         # Diseño responsivo: celular (barra inferior), tablet (riel), laptop (3 columnas)
├── Codigo.gs         # Backend Google Apps Script (copiar al proyecto de Apps Script y redesplegar)
├── logos/            # Logos institucionales
└── js/
    ├── sheets.js     # API Apps Script (JSONP/POST) + cola offline
    ├── qrScanner.js  # Lector QR compartido (modal a pantalla completa)
    ├── main.js       # Navegación, Trabajo y Continuar
    └── tarpuy.js     # Colector estilo Field Book para libros TARPUY (traits + fb)
```

## TARPUY (Field Book)
- Lee `traits` ({trait}, {when}, {samples}, {format}, categories) e ignora las filas de ejemplo "X".
- Cada muestra se escribe en su columna exacta de `fb` (`AP_45_1 … AP_45_5`).
- Navegación: Parcela (◀ ▶ o QR) → Evaluación (Día) → Variable → Muestra.
- Entrada según formato: teclado numérico, contador, categorías, sí/no, fecha, texto, foto (Drive) y GPS.
- Sin señal: los registros se guardan en el dispositivo y se envían al reconectar.
- Teclado (laptop): dígitos + Enter, ←/→ parcela, ↑/↓ variable.
