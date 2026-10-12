const transaccion = require("../repositories/transaction");
const medicosRepository = require("../repositories/doctors.repository");
const reasignacionRepository = require("../repositories/reassignment.repository");
const especialidadesRepository = require("../repositories/specialties.repository");
const whatsappService = require("../services/whatsapp.service");
const pacienteIdentidadService = require("../services/patient-identity.service");
const auditoriaService = require("../services/audit.service");
const incidenciasService = require("../services/incidents.service");
const especialidadesService = require("../services/specialties.service");
const citaService = require("../services/appointment.service");
const fechas = require("../utils/dates");

const { parsearFechaHora, horarioLibre, validarMedicoActivo, dniDeContacto, MENSAJE_HORARIO_OCUPADO } = citaService;

const REGIMENES = ["FIJO", "REQUERIMIENTO"];
const MOTIVO_CANCELACION_CLINICA = "Cancelada por la clínica: médico no disponible";

const NOMBRE_REGEX = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .-]+$/;
const CMP_REGEX = /^\d{1,10}$/;
const TELEFONO_REGEX = /^[0-9+()\s-]+$/;

function limpiarTexto(valor) {
  if (valor === undefined || valor === null) return "";
  return String(valor).trim().replace(/\s+/g, " ");
}

function opcional(valor) {
  const v = limpiarTexto(valor);
  return v === "" ? null : v;
}

function validarDatosMedico(body) {
  const datos = {
    nombres: limpiarTexto(body.nombres),
    apellidos: limpiarTexto(body.apellidos),
    id_especialidad: parseInt(body.id_especialidad, 10),
    regimen_medico: limpiarTexto(body.regimen_medico).toUpperCase(),
    cmp: opcional(body.cmp),
    telefono_contacto: opcional(body.telefono_contacto),
  };

  for (const [campo, etiqueta] of [
    ["nombres", "Los nombres"],
    ["apellidos", "Los apellidos"],
  ]) {
    const v = datos[campo];
    if (!v) return { error: `${etiqueta} son obligatorios.` };
    if (v.length < 2 || v.length > 100) return { error: `${etiqueta} deben tener entre 2 y 100 caracteres.` };
    if (!NOMBRE_REGEX.test(v)) return { error: `${etiqueta} solo pueden contener letras y espacios.` };
  }

  if (!Number.isInteger(datos.id_especialidad) || datos.id_especialidad <= 0)
    return { error: "Debes seleccionar una especialidad." };

  if (!REGIMENES.includes(datos.regimen_medico)) return { error: "El régimen debe ser FIJO o REQUERIMIENTO." };

  if (datos.cmp && !CMP_REGEX.test(datos.cmp)) return { error: "El CMP debe contener solo números (máximo 10 dígitos)." };

  if (datos.telefono_contacto) {
    const digitos = datos.telefono_contacto.replace(/\D/g, "");
    if (
      !TELEFONO_REGEX.test(datos.telefono_contacto) ||
      datos.telefono_contacto.length > 20 ||
      digitos.length < 6 ||
      digitos.length > 15
    )
      return { error: "El teléfono de contacto no es válido (6 a 15 dígitos)." };
  }

  return { datos };
}

function mensajeCmpDuplicado(cmp, medico) {
  return `El CMP ${cmp} ya está registrado para el Dr(a). ${medico.nombres} ${medico.apellidos}.`;
}

async function buscarCmpDuplicado(db, cmp, excluirId = null) {
  if (!cmp) return null;
  return medicosRepository.buscarPorCmp(cmp, excluirId, db);
}

async function notificarPaciente(cita, mensaje, { contexto }) {
  try {
    const telefono = await pacienteIdentidadService.obtenerTelefonoMasReciente(dniDeContacto(cita, cita.dni_paciente));
    if (!telefono) {
      await incidenciasService.sinContacto({ contexto, dni: cita.dni_paciente, idCita: cita.id });
      return false;
    }
    return Boolean(await whatsappService.enviar(telefono, mensaje));
  } catch (err) {
    await incidenciasService.desdeError(err, { pasoSesion: contexto, dni: cita.dni_paciente });
    return false;
  }
}

function mensajeEnvioReasignacion(cita) {
  return (
    `Hola, ${cita.nombres}. Te informamos que el Dr(a). ${cita.medico_apellidos} no podrá atenderte ` +
    `en tu cita de ${cita.nombre_especialidad} del ${fechas.formatFechaLarga(cita.fecha_cita)} a las ` +
    `${fechas.formatHora12(cita.hora_inicio_cita)}. Tu cita se mantiene registrada y nuestro personal te ` +
    `asignará una nueva fecha, que te confirmaremos por este medio. Disculpa las molestias. ` +
    `Para cualquier consulta, llámanos al (044) 284331.`
  );
}

async function marcarParaReasignacion(db, cita, usuario) {
  await reasignacionRepository.marcarParaReasignacion(cita.id, db);

  await auditoriaService.registrar(db, {
    tipo: "CITA_ENVIADA_REASIGNACION",
    usuario,
    dni: cita.dni_paciente,
    idCita: cita.id,
    mensaje:
      `Cita #${cita.id} enviada a reasignación por ${usuario?.nombre || "sistema"}. ` +
      `Médico: Dr(a). ${cita.medico_nombres} ${cita.medico_apellidos} (#${cita.id_medico}), ` +
      `fecha: ${cita.fecha_cita} ${cita.hora_inicio_cita}`,
    estadoAnterior: cita.estado_cita,
    estadoNuevo: "PENDIENTE_REASIGNACION",
  });
}

async function cambiarEstadoMedico(req, res, activar) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

  const tx = await transaccion.abrir();
  try {
    await tx.iniciar();

    const medico = await medicosRepository.bloquearParaCambioEstado(id, tx.db);
    if (!medico) {
      await tx.revertir();
      return res.status(404).json({ error: "Médico no encontrado." });
    }
    if (medico.activo === activar) {
      await tx.revertir();
      return res.status(409).json({ error: `El médico ya está ${activar ? "activo" : "inhabilitado"}.` });
    }

    await medicosRepository.cambiarActivo(id, activar, tx.db);
    const totalCitas = await reasignacionRepository.contarCitasFuturasDeMedico(id, tx.db);

    await auditoriaService.registrar(tx.db, {
      tipo: activar ? "MEDICO_REHABILITADO" : "MEDICO_INHABILITADO",
      usuario: req.usuario,
      mensaje:
        `Dr(a). ${medico.nombres} ${medico.apellidos} (#${id}) ${activar ? "rehabilitado" : "inhabilitado"} ` +
        `por ${req.usuario?.nombre || "sistema"}.` +
        (activar ? "" : ` Citas futuras programadas: ${totalCitas}.`),
      estadoAnterior: activar ? "INACTIVO" : "ACTIVO",
      estadoNuevo: activar ? "ACTIVO" : "INACTIVO",
    });

    await tx.confirmar();
    return res.status(200).json({ success: true, activo: activar, citasFuturas: totalCitas });
  } catch (err) {
    await tx.revertir();
    console.error("[medicos.cambiarEstado]", err.message);
    return res.status(500).json({ error: "Error interno al cambiar el estado del médico." });
  } finally {
    tx.liberar();
  }
}

const medicosController = {
  async listarGestion(req, res) {
    const { estado = "activos", id_especialidad, q } = req.query;
    try {
      const medicos = await medicosRepository.listarGestion({
        estado,
        idEspecialidad: id_especialidad ? parseInt(id_especialidad, 10) : null,
        busqueda: limpiarTexto(q),
      });
      return res.status(200).json(medicos);
    } catch (err) {
      console.error("[medicos.listarGestion]", err.message);
      return res.status(500).json({ error: "Error al consultar médicos." });
    }
  },

  async crear(req, res) {
    const { datos, error } = validarDatosMedico(req.body);
    if (error) return res.status(400).json({ error });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const especialidad = await especialidadesRepository.obtenerNombreYEstado(datos.id_especialidad, tx.db);
      if (!especialidad) {
        await tx.revertir();
        return res.status(400).json({ error: "La especialidad seleccionada no existe." });
      }
      if (!especialidad.activo) {
        await tx.revertir();
        return res.status(400).json({ error: "La especialidad seleccionada está inhabilitada." });
      }

      const duplicado = await buscarCmpDuplicado(tx.db, datos.cmp);
      if (duplicado) {
        await tx.revertir();
        return res.status(409).json({ error: mensajeCmpDuplicado(datos.cmp, duplicado) });
      }

      const medico = await medicosRepository.crear(datos, tx.db);

      await auditoriaService.registrar(tx.db, {
        tipo: "MEDICO_CREADO",
        usuario: req.usuario,
        mensaje:
          `Médico #${medico.id} creado por ${req.usuario?.nombre || "sistema"}. ` +
          `Valores: ${JSON.stringify({ ...datos, especialidad: especialidad.nombre_especialidad })}`,
        estadoNuevo: "ACTIVO",
        estadoHttp: 201,
      });

      await tx.confirmar();
      return res.status(201).json({ success: true, medico });
    } catch (err) {
      await tx.revertir();
      if (err.code === "23505") {
        return res.status(409).json({ error: `El CMP ${datos.cmp} ya está registrado.` });
      }
      console.error("[medicos.crear]", err.message);
      return res.status(500).json({ error: "Error interno al crear el médico." });
    } finally {
      tx.liberar();
    }
  },

  async editar(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const { datos, error } = validarDatosMedico(req.body);
    if (error) return res.status(400).json({ error });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const antes = await medicosRepository.bloquearParaEditar(id, tx.db);
      if (!antes) {
        await tx.revertir();
        return res.status(404).json({ error: "Médico no encontrado." });
      }

      const especialidad = await especialidadesRepository.obtenerEstado(datos.id_especialidad, tx.db);
      if (!especialidad) {
        await tx.revertir();
        return res.status(400).json({ error: "La especialidad seleccionada no existe." });
      }
      if (!especialidad.activo && antes.id_especialidad !== datos.id_especialidad) {
        await tx.revertir();
        return res.status(400).json({ error: "La especialidad seleccionada está inhabilitada." });
      }

      const duplicado = await buscarCmpDuplicado(tx.db, datos.cmp, id);
      if (duplicado) {
        await tx.revertir();
        return res.status(409).json({ error: mensajeCmpDuplicado(datos.cmp, duplicado) });
      }

      await medicosRepository.actualizar(id, datos, tx.db);

      const cambiosAntes = {};
      const cambiosDespues = {};
      for (const campo of Object.keys(datos)) {
        if (String(antes[campo] ?? "") !== String(datos[campo] ?? "")) {
          cambiosAntes[campo] = antes[campo];
          cambiosDespues[campo] = datos[campo];
        }
      }

      await auditoriaService.registrar(tx.db, {
        tipo: "MEDICO_EDITADO",
        usuario: req.usuario,
        mensaje:
          `Médico #${id} editado por ${req.usuario?.nombre || "sistema"}. ` +
          `Antes: ${JSON.stringify(cambiosAntes)} | Después: ${JSON.stringify(cambiosDespues)}`,
      });

      await tx.confirmar();
      return res.status(200).json({ success: true, mensaje: "Médico actualizado." });
    } catch (err) {
      await tx.revertir();
      if (err.code === "23505") {
        return res.status(409).json({ error: `El CMP ${datos.cmp} ya está registrado.` });
      }
      console.error("[medicos.editar]", err.message);
      return res.status(500).json({ error: "Error interno al editar el médico." });
    } finally {
      tx.liberar();
    }
  },

  async contarCitasFuturas(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });
    try {
      return res.status(200).json({ total: await reasignacionRepository.contarCitasFuturasDeMedico(id) });
    } catch (err) {
      console.error("[medicos.contarCitasFuturas]", err.message);
      return res.status(500).json({ error: "Error al contar citas." });
    }
  },

  async inhabilitar(req, res) {
    return cambiarEstadoMedico(req, res, false);
  },

  async rehabilitar(req, res) {
    return cambiarEstadoMedico(req, res, true);
  },

  async listarMedicosReasignacion(req, res) {
    try {
      return res.status(200).json(await medicosRepository.listarParaReasignacion());
    } catch (err) {
      console.error("[reasignacion.listarMedicos]", err.message);
      return res.status(500).json({ error: "Error al consultar médicos." });
    }
  },

  async citasAfectadas(req, res) {
    let idMedico = null;
    if (req.query.id_medico) {
      idMedico = parseInt(req.query.id_medico, 10);
      if (!Number.isInteger(idMedico)) return res.status(400).json({ error: "id_medico inválido." });
    }
    try {
      return res.status(200).json(await reasignacionRepository.listarAfectadas({ idMedico }));
    } catch (err) {
      console.error("[reasignacion.citasAfectadas]", err.message);
      return res.status(500).json({ error: "Error al consultar citas afectadas." });
    }
  },

  async enviarAReasignacion(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const tx = await transaccion.abrir();
    let cita;
    try {
      await tx.iniciar();
      cita = await reasignacionRepository.buscarAfectadaParaEnviar(id, tx.db);
      if (!cita) {
        await tx.revertir();
        return res.status(404).json({
          error: "La cita no existe, ya pasó o no está en un estado que permita reasignarla.",
        });
      }
      await marcarParaReasignacion(tx.db, cita, req.usuario);
      await tx.confirmar();
    } catch (err) {
      await tx.revertir();
      console.error("[reasignacion.enviar]", err.message);
      return res.status(500).json({ error: "Error interno al enviar la cita a reasignación." });
    } finally {
      tx.liberar();
    }

    const notificado = await notificarPaciente(cita, mensajeEnvioReasignacion(cita), {
      contexto: "CITA_ENVIADA_REASIGNACION",
    });
    return res.status(200).json({ success: true, notificado });
  },

  async enviarTodasAReasignacion(req, res) {
    const idMedico = parseInt(req.params.id, 10);
    if (!Number.isInteger(idMedico)) return res.status(400).json({ error: "ID inválido." });

    const tx = await transaccion.abrir();
    let citas;
    try {
      await tx.iniciar();
      citas = await reasignacionRepository.bloquearAfectadasDeMedico(idMedico, tx.db);
      for (const cita of citas) {
        await marcarParaReasignacion(tx.db, cita, req.usuario);
      }
      await tx.confirmar();
    } catch (err) {
      await tx.revertir();
      console.error("[reasignacion.enviarTodas]", err.message);
      return res.status(500).json({ error: "Error interno al enviar las citas a reasignación." });
    } finally {
      tx.liberar();
    }

    res.status(200).json({ success: true, total: citas.length });

    setImmediate(async () => {
      for (const cita of citas) {
        try {
          await notificarPaciente(cita, mensajeEnvioReasignacion(cita), { contexto: "CITA_ENVIADA_REASIGNACION" });
        } catch (err) {
          console.error("[reasignacion.enviarTodas] notificación:", err.message);
        }
      }
    });
  },

  async pendientesReasignacion(req, res) {
    try {
      return res.status(200).json(await reasignacionRepository.listarPendientes());
    } catch (err) {
      console.error("[reasignacion.pendientes]", err.message);
      return res.status(500).json({ error: "Error al consultar citas pendientes de reasignación." });
    }
  },

  async asignarNuevoMedico(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const idMedico = parseInt(req.body.id_medico ?? req.body.medico_id, 10);
    const fechaHora = req.body.fecha_hora || null;

    if (!Number.isInteger(idMedico) || !fechaHora) {
      return res.status(400).json({ error: "Se requiere médico y fecha_hora." });
    }
    const { fecha_cita, hora_inicio, hora_fin } = parsearFechaHora(fechaHora);
    if (!fecha_cita) {
      return res.status(400).json({ error: "El formato de fecha_hora no es válido." });
    }
    if (fechas.esFechaHoraPasada(fechaHora)) {
      return res.status(400).json({ error: "No se puede reprogramar a una fecha u hora que ya pasó." });
    }

    const tx = await transaccion.abrir();
    let cita;
    let medico;
    let estadoRestaurado;
    try {
      await tx.iniciar();

      cita = await reasignacionRepository.bloquearPendiente(id, tx.db);
      if (!cita) {
        await tx.revertir();
        return res.status(404).json({ error: "La cita no está pendiente de reasignación." });
      }

      const errorMedico = await validarMedicoActivo(tx.db, idMedico);
      if (errorMedico) {
        await tx.revertir();
        return res.status(400).json({ error: errorMedico });
      }

      medico = await medicosRepository.buscarResumen(idMedico, tx.db);

      if (cita.id_especialidad && medico.id_especialidad !== cita.id_especialidad) {
        await tx.revertir();
        return res.status(400).json({ error: "El médico seleccionado no pertenece a la especialidad de la cita." });
      }

      const errorEspecialidad = await especialidadesService.validarFechaAtencion(tx.db, cita.id_especialidad, fecha_cita);
      if (errorEspecialidad) {
        await tx.revertir();
        return res.status(400).json({ error: errorEspecialidad });
      }

      if (!(await horarioLibre(tx.db, { idMedico, fechaCita: fecha_cita, horaInicio: hora_inicio, excluirId: Number(id) }))) {
        await tx.revertir();
        return res.status(409).json({ error: MENSAJE_HORARIO_OCUPADO });
      }

      estadoRestaurado = cita.estado_previo_reasignacion || "CITA_COORDINADA";
      const reiniciarPlazoPago = estadoRestaurado === "PENDIENTE_PAGO" && !cita.pago_confirmado;

      await reasignacionRepository.asignarNuevoMedico(
        {
          id,
          idMedico,
          fechaCita: fecha_cita,
          horaInicio: hora_inicio,
          horaFin: hora_fin,
          estado: estadoRestaurado,
          coordinadoPor: req.usuario?.id || null,
          reiniciarPlazoPago,
        },
        tx.db,
      );

      await auditoriaService.registrar(tx.db, {
        tipo: "CITA_REASIGNADA",
        usuario: req.usuario,
        dni: cita.dni_paciente,
        idCita: id,
        mensaje:
          `Cita #${id} reasignada por ${req.usuario?.nombre || "sistema"}. ` +
          `Antes: ${JSON.stringify({ id_medico: cita.id_medico, medico: `${cita.medico_nombres} ${cita.medico_apellidos}`, fecha: cita.fecha_cita, hora: cita.hora_inicio_cita })} | ` +
          `Después: ${JSON.stringify({ id_medico: idMedico, medico: `${medico.nombres} ${medico.apellidos}`, fecha: fecha_cita, hora: hora_inicio })}` +
          (reiniciarPlazoPago ? " | Plazo de pago reiniciado a 24 h" : ""),
        estadoAnterior: "PENDIENTE_REASIGNACION",
        estadoNuevo: estadoRestaurado,
      });

      await tx.confirmar();
    } catch (err) {
      await tx.revertir();
      console.error("[reasignacion.asignar]", err.message);
      return res.status(500).json({ error: "Error interno al reasignar la cita." });
    } finally {
      tx.liberar();
    }

    const incluirRecordatorioPago =
      ["PENDIENTE_PAGO", "PAGO_EXPIRADO"].includes(estadoRestaurado) &&
      !cita.pago_confirmado &&
      cita.tipo_paciente !== "Seguro SOAT";

    const mensaje =
      `Hola, ${cita.nombres}. Tu cita de ${cita.nombre_especialidad} ha sido reprogramada para el ` +
      `${fechas.formatFechaLarga(fecha_cita)} a las ${fechas.formatHora12(hora_inicio)} con el Dr(a). ` +
      `${medico.nombres} ${medico.apellidos}. Te esperamos.` +
      (incluirRecordatorioPago ? `\n\nSi tu link de pago venció, escribe *regenerar*.` : "");

    const notificado = await notificarPaciente(cita, mensaje, { contexto: "CITA_REASIGNADA" });
    return res.status(200).json({ success: true, estadoRestaurado, notificado });
  },

  async cancelarPorClinica(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const tx = await transaccion.abrir();
    let cita;
    try {
      await tx.iniciar();

      if (!(await reasignacionRepository.bloquearCancelablePorClinica(id, tx.db))) {
        await tx.revertir();
        return res.status(404).json({
          error: "La cita no existe o no está en un estado que permita cancelarla desde este módulo.",
        });
      }

      cita = await reasignacionRepository.buscarDetalle(id, tx.db);

      await citaService.cancelarCita(tx.db, {
        id,
        motivo: MOTIVO_CANCELACION_CLINICA,
        usuario: req.usuario,
        origen: "CLINICA",
        tipoLog: "CITA_CANCELADA_POR_CLINICA",
        mensajeLog:
          `Cita #${id} cancelada por la clínica (${req.usuario?.nombre || "sistema"}). ` +
          `Motivo: ${MOTIVO_CANCELACION_CLINICA}. Médico: ${cita.medico_nombres || "—"} ${cita.medico_apellidos || ""}. ` +
          `Pago digital confirmado: ${cita.pago_confirmado && cita.canal_pago === "digital" ? "sí (requiere devolución manual)" : "no"}`,
      });

      await tx.confirmar();
    } catch (err) {
      await tx.revertir();
      console.error("[reasignacion.cancelar]", err.message);
      return res.status(500).json({ error: "Error interno al cancelar la cita." });
    } finally {
      tx.liberar();
    }

    const pagadaDigital = cita.pago_confirmado && cita.canal_pago === "digital";
    const mensaje =
      `Hola, ${cita.nombres}. Lamentamos informarte que tu cita de ${cita.nombre_especialidad} del ` +
      `${fechas.formatFechaLarga(cita.fecha_cita)} a las ${fechas.formatHora12(cita.hora_inicio_cita)} ha sido cancelada ` +
      `porque el médico no se encuentra disponible. Si deseas programar una nueva cita, puedes escribirnos ` +
      `por este medio o llamarnos al (044) 284331.` +
      (pagadaDigital ? `\n\nRespecto a tu pago, nuestro personal se comunicará contigo para coordinar la devolución.` : "");

    const notificado = await notificarPaciente(cita, mensaje, { contexto: "CITA_CANCELADA_POR_CLINICA" });
    return res.status(200).json({ success: true, requiereDevolucion: pagadaDigital, notificado });
  },
};

module.exports = medicosController;
