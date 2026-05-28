/**
 * funciones.js – Dashboard Administrativo Clínica Santa Ana
 * Versión 3.0.0 – Arquitectura HITL con FSM de 5 estados
 * ============================================================
 * Módulos: CONFIG · Estado · API · UI · Navegacion · Citas
 *          Modales · Toasts · Init
 */

"use strict";

/* ════════════════════════════════════════════════════════════
   CONFIG – constantes y endpoints
════════════════════════════════════════════════════════════ */
const CONFIG = {
  BASE_URL: "http://localhost:3000",

  ENDPOINTS: {
    CITAS:   "/api/citas",
    MEDICOS: "/api/medicos",
  },

  // Estados de la FSM según server.js y CONSTRAINT chk_estado_cita
  ESTADOS: {
    PENDIENTE_COORDINACION: "PENDIENTE_COORDINACION",
    PENDIENTE_CARTA:        "PENDIENTE_CARTA",
    CITA_COORDINADA:        "CITA_COORDINADA",
    CONFIRMADA:             "CONFIRMADA",
    HISTORIAL:              "HISTORIAL",
  },

  TOAST_DURATION: 4500,
  MEDICO_PLACEHOLDER: "— Seleccione un médico —",
};

/* ════════════════════════════════════════════════════════════
   Estado – caché local y contexto de modales abiertos
════════════════════════════════════════════════════════════ */
const Estado = {
  citaActivaId:  null,   // ID en modal de asignación
  soatActivaId:  null,   // ID en modal SOAT

  // Cachés locales para búsqueda reactiva sin re-fetch
  citasLocales: {
    particulares: [],
    soat:         [],
    coordinadas:  [],
    confirmadas:  [],
    historial:    [],
  },
};

/* ════════════════════════════════════════════════════════════
   API – capa de comunicación con el backend
════════════════════════════════════════════════════════════ */
const API = {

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

    console.log(`[API] HTTP ${response.status} ← ${url}`);

    if (!response.ok) {
      let msg = `Error ${response.status}: ${response.statusText}`;
      try {
        const errBody = await response.json();
        msg = errBody.error || errBody.message || msg;
        console.error("[API] Error body:", errBody);
      } catch (_) { /* body no era JSON */ }
      throw new Error(msg);
    }

    if (response.status === 204) return null;
    return response.json();
  },

  /**
   * Obtiene citas filtradas por estado.
   * El servidor soporta ?estado= desde GET /api/citas.
   */
  async getCitas(estado) {
    try {
      const data = await this.fetchBase(`${CONFIG.ENDPOINTS.CITAS}?estado=${estado}`);
      const lista = Array.isArray(data) ? data : (data?.data ?? data?.citas ?? []);
      console.log(`[API] getCitas(${estado}): ${lista.length} registros`);
      return lista;
    } catch (err) {
      console.error(`[API] getCitas(${estado}) falló:`, err);
      throw err;
    }
  },

  /**
   * Dispara la transición de estado (PATCH).
   * El frontend NO envía el próximo estado — el backend lo decide
   * según tipo_paciente y estado_cita actual (FSM).
   */
  async patchCita(id, body) {
    try {
      const data = await this.fetchBase(`${CONFIG.ENDPOINTS.CITAS}/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      console.log(`[API] PATCH cita #${id} → proximoEstado: ${data?.proximoEstado}`, data);
      return data;
    } catch (err) {
      console.error(`[API] PATCH cita #${id} falló:`, err);
      throw err;
    }
  },

  async getMedicos() {
    try {
      const data = await this.fetchBase(CONFIG.ENDPOINTS.MEDICOS);
      const lista = Array.isArray(data) ? data : (data?.data ?? data?.medicos ?? []);
      console.log(`[API] getMedicos: ${lista.length} médicos`);
      return lista;
    } catch (err) {
      console.error("[API] getMedicos falló:", err);
      throw err;
    }
  },

  async verificarConexion() {
    const dot  = document.querySelector(".status-dot");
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
      console.warn("[API] Backend no responde");
    }
  },
};

/* ════════════════════════════════════════════════════════════
   UI – plantillas HTML y helpers de DOM
   CAMPOS REALES del JOIN en server.js:
     c.id, c.dni_paciente, p.nombres, p.apellidos,
     e.nombre_especialidad, c.tipo_paciente,
     c.preferencia_horaria, c.estado_cita,
     c.fecha_cita, c.hora_inicio_cita, c.id_medico
════════════════════════════════════════════════════════════ */
const UI = {

  /* ── Tarjeta: Sección 1 (PENDIENTE_COORDINACION) ── */
  plantillaTarjetaCita(cita) {
    const nombreCompleto = `${cita.nombres || ""} ${cita.apellidos || ""}`.trim() || "Sin nombre";
    const pref = (cita.preferencia_horaria || "").toLowerCase();
    const prefClass = pref.includes("ma") ? "pref-chip--manana" : "pref-chip--tarde";
    const prefIcon  = pref.includes("ma") ? "sun" : "moon";
    const esSoat = cita.tipo_paciente === "Seguro SOAT";

    return `
      <article class="cita-card" data-id="${cita.id}">
        <div class="cita-card__header" style="${esSoat ? "background:var(--success-float)" : ""}">
          <span class="cita-card__type-badge">
            <i data-lucide="${esSoat ? "shield" : "user"}"></i>
            ${UI.esc(cita.tipo_paciente || "Particular")}
          </span>
          <span class="cita-card__status">${UI.esc(cita.estado_cita || "")}</span>
        </div>
        <div class="cita-card__body">
          <div class="cita-card__patient">
            <p class="cita-card__patient-name">${UI.esc(nombreCompleto)}</p>
            <p class="cita-card__patient-dni">
              <i data-lucide="credit-card"></i> DNI: ${UI.esc(String(cita.dni_paciente || "—"))}
            </p>
          </div>
          <div class="cita-card__details">
            <div class="detail-item">
              <span class="detail-label"><i data-lucide="stethoscope"></i> Especialidad</span>
              <span class="detail-value">${UI.esc(cita.nombre_especialidad || "—")}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label"><i data-lucide="${prefIcon}"></i> Preferencia</span>
              <span class="detail-value">
                <span class="pref-chip ${prefClass}">
                  <i data-lucide="${prefIcon}"></i> ${UI.esc(cita.preferencia_horaria || "—")}
                </span>
              </span>
            </div>
          </div>
        </div>
        <div class="cita-card__footer">
          <span class="cita-card__date"><i data-lucide="clock"></i> Pendiente asignación</span>
          <button class="btn btn--primary btn--sm btn-asignar"
            data-id="${cita.id}"
            data-dni="${UI.esc(String(cita.dni_paciente || ""))}"
            data-nombre="${UI.esc(nombreCompleto)}"
            data-especialidad="${UI.esc(cita.nombre_especialidad || "")}"
            data-tipo="${UI.esc(cita.tipo_paciente || "")}"
            data-preferencia="${UI.esc(cita.preferencia_horaria || "")}">
            <i data-lucide="user-plus"></i> Asignar Médico
          </button>
        </div>
      </article>`;
  },

  /* ── Fila tabla: Sección 2 (PENDIENTE_CARTA / SOAT) ── */
  plantillaFilaSOAT(cita) {
    const nombre = `${cita.nombres || ""} ${cita.apellidos || ""}`.trim() || "—";
    const pref = (cita.preferencia_horaria || "").toLowerCase();
    const prefClass = pref.includes("ma") ? "pref-chip--manana" : "pref-chip--tarde";
    const medicoNombre = cita.medico_nombre || "Sin asignar";

    return `
      <tr data-id="${cita.id}" data-dni="${UI.esc(String(cita.dni_paciente || ""))}">
        <td>${UI.esc(String(cita.dni_paciente || "—"))}</td>
        <td><strong>${UI.esc(nombre)}</strong></td>
        <td>${UI.esc(cita.nombre_especialidad || "—")}</td>
        <td>${UI.esc(cita.tipo_paciente || "Seguro SOAT")}</td>
        <td><span class="pref-chip ${prefClass}">${UI.esc(cita.preferencia_horaria || "—")}</span></td>
        <td>${UI.esc(medicoNombre)}</td>
        <td>
          <button class="action-btn action-btn--soat btn-aprobar-soat"
            data-id="${cita.id}"
            data-dni="${UI.esc(String(cita.dni_paciente || ""))}"
            data-nombre="${UI.esc(nombre)}"
            data-especialidad="${UI.esc(cita.nombre_especialidad || "")}"
            data-seguro="${UI.esc(cita.tipo_paciente || "Seguro SOAT")}">
            <i data-lucide="shield-check"></i> Aprobar SOAT
          </button>
        </td>
      </tr>`;
  },

  /* ── Fila tabla: Sección 3 (CITA_COORDINADA) ── */
  plantillaFilaCoordinada(cita) {
    const nombre = `${cita.nombres || ""} ${cita.apellidos || ""}`.trim() || "—";
    const fecha  = cita.fecha_cita
      ? new Date(cita.fecha_cita + "T00:00:00").toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" })
      : "—";
    const hora   = cita.hora_inicio_cita
      ? String(cita.hora_inicio_cita).substring(0, 5)
      : "—";
    const esSoat = cita.tipo_paciente === "Seguro SOAT";

    return `
      <tr data-id="${cita.id}" data-dni="${UI.esc(String(cita.dni_paciente || ""))}">
        <td>${UI.esc(String(cita.dni_paciente || "—"))}</td>
        <td><strong>${UI.esc(nombre)}</strong></td>
        <td>${UI.esc(cita.nombre_especialidad || "—")}</td>
        <td>${UI.esc(cita.medico_nombre || "—")}</td>
        <td>${fecha}</td>
        <td>${hora}</td>
        <td><span class="type-chip ${esSoat ? "type-chip--soat" : "type-chip--particular"}">${UI.esc(cita.tipo_paciente || "—")}</span></td>
        <td>
          <button class="action-btn action-btn--confirm btn-confirmar-asistencia"
            data-id="${cita.id}"
            data-nombre="${UI.esc(nombre)}"
            data-dni="${UI.esc(String(cita.dni_paciente || ""))}">
            <i data-lucide="badge-check"></i> Confirmar Asistencia
          </button>
        </td>
      </tr>`;
  },

  /* ── Fila tabla: Sección 4 (CONFIRMADA / Caja) ── */
  plantillaFilaConfirmada(cita) {
    const nombre = `${cita.nombres || ""} ${cita.apellidos || ""}`.trim() || "—";
    const fecha  = cita.fecha_cita
      ? new Date(cita.fecha_cita + "T00:00:00").toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" })
      : "—";
    const tarifa = cita.tarifa_aplicada
      ? `S/ ${parseFloat(cita.tarifa_aplicada).toFixed(2)}`
      : "—";

    return `
      <tr data-id="${cita.id}" data-dni="${UI.esc(String(cita.dni_paciente || ""))}">
        <td>${UI.esc(String(cita.dni_paciente || "—"))}</td>
        <td><strong>${UI.esc(nombre)}</strong></td>
        <td>${UI.esc(cita.nombre_especialidad || "—")}</td>
        <td>${UI.esc(cita.medico_nombre || "—")}</td>
        <td>${fecha}</td>
        <td><strong>${tarifa}</strong></td>
        <td>${UI.esc(cita.tipo_paciente || "—")}</td>
      </tr>`;
  },

  /* ── Fila tabla: Sección 5 (HISTORIAL) ── */
  plantillaFilaHistorial(cita) {
    const nombre = `${cita.nombres || ""} ${cita.apellidos || ""}`.trim() || "—";
    const fecha  = cita.fecha_cita
      ? new Date(cita.fecha_cita + "T00:00:00").toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" })
      : "—";

    let estadoBadge = "level-badge--info";
    if (cita.estado_cita === "CONFIRMADA")       estadoBadge = "level-badge--success";
    if (cita.estado_cita === "INASISTENCIA")     estadoBadge = "level-badge--error";
    if (cita.estado_cita === "HISTORIAL")        estadoBadge = "level-badge--warn";

    return `
      <tr data-id="${cita.id}" data-dni="${UI.esc(String(cita.dni_paciente || ""))}">
        <td>#${cita.id}</td>
        <td>${UI.esc(String(cita.dni_paciente || "—"))}</td>
        <td>${UI.esc(nombre)}</td>
        <td>${UI.esc(cita.nombre_especialidad || "—")}</td>
        <td>${UI.esc(cita.medico_nombre || "—")}</td>
        <td>${fecha}</td>
        <td><span class="level-badge ${estadoBadge}">${UI.esc(cita.estado_cita || "—")}</span></td>
        <td>${UI.esc(cita.tipo_paciente || "—")}</td>
      </tr>`;
  },

  /* ── Helpers DOM ── */
  esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  actualizarBadge(seccion, cantidad) {
    const badge = document.getElementById(`badge-${seccion}`);
    if (!badge) return;
    badge.textContent = cantidad > 0 ? cantidad : "";
    badge.style.display = cantidad > 0 ? "inline-flex" : "none";
  },

  actualizarTimestamp() {
    const el = document.getElementById("last-update-time");
    if (el) el.textContent = `Última actualización: ${new Date().toLocaleTimeString("es-PE")}`;
  },

  toggleLoader(seccion, mostrar) {
    const el = document.getElementById(`loader-${seccion}`);
    if (el) el.classList.toggle("hidden", !mostrar);
  },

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

  /**
   * Búsqueda reactiva local.
   * Oculta filas <tr> o tarjetas .cita-card cuyo data-dni
   * no coincide con el texto del input de búsqueda.
   */
  filtrarPorDni(seccion, terminoBusqueda) {
    const q = terminoBusqueda.trim().toLowerCase();

    if (seccion === "particulares") {
      document.querySelectorAll("#grid-particulares .cita-card").forEach(card => {
        const dni = (card.dataset.dni || "").toLowerCase();
        const nombre = card.querySelector(".cita-card__patient-name")?.textContent.toLowerCase() || "";
        card.style.display = (!q || dni.includes(q) || nombre.includes(q)) ? "" : "none";
      });
    } else {
      const tbody = document.getElementById(`tbody-${seccion}`);
      if (!tbody) return;
      tbody.querySelectorAll("tr").forEach(fila => {
        const dni = (fila.dataset.dni || "").toLowerCase();
        const nombre = fila.querySelector("td:nth-child(2)")?.textContent.toLowerCase() || "";
        fila.style.display = (!q || dni.includes(q) || nombre.includes(q)) ? "" : "none";
      });
    }
  },
};

/* ════════════════════════════════════════════════════════════
   Navegacion – routing de secciones SPA
════════════════════════════════════════════════════════════ */
const Navegacion = {
  secciones: {
    particulares: { titulo: "Pendiente Coordinación",   icono: "calendar-check"  },
    soat:         { titulo: "Trámites SOAT",             icono: "shield-check"    },
    coordinadas:  { titulo: "Citas Coordinadas",         icono: "calendar-clock"  },
    confirmadas:  { titulo: "Confirmadas / Caja",        icono: "badge-check"     },
    historial:    { titulo: "Historial de Citas",        icono: "archive"         },
  },

  irA(seccion) {
    if (!this.secciones[seccion]) {
      console.warn("[NAV] Sección desconocida:", seccion);
      return;
    }

    // Actualizar sidebar activo
    document.querySelectorAll(".nav-item[data-section]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.section === seccion);
    });

    // Mostrar/ocultar paneles
    document.querySelectorAll(".section").forEach(sec => {
      const activa = sec.id === `section-${seccion}`;
      sec.classList.toggle("hidden", !activa);
      sec.classList.toggle("active", activa);
    });

    // Actualizar topbar
    const meta = this.secciones[seccion];
    const titleEl = document.getElementById("topbar-title");
    if (titleEl) {
      titleEl.innerHTML = `<i data-lucide="${meta.icono}"></i><h1>${meta.titulo}</h1>`;
      if (window.lucide) window.lucide.createIcons();
    }

    console.log(`[NAV] → ${seccion}`);
    this.cargarSeccion(seccion);

    if (window.innerWidth <= 900) this.cerrarSidebar();
  },

  cargarSeccion(seccion) {
    switch (seccion) {
      case "particulares": Citas.cargarParticulares(); break;
      case "soat":         Citas.cargarSOAT();         break;
      case "coordinadas":  Citas.cargarCoordinadas();  break;
      case "confirmadas":  Citas.cargarConfirmadas();  break;
      case "historial":    Citas.cargarHistorial();    break;
    }
  },

  abrirSidebar() {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("sidebar-overlay").classList.remove("hidden");
  },

  cerrarSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebar-overlay").classList.add("hidden");
  },
};

/* ════════════════════════════════════════════════════════════
   Citas – lógica de carga por sección
════════════════════════════════════════════════════════════ */
const Citas = {

  /** Sección 1 – PENDIENTE_COORDINACION → Cards */
  async cargarParticulares() {
    console.log("[CITAS] Cargando PENDIENTE_COORDINACION…");
    UI.toggleLoader("particulares", true);
    UI.toggleVacio("particulares", "cards", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.PENDIENTE_COORDINACION);
      Estado.citasLocales.particulares = citas;

      const grid = document.getElementById("grid-particulares");
      if (!grid) return;

      UI.toggleLoader("particulares", false);

      if (!citas.length) {
        UI.toggleVacio("particulares", "cards", true);
        UI.actualizarBadge("particulares", 0);
        return;
      }

      grid.innerHTML = citas.map(c => UI.plantillaTarjetaCita(c)).join("");
      UI.toggleVacio("particulares", "cards", false);
      UI.actualizarBadge("particulares", citas.length);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();

      // Eventos en los botones generados
      grid.querySelectorAll(".btn-asignar").forEach(btn => {
        btn.addEventListener("click", () => {
          Modales.abrirAsignar({
            id:           btn.dataset.id,
            dni:          btn.dataset.dni,
            nombre:       btn.dataset.nombre,
            especialidad: btn.dataset.especialidad,
            tipo:         btn.dataset.tipo,
            preferencia:  btn.dataset.preferencia,
          });
        });
      });

      console.log(`[CITAS] ${citas.length} citas PENDIENTE_COORDINACION cargadas.`);
    } catch (err) {
      UI.toggleLoader("particulares", false);
      console.error("[CITAS] Error cargando particulares:", err);
      Toasts.mostrar("error", "Error al cargar citas", err.message || "Sin conexión.");
    }
  },

  /** Sección 2 – PENDIENTE_CARTA → Tabla SOAT */
  async cargarSOAT() {
    console.log("[CITAS] Cargando PENDIENTE_CARTA…");
    UI.toggleLoader("soat", true);
    UI.toggleVacio("soat", "table-soat", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.PENDIENTE_CARTA);
      Estado.citasLocales.soat = citas;

      const tbody = document.getElementById("tbody-soat");
      if (!tbody) return;

      UI.toggleLoader("soat", false);

      if (!citas.length) {
        UI.toggleVacio("soat", "table-soat", true);
        UI.actualizarBadge("soat", 0);
        return;
      }

      tbody.innerHTML = citas.map(c => UI.plantillaFilaSOAT(c)).join("");
      UI.toggleVacio("soat", "table-soat", false);
      UI.actualizarBadge("soat", citas.length);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();

      tbody.querySelectorAll(".btn-aprobar-soat").forEach(btn => {
        btn.addEventListener("click", () => {
          Modales.abrirSOAT({
            id:           btn.dataset.id,
            dni:          btn.dataset.dni,
            nombre:       btn.dataset.nombre,
            especialidad: btn.dataset.especialidad,
            seguro:       btn.dataset.seguro,
          });
        });
      });

      console.log(`[CITAS] ${citas.length} trámites PENDIENTE_CARTA cargados.`);
    } catch (err) {
      UI.toggleLoader("soat", false);
      console.error("[CITAS] Error cargando SOAT:", err);
      Toasts.mostrar("error", "Error al cargar SOAT", err.message || "Sin conexión.");
    }
  },

  /** Sección 3 – CITA_COORDINADA → Tabla con botón Confirmar Asistencia */
  async cargarCoordinadas() {
    console.log("[CITAS] Cargando CITA_COORDINADA…");
    UI.toggleLoader("coordinadas", true);
    UI.toggleVacio("coordinadas", "table-coordinadas", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.CITA_COORDINADA);
      Estado.citasLocales.coordinadas = citas;

      const tbody = document.getElementById("tbody-coordinadas");
      if (!tbody) return;

      UI.toggleLoader("coordinadas", false);

      if (!citas.length) {
        UI.toggleVacio("coordinadas", "table-coordinadas", true);
        UI.actualizarBadge("coordinadas", 0);
        return;
      }

      tbody.innerHTML = citas.map(c => UI.plantillaFilaCoordinada(c)).join("");
      UI.toggleVacio("coordinadas", "table-coordinadas", false);
      UI.actualizarBadge("coordinadas", citas.length);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();

      // Botón "Confirmar Asistencia" → avanza a CONFIRMADA
      tbody.querySelectorAll(".btn-confirmar-asistencia").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id     = btn.dataset.id;
          const nombre = btn.dataset.nombre;
          btn.disabled = true;
          btn.innerHTML = '<i data-lucide="loader-2"></i> Confirmando…';
          if (window.lucide) window.lucide.createIcons();

          try {
            await API.patchCita(id, {}); // FSM: CITA_COORDINADA → CONFIRMADA
            Toasts.mostrar("success", "Asistencia Confirmada", `${nombre} ha sido registrado en caja.`);
            await Citas.cargarCoordinadas();
          } catch (err) {
            console.error("[CITAS] Error confirmando asistencia:", err);
            Toasts.mostrar("error", "Error al confirmar", err.message || "Sin conexión.");
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="badge-check"></i> Confirmar Asistencia';
            if (window.lucide) window.lucide.createIcons();
          }
        });
      });

      console.log(`[CITAS] ${citas.length} citas CITA_COORDINADA cargadas.`);
    } catch (err) {
      UI.toggleLoader("coordinadas", false);
      console.error("[CITAS] Error cargando coordinadas:", err);
      Toasts.mostrar("error", "Error al cargar coordinadas", err.message || "Sin conexión.");
    }
  },

  /** Sección 4 – CONFIRMADA → Tabla de caja (solo lectura) */
  async cargarConfirmadas() {
    console.log("[CITAS] Cargando CONFIRMADA…");
    UI.toggleLoader("confirmadas", true);
    UI.toggleVacio("confirmadas", "table-confirmadas", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.CONFIRMADA);
      Estado.citasLocales.confirmadas = citas;

      const tbody = document.getElementById("tbody-confirmadas");
      if (!tbody) return;

      UI.toggleLoader("confirmadas", false);

      if (!citas.length) {
        UI.toggleVacio("confirmadas", "table-confirmadas", true);
        UI.actualizarBadge("confirmadas", 0);
        return;
      }

      tbody.innerHTML = citas.map(c => UI.plantillaFilaConfirmada(c)).join("");
      UI.toggleVacio("confirmadas", "table-confirmadas", false);
      UI.actualizarBadge("confirmadas", citas.length);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();
      console.log(`[CITAS] ${citas.length} citas CONFIRMADA cargadas.`);
    } catch (err) {
      UI.toggleLoader("confirmadas", false);
      console.error("[CITAS] Error cargando confirmadas:", err);
      Toasts.mostrar("error", "Error al cargar confirmadas", err.message || "Sin conexión.");
    }
  },

  /** Sección 5 – HISTORIAL → Tabla histórica (solo lectura) */
  async cargarHistorial() {
    console.log("[CITAS] Cargando HISTORIAL…");
    UI.toggleLoader("historial", true);
    UI.toggleVacio("historial", "table-historial", false);

    try {
      const citas = await API.getCitas(CONFIG.ESTADOS.HISTORIAL);
      Estado.citasLocales.historial = citas;

      const tbody = document.getElementById("tbody-historial");
      if (!tbody) return;

      UI.toggleLoader("historial", false);

      if (!citas.length) {
        UI.toggleVacio("historial", "table-historial", true);
        return;
      }

      tbody.innerHTML = citas.map(c => UI.plantillaFilaHistorial(c)).join("");
      UI.toggleVacio("historial", "table-historial", false);
      UI.actualizarTimestamp();

      if (window.lucide) window.lucide.createIcons();
      console.log(`[CITAS] ${citas.length} registros HISTORIAL cargados.`);
    } catch (err) {
      UI.toggleLoader("historial", false);
      console.error("[CITAS] Error cargando historial:", err);
      Toasts.mostrar("error", "Error al cargar historial", err.message || "Sin conexión.");
    }
  },

  /* ── ACCIÓN: Confirmar asignación de médico (Modal Asignar) ── */
  async confirmarAsignacion() {
    const id        = Estado.citaActivaId;
    const medicoId  = document.getElementById("select-medico")?.value;
    const fechaHora = document.getElementById("input-fecha-hora")?.value;

    if (!id) {
      Toasts.mostrar("warning", "Sin cita seleccionada", "Abre el modal desde una tarjeta.");
      return;
    }
    if (!medicoId) {
      Toasts.mostrar("warning", "Médico requerido", "Selecciona un médico antes de confirmar.");
      return;
    }

    const btn = document.getElementById("btn-confirm-asignar");
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader-2"></i> Coordinando…';
    if (window.lucide) window.lucide.createIcons();

    try {
      // El frontend NO envía el estado. El backend lo decide (FSM).
      const resultado = await API.patchCita(id, {
        medico_id: medicoId,
        fecha_hora: fechaHora || null,
      });

      Modales.cerrarAsignar();

      const sig = resultado?.proximoEstado || "";
      const msg = sig === "PENDIENTE_CARTA"
        ? "Cita SOAT enviada a auditoría (Trámites SOAT)."
        : "Cita coordinada exitosamente.";

      Toasts.mostrar("success", "¡Coordinación exitosa!", msg);
      await Citas.cargarParticulares();

    } catch (err) {
      console.error("[CITAS] Error confirmando asignación:", err);
      Toasts.mostrar("error", "Error al coordinar", err.message || "Sin conexión.");
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="check-circle-2"></i> Confirmar Coordinación';
      if (window.lucide) window.lucide.createIcons();
    }
  },

  /* ── ACCIÓN: Aprobar SOAT (Modal SOAT) ── */
  async aprobarSOAT() {
    const id      = Estado.soatActivaId;
    const numAuth = document.getElementById("input-auth-soat")?.value?.trim();

    if (!id) {
      Toasts.mostrar("warning", "Sin trámite seleccionado", "Abre el modal desde la tabla SOAT.");
      return;
    }
    if (!numAuth) {
      Toasts.mostrar("warning", "Número requerido", "Ingresa el número de autorización SOAT.");
      return;
    }

    const btn = document.getElementById("btn-confirm-soat");
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader-2"></i> Aprobando…';
    if (window.lucide) window.lucide.createIcons();

    try {
      // FSM: PENDIENTE_CARTA → CITA_COORDINADA (el backend decide)
      await API.patchCita(id, {
        numero_autorizacion: numAuth,
      });

      Modales.cerrarSOAT();
      Toasts.mostrar("success", "¡SOAT Aprobado!", `Autorización ${numAuth} registrada. Cita pasa a Coordinadas.`);
      await Citas.cargarSOAT();

    } catch (err) {
      console.error("[CITAS] Error aprobando SOAT:", err);
      Toasts.mostrar("error", "Error al aprobar SOAT", err.message || "Sin conexión.");
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="shield-check"></i> Aprobar SOAT';
      if (window.lucide) window.lucide.createIcons();
    }
  },
};

/* ════════════════════════════════════════════════════════════
   Modales – apertura, llenado y cierre
════════════════════════════════════════════════════════════ */
const Modales = {

  async abrirAsignar(cita) {
    Estado.citaActivaId = cita.id;

    document.getElementById("modal-dni").textContent          = cita.dni          || "—";
    document.getElementById("modal-nombre").textContent       = cita.nombre       || "—";
    document.getElementById("modal-especialidad").textContent = cita.especialidad || "—";
    document.getElementById("modal-tipo").textContent         = cita.tipo         || "—";

    const infoText = document.getElementById("modal-paciente-info");
    if (infoText) infoText.textContent = `Paciente: ${cita.nombre} · DNI: ${cita.dni}`;

    document.getElementById("input-fecha-hora").value = "";
    document.getElementById("textarea-obs").value     = "";

    await this.cargarMedicos(cita.especialidad);

    document.getElementById("modal-asignar").classList.remove("hidden");
    document.body.style.overflow = "hidden";

    console.log(`[MODAL] Asignar abierto → cita #${cita.id} (${cita.tipo})`);
  },

  cerrarAsignar() {
    document.getElementById("modal-asignar").classList.add("hidden");
    document.body.style.overflow = "";
    Estado.citaActivaId = null;
  },

  async cargarMedicos(especialidadFiltro) {
    const select = document.getElementById("select-medico");
    select.innerHTML = '<option value="">— Cargando médicos… —</option>';
    select.disabled  = true;

    try {
      const medicos = await API.getMedicos();
      if (!medicos.length) {
        select.innerHTML = '<option value="">— Sin médicos disponibles —</option>';
        return;
      }
      select.innerHTML = `<option value="">${CONFIG.MEDICO_PLACEHOLDER}</option>`;
      medicos.forEach(m => {
        const opt = document.createElement("option");
        opt.value       = m.id;
        opt.textContent = `${m.nombre_completo} – ${m.especialidad || ""}`;
        select.appendChild(opt);
      });
      console.log(`[MODAL] ${medicos.length} médicos cargados.`);
    } catch (err) {
      select.innerHTML = '<option value="">— Error al cargar médicos —</option>';
      console.error("[MODAL] Error cargando médicos:", err);
    } finally {
      select.disabled = false;
    }
  },

  abrirSOAT(tramite) {
    Estado.soatActivaId = tramite.id;

    document.getElementById("modal-soat-dni").textContent          = tramite.dni          || "—";
    document.getElementById("modal-soat-nombre").textContent       = tramite.nombre       || "—";
    document.getElementById("modal-soat-especialidad").textContent = tramite.especialidad || "—";
    document.getElementById("modal-soat-seguro").textContent       = tramite.seguro       || "SOAT";
    document.getElementById("modal-soat-info").textContent =
      `Trámite SOAT: ${tramite.nombre} · Cita #${tramite.id}`;

    document.getElementById("input-auth-soat").value  = "";
    document.getElementById("input-fecha-soat").value = new Date().toISOString().split("T")[0];

    document.getElementById("modal-soat").classList.remove("hidden");
    document.body.style.overflow = "hidden";

    console.log(`[MODAL] SOAT abierto → cita #${tramite.id}`);
  },

  cerrarSOAT() {
    document.getElementById("modal-soat").classList.add("hidden");
    document.body.style.overflow = "";
    Estado.soatActivaId = null;
  },
};

/* ════════════════════════════════════════════════════════════
   Toasts – notificaciones flotantes
════════════════════════════════════════════════════════════ */
const Toasts = {
  iconos: { success: "check-circle-2", error: "x-circle", warning: "alert-triangle", info: "info" },

  mostrar(tipo, titulo, mensaje) {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast--${tipo}`;
    toast.innerHTML = `
      <div class="toast__icon"><i data-lucide="${this.iconos[tipo] || "info"}"></i></div>
      <div class="toast__content">
        <p class="toast__title">${UI.esc(titulo)}</p>
        <p class="toast__msg">${UI.esc(mensaje)}</p>
      </div>`;

    container.appendChild(toast);
    if (window.lucide) window.lucide.createIcons();

    const timer = setTimeout(() => {
      toast.classList.add("fade-out");
      toast.addEventListener("animationend", () => toast.remove(), { once: true });
    }, CONFIG.TOAST_DURATION);

    toast.addEventListener("click", () => {
      clearTimeout(timer);
      toast.classList.add("fade-out");
      toast.addEventListener("animationend", () => toast.remove(), { once: true });
    });

    console.log(`[TOAST] ${tipo.toUpperCase()}: ${titulo} – ${mensaje}`);
  },
};

/* ════════════════════════════════════════════════════════════
   Init – registro de eventos y arranque
════════════════════════════════════════════════════════════ */
const Init = {

  registrarEventos() {

    /* Navegación sidebar */
    document.querySelectorAll(".nav-item[data-section]").forEach(btn => {
      btn.addEventListener("click", () => Navegacion.irA(btn.dataset.section));
    });

    /* Sidebar mobile */
    document.getElementById("btn-hamburger")
      ?.addEventListener("click", () => Navegacion.abrirSidebar());
    document.getElementById("sidebar-overlay")
      ?.addEventListener("click", () => Navegacion.cerrarSidebar());

    /* Recargas individuales */
    const recargas = {
      "btn-reload-particulares": () => Citas.cargarParticulares(),
      "btn-reload-soat":         () => Citas.cargarSOAT(),
      "btn-reload-coordinadas":  () => Citas.cargarCoordinadas(),
      "btn-reload-confirmadas":  () => Citas.cargarConfirmadas(),
      "btn-reload-historial":    () => Citas.cargarHistorial(),
    };
    Object.entries(recargas).forEach(([id, fn]) => {
      document.getElementById(id)?.addEventListener("click", async function () {
        this.classList.add("spinning");
        await fn();
        this.classList.remove("spinning");
      });
    });

    /* Actualizar Todo */
    document.getElementById("btn-refresh-all")?.addEventListener("click", async function () {
      this.classList.add("spinning");
      Toasts.mostrar("info", "Actualizando…", "Recargando todos los módulos.");
      await Promise.allSettled([
        Citas.cargarParticulares(),
        Citas.cargarSOAT(),
        Citas.cargarCoordinadas(),
        Citas.cargarConfirmadas(),
        Citas.cargarHistorial(),
        API.verificarConexion(),
      ]);
      this.classList.remove("spinning");
      Toasts.mostrar("success", "Todo actualizado", "Datos sincronizados con el servidor.");
    });

    /* Modal Asignar */
    document.getElementById("btn-close-asignar")
      ?.addEventListener("click", () => Modales.cerrarAsignar());
    document.getElementById("btn-cancel-asignar")
      ?.addEventListener("click", () => Modales.cerrarAsignar());
    document.getElementById("btn-confirm-asignar")
      ?.addEventListener("click", () => Citas.confirmarAsignacion());
    document.getElementById("modal-asignar")
      ?.addEventListener("click", e => { if (e.target === e.currentTarget) Modales.cerrarAsignar(); });

    /* Modal SOAT */
    document.getElementById("btn-close-soat")
      ?.addEventListener("click", () => Modales.cerrarSOAT());
    document.getElementById("btn-cancel-soat")
      ?.addEventListener("click", () => Modales.cerrarSOAT());
    document.getElementById("btn-confirm-soat")
      ?.addEventListener("click", () => Citas.aprobarSOAT());
    document.getElementById("modal-soat")
      ?.addEventListener("click", e => { if (e.target === e.currentTarget) Modales.cerrarSOAT(); });

    /* Escape cierra cualquier modal */
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { Modales.cerrarAsignar(); Modales.cerrarSOAT(); }
    });

    /* Soporte */
    document.querySelector(".btn-support")?.addEventListener("click", () => {
      Toasts.mostrar("info", "Soporte Técnico", "Contacte a soporte@clinicasantaana.pe · interno 201.");
    });

    /* ── Búsqueda reactiva por DNI en cada sección ── */
    const buscadores = [
      "search-particulares-dni",
      "search-soat-dni",
      "search-coordinadas-dni",
      "search-confirmadas-dni",
      "search-historial-dni",
    ];
    buscadores.forEach(inputId => {
      const seccion = inputId.replace("search-", "").replace("-dni", "");
      document.getElementById(inputId)?.addEventListener("input", e => {
        UI.filtrarPorDni(seccion, e.target.value);
      });
    });

    console.log("[INIT] Event listeners registrados.");
  },

  async arrancar() {
    console.log("[INIT] Iniciando Dashboard Clínica Santa Ana v3.0.0…");

    if (window.lucide) {
      window.lucide.createIcons();
      console.log("[INIT] Lucide inicializado.");
    }

    this.registrarEventos();
    await API.verificarConexion();
    Navegacion.irA("particulares");

    console.log("[INIT] Dashboard listo.");
  },
};

/* ════════════════════════════════════════════════════════════
   ARRANQUE
════════════════════════════════════════════════════════════ */
document.addEventListener("DOMContentLoaded", () => {
  Init.arrancar().catch(err => {
    console.error("[INIT] Error crítico:", err);
  });
});