const pacienteIdentidadService = require("./patient-identity.service");
const especialidadesService = require("./specialties.service");
const pacientesRepository = require("../repositories/patients.repository");
const citasRepository = require("../repositories/appointments.repository");
const medicosRepository = require("../repositories/doctors.repository");
const fechas = require("../utils/dates");

const DIAS_MINIMOS_ORDEN_MEDICA = 5;

function normalizarTelefono(valor) {
  if (!valor) return null;
  const texto = String(valor).replace("whatsapp:", "").trim();
  const digitos = texto.replace(/\D/g, "");
  if (!digitos) return null;
  if (/^9\d{8}$/.test(digitos)) return `+51${digitos}`;
  if (/^51\d{9}$/.test(digitos)) return `+${digitos}`;
  return texto.startsWith("+") ? `+${digitos}` : digitos;
}

function validarFechaOrdenMedica(valor) {
  if (!valor) return null;
  const iso = fechas.aFechaISO(valor);
  if (!iso || !fechas.esFechaISOValida(iso)) return "Formato de fecha_orden_medica inválido.";
  const hoy = fechas.hoyLima();
  if (iso < hoy) return "La fecha de la orden médica no puede ser en el pasado.";
  if (iso < fechas.sumarDias(hoy, DIAS_MINIMOS_ORDEN_MEDICA)) {
    return `La fecha de la orden médica debe ser al menos ${DIAS_MINIMOS_ORDEN_MEDICA} días a partir de hoy.`;
  }
  return null;
}

function validarDatosBasicos({ dni, nombreEspecialidad, tipoPaciente, esMenorEdad, dniApoderado, fechaOrdenMedica }) {
  if (!dni || !nombreEspecialidad || !tipoPaciente) {
    return "Faltan campos obligatorios: dni, nombre_especialidad, tipo_paciente.";
  }
  if (!["Particular", "Seguro SOAT"].includes(tipoPaciente)) {
    return "tipo_paciente debe ser 'Particular' o 'Seguro SOAT'.";
  }
  if (esMenorEdad && !dniApoderado) {
    return "Un paciente menor de edad requiere dni_apoderado.";
  }
  if (tipoPaciente === "Seguro SOAT") return validarFechaOrdenMedica(fechaOrdenMedica);
  return null;
}

async function asegurarApoderado(client, dniApoderado) {
  if (await pacientesRepository.existe(dniApoderado, client)) return;

  const identidad = await pacienteIdentidadService.validarYClasificarPaciente(dniApoderado, client);
  if (!identidad.existe) {
    const error = new Error(`No se pudo verificar el DNI del apoderado (${identidad.error || "sin respuesta"}).`);
    if (identidad.fallaServicio) error.tipoIncidencia = "RENIEC";
    throw error;
  }
  if (identidad.esMenorEdad) throw new Error("El apoderado debe ser mayor de edad.");

  await pacienteIdentidadService.registrarPaciente(
    {
      dni: dniApoderado,
      nombres: identidad.nombres,
      apellidos: identidad.apellidos,
      fechaNacimiento: identidad.fechaNacimiento,
      esMenorEdad: false,
      dniApoderado: null,
    },
    client,
  );
}

async function registrarNuevaCita(client, datos) {
  const {
    dni,
    nombres,
    apellidos,
    fechaNacimiento,
    esMenorEdad = false,
    dniApoderado = null,
    telefono,
    nombreEspecialidad,
    tipoPaciente,
    preferenciaHoraria,
    numeroPoliza,
    placaVehiculo,
    companiaSeguro,
    fechaOrdenMedica,
    idMedicoPreferido = null,
  } = datos;

  const esSoat = tipoPaciente === "Seguro SOAT";
  let idEspecialidad = null;
  let tarifaAplicada = 0;

  if (!esSoat) {
    const esp = await especialidadesService.obtenerParaNuevaCita(client, nombreEspecialidad);
    idEspecialidad = esp.id;
    tarifaAplicada = esp.tarifa_base;
  }

  if (esMenorEdad && dniApoderado) await asegurarApoderado(client, dniApoderado);

  if (!(await pacientesRepository.existe(dni, client))) {
    if (!nombres || !apellidos || !fechaNacimiento) {
      throw new Error("Paciente nuevo requiere: nombres, apellidos, fecha_nacimiento.");
    }
    await pacienteIdentidadService.registrarPaciente(
      {
        dni,
        nombres: String(nombres).trim(),
        apellidos: String(apellidos).trim(),
        fechaNacimiento,
        esMenorEdad,
        dniApoderado,
      },
      client,
    );
  }

  const telefonoNormalizado = normalizarTelefono(telefono);
  if (telefonoNormalizado) {
    await pacienteIdentidadService.vincularTelefono(
      telefonoNormalizado,
      dni,
      { esTitular: !esMenorEdad, parentesco: esMenorEdad ? "Apoderado" : null },
      client,
    );
  }

  const idCitaMadre = esSoat ? await citasRepository.buscarCitaMadreSoat(dni, client) : null;
  const idMedicoPreferidoValido =
    !esSoat && idMedicoPreferido && (await medicosRepository.esActivoDeEspecialidad(idMedicoPreferido, idEspecialidad, client))
      ? idMedicoPreferido
      : null;

  const estadoInicial = esSoat ? "PENDIENTE_CARTA" : "PENDIENTE_COORDINACION";
  const id = await citasRepository.crear(
    {
      dni,
      idEspecialidad,
      tipoPaciente,
      preferenciaHoraria: preferenciaHoraria || "No especificado",
      tarifaAplicada,
      estado: estadoInicial,
      numeroPoliza: numeroPoliza || null,
      placaVehiculo: placaVehiculo || null,
      companiaSeguro: companiaSeguro || null,
      servicioSoat: esSoat ? nombreEspecialidad : null,
      fechaOrdenMedica: esSoat ? fechas.aFechaISO(fechaOrdenMedica) : null,
      idCitaMadre,
      idMedicoPreferido: idMedicoPreferidoValido,
    },
    client,
  );

  return { id, estado: estadoInicial, idCitaMadre };
}

module.exports = {
  normalizarTelefono,
  validarFechaOrdenMedica,
  validarDatosBasicos,
  registrarNuevaCita,
};
