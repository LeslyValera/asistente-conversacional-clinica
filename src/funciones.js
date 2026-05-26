"use strict";

const CONFIG = {
  BASE_URL: "https://backend-clinica-santa-ana.onrender.com",
  ENDPOINTS: {
    CITAS: "/api/citas",
    MEDICOS: "/api/medicos",
    LOGS: "/api/logs-auditoria",
  },
  ESTADOS: {
    PENDIENTE_COORDINACION: "PENDIENTE_COORDINACION",
    PENDIENTE_CARTA: "PENDIENTE_CARTA",
    CITA_COORDINADA: "CITA_COORDINADA",
    CONFIRMADA: "CONFIRMADA",
  },
  TOAST_DURATION: 4500,
  MEDICO_PLACEHOLDER: "— Seleccione un médico —",
};

const Estado = {
  citaActivaId: null,

  soatActivaId: null,
};

const API = {
  /**
   * @param {string} path
   * @param {object} opts
   * @returns {Promise<any>}
   */
  async fetchBase(path, opts = {}) {
    const url = `${CONFIG.BASE_URL}${path}`;
    console.log(`[API] ${opts.method || "GET"} ${url}`, opts.body || "");

    const response = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(opts.headers || {}),
      },
      ...opts,
    });

    console.log(`[API] Respuesta HTTP ${response.status} de ${url}`);

    if (!response.ok) {
      let errorMsg = `Error ${response.status}: ${response.statusText}`;
      try {
        const errBody = await response.json();
        errorMsg = errBody.message || errBody.error || errorMsg;
        console.error("[API] Cuerpo del error:", errBody);
      } catch (_) {
      }
      throw new Error(errorMsg);
    }

    if (response.status === 204) return null;

    return response.json();
  },

  /**
   * @param {string} estado - Valor de ESTADOS
   * @returns {Promise<Array>}
   */
  async getCitas(estado) {
    try {
      const data = await this.fetchBase(
        `${CONFIG.ENDPOINTS.CITAS}?estado=${estado}`,
      );
      console.log(`[API] Citas recibidas (estado=${estado}):`, data);
      return Array.isArray(data) ? data : (data?.data ?? data?.citas ?? []);
    } catch (err) {
      console.error(`[API] Error al obtener citas (estado=${estado}):`, err);
      throw err;
    }
  },

  /**
   * @param {string|number} id    - ID de la cita
   * @param {object}        body  - Campos a actualizar (ej: { estado, medico_id })
   * @returns {Promise<any>}
   */
  async patchCita(id, body) {
    try {
      const data = await this.fetchBase(`${CONFIG.ENDPOINTS.CITAS}/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      console.log(`[API] PATCH cita #${id} exitoso:`, data);
      return data;
    } catch (err) {
      console.error(`[API] Error al actualizar cita #${id}:`, err);
      throw err;
    }
  },

  /**
   * @returns {Promise<Array>}
   */
  async getMedicos() {
    try {
      const data = await this.fetchBase(CONFIG.ENDPOINTS.MEDICOS);
      console.log("[API] Médicos recibidos:", data);
      return Array.isArray(data) ? data : (data?.data ?? data?.medicos ?? []);
    } catch (err) {
      console.error("[API] Error al obtener médicos:", err);
      throw err;
    }
  },

  /**
   * @returns {Promise<Array>}
   */
  async getLogs() {
    try {
      const data = await this.fetchBase(CONFIG.ENDPOINTS.LOGS);
      console.log("[API] Logs recibidos:", data);
      return Array.isArray(data) ? data : (data?.data ?? data?.logs ?? []);
    } catch (err) {
      console.error("[API] Error al obtener logs:", err);
      throw err;
    }
  },

  async verificarConexion() {
    const dot = document.querySelector(".status-dot");
    const text = document.querySelector(".status-text");
    try {
      await fetch(`${CONFIG.BASE_URL}/health`, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      });
      dot.classList.add("online");
      dot.classList.remove("offline");
      text.textContent = "En línea";
      console.log("[API] Backend accesible ✓");
    } catch (_) {
      dot.classList.add("offline");
      dot.classList.remove("online");
      text.textContent = "Sin conexión";
      console.warn("[API] Backend no responde en /health");
    }
  },
};

const UI = {
  /**
   * @param {object} cita - Objeto cita del backend
   * @returns {string}    - HTML de la tarjeta
   */
  plantillaTarjetaCita(cita) {
    const prefClass =
      (cita.preferencia_horaria || "").toLowerCase() === "mañana"
        ? "pref-chip--manana"
        : "pref-chip--tarde";
    const prefIcon =
      (cita.preferencia_horaria || "").toLowerCase() === "mañana"
        ? "sun"
        : "moon";
    const prefLabel = cita.preferencia_horaria || "No indicada";

    const fechaStr = cita.created_at
      ? new Date(cita.created_at).toLocaleDateString("es-PE", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";

    return `
      <article class="cita-card" data-id="${cita.id}">
  <div class="cita-card__header">
    <span class="cita-card__type-badge">
      <i data-lucide="user"></i>
      ${cita.tipo_paciente || "Particular"}
    </span>
    <span class="cita-card__status">${cita.estado_cita || "PENDIENTE"}</span>
  </div>

  <div class="cita-card__body">
    <div class="cita-card__patient">
      <p class="cita-card__patient-name">${cita.nombres} ${cita.apellidos}</p>
      <p class="cita-card__patient-dni">
        <i data-lucide="credit-card"></i>
        DNI: ${cita.dni_paciente || "—"}
      </p>
    </div>

    <div class="cita-card__details">
      <div class="detail-item">
        <span class="detail-label">
          <i data-lucide="stethoscope"></i> Especialidad
        </span>
        <span class="detail-value">${cita.nombre_especialidad || "—"}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">
          <i data-lucide="sun"></i> Preferencia
        </span>
        <span class="detail-value">
          <span class="pref-chip pref-chip--manana">
            <i data-lucide="sun"></i>
            ${cita.preferencia_horaria || "—"}
          </span>
        </span>
      </div>
    </div>
  </div>

  <div class="cita-card__footer">
    <span class="cita-card__date">
      <i data-lucide="clock"></i> —
    </span>
    <button
      class="btn btn--primary btn--sm btn-asignar"
      data-id="${cita.id}"
      data-dni="${cita.dni_paciente || ""}"
      data-nombre="${cita.nombres} ${cita.apellidos}"
      data-especialidad="${cita.nombre_especialidad || ""}"
      data-preferencia="${cita.preferencia_horaria || ""}"
      aria-label="Asignar médico a ${cita.nombres} ${cita.apellidos}"
    >
      <i data-lucide="user-plus"></i> Asignar Médico
    </button>
  </div>
</article>
    `;
  },

  /**
   * @param {object} cita - Objeto cita del backend
   * @returns {string}    - HTML de la fila <tr>
   */
  plantillaFilaSOAT(cita) {
    const nombreCompleto =
      `${cita.nombres || ""} ${cita.apellidos || ""}`.trim() || "—";
    const pref = (cita.preferencia_horaria || "").toLowerCase();
    const prefClass = pref.includes("ma")
      ? "pref-chip--manana"
      : "pref-chip--tarde";

    return `
      <tr data-id="${cita.id}">
        <td>${UI.escapar(String(cita.dni_paciente || "—"))}</td>
        <td><strong>${UI.escapar(nombreCompleto)}</strong></td>
        <td>${UI.escapar(cita.nombre_especialidad || "—")}</td>
        <td>${UI.escapar(cita.tipo_paciente || "Seguro SOAT")}</td>
        <td>
          <span class="pref-chip ${prefClass}">
            ${UI.escapar(cita.preferencia_horaria || "—")}
          </span>
        </td>
        <td>—</td>
        <td>
          <button
            class="action-btn action-btn--soat btn-aprobar-soat"
            data-id="${cita.id}"
            data-dni="${UI.escapar(String(cita.dni_paciente || ""))}"
            data-nombre="${UI.escapar(nombreCompleto)}"
            data-especialidad="${UI.escapar(cita.nombre_especialidad || "")}"
            data-seguro="${UI.escapar(cita.tipo_paciente || "Seguro SOAT")}"
            aria-label="Aprobar SOAT para ${UI.escapar(nombreCompleto)}"
          >
            <i data-lucide="shield-check"></i> Aprobar SOAT
          </button>
        </td>
      </tr>
    `;
  },

  /**
   * @param {object} log - Objeto log del backend
   * @param {number} idx - Índice (para numeración visual)
   * @returns {string}   - HTML de la fila <tr>
   */
  plantillaFilaLog(log, idx) {
    const tipoEvento = (log.tipo_evento || "INFO").toUpperCase();
    let nivelClass = "level-badge--info";
    if (tipoEvento.includes("ERROR")) nivelClass = "level-badge--error";
    else if (tipoEvento.includes("WARN")) nivelClass = "level-badge--warn";

    return `
      <tr>
        <td>${UI.escapar(String(log.id || idx + 1))}</td>
        <td style="white-space:nowrap">—</td>
        <td>
          <span class="level-badge ${nivelClass}">
            ${UI.escapar(tipoEvento)}
          </span>
        </td>
        <td>${UI.escapar(String(log.dni_implicado || "—"))}</td>
        <td class="cell-message" title="${UI.escapar(log.mensaje_log || "")}">
          ${UI.escapar(log.mensaje_log || "—")}
        </td>
        <td class="cell-detail">
          ${log.estado_http ? `HTTP ${log.estado_http}` : "—"}
        </td>
      </tr>
    `;
  },

  /**
   * @param {string} str
   * @returns {string}
   */
  escapar(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  /**
   * @param {string} seccion - 'particulares' | 'soat'
   * @param {number} cantidad
   */
  actualizarBadge(seccion, cantidad) {
    const badge = document.getElementById(`badge-${seccion}`);
    if (!badge) return;
    badge.textContent = cantidad;
    badge.style.display = cantidad > 0 ? "inline-flex" : "none";
  },

  actualizarTimestamp() {
    const el = document.getElementById("last-update-time");
    if (!el) return;
    el.textContent = `Última actualización: ${new Date().toLocaleTimeString("es-PE")}`;
  },

  /**
   * @param {string}  seccion - 'particulares' | 'soat' | 'logs'
   * @param {boolean} mostrar
   */
  toggleLoader(seccion, mostrar) {
    const loader = document.getElementById(`loader-${seccion}`);
    if (!loader) return;
    loader.classList.toggle("hidden", !mostrar);
  },

  /**
   * @param {string}  seccion   - Nombre de la sección
   * @param {string}  tipoVista - 'cards' | 'table-soat' | 'table-logs'
   * @param {boolean} vacio
   */
  toggleVacio(seccion, tipoVista, vacio) {
    const emptyEl = document.getElementById(`empty-${seccion}`);
    if (emptyEl) emptyEl.classList.toggle("hidden", !vacio);

    if (tipoVista === "cards") {
      const grid = document.getElementById(`grid-${seccion}`);
      if (grid) grid.classList.toggle("hidden", vacio);
    } else {
      const wrapper = document.getElementById(`table-${seccion}-wrapper`);
      if (wrapper) wrapper.classList.toggle("hidden", vacio);
    }
  },
};

const Navegacion = {
  secciones: {
    particulares: { titulo: "Citas Particulares", icono: "calendar-check" },
    soat: { titulo: "Trámites SOAT – Auditoría", icono: "shield-check" },
    logs: { titulo: "Logs de Auditoría", icono: "scroll-text" },
  },

  /**
   * @param {string} seccion - clave del mapa `secciones`
   */
  irA(seccion) {
    if (!this.secciones[seccion]) {
      console.warn("[NAV] Sección desconocida:", seccion);
      return;
    }

    document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.section === seccion);
    });

    document.querySelectorAll(".section").forEach((sec) => {
      const activa = sec.id === `section-${seccion}`;
      sec.classList.toggle("hidden", !activa);
      sec.classList.toggle("active", activa);
    });

    const meta = this.secciones[seccion];
    const titleEl = document.getElementById("topbar-title");
    if (titleEl) {
      titleEl.innerHTML = `<i data-lucide="${meta.icono}"></i><h1>${meta.titulo}</h1>`;
      if (window.lucide) window.lucide.createIcons();
    }

    console.log(`[NAV] Navegando a sección: ${seccion}`);

    this.cargarSeccion(seccion);

    if (window.innerWidth <= 900) {
      Navegacion.cerrarSidebar();
    }
  },

  /**
   * @param {string} seccion
   */
  cargarSeccion(seccion) {
    switch (seccion) {
      case "particulares":
        Citas.cargarParticulares();
        break;
      case "soat":
        Citas.cargarSOAT();
        break;
      case "logs":
        Logs.cargar();
        break;
    }
  },

  abrirSidebar() {
    const sidebar = document.getElementById("sidebar");
    const overlay = document.getElementById("sidebar-overlay");
    sidebar.classList.add("open");
    overlay.classList.remove("hidden");
  },

  cerrarSidebar() {
    const sidebar = document.getElementById("sidebar");
    const overlay = document.getElementById("sidebar-overlay");
    sidebar.classList.remove("open");
    overlay.classList.add("hidden");
  },
};

const Citas = {
  async cargarParticulares() {
    console.log("[CITAS] Cargando citas particulares…");
    UI.toggleLoader("particulares", true);
    UI.toggleVacio("particulares", "cards", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.PENDIENTE_COORDINACION);

      const grid = document.getElementById("grid-particulares");
      if (!grid) return;

      if (!citas || citas.length === 0) {
        UI.toggleLoader("particulares", false);
        UI.toggleVacio("particulares", "cards", true);
        UI.actualizarBadge("particulares", 0);
        return;
      }

      grid.innerHTML = citas.map((c) => UI.plantillaTarjetaCita(c)).join("");
      UI.toggleLoader("particulares", false);
      UI.toggleVacio("particulares", "cards", false);
      UI.actualizarBadge("particulares", citas.length);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();

      grid.querySelectorAll(".btn-asignar").forEach((btn) => {
        btn.addEventListener("click", () => {
          Modales.abrirAsignar({
            id: btn.dataset.id,
            dni: btn.dataset.dni,
            nombre: btn.dataset.nombre,
            especialidad: btn.dataset.especialidad,
            preferencia: btn.dataset.preferencia,
          });
        });
      });

      console.log(`[CITAS] ${citas.length} citas particulares cargadas.`);
    } catch (err) {
      UI.toggleLoader("particulares", false);
      console.error("[CITAS] Error al cargar citas particulares:", err);
      Toasts.mostrar(
        "error",
        "Error al cargar citas",
        err.message || "No se pudo contactar el servidor.",
      );
    }
  },

  async cargarSOAT() {
    console.log("[CITAS] Cargando trámites SOAT…");
    UI.toggleLoader("soat", true);
    UI.toggleVacio("soat", "table-soat", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.PENDIENTE_CARTA);

      const tbody = document.getElementById("tbody-soat");
      if (!tbody) return;

      if (!citas || citas.length === 0) {
        UI.toggleLoader("soat", false);
        UI.toggleVacio("soat", "table-soat", true);
        UI.actualizarBadge("soat", 0);
        return;
      }

      tbody.innerHTML = citas.map((c) => UI.plantillaFilaSOAT(c)).join("");
      UI.toggleLoader("soat", false);
      UI.toggleVacio("soat", "table-soat", false);
      UI.actualizarBadge("soat", citas.length);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();

      tbody.querySelectorAll(".btn-aprobar-soat").forEach((btn) => {
        btn.addEventListener("click", () => {
          Modales.abrirSOAT({
            id: btn.dataset.id,
            dni: btn.dataset.dni,
            nombre: btn.dataset.nombre,
            especialidad: btn.dataset.especialidad,
            seguro: btn.dataset.seguro,
          });
        });
      });

      console.log(`[CITAS] ${citas.length} trámites SOAT cargados.`);
    } catch (err) {
      UI.toggleLoader("soat", false);
      console.error("[CITAS] Error al cargar SOAT:", err);
      Toasts.mostrar(
        "error",
        "Error al cargar SOAT",
        err.message || "No se pudo contactar el servidor.",
      );
    }
  },

  async confirmarAsignacion() {
    const id = Estado.citaActivaId;
    const medicoId = document.getElementById("select-medico")?.value;
    const fechaHora = document.getElementById("input-fecha-hora")?.value;
    const observacion = document.getElementById("textarea-obs")?.value;

    if (!id) {
      Toasts.mostrar(
        "warning",
        "Operación inválida",
        "No hay una cita seleccionada.",
      );
      return;
    }

    if (!medicoId) {
      Toasts.mostrar(
        "warning",
        "Médico requerido",
        "Por favor selecciona un médico antes de confirmar.",
      );
      return;
    }

    const btnConfirmar = document.getElementById("btn-confirm-asignar");
    btnConfirmar.disabled = true;
    btnConfirmar.innerHTML = '<i data-lucide="loader-2"></i> Confirmando…';
    if (window.lucide) window.lucide.createIcons();

    try {
      await API.patchCita(id, {
        medico_id: medicoId,
        fecha_hora: fechaHora || null,
      });

      Modales.cerrarAsignar();
      Toasts.mostrar(
        "success",
        "¡Cita Confirmada!",
        "Se asignó el médico y la cita fue confirmada correctamente.",
      );

      await Citas.cargarParticulares();
    } catch (err) {
      console.error("[CITAS] Error al confirmar asignación:", err);
      Toasts.mostrar(
        "error",
        "No se pudo confirmar",
        err.message || "Error al actualizar la cita.",
      );
    } finally {
      btnConfirmar.disabled = false;
      btnConfirmar.innerHTML =
        '<i data-lucide="check-circle-2"></i> Confirmar Cita';
      if (window.lucide) window.lucide.createIcons();
    }
  },

  async aprobarSOAT() {
    const id = Estado.soatActivaId;
    const numAuth = document.getElementById("input-auth-soat")?.value?.trim();
    const fechaAp = document.getElementById("input-fecha-soat")?.value;

    if (!id) {
      Toasts.mostrar(
        "warning",
        "Operación inválida",
        "No hay un trámite SOAT seleccionado.",
      );
      return;
    }

    if (!numAuth) {
      Toasts.mostrar(
        "warning",
        "Número requerido",
        "Ingresa el número de autorización SOAT.",
      );
      return;
    }

    const btnConfirmar = document.getElementById("btn-confirm-soat");
    btnConfirmar.disabled = true;
    btnConfirmar.innerHTML = '<i data-lucide="loader-2"></i> Aprobando…';
    if (window.lucide) window.lucide.createIcons();

    try {
      await API.patchCita(id, {
        numero_autorizacion: numAuth,
        fecha_aprobacion: fechaAp || null,
      });

      Modales.cerrarSOAT();
      Toasts.mostrar(
        "success",
        "¡SOAT Aprobado!",
        `Número de autorización ${numAuth} registrado exitosamente.`,
      );

      await Citas.cargarSOAT();
    } catch (err) {
      console.error("[CITAS] Error al aprobar SOAT:", err);
      Toasts.mostrar(
        "error",
        "No se pudo aprobar",
        err.message || "Error al actualizar el trámite SOAT.",
      );
    } finally {
      btnConfirmar.disabled = false;
      btnConfirmar.innerHTML =
        '<i data-lucide="shield-check"></i> Aprobar SOAT';
      if (window.lucide) window.lucide.createIcons();
    }
  },
};

const Logs = {
  async cargar() {
    console.log("[LOGS] Cargando logs de auditoría…");
    UI.toggleLoader("logs", true);
    UI.toggleVacio("logs", "table-logs", false);

    try {
      const logs = await API.getLogs();

      const tbody = document.getElementById("tbody-logs");
      if (!tbody) return;

      if (!logs || logs.length === 0) {
        UI.toggleLoader("logs", false);
        UI.toggleVacio("logs", "table-logs", true);
        return;
      }

      tbody.innerHTML = logs
        .map((log, i) => UI.plantillaFilaLog(log, i))
        .join("");
      UI.toggleLoader("logs", false);
      UI.toggleVacio("logs", "table-logs", false);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();
      console.log(`[LOGS] ${logs.length} logs cargados.`);
    } catch (err) {
      UI.toggleLoader("logs", false);
      console.error("[LOGS] Error al cargar logs:", err);
      Toasts.mostrar(
        "error",
        "Error al cargar logs",
        err.message || "No se pudo obtener el historial.",
      );
    }
  },
};

const Modales = {
  /**
   * @param {object} cita - { id, dni, nombre, especialidad, preferencia }
   */
  async abrirAsignar(cita) {
    Estado.citaActivaId = cita.id;

    document.getElementById("modal-dni").textContent = cita.dni || "—";
    document.getElementById("modal-nombre").textContent = cita.nombre || "—";
    document.getElementById("modal-especialidad").textContent =
      cita.especialidad || "—";
    document.getElementById("modal-preferencia").textContent =
      cita.preferencia || "—";

    const infoText = document.getElementById("modal-paciente-info");
    if (infoText) {
      infoText.textContent = `Paciente: ${cita.nombre} · DNI: ${cita.dni || "—"}`;
    }

    const inputFecha = document.getElementById("input-fecha-hora");
    const textObs = document.getElementById("textarea-obs");
    if (inputFecha) inputFecha.value = "";
    if (textObs) textObs.value = "";

    await this.cargarMedicos();

    const modal = document.getElementById("modal-asignar");
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    console.log(
      `[MODAL] Abriendo modal asignar para cita #${cita.id} de la especialidad: ${cita.especialidad}`,
    );
  },

  cerrarAsignar() {
    const modal = document.getElementById("modal-asignar");
    modal.classList.add("hidden");
    document.body.style.overflow = "";
    Estado.citaActivaId = null;
    console.log("[MODAL] Modal asignar cerrado.");
  },

  async cargarMedicos() {
    const select = document.getElementById("select-medico");
    if (!select) return;

    select.innerHTML = '<option value="">— Cargando médicos… —</option>';
    select.disabled = true;

    try {
      const medicos = await API.getMedicos();

      if (!medicos || medicos.length === 0) {
        select.innerHTML =
          '<option value="">— No hay médicos disponibles —</option>';
        console.warn("[MODAL] La lista de médicos está vacía.");
        return;
      }

      select.innerHTML = `<option value="">${CONFIG.MEDICO_PLACEHOLDER}</option>`;
      medicos.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m.id || m.medico_id;
        opt.textContent = m.nombre_completo || m.nombre || `Médico #${m.id}`;
        if (m.especialidad) opt.textContent += ` – ${m.especialidad}`;
        select.appendChild(opt);
      });

      console.log(`[MODAL] ${medicos.length} médicos cargados en el select.`);
    } catch (err) {
      select.innerHTML =
        '<option value="">— Error al cargar médicos —</option>';
      console.error("[MODAL] Error al cargar médicos:", err);
      Toasts.mostrar(
        "warning",
        "Error al cargar médicos",
        "Verifica la conexión e inténtalo de nuevo.",
      );
    } finally {
      select.disabled = false;
    }
  },

  
  /**
   * @param {object} tramite - { id, dni, nombre, especialidad, seguro }
   */
  abrirSOAT(tramite) {
    Estado.soatActivaId = tramite.id;

    document.getElementById("modal-soat-dni").textContent = tramite.dni || "—";
    document.getElementById("modal-soat-nombre").textContent =
      tramite.nombre || "—";
    document.getElementById("modal-soat-especialidad").textContent =
      tramite.especialidad || "—";
    document.getElementById("modal-soat-seguro").textContent =
      tramite.seguro || "SOAT";
    document.getElementById("modal-soat-info").textContent =
      `Trámite SOAT de ${tramite.nombre || "—"} · Cita #${tramite.id}`;

    const inputAuth = document.getElementById("input-auth-soat");
    const inputFecha = document.getElementById("input-fecha-soat");
    if (inputAuth) inputAuth.value = "";
    if (inputFecha) inputFecha.value = new Date().toISOString().split("T")[0];

    const modal = document.getElementById("modal-soat");
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    console.log(`[MODAL] Abriendo modal SOAT para cita #${tramite.id}`);
  },

  cerrarSOAT() {
    const modal = document.getElementById("modal-soat");
    modal.classList.add("hidden");
    document.body.style.overflow = "";
    Estado.soatActivaId = null;
    console.log("[MODAL] Modal SOAT cerrado.");
  },
};

const Toasts = {
  iconos: {
    success: "check-circle-2",
    error: "x-circle",
    warning: "alert-triangle",
    info: "info",
  },

  /**
   * @param {'success'|'error'|'warning'|'info'} tipo
   * @param {string} titulo
   * @param {string} mensaje
   */
  mostrar(tipo, titulo, mensaje) {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const icono = this.iconos[tipo] || "info";

    const toast = document.createElement("div");
    toast.className = `toast toast--${tipo}`;
    toast.innerHTML = `
      <div class="toast__icon">
        <i data-lucide="${icono}"></i>
      </div>
      <div class="toast__content">
        <p class="toast__title">${UI.escapar(titulo)}</p>
        <p class="toast__msg">${UI.escapar(mensaje)}</p>
      </div>
    `;

    container.appendChild(toast);
    if (window.lucide) window.lucide.createIcons();

    const timer = setTimeout(() => {
      toast.classList.add("fade-out");
      toast.addEventListener("animationend", () => toast.remove());
    }, CONFIG.TOAST_DURATION);

    toast.addEventListener("click", () => {
      clearTimeout(timer);
      toast.classList.add("fade-out");
      toast.addEventListener("animationend", () => toast.remove());
    });

    console.log(`[TOAST] ${tipo.toUpperCase()}: ${titulo} – ${mensaje}`);
  },
};

const Init = {
  registrarEventos() {
    document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Navegacion.irA(btn.dataset.section);
      });
    });

    document.getElementById("btn-hamburger")?.addEventListener("click", () => {
      Navegacion.abrirSidebar();
    });

    document
      .getElementById("sidebar-overlay")
      ?.addEventListener("click", () => {
        Navegacion.cerrarSidebar();
      });

    document
      .getElementById("btn-reload-particulares")
      ?.addEventListener("click", async function () {
        this.classList.add("spinning");
        await Citas.cargarParticulares();
        this.classList.remove("spinning");
      });

    document
      .getElementById("btn-reload-soat")
      ?.addEventListener("click", async function () {
        this.classList.add("spinning");
        await Citas.cargarSOAT();
        this.classList.remove("spinning");
      });

    document
      .getElementById("btn-reload-logs")
      ?.addEventListener("click", async function () {
        this.classList.add("spinning");
        await Logs.cargar();
        this.classList.remove("spinning");
      });

    document
      .getElementById("btn-refresh-all")
      ?.addEventListener("click", async function () {
        this.classList.add("spinning");
        Toasts.mostrar(
          "info",
          "Actualizando…",
          "Recargando todos los datos del sistema.",
        );
        await Promise.allSettled([
          Citas.cargarParticulares(),
          Citas.cargarSOAT(),
          Logs.cargar(),
          API.verificarConexion(),
        ]);
        this.classList.remove("spinning");
        Toasts.mostrar(
          "success",
          "Datos actualizados",
          "Todos los módulos han sido recargados.",
        );
      });

    document
      .getElementById("btn-close-asignar")
      ?.addEventListener("click", () => {
        Modales.cerrarAsignar();
      });

    document
      .getElementById("btn-cancel-asignar")
      ?.addEventListener("click", () => {
        Modales.cerrarAsignar();
      });

    document
      .getElementById("btn-confirm-asignar")
      ?.addEventListener("click", () => {
        Citas.confirmarAsignacion();
      });

    document
      .getElementById("modal-asignar")
      ?.addEventListener("click", function (e) {
        if (e.target === this) Modales.cerrarAsignar();
      });

    document.getElementById("btn-close-soat")?.addEventListener("click", () => {
      Modales.cerrarSOAT();
    });

    document
      .getElementById("btn-cancel-soat")
      ?.addEventListener("click", () => {
        Modales.cerrarSOAT();
      });

    document
      .getElementById("btn-confirm-soat")
      ?.addEventListener("click", () => {
        Citas.aprobarSOAT();
      });

    document
      .getElementById("modal-soat")
      ?.addEventListener("click", function (e) {
        if (e.target === this) Modales.cerrarSOAT();
      });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        Modales.cerrarAsignar();
        Modales.cerrarSOAT();
      }
    });

    document.querySelector(".btn-support")?.addEventListener("click", () => {
      Toasts.mostrar(
        "info",
        "Soporte Técnico",
        "Contacte a soporte@clinicasantaana.pe o llame al interno 201.",
      );
    });

    console.log("[INIT] Todos los event listeners registrados.");
  },

  async arrancar() {
    console.log(
      "[INIT] Iniciando Dashboard Administrativo – Clínica Santa Ana…",
    );

    if (window.lucide) {
      window.lucide.createIcons();
      console.log("[INIT] Iconos Lucide inicializados.");
    }

    this.registrarEventos();

    await API.verificarConexion();

    Navegacion.irA("particulares");

    console.log("[INIT] Dashboard listo.");
  },
};

document.addEventListener("DOMContentLoaded", () => {
  Init.arrancar().catch((err) => {
    console.error("[INIT] Error crítico al arrancar la aplicación:", err);
  });
});
