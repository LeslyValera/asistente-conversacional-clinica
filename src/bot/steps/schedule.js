const citaRegistroService = require("../../services/appointment-registration.service");
const whatsappLogsRepository = require("../../repositories/whatsapp-logs.repository");
const transaccion = require("../../repositories/transaction");
const { sesiones } = require("../sessions");
const { volverAElegirEspecialidad } = require("./specialty");

async function registrarFlujoCompleto(s) {
  const datos = {
    dni: s.dniPaciente,
    nombres: s._nombresReales,
    apellidos: s._apellidosReales,
    fechaNacimiento: s._fechaNacimiento,
    esMenorEdad: s.esMenorEdad,
    dniApoderado: s.dniApoderado,
    telefono: s.telefono,
    nombreEspecialidad: s.especialidad,
    tipoPaciente: s.tipoPaciente,
    preferenciaHoraria: s.preferenciaHoraria,
    idMedicoPreferido: s.medicoPreferido?.id || null,
    placaVehiculo: s.placaVehiculo,
    companiaSeguro: s.companiaSeguro,
    fechaOrdenMedica: s.fechaOrdenMedica,
  };
  const errorValidacion = citaRegistroService.validarDatosBasicos(datos);
  if (errorValidacion) throw new Error(errorValidacion);

  const tx = await transaccion.abrir();
  try {
    await tx.iniciar();
    const cita = await citaRegistroService.registrarNuevaCita(tx.db, datos);
    await whatsappLogsRepository.vincularCita({ idCita: cita.id, idSesion: s.idSesion }, tx.db);
    await tx.confirmar();
    console.log(
      `[WhatsApp] Cita #${cita.id} registrada (${s.tipoPaciente}, ${s.especialidad}, ${s.preferenciaHoraria})` +
        (cita.idCitaMadre ? `, citaMadre=#${cita.idCitaMadre}` : ""),
    );
    return cita;
  } catch (err) {
    await tx.revertir();
    throw err;
  } finally {
    tx.liberar();
  }
}

const PREFERENCIAS = {
  1: "Mañana",
  mañana: "Mañana",
  manana: "Mañana",
  2: "Tarde",
  tarde: "Tarde",
  3: "Indistinto",
};

const TURNO_LEGIBLE = { Mañana: "mañana", Tarde: "tarde", Indistinto: "cualquier turno" };

const FRASE_TURNO = {
  Mañana: "de preferencia en la *mañana*",
  Tarde: "de preferencia en la *tarde*",
  Indistinto: "en el turno que haya disponible",
};

async function esperandoPreferenciaHoraria({ s, texto, telefonoWA, resp }) {
  const respuesta = texto.toLowerCase().trim();
  if (s.tipoPaciente !== "Seguro SOAT" && /^otra\b|^cambiar\b/.test(respuesta)) {
    volverAElegirEspecialidad(s, resp, "Claro, elijamos otra especialidad.");
    return;
  }

  const pref = PREFERENCIAS[respuesta] || (/igual|indistint|cualquier/.test(respuesta) ? "Indistinto" : null);

  if (!pref) {
    resp.message("Por favor responde *1* para mañana, *2* para tarde o *3* si te da igual.");
  } else {
    s.preferenciaHoraria = pref;
    await registrarFlujoCompleto(s);

    if (s.tipoPaciente === "Seguro SOAT") {
      resp.message(
        `✅ ¡Listo! Hemos registrado tu solicitud de control de *${s.especialidad}* ` +
          `(turno: ${TURNO_LEGIBLE[pref]}) para *${s.nombreChat}*.\n\n` +
          `📋 *Documentos requeridos el día de tu cita:*\n` +
          `1. Copia del SOAT original\n` +
          `2. DNI del paciente\n` +
          `3. Tarjeta de propiedad del vehículo asegurado\n` +
          `4. Denuncia policial certificada\n` +
          `5. Orden médica con fecha de control\n\n` +
          `⚠️ La carta de garantía será tramitada por administración con ` +
          `*${s.companiaSeguro}* (proceso de hasta 72 horas hábiles).\n\n` +
          `🔔 Nuestra secretaría coordinará la agenda con el médico y te escribirá ` +
          `por este WhatsApp con la fecha y hora exactas.\n\n` +
          `Si tienes dudas, llámanos al *(044) 284331*. ¡Gracias por confiar en nosotros! 🏥`,
      );
    } else {
      const conMedico = s.medicoPreferido
        ? ` con *${s.medicoPreferido.nombre}*`
        : s._cualquierMedico
          ? " con el médico que pueda atenderte antes"
          : "";
      resp.message(
        `✅ ¡Listo! Registramos tu cita de *${s.especialidad}*${conMedico}, ` +
          `${FRASE_TURNO[pref]}, para *${s.nombreChat}*.\n\n` +
          `🔔 La secretaría coordinará con el médico y te confirmará la fecha y la hora ` +
          `por este mismo chat.\n\n` +
          `Si tienes dudas, llámanos al *(044) 284331*. ¡Gracias por confiar en nosotros! 🏥`,
      );
    }
    sesiones.delete(telefonoWA);
  }
}

const pasos = {
  esperando_preferencia_horaria: esperandoPreferenciaHoraria,
};

module.exports = { pasos };
