const transaccion = require("../repositories/transaction");
const citasRepository = require("../repositories/appointments.repository");
const medicosRepository = require("../repositories/doctors.repository");
const auditLogsRepository = require("../repositories/audit-logs.repository");
const paymentService = require("./mercado-pago.service");
const proxyPagoService = require("./payment-proxy.service");
const whatsappService = require("./whatsapp.service");
const pacienteIdentidadService = require("./patient-identity.service");
const auditoriaService = require("./audit.service");
const incidenciasService = require("./incidents.service");
const fechas = require("../utils/dates");

const DURACION_CITA_MIN = 30;
const MENSAJE_HORARIO_OCUPADO = "El médico ya tiene otra cita en esa fecha y hora. Elige otro horario.";
const MENSAJE_EN_REPROGRAMACION =
  "Tu cita está siendo reprogramada. Nuestro personal te confirmará la nueva fecha por este medio. " +
  "Para cualquier consulta, llámanos al (044) 284331.";

function parsearFechaHora(fecha_hora) {
  const vacio = { fecha_cita: null, hora_inicio: null, hora_fin: null };
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(fecha_hora || ""));
  if (!m || !fechas.esFechaISOValida(m[1])) return vacio;
  const h = Number(m[2]);
  const min = Number(m[3]);
  if (h > 23 || min > 59) return vacio;
  const finMin = Math.min(h * 60 + min + DURACION_CITA_MIN, 23 * 60 + 59);
  const pad = (n) => String(n).padStart(2, "0");
  return {
    fecha_cita: m[1],
    hora_inicio: `${pad(h)}:${pad(min)}`,
    hora_fin: `${pad(Math.floor(finMin / 60))}:${pad(finMin % 60)}:00`,
  };
}

function dniDeContacto({ es_menor_edad, dni_apoderado }, dniPaciente) {
  return es_menor_edad && dni_apoderado ? dni_apoderado : dniPaciente;
}

async function horarioLibre(db, { idMedico, fechaCita, horaInicio, excluirId = null }) {
  return !(await citasRepository.existeCruceHorario({ idMedico, fechaCita, horaInicio, excluirId }, db));
}

async function validarMedicoActivo(db, idMedico) {
  if (!idMedico) return null;
  const medico = await medicosRepository.obtenerEstado(idMedico, db);
  if (!medico) return "El médico seleccionado no existe.";
  if (!medico.activo) return "El médico seleccionado está inhabilitado. Elige un médico activo.";
  return null;
}

async function cancelarCita(db, { id, motivo, usuario, origen = null, tipoLog = "ELIMINAR_CITA", mensajeLog }) {
  const cita = await citasRepository.buscarCancelable(id, db);
  if (!cita) return null;

  await citasRepository.marcarCancelada({ id, eliminadoPor: usuario?.id || null, motivo, origen }, db);

  await auditoriaService.registrar(db, {
    tipo: tipoLog,
    usuario,
    dni: cita.dni_paciente,
    idCita: id,
    mensaje:
      mensajeLog ||
      `Cita #${id} eliminada (soft delete) por ${usuario?.nombre || "sistema"}. Motivo: ${motivo}`,
    estadoAnterior: cita.estado_cita,
    estadoNuevo: "CANCELADO",
  });

  return cita;
}

async function procesarEleccionCanalPago(dniPaciente, canalElegido) {
  const tx = await transaccion.abrir();
  try {
    await tx.iniciar();

    const cita = await citasRepository.buscarEsperandoEleccionPago(dniPaciente, tx.db);
    if (!cita) {
      await tx.revertir();
      return { success: false, error: "No tienes ninguna cita esperando elección de pago." };
    }

    const proximoEstado = canalElegido === "digital" ? "PENDIENTE_PAGO" : "CITA_COORDINADA";
    await citasRepository.registrarCanalPago({ id: cita.id, estado: proximoEstado, canal: canalElegido }, tx.db);

    await auditoriaService.registrar(tx.db, {
      tipo: "ELEGIR_CANAL_PAGO",
      usuario: null,
      dni: dniPaciente,
      idCita: cita.id,
      mensaje: `Paciente eligió canal de pago: ${canalElegido}`,
      estadoAnterior: "PENDIENTE_ELECCION_PAGO",
      estadoNuevo: proximoEstado,
    });

    await tx.confirmar();

    let linkPago = null;
    if (canalElegido === "digital") {
      const linkMp = await paymentService.generarEnlaceCobro(
        dniPaciente,
        cita.nombre_especialidad,
        parseFloat(cita.tarifa_aplicada || 150),
      );
      if (linkMp) linkPago = await proxyPagoService.generarProxyPago(cita.id, linkMp);
    }

    return { success: true, proximoEstado, cita, linkPago };
  } catch (err) {
    await tx.revertir();
    console.error("[procesarEleccionCanalPago]", err.message);
    await incidenciasService.desdeError(err, { pasoSesion: "eleccion_canal_pago", dni: dniPaciente });
    return { success: false, error: "Error interno al procesar tu elección." };
  } finally {
    tx.liberar();
  }
}

async function regenerarLinkPago(dniPaciente) {
  const tx = await transaccion.abrir();
  try {
    await tx.iniciar();

    if (await citasRepository.tieneCitaEnReasignacion(dniPaciente, tx.db)) {
      await tx.revertir();
      return { success: false, enReprogramacion: true, error: MENSAJE_EN_REPROGRAMACION };
    }

    const cita = await citasRepository.buscarPagoPorRegenerar(dniPaciente, tx.db);
    if (!cita) {
      await tx.revertir();
      return { success: false, error: "No tienes ningún pago vencido pendiente de regenerar." };
    }

    if (cita.id_medico && cita.medico_activo === false) {
      await tx.revertir();
      return { success: false, enReprogramacion: true, error: MENSAJE_EN_REPROGRAMACION };
    }

    if (fechas.esFechaHoraPasada(`${cita.fecha_cita}T${String(cita.hora_inicio_cita || "23:59").slice(0, 5)}`)) {
      await tx.revertir();
      return {
        success: false,
        cupoOcupado: true,
        error: "La fecha de tu cita ya pasó. Debes coordinar una nueva fecha con nuestra secretaría.",
      };
    }

    const libre = await horarioLibre(tx.db, {
      idMedico: cita.id_medico,
      fechaCita: cita.fecha_cita,
      horaInicio: cita.hora_inicio_cita,
      excluirId: cita.id,
    });
    if (!libre) {
      await tx.revertir();
      return {
        success: false,
        cupoOcupado: true,
        error:
          "Tu horario ya no está disponible — otro paciente lo tomó. Debes coordinar una nueva fecha con nuestra secretaría.",
      };
    }

    await citasRepository.reactivarPago(cita.id, tx.db);

    await auditoriaService.registrar(tx.db, {
      tipo: "REGENERAR_LINK_PAGO",
      usuario: null,
      dni: dniPaciente,
      idCita: cita.id,
      mensaje: `Paciente solicitó regenerar link de pago`,
      estadoAnterior: cita.estado_cita_actual || "PAGO_EXPIRADO",
      estadoNuevo: "PENDIENTE_PAGO",
    });

    await tx.confirmar();

    const linkMp = await paymentService.generarEnlaceCobro(
      dniPaciente,
      cita.nombre_especialidad,
      parseFloat(cita.tarifa_aplicada || 150),
    );
    let linkPago = null;
    if (linkMp) linkPago = await proxyPagoService.generarProxyPago(cita.id, linkMp);

    return { success: true, linkPago, cita };
  } catch (err) {
    await tx.revertir();
    console.error("[regenerarLinkPago] Error:", err.message);
    await incidenciasService.desdeError(err, { pasoSesion: "regenerar_link_pago", dni: dniPaciente });
    return { success: false, error: "Error interno al regenerar tu link de pago." };
  } finally {
    tx.liberar();
  }
}

async function expirarPagosVencidos() {
  try {
    const vencidas = await citasRepository.expirarPagosVencidos();
    if (vencidas.length === 0) return { procesadas: 0 };

    for (const cita of vencidas) {
      await auditLogsRepository.registrar({
        tipo: "PAGO_EXPIRADO",
        dni: cita.dni_paciente,
        idCita: cita.id,
        mensaje: `Link de pago vencido sin completar para cita #${cita.id}`,
      });

      const telefono = await pacienteIdentidadService.obtenerTelefonoMasReciente(cita.dni_paciente);
      if (telefono) {
        await whatsappService.enviar(
          telefono,
          `⏰ Hola, tu enlace de pago para la cita del *${fechas.formatFechaLarga(cita.fecha_cita)}* a las ` +
            `*${fechas.formatHora12(cita.hora_inicio_cita)}* venció sin completarse.\n\n` +
            `Si todavía deseas asistir, responde *"regenerar"* y verificaremos si tu ` +
            `horario sigue disponible para enviarte un nuevo enlace.\n\n` +
            `Si ya no necesitas la cita, no es necesario que hagas nada.`,
        );
      }
    }

    console.log(`[expirarPagosVencidos] ${vencidas.length} cita(s) marcadas como PAGO_EXPIRADO.`);
    return { procesadas: vencidas.length };
  } catch (err) {
    console.error("[expirarPagosVencidos] Error:", err.message);
    await incidenciasService.desdeError(err, { pasoSesion: "cron_pagos_vencidos" });
    return { procesadas: 0, error: err.message };
  }
}

module.exports = {
  MENSAJE_HORARIO_OCUPADO,
  parsearFechaHora,
  dniDeContacto,
  horarioLibre,
  validarMedicoActivo,
  cancelarCita,
  procesarEleccionCanalPago,
  regenerarLinkPago,
  expirarPagosVencidos,
};
