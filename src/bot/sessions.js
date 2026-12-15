const { randomUUID } = require("crypto");

const sesiones = new Map();

function reiniciarSesion(telefonoWA, telefono) {
  const ns = nuevaSesion();
  ns.telefono = telefono;
  ns._saludoEnviado = true;
  sesiones.set(telefonoWA, ns);
  return ns;
}

function nuevaSesion() {
  return {
    idSesion: randomUUID(),
    paso: "esperando_intencion",
    telefono: null,
    dniPaciente: null,
    dniApoderado: null,
    intentosDni: 0,
    esMenorEdad: false,
    nombresPaciente: null,
    nombreChat: null,
    tipoPaciente: null,
    placaVehiculo: null,
    companiaSeguro: null,
    fechaOrdenMedica: null,
    especialidad: null,
    preferenciaHoraria: null,
    _saludoEnviado: false,
  };
}

module.exports = { sesiones, nuevaSesion, reiniciarSesion };
