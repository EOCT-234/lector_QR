document.addEventListener("DOMContentLoaded", () => {
  /* =========================================
     1. REFERENCIAS DEL DOM (BLOQUES 1 Y 3)
     ========================================= */
  const btnCrearHoja = document.getElementById("btn-crear-hoja");
  const btnCopiarEnlace = document.getElementById("btn-copiar-enlace");
  const btnSubirVariables = document.getElementById("btn-subir-variables");
  const inputNuevoEnlace = document.getElementById("nuevo-enlace");
  const textareaVariables = document.getElementById("variables-textarea");
  const inicioStatus = document.getElementById("inicio-status");

  const sheetUrlInput = document.getElementById("sheet-url");
  const btnCargarVariables = document.getElementById("btn-cargar-variables");
  const variableSelect = document.getElementById("variable-select");
  const evaluationForm = document.getElementById("evaluation-form");
  const sheetsStatus = document.getElementById("sheets-status");

  const disenoSelect = document.getElementById("diseno-select");
  const camposDca = document.getElementById("campos-dca");
  const camposDbca = document.getElementById("campos-dbca");
  const repeticionInput = document.getElementById("repeticion-input");
  const tratamientoDcaInput = document.getElementById("tratamiento-dca-input");
  const tratamientoDbcaInput = document.getElementById("tratamiento-dbca-input");
  const bloqueInput = document.getElementById("bloque-input");

  /* =========================================
     2. COMPORTAMIENTO DE INTERFAZ (DCA/DBCA Y TEXTAREA)
     ========================================= */
  if (disenoSelect) {
    disenoSelect.addEventListener("change", () => {
      const esDbca = disenoSelect.value === "DBCA";

      if (camposDca) camposDca.style.display = esDbca ? "none" : "block";
      if (camposDbca) camposDbca.style.display = esDbca ? "block" : "none";

      if (repeticionInput) repeticionInput.required = !esDbca;
      if (tratamientoDcaInput) tratamientoDcaInput.required = !esDbca;
      if (tratamientoDbcaInput) tratamientoDbcaInput.required = esDbca;
      if (bloqueInput) bloqueInput.required = esDbca;
    });
  }

  if (textareaVariables) {
    textareaVariables.addEventListener("input", function () {
      this.style.height = "auto";
      this.style.height = this.scrollHeight + "px";
    });
  }

  /* =========================================
     3. CREAR LIBRO DE TRABAJO EN BLANCO
     ========================================= */
  if (btnCrearHoja) {
    btnCrearHoja.addEventListener("click", async () => {
      inicioStatus.textContent = "Creando hoja de trabajo en Google Drive...";
      inicioStatus.className = "status-message info";

      try {
        const result = await createSheetCopy();

        if (result && result.sheetUrl) {
          inputNuevoEnlace.value = result.sheetUrl;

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

  /* =========================================
     4. COPIAR ENLACE AL PORTAPAPELES
     ========================================= */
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
          inputNuevoEnlace.select();
          document.execCommand("copy");
          inicioStatus.textContent = "¡Enlace copiado al portapapeles!";
          inicioStatus.className = "status-message success";
        });
    });
  }

  /* =========================================
     5. SUBIR VARIABLES MASIVAS ('descriptores')
     ========================================= */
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

      const listaVariables = texto
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean);

      inicioStatus.textContent = "Subiendo variables y abreviaturas a Google Sheets...";
      inicioStatus.className = "status-message info";
      btnSubirVariables.disabled = true;

      try {
        await addMultipleVariablesToSheet(sheetUrl, listaVariables);
        inicioStatus.textContent = `¡Se subieron ${listaVariables.length} variables correctamente!`;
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

  /* =========================================
     6. SINCRONIZAR VARIABLES AL SELECTOR
     ========================================= */
  if (btnCargarVariables) {
    btnCargarVariables.addEventListener("click", async () => {
      const url = sheetUrlInput ? sheetUrlInput.value.trim() : "";

      if (!url) {
        sheetsStatus.textContent = "Por favor ingresa la URL de Google Sheets.";
        sheetsStatus.className = "status-message error";
        return;
      }

      sheetsStatus.textContent = "Sincronizando variables...";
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
            const cod = item.codigo || item.abreviatura || item.abrev || "";
            const nom = item.variable || item.descriptor || item.nombre || "";
            option.value = cod || nom;
            option.textContent = cod ? `${nom} (${cod})` : nom;
          } else {
            option.value = item;
            option.textContent = item;
          }
          variableSelect.appendChild(option);
        });

        sheetsStatus.textContent = `¡Se sincronizaron ${variables.length} variables correctamente!`;
        sheetsStatus.className = "status-message success";
      } catch (error) {
        sheetsStatus.textContent = "Error al sincronizar variables: " + error.message;
        sheetsStatus.className = "status-message error";
      }
    });
  }

  /* =========================================
     7. GUARDAR REGISTRO EN GOOGLE SHEETS (DCA / DBCA)
     ========================================= */
  if (evaluationForm) {
    evaluationForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const diseno = disenoSelect ? disenoSelect.value : "DCA";
      const esDbca = diseno === "DBCA";

      const data = {
        sheetUrl: sheetUrlInput ? sheetUrlInput.value.trim() : "",
        accesion: document.getElementById("accesion-input").value.trim(),
        diseno: diseno,
        variable: variableSelect ? variableSelect.value : "",
        repeticion: !esDbca && repeticionInput ? repeticionInput.value.trim() : "",
        tratamiento: esDbca
          ? (tratamientoDbcaInput ? tratamientoDbcaInput.value.trim() : "")
          : (tratamientoDcaInput ? tratamientoDcaInput.value.trim() : ""),
        bloque: esDbca && bloqueInput ? bloqueInput.value.trim() : "",
        medicion: document.getElementById("medicion-input").value.trim()
      };

      sheetsStatus.textContent = "Guardando registro...";
      sheetsStatus.className = "status-message info";

      try {
        await saveRecordToSheets(data);
        sheetsStatus.textContent = "¡Registro guardado exitosamente!";
        sheetsStatus.className = "status-message success";

        document.getElementById("medicion-input").value = "";
      } catch (error) {
        sheetsStatus.textContent = "Error al guardar el registro: " + error.message;
        sheetsStatus.className = "status-message error";
      }
    });
  }
});