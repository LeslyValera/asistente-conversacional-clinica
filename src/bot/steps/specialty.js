const coberturaService = require("../../services/coverage.service");
const {
  MENSAJES_COBERTURA,
  PREGUNTA_TURNO,
  AVISO_OTRA_ESPECIALIDAD,
  getMensajeEspecialidades,
  especialidadesActivas,
} = require("../messages");
const { normalizarTexto } = require("../text-analysis");
const { buscarEspecialidad } = require("../specialty-matcher");
const { sesiones } = require("../sessions");
const { responder } = require("../reply");

const QUIERE_OTRA = /^otra\b|^cambiar\b|^elegir otra/i;
const CUALQUIER_MEDICO = /cualquier|me da igual|indistint|el que (pueda|tenga)|el primero|el mas pronto|el más pronto/i;

function volverAElegirEspecialidad(s, resp, encabezado = "Claro, elijamos la especialidad.") {
  s.especialidad = null;
  s.medicoPreferido = null;
  s._cualquierMedico = false;
  delete s._idEspecialidad;
  delete s._medicos;
  delete s._opcionesEspecialidad;
  delete s._especialidadSolicitada;
  delete s._especialidadElegida;
  delete s._pedido;
  s.paso = "esperando_especialidad";
  resp.message(`${encabezado}\n\n${getMensajeEspecialidades()}`);
}

function pedirConfirmacion(s, esp, resp) {
  s._especialidadPendiente = esp;
  s.paso = "confirmar_especialidad";
  resp.message(
    `Especialidad seleccionada: *${esp}*\n\n` +
      `¿Es correcta?\n` +
      `1️⃣ Sí, es correcta\n` +
      `2️⃣ No, quiero cambiarla`,
  );
}

function listaDeMedicos(medicos) {
  const lineas = medicos.map((m, i) => `${i + 1}️⃣ ${m.nombre}`);
  lineas.push(`${medicos.length + 1}️⃣ Cualquiera, el que pueda atenderme antes`);
  return lineas.join("\n");
}

function conPrefijo(prefijo, texto) {
  return prefijo ? `${prefijo}\n\n${texto}` : texto;
}

async function continuarConEspecialidad(s, esp, resp, prefijo = "") {
  if (!especialidadesActivas().includes(esp)) {
    volverAElegirEspecialidad(s, resp, conPrefijo(prefijo, "Lo sentimos, esa especialidad ya no está disponible para nuevas citas."));
    return;
  }

  s.especialidad = esp;
  delete s._opcionesEspecialidad;
  delete s._especialidadSolicitada;
  delete s._especialidadElegida;
  const { idEspecialidad, medicos } = await coberturaService.medicosDe(esp);
  s._idEspecialidad = idEspecialidad;
  s._medicos = medicos;

  if (medicos.length === 0) {
    s.paso = "confirmar_solicitud";
    resp.message(conPrefijo(prefijo, MENSAJES_COBERTURA.sinMedicos(esp)));
  } else if (medicos.length === 1) {
    s.medicoPreferido = medicos[0];
    s._cualquierMedico = false;
    s.paso = "esperando_preferencia_horaria";
    resp.message(conPrefijo(prefijo, `En *${esp}* atiende *${medicos[0].nombre}*.\n\n${PREGUNTA_TURNO}\n\n${AVISO_OTRA_ESPECIALIDAD}`));
  } else {
    s.paso = "confirmar_medicos";
    resp.message(
      conPrefijo(
        prefijo,
        `En *${esp}* atienden:\n\n${listaDeMedicos(medicos)}\n\n` +
          `Responde con el número del médico que prefieres.\n${AVISO_OTRA_ESPECIALIDAD}`,
      ),
    );
  }
}

async function registrarPedido(s, resp, telefonoWA, prefijo = "") {
  const pedido = s._pedido || {
    idEspecialidad: s._idEspecialidad,
    especialidadSolicitada: s._especialidadSolicitada,
    nombre: s.especialidad,
  };
  const { creada } = await coberturaService.registrarSolicitud({
    dniPaciente: s.dniPaciente,
    nombres: s.nombresPaciente,
    telefono: s.telefono,
    idEspecialidad: pedido.idEspecialidad,
    especialidadSolicitada: pedido.especialidadSolicitada,
    idSesion: s.idSesion,
  });
  resp.message(
    conPrefijo(
      prefijo,
      creada
        ? MENSAJES_COBERTURA.solicitudRegistrada(pedido.nombre)
        : MENSAJES_COBERTURA.solicitudExistente(pedido.nombre),
    ),
  );
  sesiones.delete(telefonoWA);
  return responder(s.idSesion);
}

async function esperandoEspecialidad({ s, texto, resp }) {
  const ESPECIALIDADES = especialidadesActivas();
  if (ESPECIALIDADES.length === 0) {
    resp.message(getMensajeEspecialidades());
    return;
  }

  const num = Number(texto.trim());
  if (Number.isInteger(num) && num >= 1 && num <= ESPECIALIDADES.length) {
    pedirConfirmacion(s, ESPECIALIDADES[num - 1], resp);
    return;
  }

  const resultado = buscarEspecialidad(texto, ESPECIALIDADES);

  if (resultado.tipo === "encontrada") {
    pedirConfirmacion(s, resultado.especialidad, resp);
  } else if (resultado.tipo === "sugerencias") {
    s._opcionesEspecialidad = resultado.opciones;
    s.paso = "elegir_especialidad_sugerida";
    resp.message(
      `¿A cuál de estas te refieres?\n\n` +
        resultado.opciones.map((e, i) => `${i + 1}️⃣ ${e}`).join("\n") +
        `\n\nSi no es ninguna, escribe el nombre de la especialidad.`,
    );
  } else if (resultado.tipo === "no_ofrecida") {
    s.especialidad = resultado.nombreSolicitado;
    s._especialidadSolicitada = resultado.nombreSolicitado;
    s._idEspecialidad = null;
    s.paso = "confirmar_solicitud";
    resp.message(MENSAJES_COBERTURA.noOfrecida(resultado.nombreSolicitado));
  } else {
    resp.message(
      `No reconocí "*${texto.trim()}*" entre nuestras especialidades. ` +
        `Responde con un número del 1 al ${ESPECIALIDADES.length} o escribe el nombre.\n\n` +
        getMensajeEspecialidades(),
    );
  }
}

async function elegirEspecialidadSugerida(ctx) {
  const { s, texto, resp } = ctx;
  const opciones = s._opcionesEspecialidad || [];
  const num = Number(texto.trim());
  if (Number.isInteger(num) && num >= 1 && num <= opciones.length) {
    await continuarConEspecialidad(s, opciones[num - 1], resp);
    return;
  }
  s.paso = "esperando_especialidad";
  delete s._opcionesEspecialidad;
  await esperandoEspecialidad(ctx);
}

async function confirmarEspecialidad({ s, texto, resp }) {
  const r = texto.trim();
  if (r === "1" || /^s[ií]/i.test(r)) {
    const esp = s._especialidadPendiente;
    delete s._especialidadPendiente;
    await continuarConEspecialidad(s, esp, resp);
  } else if (r === "2" || /^no/i.test(r)) {
    delete s._especialidadPendiente;
    volverAElegirEspecialidad(s, resp, "Claro, elijamos de nuevo.");
  } else {
    resp.message("Responde *1* (sí, es correcta) o *2* (no, quiero cambiarla).");
  }
}

function medicoPorNombre(medicos, texto) {
  const palabras = normalizarTexto(texto).split(/\s+/).filter((p) => p.length >= 3);
  if (palabras.length === 0) return null;
  const coincidencias = medicos.filter((m) => {
    const nombre = normalizarTexto(m.nombre);
    return palabras.every((p) => nombre.includes(p));
  });
  return coincidencias.length === 1 ? coincidencias[0] : null;
}

async function confirmarMedicos({ s, texto, resp }) {
  const medicos = s._medicos || [];
  const r = texto.trim();

  if (QUIERE_OTRA.test(r)) {
    volverAElegirEspecialidad(s, resp, "Claro, elijamos otra especialidad.");
    return;
  }

  const num = Number(r);
  let elegido = null;
  let cualquiera = false;
  if (Number.isInteger(num) && num >= 1 && num <= medicos.length) {
    elegido = medicos[num - 1];
  } else if (num === medicos.length + 1 || CUALQUIER_MEDICO.test(r)) {
    cualquiera = true;
  } else {
    elegido = medicoPorNombre(medicos, r);
  }

  if (!elegido && !cualquiera) {
    resp.message(
      `Responde con el número del médico que prefieres:\n\n${listaDeMedicos(medicos)}\n\n${AVISO_OTRA_ESPECIALIDAD}`,
    );
    return;
  }

  s.medicoPreferido = elegido;
  s._cualquierMedico = cualquiera;
  s.paso = "esperando_preferencia_horaria";
  resp.message(
    elegido
      ? `Elegiste a *${elegido.nombre}*.\n\n${PREGUNTA_TURNO}`
      : `Perfecto, la secretaría buscará al médico que pueda atenderte antes.\n\n${PREGUNTA_TURNO}`,
  );
}

async function confirmarSolicitud(ctx) {
  const { s, texto, telefonoWA, resp } = ctx;
  const r = texto.trim();
  if (r === "1" || /^s[ií]/i.test(r)) {
    return registrarPedido(s, resp, telefonoWA);
  }
  if (r === "2" || /^(no|llam|prefiero)/i.test(r)) {
    resp.message(MENSAJES_COBERTURA.preferirLlamar());
    sesiones.delete(telefonoWA);
    return responder(s.idSesion);
  }
  if (s._especialidadSolicitada && /[a-záéíóúñ]{4,}/i.test(r)) {
    s.paso = "esperando_especialidad";
    s.especialidad = null;
    delete s._especialidadSolicitada;
    return esperandoEspecialidad(ctx);
  }
  resp.message("Responde *1* para que registremos tu solicitud o *2* si prefieres llamar.");
}

const pasos = {
  esperando_especialidad: esperandoEspecialidad,
  elegir_especialidad_sugerida: elegirEspecialidadSugerida,
  confirmar_especialidad: confirmarEspecialidad,
  confirmar_medicos: confirmarMedicos,
  confirmar_solicitud: confirmarSolicitud,
};

module.exports = { pasos, volverAElegirEspecialidad, continuarConEspecialidad, registrarPedido };
