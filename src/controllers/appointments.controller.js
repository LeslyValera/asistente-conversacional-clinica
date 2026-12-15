const transaccion = require("../repositories/transaction");
const citasRepository = require("../repositories/appointments.repository");
const medicosRepository = require("../repositories/doctors.repository");
const especialidadesRepository = require("../repositories/specialties.repository");
const auditLogsRepository = require("../repositories/audit-logs.repository");
const reportsRepository = require("../repositories/reports.repository");
const citaService = require("../services/appointment.service");
const notificaciones = require("../services/appointment-notification.service");
const whatsappService = require("../services/whatsapp.service");
const pacienteIdentidadService = require("../services/patient-identity.service");
const auditoriaService = require("../services/audit.service");
const incidenciasService = require("../services/incidents.service");
const especialidadesService = require("../services/specialties.service");
const citaRegistroService = require("../services/appointment-registration.service");
const fechas = require("../utils/dates");

const { parsearFechaHora, horarioLibre, validarMedicoActivo, dniDeContacto, MENSAJE_HORARIO_OCUPADO } = citaService;

const ESTADOS_EDITABLES = [
  "PENDIENTE_COORDINACION",
  "PENDIENTE_CARTA",
  "PENDIENTE_APROBACION_CARTA",
  "PENDIENTE_ELECCION_PAGO",
  "PENDIENTE_PAGO",
  "CITA_COORDINADA",
];

function datosNuevaCita(body) {
  return {
    dni: body.dni ? String(body.dni).replace(/[^0-9]/g, "") : "",
    nombres: body.nombres,
    apellidos: body.apellidos,
    fechaNacimiento: body.fecha_nacimiento,
    esMenorEdad: Boolean(body.es_menor_edad),
    dniApoderado: body.dni_apoderado ? String(body.dni_apoderado).replace(/[^0-9]/g, "") : null,
    telefono: body.telefono,
    nombreEspecialidad: body.nombre_especialidad,
    tipoPaciente: body.tipo_paciente,
    preferenciaHoraria: body.preferencia_horaria,
    numeroPoliza: body.numero_poliza,
    placaVehiculo: body.placa_vehiculo,
    companiaSeguro: body.compania_seguro,
    fechaOrdenMedica: body.fecha_orden_medica,
  };
}

async function avisarPaciente(cita, dniPaciente, enviar) {
  const telefono = await pacienteIdentidadService.obtenerTelefonoMasReciente(dniDeContacto(cita, dniPaciente));
  if (telefono) enviar(telefono);
}

async function cambiarEstadoFinal(req, res, estadoRequerido, estadoNuevo, notificacionTipo) {
  const { id } = req.params;
  const tx = await transaccion.abrir();
  try {
    await tx.iniciar();

    const cita = await citasRepository.buscarConPacienteParaActualizar(id, tx.db);
    if (!cita) {
      await tx.revertir();
      return res.status(404).json({ error: "Cita no encontrada." });
    }
    if (cita.fecha_cita && cita.fecha_cita > fechas.hoyLima()) {
      await tx.revertir();
      return res.status(400).json({
        error: `La cita es el ${fechas.formatFechaLarga(cita.fecha_cita)}; solo se puede marcar desde ese día.`,
      });
    }
    if (cita.estado_cita !== estadoRequerido) {
      await tx.revertir();
      return res.status(400).json({
        error: `Solo se puede marcar "${estadoNuevo}" desde "${estadoRequerido}". Estado actual: "${cita.estado_cita}".`,
      });
    }

    await citasRepository.cambiarEstado(id, estadoNuevo, tx.db);

    await auditoriaService.registrar(tx.db, {
      tipo: `MARCAR_${estadoNuevo}`,
      usuario: req.usuario,
      dni: cita.dni,
      idCita: id,
      mensaje: `Cita #${id} marcada como ${estadoNuevo} por ${req.usuario?.nombre || "sistema"}`,
      estadoAnterior: estadoRequerido,
      estadoNuevo,
    });

    await tx.confirmar();

    if (notificacionTipo) {
      await avisarPaciente(cita, cita.dni, (telefono) =>
        notificaciones.enviarAsync(notificacionTipo, {
          telefono,
          nombres: cita.nombres,
          nombre_especialidad: cita.nombre_especialidad,
          tarifa_aplicada: cita.tarifa_aplicada,
          fecha_cita: cita.fecha_cita,
          hora_inicio: cita.hora_inicio_cita,
          dni: cita.dni,
        }),
      );
    }

    return res.status(200).json({ success: true, proximoEstado: estadoNuevo });
  } catch (err) {
    await tx.revertir();
    console.error("[cambiarEstadoFinal]", err.message);
    return res.status(500).json({ error: "Error interno de base de datos." });
  } finally {
    tx.liberar();
  }
}

const citasController = {
  async registrarPacienteCita(req, res) {
    const datos = datosNuevaCita(req.body.args || req.body);
    const errorValidacion = citaRegistroService.validarDatosBasicos(datos);
    if (errorValidacion) return res.status(400).json({ error: errorValidacion });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();
      const cita = await citaRegistroService.registrarNuevaCita(tx.db, datos);
      await tx.confirmar();
      return res.status(201).json({ success: true, citaId: cita.id, estadoAsignado: cita.estado });
    } catch (err) {
      await tx.revertir();
      console.error("[registrarPacienteCita]", err.message);
      await incidenciasService.desdeError(err, {
        pasoSesion: "registro_cita_voz",
        dni: datos.dni || null,
        telefono: citaRegistroService.normalizarTelefono(datos.telefono),
      });
      return res.status(400).json({ error: err.message });
    } finally {
      tx.liberar();
    }
  },

  async coordinarCita(req, res) {
    const { id } = req.params;
    const id_medico = req.body.medico_id || req.body.id_medico || null;
    const medico_nombre_manual = req.body.medico_nombre_manual?.trim() || null;
    const fecha_hora = req.body.fecha_hora || null;
    const observaciones = req.body.observaciones || null;

    if ((!id_medico && !medico_nombre_manual) || !fecha_hora) {
      return res.status(400).json({ error: "Se requiere médico (id o nombre) y fecha_hora para coordinar." });
    }

    const { fecha_cita, hora_inicio, hora_fin } = parsearFechaHora(fecha_hora);
    if (!fecha_cita) {
      return res.status(400).json({ error: "El formato de fecha_hora no es válido." });
    }
    if (fechas.esFechaHoraPasada(fecha_hora)) {
      return res.status(400).json({ error: "No se puede coordinar una cita en una fecha u hora que ya pasó." });
    }

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const cita = await citasRepository.buscarParaCoordinar(id, tx.db);
      if (!cita) {
        await tx.revertir();
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      const errorEspecialidad = await especialidadesService.validarFechaAtencion(tx.db, cita.id_especialidad, fecha_cita);
      if (errorEspecialidad) {
        await tx.revertir();
        return res.status(400).json({ error: errorEspecialidad });
      }

      if (cita.estado_cita !== "PENDIENTE_COORDINACION" && cita.estado_cita !== "PENDIENTE_CARTA") {
        await tx.revertir();
        return res.status(400).json({
          error: `Solo se puede coordinar desde PENDIENTE_COORDINACION o PENDIENTE_CARTA. Estado actual: "${cita.estado_cita}".`,
        });
      }

      const errorMedico = await validarMedicoActivo(tx.db, id_medico);
      if (errorMedico) {
        await tx.revertir();
        return res.status(400).json({ error: errorMedico });
      }

      if (id_medico && !(await horarioLibre(tx.db, { idMedico: id_medico, fechaCita: fecha_cita, horaInicio: hora_inicio, excluirId: id }))) {
        await tx.revertir();
        return res.status(409).json({ error: MENSAJE_HORARIO_OCUPADO });
      }

      const esParticular = cita.estado_cita === "PENDIENTE_COORDINACION";
      const proximoEstado = esParticular ? "PENDIENTE_ELECCION_PAGO" : "PENDIENTE_APROBACION_CARTA";
      const notificacion = esParticular ? "preguntar_canal_pago" : "coordinada_pendiente_carta";

      await citasRepository.coordinar(
        {
          id,
          estado: proximoEstado,
          idMedico: id_medico,
          fechaCita: fecha_cita,
          horaInicio: hora_inicio,
          horaFin: hora_fin,
          observaciones: medico_nombre_manual
            ? `Médico externo: ${medico_nombre_manual}${observaciones ? `\n${observaciones}` : ""}`
            : observaciones,
          coordinadoPor: req.usuario?.id || null,
          companiaSeguro: req.body.compania_seguro || null,
          numeroPoliza: req.body.numero_poliza || null,
          placaVehiculo: req.body.placa_vehiculo || null,
        },
        tx.db,
      );

      await auditoriaService.registrar(tx.db, {
        tipo: "COORDINAR_CITA",
        usuario: req.usuario,
        dni: cita.dni,
        idCita: id,
        mensaje: `Cita #${id} coordinada por ${req.usuario?.nombre || "sistema"} (Secretaria)`,
        estadoAnterior: cita.estado_cita,
        estadoNuevo: proximoEstado,
      });

      const resumenMedico = id_medico ? await medicosRepository.buscarResumen(id_medico, tx.db) : null;
      const medico = resumenMedico ? `${resumenMedico.nombres} ${resumenMedico.apellidos}` : medico_nombre_manual;

      await tx.confirmar();

      await avisarPaciente(cita, cita.dni, (telefono) =>
        notificaciones.enviarAsync(notificacion, {
          telefono,
          nombres: cita.nombres,
          medico,
          nombre_especialidad: cita.nombre_especialidad,
          tarifa_aplicada: cita.tarifa_aplicada,
          fecha_cita,
          hora_inicio,
          dni: cita.dni,
        }),
      );

      return res.status(200).json({ success: true, proximoEstado });
    } catch (err) {
      await tx.revertir();
      console.error("[coordinarCita]", err.message);
      return res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      tx.liberar();
    }
  },

  async aprobarCartaSeguro(req, res) {
    const { id } = req.params;
    const { numero_autorizacion } = req.body;

    if (!numero_autorizacion || !numero_autorizacion.trim()) {
      return res.status(400).json({ error: "Se requiere el número de autorización de la carta." });
    }

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const cita = await citasRepository.buscarConPacienteParaActualizar(id, tx.db);
      if (!cita) {
        await tx.revertir();
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      if (cita.estado_cita !== "PENDIENTE_APROBACION_CARTA") {
        await tx.revertir();
        return res.status(400).json({
          error: `Solo se puede aprobar la carta desde PENDIENTE_APROBACION_CARTA. Estado actual: "${cita.estado_cita}".`,
        });
      }

      await citasRepository.aprobarCarta(
        { id, numeroAutorizacion: numero_autorizacion.trim(), aprobadoPor: req.usuario?.id || null },
        tx.db,
      );

      await auditoriaService.registrar(tx.db, {
        tipo: "APROBAR_CARTA_SEGURO",
        usuario: req.usuario,
        dni: cita.dni,
        idCita: id,
        mensaje: `Carta de garantía aprobada para cita #${id} por ${req.usuario?.nombre || "sistema"} (Administración)`,
        estadoAnterior: cita.estado_cita,
        estadoNuevo: "CITA_COORDINADA",
      });

      await tx.confirmar();

      await avisarPaciente(cita, cita.dni, (telefono) =>
        notificaciones.enviarAsync("carta_aprobada", {
          telefono,
          nombres: cita.nombres,
          medico: cita.medico_nombre,
          nombre_especialidad: cita.nombre_especialidad,
          tarifa_aplicada: cita.tarifa_aplicada,
          fecha_cita: cita.fecha_cita,
          hora_inicio: cita.hora_inicio_cita,
          dni: cita.dni,
        }),
      );

      return res.status(200).json({ success: true, proximoEstado: "CITA_COORDINADA" });
    } catch (err) {
      await tx.revertir();
      console.error("[aprobarCartaSeguro]", err.message);
      return res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      tx.liberar();
    }
  },

  async rechazarCartaSeguro(req, res) {
    const { id } = req.params;
    const { motivo_rechazo } = req.body;

    if (!motivo_rechazo || !motivo_rechazo.trim()) {
      return res.status(400).json({ error: "Debe indicar el motivo del rechazo." });
    }
    const motivo = motivo_rechazo.trim();

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const cita = await citasRepository.buscarParaRechazo(id, tx.db);
      if (!cita) {
        await tx.revertir();
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      if (cita.estado_cita !== "PENDIENTE_APROBACION_CARTA") {
        await tx.revertir();
        return res.status(400).json({
          error: `Solo se puede rechazar desde PENDIENTE_APROBACION_CARTA. Estado actual: "${cita.estado_cita}".`,
        });
      }

      await citasRepository.rechazarCarta({ id, motivo }, tx.db);

      await auditoriaService.registrar(tx.db, {
        tipo: "RECHAZAR_CARTA_SEGURO",
        usuario: req.usuario,
        dni: cita.dni_paciente,
        idCita: id,
        mensaje: `Carta de garantía rechazada para cita #${id}: ${motivo}`,
        estadoAnterior: cita.estado_cita,
        estadoNuevo: "CANCELADO",
      });

      await tx.confirmar();

      await avisarPaciente(cita, cita.dni_paciente, (telefono) =>
        whatsappService
          .enviar(
            telefono,
            `⚠️ Hola ${cita.nombres}, lamentamos informarte que tu carta de garantía no fue aprobada.\n\n` +
              `Motivo: ${motivo}\n\n` +
              `Puedes contactarnos al (044) 284331 para más información o reagendar como paciente particular.`,
          )
          .catch(() => {}),
      );

      return res.status(200).json({ success: true, message: "Carta rechazada. El paciente ha sido notificado." });
    } catch (err) {
      await tx.revertir();
      console.error("[rechazarCartaSeguro]", err.message);
      return res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      tx.liberar();
    }
  },

  async marcarAtendido(req, res) {
    return cambiarEstadoFinal(req, res, "CITA_COORDINADA", "CONFIRMADA", null);
  },

  async marcarNoAsistio(req, res) {
    return cambiarEstadoFinal(req, res, "CITA_COORDINADA", "NO_ASISTIO", "no_asistio");
  },

  async confirmarPagoPresencial(req, res) {
    const { id } = req.params;
    try {
      const cita = await citasRepository.confirmarPagoPresencial({ id, confirmadoPor: req.usuario?.id || null });
      if (!cita) {
        return res.status(409).json({
          error: "La cita no existe, no está coordinada, es SOAT o ya tiene el pago registrado.",
        });
      }

      await auditLogsRepository.registrar({
        tipo: "PAGO_PRESENCIAL_CONFIRMADO",
        idUsuario: req.usuario?.id,
        dni: cita.dni_paciente,
        idCita: id,
        mensaje: `Pago presencial confirmado para cita #${id}`,
      });

      return res.status(200).json({ success: true, mensaje: "Pago presencial registrado." });
    } catch (err) {
      console.error("[confirmarPagoPresencial]", err.message);
      return res.status(500).json({ error: "Error interno." });
    }
  },

  async editarCita(req, res) {
    const { id } = req.params;
    const { medico_id, fecha_hora, observaciones } = req.body;
    const { fecha_cita, hora_inicio, hora_fin } = parsearFechaHora(fecha_hora);

    if (fecha_hora && !fecha_cita) {
      return res.status(400).json({ error: "El formato de fecha_hora no es válido." });
    }
    if (fecha_cita && fechas.esFechaHoraPasada(fecha_hora)) {
      return res.status(400).json({ error: "No se puede mover la cita a una fecha u hora que ya pasó." });
    }

    try {
      const actual = await citasRepository.buscarParaEditar(id);
      if (!actual) {
        return res.status(404).json({ error: "Cita no encontrada." });
      }
      if (!ESTADOS_EDITABLES.includes(actual.estado_cita)) {
        return res.status(400).json({ error: `No se puede editar una cita en estado "${actual.estado_cita}".` });
      }

      const errorMedico = await validarMedicoActivo(undefined, medico_id);
      if (errorMedico) {
        return res.status(400).json({ error: errorMedico });
      }

      const errorEspecialidad = await especialidadesService.validarFechaAtencion(undefined, actual.id_especialidad, fecha_cita);
      if (errorEspecialidad) {
        return res.status(400).json({ error: errorEspecialidad });
      }

      const medicoFinal = medico_id || actual.id_medico;
      const fechaFinal = fecha_cita || actual.fecha_cita;
      const horaFinal = hora_inicio || actual.hora_inicio_cita;
      if (
        medicoFinal &&
        fechaFinal &&
        horaFinal &&
        !(await horarioLibre(undefined, { idMedico: medicoFinal, fechaCita: fechaFinal, horaInicio: horaFinal, excluirId: id }))
      ) {
        return res.status(409).json({ error: MENSAJE_HORARIO_OCUPADO });
      }

      const observacionesLimpias = observaciones?.trim() || null;
      await citasRepository.reprogramar({
        id,
        idMedico: medico_id,
        fechaCita: fecha_cita,
        horaInicio: hora_inicio,
        horaFin: hora_fin,
        observaciones: observacionesLimpias,
      });

      await auditLogsRepository.registrar({
        tipo: "EDITAR_CITA",
        idUsuario: req.usuario?.id,
        dni: actual.dni_paciente,
        idCita: id,
        mensaje: `Cita #${id} editada por ${req.usuario?.nombre || "sistema"}. Obs: ${observacionesLimpias || "N/A"}`,
      });

      const reprogramada = Boolean(
        actual.fecha_cita &&
          ((medico_id && Number(medico_id) !== actual.id_medico) ||
            (fecha_cita && fecha_cita !== actual.fecha_cita) ||
            (hora_inicio && hora_inicio !== String(actual.hora_inicio_cita).slice(0, 5))),
      );

      if (reprogramada) {
        const resumenMedico = medicoFinal ? await medicosRepository.buscarResumen(medicoFinal) : null;
        await avisarPaciente(actual, actual.dni_paciente, (telefono) =>
          notificaciones.enviarAsync("reprogramada", {
            telefono,
            nombres: actual.nombres,
            nombre_especialidad: actual.nombre_especialidad,
            fecha_cita: fechaFinal,
            hora_inicio: horaFinal,
            medico: resumenMedico ? `${resumenMedico.nombres} ${resumenMedico.apellidos}` : null,
          }),
        );
      }

      return res.status(200).json({ success: true, mensaje: "Cita actualizada.", pacienteNotificado: reprogramada });
    } catch (err) {
      console.error("[editarCita]", err.message);
      return res.status(500).json({ error: "Error interno al editar la cita." });
    }
  },

  async eliminarCita(req, res) {
    const { id } = req.params;
    const { motivo } = req.body;

    if (!motivo || motivo.trim().length < 5) {
      return res.status(400).json({ error: "Debes indicar un motivo de al menos 5 caracteres para eliminar la cita." });
    }

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const cita = await citaService.cancelarCita(tx.db, { id, motivo: motivo.trim(), usuario: req.usuario });
      if (!cita) {
        await tx.revertir();
        return res.status(404).json({ error: "La cita no existe, ya fue cancelada o ya terminó (atendida o no asistió)." });
      }

      await tx.confirmar();

      await avisarPaciente(cita, cita.dni_paciente, (telefono) =>
        whatsappService
          .enviar(
            telefono,
            `Hola ${cita.nombres}, te informamos que tu cita en la Clínica Fátima ha sido cancelada.\n\n` +
              `📋 Motivo: ${motivo.trim()}\n\n` +
              `Si deseas reagendar, escríbenos a este mismo número o comunícate al (044) 284331.`,
          )
          .catch(() => {}),
      );

      return res.status(200).json({ success: true, mensaje: "Cita cancelada correctamente." });
    } catch (err) {
      await tx.revertir();
      console.error("[eliminarCita]", err.message);
      return res.status(500).json({ error: "Error interno al eliminar la cita." });
    } finally {
      tx.liberar();
    }
  },

  async obtenerCitas(req, res) {
    try {
      return res.status(200).json(await citasRepository.listar({ estado: req.query.estado }));
    } catch (err) {
      console.error("[obtenerCitas]", err.message);
      return res.status(500).json({ error: "Error al consultar citas." });
    }
  },

  async obtenerMedicos(req, res) {
    try {
      return res.status(200).json(await medicosRepository.listarActivos({ especialidad: req.query.especialidad }));
    } catch (err) {
      console.error("[obtenerMedicos]", err.message);
      return res.status(500).json({ error: "Error al obtener médicos." });
    }
  },

  async obtenerLogs(req, res) {
    try {
      const { tipo, limite } = req.query;
      const max = Math.min(parseInt(limite) || 200, 500);
      return res.status(200).json(await auditLogsRepository.listar({ tipo, max }));
    } catch (err) {
      console.error("[obtenerLogs]", err.message);
      return res.status(500).json({ error: "Error al consultar logs." });
    }
  },

  async obtenerReportes(req, res) {
    try {
      const [resumen, porEspecialidad, porCanal, porTipo, porMes] = await Promise.all([
        reportsRepository.resumenGeneral(),
        reportsRepository.porEspecialidad(),
        reportsRepository.porCanal(),
        reportsRepository.porTipoPaciente(),
        reportsRepository.porMes(),
      ]);
      return res.status(200).json({ resumen, porEspecialidad, porCanal, porTipo, porMes: porMes.reverse() });
    } catch (err) {
      console.error("[obtenerReportes]", err.message);
      return res.status(500).json({ error: "Error al generar reportes." });
    }
  },

  async obtenerEspecialidades(req, res) {
    try {
      const incluirInactivas = req.query.incluir_inactivas === "1";
      return res.status(200).json(await especialidadesRepository.listarCatalogo({ incluirInactivas }));
    } catch (err) {
      console.error("[obtenerEspecialidades]", err.message);
      return res.status(500).json({ error: "Error al consultar especialidades." });
    }
  },

  async registrarCitaManual(req, res) {
    const datos = datosNuevaCita(req.body);
    const errorValidacion = citaRegistroService.validarDatosBasicos(datos);
    if (errorValidacion) return res.status(400).json({ error: errorValidacion });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();
      const cita = await citaRegistroService.registrarNuevaCita(tx.db, datos);
      await auditoriaService.registrar(tx.db, {
        tipo: "REGISTRO_CITA_MANUAL",
        usuario: req.usuario,
        dni: datos.dni,
        idCita: cita.id,
        mensaje: `Cita #${cita.id} registrada manualmente por ${req.usuario?.nombre || "sistema"} (Secretaria)`,
        estadoAnterior: null,
        estadoNuevo: cita.estado,
      });
      await tx.confirmar();
      return res.status(201).json({ success: true, citaId: cita.id, estadoAsignado: cita.estado });
    } catch (err) {
      await tx.revertir();
      console.error("[registrarCitaManual]", err.message);
      return res.status(400).json({ error: err.message });
    } finally {
      tx.liberar();
    }
  },
};

module.exports = citasController;
