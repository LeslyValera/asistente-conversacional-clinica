const fechas = require("../../utils/dates");
const { getMensajeAseguradorasSOAT, PREGUNTA_TURNO } = require("../messages");
const { encontrarServicioSOAT, encontrarAseguradoraSOAT, parsearFecha } = require("../text-analysis");
const { ASEGURADORAS_SOAT } = require("../catalogs");

async function esperandoCompaniaSeguro({ s, texto, resp }) {
  const aseguradora = encontrarAseguradoraSOAT(texto);

  if (!aseguradora) {
    resp.message(
      `No reconocí esa aseguradora. Por favor responde con un número del 1 al ${ASEGURADORAS_SOAT.length}.\n\n` +
        getMensajeAseguradorasSOAT(),
    );
  } else {
    s._aseguradoraPendiente = aseguradora;
    s.paso = "confirmar_aseguradora";
    resp.message(
      `Aseguradora seleccionada: *${aseguradora}*\n\n` +
        `¿Es correcta?\n` +
        `1️⃣ Sí, es correcta\n` +
        `2️⃣ No, quiero cambiarla`,
    );
  }
}

async function confirmarAseguradora({ s, texto, resp }) {
  const r = texto.trim();
  if (r === "1" || /^s[ií]/i.test(r)) {
    s.companiaSeguro = s._aseguradoraPendiente;
    delete s._aseguradoraPendiente;
    s.paso = "esperando_placa_vehiculo";
    resp.message(
      `Aseguradora confirmada: *${s.companiaSeguro}*.\n\n` +
        `Por favor indícame la *placa del vehículo* involucrado en el accidente (formato: *ABC-123*).`,
    );
  } else if (r === "2" || /^no/i.test(r)) {
    delete s._aseguradoraPendiente;
    s.paso = "esperando_compania_seguro";
    resp.message(
      `Selecciona nuevamente tu aseguradora:\n\n` +
        getMensajeAseguradorasSOAT(),
    );
  } else {
    resp.message(
      "Responde *1* (sí, es correcta) o *2* (no, quiero cambiarla).",
    );
  }
}

async function esperandoPlacaVehiculo({ s, texto, resp }) {
  const raw = texto.trim().toUpperCase().replace(/\s+/g, "");
  const placa = raw.replace(/[^A-Z0-9-]/g, "");
  const placaRegex = /^[A-Z0-9]{3}-?[A-Z0-9]{3}$/;

  if (!placaRegex.test(placa)) {
    resp.message(
      "La placa debe tener el formato *XXX-XXX* (3 letras o números, guión, 3 letras o números).\n\nEjemplo: *ABC-123* o *D2F-456*.",
    );
  } else {
    const placaFmt = placa.includes("-")
      ? placa
      : placa.slice(0, 3) + "-" + placa.slice(3);
    s._placaPendiente = placaFmt;
    s.paso = "confirmar_placa";
    resp.message(
      `La placa ingresada es: *${placaFmt}*\n\n` +
        `¿Es correcta?\n` +
        `1️⃣ Sí, es correcta\n` +
        `2️⃣ No, quiero corregirla`,
    );
  }
}

async function confirmarPlaca({ s, texto, resp }) {
  const r = texto.trim();
  if (r === "1" || /^s[ií]/i.test(r)) {
    s.placaVehiculo = s._placaPendiente;
    delete s._placaPendiente;
    s.paso = "esperando_fecha_orden";
    resp.message(
      `Placa confirmada: *${s.placaVehiculo}*.\n\n` +
        `¿Qué *fecha* tienes escrita en tu orden médica para este control?\n\n` +
        `Escríbela en formato *DD/MM/AAAA* (ejemplo: 15/07/2026).`,
    );
  } else if (r === "2" || /^no/i.test(r)) {
    delete s._placaPendiente;
    s.paso = "esperando_placa_vehiculo";
    resp.message(
      "Ingresa nuevamente la *placa del vehículo* (formato: *ABC-123*).",
    );
  } else {
    resp.message(
      "Responde *1* (sí, es correcta) o *2* (no, quiero corregirla).",
    );
  }
}

async function esperandoFechaOrden({ s, texto, resp }) {
  const fecha = parsearFecha(texto);

  if (!fecha) {
    resp.message(
      "No reconocí esa fecha. Por favor escríbela en formato *DD/MM/AAAA* (ejemplo: 15/07/2026).",
    );
  } else {
    const hoy = fechas.hoyLima();

    if (fecha < hoy) {
      resp.message(
        `Esa fecha ya pasó. Por favor ingresa una fecha válida.\n\n` +
          `Escríbela en formato *DD/MM/AAAA* (ejemplo: 15/07/2026).`,
      );
    } else if (fecha < fechas.sumarDias(hoy, 5)) {
      resp.message(
        `La reprogramación requiere un mínimo de *5 a 7 días* de anticipación.\n\n` +
          `Por favor ingresa una fecha con al menos 5 días a partir de hoy, o contacta ` +
          `a admisión al *(044) 284331* o al *948325205*.`,
      );
    } else {
      s._fechaPendiente = fecha;
      s.paso = "confirmar_fecha_orden";
      resp.message(
        `La fecha ingresada es: *${fechas.formatFechaLarga(fecha, { conAnio: true })}*\n\n` +
          `¿Es correcta?\n` +
          `1️⃣ Sí, es correcta\n` +
          `2️⃣ No, quiero corregirla`,
      );
    }
  }
}

async function confirmarFechaOrden({ s, texto, resp }) {
  const r = texto.trim();
  if (r === "1" || /^s[ií]/i.test(r)) {
    s.fechaOrdenMedica = s._fechaPendiente;
    delete s._fechaPendiente;
    s.paso = "esperando_servicio_soat";
    resp.message(
      `¿Para qué *especialidad o servicio* es tu control?\n\n` +
        `Escríbelo (ejemplo: traumatología, fisioterapia, rehabilitación, neurología, psicología, etc.)`,
    );
  } else if (r === "2" || /^no/i.test(r)) {
    delete s._fechaPendiente;
    s.paso = "esperando_fecha_orden";
    resp.message(
      "Ingresa nuevamente la *fecha* de tu orden médica en formato *DD/MM/AAAA*.",
    );
  } else {
    resp.message(
      "Responde *1* (sí, es correcta) o *2* (no, quiero corregirla).",
    );
  }
}

async function esperandoServicioSoat({ s, texto, resp }) {
  const limpio = texto.trim();
  const limpioLower = limpio.toLowerCase();

  if (limpioLower === "otro" || limpioLower === "otra") {
    s._servicioLibre = true;
    resp.message(
      "Escribe el nombre exacto del servicio o especialidad que necesitas.",
    );
  } else if (limpio.length < 3) {
    resp.message(
      "Por favor escribe al menos 3 caracteres (ejemplo: fisioterapia, traumatología).",
    );
  } else if (s._servicioLibre) {
    s._servicioPendiente = limpio;
    s.paso = "confirmar_servicio_soat";
    resp.message(
      `Servicio ingresado: *${limpio}*\n\n` +
        `¿Es correcto?\n` +
        `1️⃣ Sí, es correcto\n` +
        `2️⃣ No, quiero corregirlo`,
    );
  } else {
    const match = encontrarServicioSOAT(limpio);
    if (match) {
      s._servicioPendiente = match;
      s.paso = "confirmar_servicio_soat";
      resp.message(
        `Especialidad identificada: *${match}*\n\n` +
          `¿Es correcta?\n` +
          `1️⃣ Sí, es correcta\n` +
          `2️⃣ No, quiero cambiarla`,
      );
    } else {
      resp.message(
        `No reconocí "*${limpio}*". Por favor intenta de nuevo.\n\n` +
          `Ejemplos: traumatología, fisioterapia, rehabilitación, neurología, psicología, cirugía general.\n\n` +
          `Si tu servicio no está en la lista, escribe *otro*.`,
      );
    }
  }
}

async function confirmarServicioSoat({ s, texto, resp }) {
  const r = texto.trim();
  if (r === "1" || /^s[ií]/i.test(r)) {
    s.especialidad = s._servicioPendiente;
    delete s._servicioPendiente;
    delete s._servicioLibre;
    s.paso = "esperando_preferencia_horaria";
    resp.message(
      `Servicio confirmado: *${s.especialidad}*.\n\n` +
        `Por último: ${PREGUNTA_TURNO}`,
    );
  } else if (r === "2" || /^no/i.test(r)) {
    delete s._servicioPendiente;
    delete s._servicioLibre;
    s.paso = "esperando_servicio_soat";
    resp.message(
      `Escribe nuevamente la *especialidad o servicio* para tu control.\n\n` +
        `Ejemplos: traumatología, fisioterapia, rehabilitación, neurología, psicología.\n` +
        `Si tu servicio no está en la lista, escribe *otro*.`,
    );
  } else {
    resp.message(
      "Responde *1* (sí, es correcta) o *2* (no, quiero cambiarla).",
    );
  }
}

const pasos = {
  esperando_compania_seguro: esperandoCompaniaSeguro,
  confirmar_aseguradora: confirmarAseguradora,
  esperando_placa_vehiculo: esperandoPlacaVehiculo,
  confirmar_placa: confirmarPlaca,
  esperando_fecha_orden: esperandoFechaOrden,
  confirmar_fecha_orden: confirmarFechaOrden,
  esperando_servicio_soat: esperandoServicioSoat,
  confirmar_servicio_soat: confirmarServicioSoat,
};

module.exports = { pasos };
