const { twiml } = require("twilio");
const aiService = require("../services/aiService");
const pacienteIdentidadService = require("../services/pacienteIdentidadService");
const citasController = require("./citasController");
const pool = require("../config/database");

const ESPECIALIDADES = [
  "Pediatría","Ginecología","Oftalmología","Gastroenterología",
  "Traumatología","Urología","Neurocirugía","Cirugía Plástica",
  "Otorrinolaringología","Medicina General",
];

const sesiones = new Map();

function nuevaSesion() {
  return {
    paso: "inicio",
    telefono: null,
    dniPaciente: null,
    dniApoderado: null,
    esMenorEdad: false,
    nombresPaciente: null,
    tipoPaciente: null,
    numeroPoliza: null,
    companiaSeguro: null,
    especialidad: null,
  };
}

const whatsappController = {
  async recibirMensaje(req, res) {
    const texto      = (req.body.Body || "").trim();
    const telefonoWA = req.body.From || "";
    const telefono   = telefonoWA.replace("whatsapp:", "");
    const resp       = new twiml.MessagingResponse();

    if (!sesiones.has(telefonoWA)) sesiones.set(telefonoWA, nuevaSesion());
    const s = sesiones.get(telefonoWA);
    s.telefono = telefono;

    try {

      const pacientesVinculados = await pacienteIdentidadService.buscarPacientesPorTelefono(telefono);

      if (pacientesVinculados.length > 0) {
        const dniPrincipal = pacientesVinculados[0].dni_paciente;

        const citaEsperandoPago = await pool.query(
          `SELECT id FROM Citas
           WHERE dni_paciente = $1 AND estado_cita = 'PENDIENTE_ELECCION_PAGO'
           ORDER BY id DESC LIMIT 1`,
          [dniPrincipal]
        );

        if (citaEsperandoPago.rows.length > 0) {
          const opcion = texto.trim();
          if (opcion === "1" || opcion === "2") {
            const canalElegido = opcion === "1" ? "digital" : "presencial";
            const resultado = await citasController.procesarEleccionCanalPago(dniPrincipal, canalElegido);

            if (!resultado.success) {
              resp.message(resultado.error);
            } else if (canalElegido === "digital") {
              resp.message(
                resultado.linkPago
                  ? `💳 *Aquí está tu link de pago:*\n\n${resultado.linkPago}\n\n` +
                    `⏰ Tienes *24 horas* para completar el pago y asegurar tu cupo.\n\n` +
                    `Tu cita se confirmará automáticamente al pagar. ✅`
                  : `Tuvimos un problema generando tu link de pago. Por favor llama al (044) 284331.`
              );
            } else {
              resp.message(
                `✅ Perfecto, pagarás en *Caja* el día de tu cita. ` +
                `Llega 10 minutos antes con tu DNI. ¡Te esperamos! 🏥`
              );
            }
            res.type("text/xml");
            return res.send(resp.toString());
          } else {
            resp.message(
              `Tienes una cita coordinada esperando tu elección de pago. ` +
              `Por favor responde:\n\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`
            );
            res.type("text/xml");
            return res.send(resp.toString());
          }
        }
      }

      if (s.paso === "inicio") {
        const vinculados = pacientesVinculados;

        if (vinculados.length === 0) {
          s.paso = "esperando_dni";
          resp.message(
            `¡Hola! 👋 Soy el asistente virtual de la Clínica Fátima.\n\n` +
            `Para agendar una cita, indícame el *DNI* de la persona que se atenderá ` +
            `(puede ser el tuyo o el de un familiar).`
          );
        } else if (vinculados.length === 1) {
          const p = vinculados[0];
          s.paso = "confirmar_paciente_conocido";
          s._candidato = p;
          resp.message(
            `¡Hola de nuevo! 👋\n\n` +
            `¿Esta cita es para *${p.nombres} ${p.apellidos}*?\n\n` +
            `1️⃣ Sí, es para ${p.nombres}\n` +
            `2️⃣ No, es para otra persona (nuevo DNI)`
          );
        } else {
          s.paso = "elegir_paciente_familiar";
          s._candidatos = vinculados;
          const lista = vinculados.map((p, i) => `${i + 1}. ${p.nombres} ${p.apellidos}`).join("\n");
          resp.message(
            `¡Hola de nuevo! 👋 ¿Para quién es esta cita?\n\n${lista}\n\n` +
            `${vinculados.length + 1}. Otra persona (nuevo DNI)\n\n` +
            `Responde con el número de tu elección.`
          );
        }

      } else if (s.paso === "confirmar_paciente_conocido") {
        if (texto === "1") {
          const p = s._candidato;
          s.dniPaciente = p.dni_paciente;
          s.nombresPaciente = `${p.nombres} ${p.apellidos}`;
          s.esMenorEdad = p.es_menor_edad;
          s.paso = "esperando_tipo";
          resp.message(getMensajeTipoPaciente());
        } else {
          s.paso = "esperando_dni";
          resp.message("Entendido. Por favor indícame el *DNI* de la nueva persona a atender.");
        }

      } else if (s.paso === "elegir_paciente_familiar") {
        const num = parseInt(texto, 10);
        const candidatos = s._candidatos;

        if (num >= 1 && num <= candidatos.length) {
          const p = candidatos[num - 1];
          s.dniPaciente = p.dni_paciente;
          s.nombresPaciente = `${p.nombres} ${p.apellidos}`;
          s.esMenorEdad = p.es_menor_edad;
          s.paso = "esperando_tipo";
          resp.message(getMensajeTipoPaciente());
        } else if (num === candidatos.length + 1) {
          s.paso = "esperando_dni";
          resp.message("Por favor indícame el *DNI* de la nueva persona a atender.");
        } else {
          resp.message(`Por favor responde con un número del 1 al ${candidatos.length + 1}.`);
        }

      } else if (s.paso === "esperando_dni") {
        const dniLimpio = texto.replace(/[^0-9]/g, "");

        if (!/^\d{8}$/.test(dniLimpio)) {
          resp.message("El DNI debe tener exactamente 8 dígitos numéricos. Por favor inténtalo de nuevo.");
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const activa = await pool.query(
          `SELECT id, estado_cita FROM Citas
           WHERE dni_paciente = $1 AND estado_cita NOT IN ('CONFIRMADA','NO_ASISTIO','CANCELADO')
           ORDER BY id DESC LIMIT 1`,
          [dniLimpio]
        );
        if (activa.rows.length > 0) {
          resp.message(getMensajeCitaActiva(activa.rows[0].estado_cita, activa.rows[0].id));
          sesiones.delete(telefonoWA);
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const identidad = await pacienteIdentidadService.validarYClasificarPaciente(dniLimpio);

        if (!identidad.existe) {
          resp.message(
            `No pudimos verificar ese DNI en el Registro Nacional. ` +
            `Por favor verifica el número, o llámanos al (044) 284331.`
          );
          res.type("text/xml");
          return res.send(resp.toString());
        }

        s.dniPaciente = dniLimpio;
        s.nombresPaciente = `${identidad.nombres} ${identidad.apellidos}`.trim();
        s.esMenorEdad = identidad.esMenorEdad;
        s._fechaNacimiento = identidad.fechaNacimiento;

        if (identidad.esMenorEdad && !identidad.dniApoderado) {
          s.paso = "esperando_dni_apoderado";
          resp.message(
            `He identificado que *${s.nombresPaciente}* es menor de edad.\n\n` +
            `Por políticas de la clínica, necesitamos el *DNI del padre, madre o tutor* ` +
            `responsable para continuar con el agendamiento.`
          );
        } else {
          s.paso = "esperando_tipo";
          resp.message(
            `Gracias. Identifiqué a *${s.nombresPaciente}*.\n\n${getMensajeTipoPaciente()}`
          );
        }

      } else if (s.paso === "esperando_dni_apoderado") {
        const dniApoderadoLimpio = texto.replace(/[^0-9]/g, "");

        if (!/^\d{8}$/.test(dniApoderadoLimpio)) {
          resp.message("El DNI del apoderado debe tener 8 dígitos. Inténtalo de nuevo.");
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const identidadApoderado = await pacienteIdentidadService.validarYClasificarPaciente(dniApoderadoLimpio);

        if (!identidadApoderado.existe) {
          resp.message("No pudimos verificar el DNI del apoderado. Por favor revisa el número.");
          res.type("text/xml");
          return res.send(resp.toString());
        }

        if (identidadApoderado.esMenorEdad) {
          resp.message("El apoderado debe ser una persona mayor de edad. Por favor proporciona otro DNI.");
          res.type("text/xml");
          return res.send(resp.toString());
        }

        s.dniApoderado = dniApoderadoLimpio;
        s.paso = "esperando_tipo";
        resp.message(
          `Apoderado registrado: *${identidadApoderado.nombres} ${identidadApoderado.apellidos}*.\n\n` +
          getMensajeTipoPaciente()
        );

      } else if (s.paso === "esperando_tipo") {
        const tipoMap = {
          "1": "Particular", "particular": "Particular",
          "2": "Seguro",     "seguro": "Seguro",
          "3": "Seguro SOAT","soat": "Seguro SOAT",
        };
        const tipo = tipoMap[texto.toLowerCase().trim()];

        if (!tipo) {
          resp.message("Por favor responde con 1, 2 o 3 según el tipo de cobertura.");
        } else {
          s.tipoPaciente = tipo;

          if (tipo === "Particular") {
            s.paso = "esperando_especialidad";
            resp.message(getMensajeEspecialidades());
          } else {
            s.paso = "esperando_compania_seguro";
            resp.message(
              `¿Cuál es tu compañía de seguro? (Ej: Rímac, Pacífico, Mapfre, La Positiva)`
            );
          }
        }

      } else if (s.paso === "esperando_compania_seguro") {
        s.companiaSeguro = texto.trim();
        s.paso = "esperando_numero_poliza";
        resp.message(
          `Por favor indícame tu *número de póliza* ` +
          `(lo encuentras en tu carnet del seguro o en tu app de la aseguradora).\n\n` +
          `Si es SOAT, indica el número de la *placa del vehículo* involucrado.`
        );

      } else if (s.paso === "esperando_numero_poliza") {
        s.numeroPoliza = texto.trim();
        s.paso = "esperando_especialidad";
        resp.message(
          `Registrado. ⚠️ Recuerda que para pacientes con seguro, nuestra administración ` +
          `verificará tu póliza directamente con *${s.companiaSeguro}* y tramitará la ` +
          `Carta de Garantía (proceso de 1 a 3 días hábiles).\n\n` +
          getMensajeEspecialidades()
        );

      } else if (s.paso === "esperando_especialidad") {
        const num = parseInt(texto, 10);
        const esp = (num >= 1 && num <= ESPECIALIDADES.length)
          ? ESPECIALIDADES[num - 1]
          : ESPECIALIDADES.find(e => e.toLowerCase().includes(texto.toLowerCase())) || null;

        if (!esp) {
          resp.message(`No reconocí esa especialidad. Responde con un número del 1 al ${ESPECIALIDADES.length}.`);
        } else {
          s.especialidad = esp;
          await registrarFlujoCompleto(s);

          resp.message(
            `✅ ¡Listo! Hemos registrado la solicitud de *${s.especialidad}* para *${s.nombresPaciente}*.\n\n` +
            `🔔 Nuestra secretaría coordinará la agenda con el médico y te escribirá ` +
            `por este WhatsApp con la fecha y hora exactas.\n\n` +
            `Si tienes dudas, llámanos al *(044) 284331*. ¡Gracias por confiar en nosotros! 🏥`
          );
          sesiones.delete(telefonoWA);
        }

      } else {
        const iaResp = await aiService.procesarMensaje(texto);
        resp.message(iaResp);
      }

      res.type("text/xml");
      return res.send(resp.toString());

    } catch (err) {
      console.error("[WhatsApp] Error:", err.message);
      resp.message("Ocurrió un error interno. Por favor llámanos al (044) 284331.");
      res.type("text/xml");
      return res.send(resp.toString());
    }
  },
};

function getMensajeTipoPaciente() {
  return (
    `¿Cómo cubrirás el costo de la consulta?\n\n` +
    `1️⃣ Pago particular\n` +
    `2️⃣ Seguro médico (Pacífico, Rímac, etc.)\n` +
    `3️⃣ SOAT\n\n` +
    `Responde con el número.`
  );
}

function getMensajeEspecialidades() {
  return (
    `¿Para qué especialidad es la consulta?\n\n` +
    ESPECIALIDADES.map((e, i) => `${i + 1}. ${e}`).join("\n") +
    `\n\nResponde con el número o el nombre.`
  );
}

function getMensajeCitaActiva(estado, idCita) {
  const msgs = {
    PENDIENTE_COORDINACION:     "Tu solicitud está siendo revisada por Secretaria.",
    PENDIENTE_CARTA:            "Tu solicitud está siendo revisada por Secretaria (seguro/SOAT).",
    PENDIENTE_APROBACION_CARTA: "Tu cita ya tiene médico y fecha. Administración está aprobando tu Carta de Garantía (1-3 días hábiles).",
    PENDIENTE_ELECCION_PAGO:    "Tu cita ya está coordinada. Por favor responde 1 (digital) o 2 (presencial) para elegir tu método de pago.",
    PENDIENTE_PAGO:             "Tu cita está coordinada y esperando tu pago. Revisa el link que te enviamos.",
    CITA_COORDINADA:            "Tu cita ya está confirmada. Si necesitas ayuda llámanos al (044) 284331.",
  };
  return (
    `ℹ️ Ya tienes una solicitud en proceso:\n${msgs[estado] || `Estado: ${estado}`}\n\n` +
    `Ref. #${idCita} — Clínica Santa Ana.`
  );
}

async function registrarFlujoCompleto(s) {
  await pacienteIdentidadService.registrarPaciente({
    dni: s.dniPaciente,
    nombres: s.nombresPaciente.split(" ")[0],
    apellidos: s.nombresPaciente.split(" ").slice(1).join(" "),
    fechaNacimiento: s._fechaNacimiento || null,
    esMenorEdad: s.esMenorEdad,
    dniApoderado: s.dniApoderado,
  });

  await pacienteIdentidadService.vincularTelefono(s.telefono, s.dniPaciente, {
    esTitular: !s.esMenorEdad,
    parentesco: s.esMenorEdad ? "Apoderado" : null,
  });

  const esp = await pool.query(
    "SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1",
    [s.especialidad]
  );
  if (esp.rows.length === 0) throw new Error(`Especialidad '${s.especialidad}' no existe.`);

  const estadoInicial = (s.tipoPaciente === "Seguro" || s.tipoPaciente === "Seguro SOAT")
    ? "PENDIENTE_CARTA"
    : "PENDIENTE_COORDINACION";

  await pool.query(
    `INSERT INTO Citas
       (dni_paciente, id_especialidad, id_medico, tipo_paciente,
        tarifa_aplicada, estado_cita, numero_poliza, compania_seguro)
     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
    [
      s.dniPaciente, esp.rows[0].id, s.tipoPaciente,
      esp.rows[0].tarifa_base, estadoInicial,
      s.numeroPoliza || null, s.companiaSeguro || null,
    ]
  );

  console.log(
    `[WhatsApp] Cita registrada: DNI=${s.dniPaciente} (apoderado=${s.dniApoderado || 'N/A'}), ` +
    `esp=${s.especialidad}, tipo=${s.tipoPaciente}`
  );
}

module.exports = whatsappController;