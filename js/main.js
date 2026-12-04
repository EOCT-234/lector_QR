document.addEventListener("DOMContentLoaded", () => {
  // Elementos de la pestaña Inicio
  const btnCrearHoja = document.getElementById("btn-crear-hoja");
  const btnCopiarEnlace = document.getElementById("btn-copiar-enlace");
  const btnSubirVariables = document.getElementById("btn-subir-variables");
  const inputNuevoEnlace = document.getElementById("nuevo-enlace");
  const textareaVariables = document.getElementById("variables-textarea");
  const inicioStatus = document.getElementById("inicio-status");

  // Elementos de la pestaña Google Sheets
  const sheetUrlInput = document.getElementById("sheet-url");
  const btnCargarVariables = document.getElementById("btn-cargar-variables");
  const variableSelect = document.getElementById("variable-select");
  const evaluationForm = document.getElementById("evaluation-form");
  const sheetsStatus = document.getElementById("sheets-status");

  // Navegación por pestañas
  const tabButtons = document.querySelectorAll(".tab-button");
  const tabContents = document.querySelectorAll(".tab-content");

  tabButtons.forEach((button) => {
    button.addEventListener("click", async () => {
      const targetTab = button.getAttribute("data-tab");

      tabButtons.forEach((btn) => btn.classList.remove("active"));
      tabContents.forEach((content) => content.classList.remove("active"));

      button.classList.add("active");
      const activeContent = document.getElementById(targetTab);
      if (activeContent) {
        activeContent.classList.add("active");
      }

      // Control de encendido/apagado automático de la cámara según la pestaña activa
      if (targetTab === "qr-tab") {
        if (typeof startQRScanner === "function") {
          startQRScanner();
        }
      } else {
        if (typeof stopQRScanner === "function") {
          await stopQRScanner();
        }
      }
    });
  });

  // Auto-ajuste de altura para el textarea de variables
  if (textareaVariables) {
    textareaVariables.addEventListener("input", function () {
      this.style.height = "auto";
      this.style.height = this.scrollHeight + "px";
    });
  }

  // EVENTO 1: Crear Hoja de Trabajo
  if (btnCrearHoja) {
    btnCrearHoja.addEventListener("click", async () => {
      inicioStatus.textContent = "Creando hoja de trabajo en Google Drive...";
      inicioStatus.className = "status-message info";

      try {
        const result = await createSheetCopy();

        if (result && result.sheetUrl) {
          inputNuevoEnlace.value = result.sheetUrl;

          // Autocompleta el campo en la pestaña Google Sheets
          if (sheetUrlInput) {
            sheetUrlInput.value = result.sheetUrl;
          }

          inicioStatus.textContent = "¡Hoja de trabajo creada exitosamente!";
          inicioStatus.className = "status-message success";
        }
      } catch (error) {
        inicioStatus.textContent = "Error: " + error.message;
        inicioStatus.className = "status-message error";
      }
    });
  }

  // EVENTO 2: Copiar Enlace
  if (btnCopiarEnlace) {
    btnCopiarEnlace.addEventListener("click", () => {
      const enlace = inputNuevoEnlace ? inputNuevoEnlace.value.trim() : "";

      if (!enlace) {
        inicioStatus.textContent = "No hay ningún enlace generado para copiar.";
        inicioStatus.className = "status-message error";
        return;
      }

      navigator.clipboard
        .writeText(enlace)
        .then(() => {
          inicioStatus.textContent = "¡Enlace copiado al portapapeles!";
          inicioStatus.className = "status-message success";
        })
        .catch(() => {
          // Respaldo para navegadores que restringen clipboard API
          inputNuevoEnlace.select();
          document.execCommand("copy");
          inicioStatus.textContent = "¡Enlace copiado al portapapeles!";
          inicioStatus.className = "status-message success";
        });
    });
  }

// EVENTO 3: Subir Variables (con código de 4 letras)
  if (btnSubirVariables) {
    btnSubirVariables.addEventListener("click", async () => {
      const sheetUrl = inputNuevoEnlace ? inputNuevoEnlace.value.trim() : "";
      const texto = textareaVariables ? textareaVariables.value.trim() : "";

      if (!sheetUrl) {
        inicioStatus.textContent = "Primero debes crear una hoja de trabajo.";
        inicioStatus.className = "status-message error";
        return;
      }

      if (!texto) {
        inicioStatus.textContent = "Escribe al menos una variable en el cuadro.";
        inicioStatus.className = "status-message error";
        return;
      }

      // Convertir cada línea en { variable, codigo }
      const listaVariables = texto
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean)
        .map((nombre) => {
          // Elimina espacios internos opcionalmente o toma directo los 4 primeros caracteres
          const limpio = nombre.replace(/\s+/g, ""); 
          const codigo = limpio.substring(0, 4).toUpperCase();
          return {
            variable: nombre,
            codigo: codigo
          };
        });

      inicioStatus.textContent = "Subiendo variables y códigos a Google Sheets...";
      inicioStatus.className = "status-message info";
      btnSubirVariables.disabled = true;

      try {
        await addMultipleVariablesToSheet(sheetUrl, listaVariables);
        inicioStatus.textContent = `¡Se subieron ${listaVariables.length} variables con sus códigos!`;
        inicioStatus.className = "status-message success";
        textareaVariables.value = "";
        textareaVariables.style.height = "auto";
      } catch (error) {
        inicioStatus.textContent = "Error: " + error.message;
        inicioStatus.className = "status-message error";
      } finally {
        btnSubirVariables.disabled = false;
      }
    });
  }
  // EVENTO 4: Cargar Variables en la pestaña Google Sheets
  if (btnCargarVariables) {
    btnCargarVariables.addEventListener("click", async () => {
      const url = sheetUrlInput ? sheetUrlInput.value.trim() : "";

      if (!url) {
        sheetsStatus.textContent = "Por favor ingresa la URL de Google Sheets.";
        sheetsStatus.className = "status-message error";
        return;
      }

      sheetsStatus.textContent = "Cargando variables...";
      sheetsStatus.className = "status-message info";

      try {
        const variables = await fetchDescriptorsVariables(url);
        variableSelect.innerHTML = '<option value="">-- Selecciona una Variable --</option>';

        if (variables.length === 0) {
          sheetsStatus.textContent = "No se encontraron variables en la hoja 'descriptores'.";
          sheetsStatus.className = "status-message error";
          return;
        }

variables.forEach((item) => {
          const option = document.createElement("option");
          if (typeof item === "object" && item !== null) {
            option.value = item.codigo;
            option.textContent = `${item.variable} (${item.codigo})`;
          } else {
            option.value = item;
            option.textContent = item;
          }
          variableSelect.appendChild(option);
        });

        sheetsStatus.textContent = `¡Se cargaron ${variables.length} variables correctamente!`;
        sheetsStatus.className = "status-message success";
      } catch (error) {
        sheetsStatus.textContent = "Error al cargar variables: " + error.message;
        sheetsStatus.className = "status-message error";
      }
    });
  }

  // EVENTO 5: Guardar Registro (Formulario de 4 Campos)
  if (evaluationForm) {
    evaluationForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const data = {
        sheetUrl: sheetUrlInput ? sheetUrlInput.value.trim() : "",
        accesion: document.getElementById("accesion-input").value.trim(),
        variable: variableSelect ? variableSelect.value : "",
        repeticion: document.getElementById("repeticion-input").value.trim(),
        medicion: document.getElementById("medicion-input").value.trim()
      };

      sheetsStatus.textContent = "Guardando registro...";
      sheetsStatus.className = "status-message info";

      try {
        await saveRecordToSheets(data);
        sheetsStatus.textContent = "¡Registro guardado exitosamente!";
        sheetsStatus.className = "status-message success";

        // Limpiar el campo de medición para agilizar la siguiente captura
        document.getElementById("medicion-input").value = "";
      } catch (error) {
        sheetsStatus.textContent = "Error al guardar el registro: " + error.message;
        sheetsStatus.className = "status-message error";
      }
    });
  }
});

document.addEventListener("DOMContentLoaded", () => {
  const disenoSelect = document.getElementById("diseno-select");
  const camposDca = document.getElementById("campos-dca");
  const camposDbca = document.getElementById("campos-dbca");

  const repeticionInput = document.getElementById("repeticion-input");
  const tratamientoDcaInput = document.getElementById("tratamiento-dca-input");
  const tratamientoDbcaInput = document.getElementById("tratamiento-dbca-input");
  const bloqueInput = document.getElementById("bloque-input");

  function actualizarCamposDiseno() {
    const esDbca = disenoSelect.value === "DBCA";

    camposDca.style.display = esDbca ? "none" : "block";
    camposDbca.style.display = esDbca ? "block" : "none";

    // Ajustar validación HTML (required) solo en los campos visibles
    repeticionInput.required = !esDbca;
    tratamientoDcaInput.required = !esDbca;

    tratamientoDbcaInput.required = esDbca;
    bloqueInput.required = esDbca;
  }

  if (disenoSelect) {
    disenoSelect.addEventListener("change", actualizarCamposDiseno);
    actualizarCamposDiseno(); // Inicializa estado por defecto (DCA)
  }

  // En el listener submit de #evaluation-form, arma el payload así:
  const evaluationForm = document.getElementById("evaluation-form");
  if (evaluationForm) {
    evaluationForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const diseno = disenoSelect.value;
      const esDbca = diseno === "DBCA";

      const payload = {
        action: "guardarRegistro",
        sheetUrl: document.getElementById("sheet-url").value.trim(),
        accesion: document.getElementById("accesion-input").value.trim(),
        diseno: diseno,
        variable: document.getElementById("variable-select").value,
        tratamiento: esDbca ? tratamientoDbcaInput.value.trim() : tratamientoDcaInput.value.trim(),
        repeticion: esDbca ? "" : repeticionInput.value.trim(),
        bloque: esDbca ? bloqueInput.value.trim() : "",
        medicion: document.getElementById("medicion-input").value.trim()
      };

      // Llama a tu función existente en sheets.js que envía payload a Google Apps Script
      await guardarRegistroEnSheet(payload);
    });
  }
});