const { twiml } = require("twilio");
const aiService = require("../services/aiService");
const pacienteIdentidadService = require("../services/pacienteIdentidadService");
const citasController = require("./citasController");
const pool = require("../config/database");

const ESPECIALIDADES = [
  "Pediatría",
  "Ginecología",
  "Oftalmología",
  "Gastroenterología",
  "Traumatología",
  "Urología",
  "Neurocirugía",
  "Cirugía Plástica",
  "Otorrinolaringología",
  "Medicina General",
];

const sesiones = new Map();

function nuevaSesion() {
  return {
    paso: "esperando_intencion",
    telefono: null,
    dniPaciente: null,
    dniApoderado: null,
    esMenorEdad: false,
    nombresPaciente: null,
    tipoPaciente: null,
    numeroPoliza: null,
    companiaSeguro: null,
    especialidad: null,
    preferenciaHoraria: null,
    _saludoEnviado: false,
  };
}

const PALABRAS_INTENCION_AGENDAR = [
  "agendar",
  "agenda",
  "cita",
  "consulta",
  "quiero atenderme",
  "quiero una cita",
  "necesito una cita",
  "reservar",
  "programar",
  "sacar cita",
  "sacar una cita",
  "quiero ir",
  "atencion",
  "atención",
];

function tieneIntencionDeAgendar(texto) {
  const limpio = texto.trim().toLowerCase();
  return PALABRAS_INTENCION_AGENDAR.some((p) => limpio.includes(p));
}

const PALABRAS_INTERROGATIVAS = [
  "qué",
  "que",
  "cómo",
  "como",
  "cuándo",
  "cuando",
  "dónde",
  "donde",
  "cuánto",
  "cuanto",
  "cuál",
  "cual",
  "quién",
  "quien",
  "por qué",
  "porque",
];

function pareceUnaPregunta(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio.length === 0) return false;

  if (/^\d+$/.test(limpio)) return false;
  if (limpio.length <= 3) return false;

  if (limpio.includes("?") || limpio.includes("¿")) return true;
  if (
    PALABRAS_INTERROGATIVAS.some(
      (p) => limpio.startsWith(p) || limpio.includes(` ${p} `),
    )
  )
    return true;

  const palabras = limpio.split(/\s+/);
  if (palabras.length > 4 && !/\d/.test(limpio)) return true;

  return false;
}

function getMensajeRecordatorioPaso(paso, s) {
  const recordatorios = {
    esperando_dni:
      "Cuando gustes, indícame el *DNI* de la persona que se atenderá para continuar.",
    esperando_dni_apoderado:
      "Cuando gustes, indícame el *DNI del apoderado* para continuar.",
    esperando_tipo: `Cuando gustes, continuemos:\n\n${getMensajeTipoPaciente()}`,
    esperando_compania_seguro:
      "Cuando gustes, indícame el nombre de tu *aseguradora* para continuar.",
    esperando_numero_poliza:
      "Cuando gustes, indícame tu *número de póliza* para continuar.",
    esperando_especialidad: `Cuando gustes, continuemos:\n\n${getMensajeEspecialidades()}`,
    esperando_preferencia_horaria:
      "Cuando gustes, indícame si prefieres tu cita en la *mañana* o en la *tarde*.",
  };
  return recordatorios[paso] || null;
}

const whatsappController = {
  async recibirMensaje(req, res) {
    const startTime = Date.now();
    const texto = (req.body.Body || "").trim();
    const telefonoWA = req.body.From || "";
    const telefono = telefonoWA.replace("whatsapp:", "");
    const resp = new twiml.MessagingResponse();

    if (!sesiones.has(telefonoWA)) sesiones.set(telefonoWA, nuevaSesion());
    const s = sesiones.get(telefonoWA);
    s.telefono = telefono;

    pool
      .query(
        `INSERT INTO Logs_WhatsApp (telefono, direccion, mensaje, paso_sesion) VALUES ($1, 'IN', $2, $3)`,
        [telefono, texto, s.paso],
      )
      .catch(() => {});

    try {
      const pacientesVinculados =
        await pacienteIdentidadService.buscarPacientesPorTelefono(telefono);

      if (pacientesVinculados.length > 0) {
        const dniPrincipal = pacientesVinculados[0].dni_paciente;

        const citaEsperandoPago = await pool.query(
          `SELECT id FROM Citas
           WHERE dni_paciente = $1 AND estado_cita = 'PENDIENTE_ELECCION_PAGO'
           ORDER BY id DESC LIMIT 1`,
          [dniPrincipal],
        );

        if (citaEsperandoPago.rows.length > 0) {
          const opcion = texto.trim();
          if (opcion === "1" || opcion === "2") {
            const canalElegido = opcion === "1" ? "digital" : "presencial";
            const resultado = await citasController.procesarEleccionCanalPago(
              dniPrincipal,
              canalElegido,
            );

            if (!resultado.success) {
              resp.message(resultado.error);
            } else if (canalElegido === "digital") {
              resp.message(
                resultado.linkPago
                  ? `💳 *Aquí está tu link de pago:*\n\n${resultado.linkPago}\n\n` +
                      `⏰ Tienes *24 horas* para completar el pago y asegurar tu cupo.\n\n` +
                      `Tu cita se confirmará automáticamente al pagar. ✅`
                  : `Tuvimos un problema generando tu link de pago. Por favor llama al (044) 284331.`,
              );
            } else {
              resp.message(
                `✅ Perfecto, pagarás en *Caja* el día de tu cita. ` +
                  `Llega 10 minutos antes con tu DNI. ¡Te esperamos! 🏥`,
              );
            }
            res.type("text/xml");
            return res.send(resp.toString());
          } else if (pareceUnaPregunta(texto)) {
            const iaResp = await aiService.procesarMensaje(texto);
            resp.message(
              `${iaResp}\n\n---\n` +
                `Tienes una cita coordinada esperando tu elección de pago. ` +
                `Responde:\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`,
            );
            res.type("text/xml");
            return res.send(resp.toString());
          } else {
            resp.message(
              `Tienes una cita coordinada esperando tu elección de pago. ` +
                `Por favor responde:\n\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`,
            );
            res.type("text/xml");
            return res.send(resp.toString());
          }
        }

        if (texto.trim().toLowerCase() === "regenerar") {
          const resultado =
            await citasController.regenerarLinkPago(dniPrincipal);

          if (!resultado.success) {
            resp.message(
              resultado.cupoOcupado
                ? `😔 ${resultado.error}\n\nEscríbenos "agendar una cita" para coordinar un nuevo horario.`
                : resultado.error,
            );
          } else {
            resp.message(
              resultado.linkPago
                ? `💳 *Aquí está tu nuevo link de pago:*\n\n${resultado.linkPago}\n\n` +
                    `⏰ Tienes *24 horas* para completar el pago.\n\n` +
                    `Tu cita se confirmará automáticamente al pagar. ✅`
                : `Tuvimos un problema generando tu nuevo link. Por favor llama al (044) 284331.`,
            );
          }
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const citaPendientePago = await pool.query(
          `SELECT id, estado_cita FROM Citas
           WHERE dni_paciente = $1 AND estado_cita IN ('PENDIENTE_PAGO', 'PAGO_EXPIRADO')
           ORDER BY id DESC LIMIT 1`,
          [dniPrincipal],
        );

        if (citaPendientePago.rows.length > 0) {
          const { estado_cita, id } = citaPendientePago.rows[0];

          if (estado_cita === "PAGO_EXPIRADO") {
            resp.message(
              `⚠️ Tu link de pago anterior venció (Ref. #${id}).\n\n` +
                `Escribe *"regenerar"* para obtener un nuevo enlace de pago, ` +
                `si tu horario aún está disponible.`,
            );
          } else {
            resp.message(
              `ℹ️ Tienes una cita pendiente de pago (Ref. #${id}).\n\n` +
                `Si el link que te enviamos no funciona o ya venció, ` +
                `escribe *"regenerar"* para obtener uno nuevo.\n\n` +
                `Si prefieres pagar en persona, llámanos al *(044) 284331* ` +
                `para cambiar tu método de pago.`,
            );
          }
          res.type("text/xml");
          return res.send(resp.toString());
        }
      }

      const pasosConEscape = [
        "esperando_dni",
        "esperando_dni_apoderado",
        "esperando_compania_seguro",
        "esperando_numero_poliza",
        "esperando_especialidad",
        "esperando_preferencia_horaria",
      ];

      if (pasosConEscape.includes(s.paso) && pareceUnaPregunta(texto)) {
        const iaResp = await aiService.procesarMensaje(texto);
        const recordatorio = getMensajeRecordatorioPaso(s.paso, s);
        resp.message(
          recordatorio ? `${iaResp}\n\n---\n${recordatorio}` : iaResp,
        );
        res.type("text/xml");
        return res.send(resp.toString());
      }

      if (s.paso === "esperando_intencion") {
        if (tieneIntencionDeAgendar(texto)) {
          s.paso = "inicio";
          return await iniciarFlujoAgendamiento(
            s,
            pacientesVinculados,
            resp,
            res,
          );
        }

        if (s._saludoEnviado) {
          const iaResp = await aiService.procesarMensaje(texto);
          resp.message(
            `${iaResp}\n\n---\n` +
              `Si en algún momento deseas *agendar una cita*, solo dímelo. 😊`,
          );
        } else {
          s._saludoEnviado = true;
          resp.message(
            `¡Hola! 👋 Soy el asistente virtual de la Clínica Fátima.\n\n` +
              `¿En qué puedo ayudarte? Puedo darte información sobre *precios*, ` +
              `*horarios*, *especialidades*, *ubicación* o *seguros* — o ayudarte ` +
              `a *agendar una cita*.`,
          );
        }
      } else if (s.paso === "inicio") {
        return await iniciarFlujoAgendamiento(
          s,
          pacientesVinculados,
          resp,
          res,
        );
      } else if (s.paso === "confirmar_paciente_conocido") {
        if (texto === "1") {
          const p = s._candidato;
          s.dniPaciente = p.dni_paciente;
          s.nombresPaciente = `${p.nombres} ${p.apellidos}`;
          s._nombresReales = p.nombres;
          s._apellidosReales = p.apellidos;
          s.esMenorEdad = p.es_menor_edad;
          s._esPacienteNuevo = false;
          s.paso = "esperando_tipo";
          resp.message(getMensajeTipoPaciente());
        } else {
          s.paso = "esperando_dni";
          resp.message(
            "Entendido. Por favor indícame el *DNI* de la nueva persona a atender.",
          );
        }
      } else if (s.paso === "elegir_paciente_familiar") {
        const num = parseInt(texto, 10);
        const candidatos = s._candidatos;

        if (num >= 1 && num <= candidatos.length) {
          const p = candidatos[num - 1];
          s.dniPaciente = p.dni_paciente;
          s.nombresPaciente = `${p.nombres} ${p.apellidos}`;
          s._nombresReales = p.nombres;
          s._apellidosReales = p.apellidos;
          s.esMenorEdad = p.es_menor_edad;
          s._esPacienteNuevo = false;
          s.paso = "esperando_tipo";
          resp.message(getMensajeTipoPaciente());
        } else if (num === candidatos.length + 1) {
          s.paso = "esperando_dni";
          resp.message(
            "Por favor indícame el *DNI* de la nueva persona a atender.",
          );
        } else {
          resp.message(
            `Por favor responde con un número del 1 al ${candidatos.length + 1}.`,
          );
        }
      } else if (s.paso === "esperando_dni") {
        const dniLimpio = texto.replace(/[^0-9]/g, "");

        if (!/^\d{8}$/.test(dniLimpio)) {
          resp.message(
            "El DNI debe tener exactamente 8 dígitos numéricos. Por favor inténtalo de nuevo.",
          );
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const activa = await pool.query(
          `SELECT id, estado_cita FROM Citas
           WHERE dni_paciente = $1 AND estado_cita NOT IN ('CONFIRMADA','NO_ASISTIO','CANCELADO')
           ORDER BY id DESC LIMIT 1`,
          [dniLimpio],
        );
        if (activa.rows.length > 0) {
          resp.message(
            getMensajeCitaActiva(activa.rows[0].estado_cita, activa.rows[0].id),
          );
          sesiones.delete(telefonoWA);
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const identidad =
          await pacienteIdentidadService.validarYClasificarPaciente(dniLimpio);

        if (!identidad.existe) {
          resp.message(
            `No pudimos verificar ese DNI en el Registro Nacional. ` +
              `Por favor verifica el número, o llámanos al (044) 284331.`,
          );
          res.type("text/xml");
          return res.send(resp.toString());
        }

        s.dniPaciente = dniLimpio;
        s.nombresPaciente =
          `${identidad.nombres} ${identidad.apellidos}`.trim();
        s._nombresReales = identidad.nombres;
        s._apellidosReales = identidad.apellidos;
        s.esMenorEdad = identidad.esMenorEdad;
        s._fechaNacimiento = identidad.fechaNacimiento;
        s._esPacienteNuevo = identidad.nuevo;

        if (identidad.esMenorEdad && !identidad.dniApoderado) {
          s.paso = "esperando_dni_apoderado";
          resp.message(
            `He identificado que *${s.nombresPaciente}* es menor de edad. 👶\n\n` +
              `Por políticas de la clínica, necesitamos el *DNI del padre, madre o tutor* ` +
              `responsable para continuar con el agendamiento.`,
          );
        } else {
          s.paso = "esperando_tipo";
          resp.message(
            `Gracias. Identifiqué a *${s.nombresPaciente}*.\n\n${getMensajeTipoPaciente()}`,
          );
        }
      } else if (s.paso === "esperando_dni_apoderado") {
        const dniApoderadoLimpio = texto.replace(/[^0-9]/g, "");

        if (!/^\d{8}$/.test(dniApoderadoLimpio)) {
          resp.message(
            "El DNI del apoderado debe tener 8 dígitos. Inténtalo de nuevo.",
          );
          res.type("text/xml");
          return res.send(resp.toString());
        }

        const identidadApoderado =
          await pacienteIdentidadService.validarYClasificarPaciente(
            dniApoderadoLimpio,
          );

        if (!identidadApoderado.existe) {
          resp.message(
            "No pudimos verificar el DNI del apoderado. Por favor revisa el número.",
          );
          res.type("text/xml");
          return res.send(resp.toString());
        }

        if (identidadApoderado.esMenorEdad) {
          resp.message(
            "El apoderado debe ser una persona mayor de edad. Por favor proporciona otro DNI.",
          );
          res.type("text/xml");
          return res.send(resp.toString());
        }

        s.dniApoderado = dniApoderadoLimpio;
        s.paso = "esperando_tipo";
        resp.message(
          `Apoderado registrado: *${identidadApoderado.nombres} ${identidadApoderado.apellidos}*.\n\n` +
            getMensajeTipoPaciente(),
        );
      } else if (s.paso === "esperando_tipo") {
        const tipoMap = {
          1: "Particular",
          particular: "Particular",
          2: "Seguro",
          seguro: "Seguro",
          3: "Seguro SOAT",
          soat: "Seguro SOAT",
        };
        const tipo = tipoMap[texto.toLowerCase().trim()];

        if (!tipo) {
          resp.message(
            "Por favor responde con 1, 2 o 3 según el tipo de cobertura.",
          );
        } else {
          s.tipoPaciente = tipo;

          if (tipo === "Particular") {
            s.paso = "esperando_especialidad";
            resp.message(getMensajeEspecialidades());
          } else {
            s.paso = "esperando_compania_seguro";
            resp.message(
              `¿Cuál es tu compañía de seguro? (Ej: Rímac, Pacífico, Mapfre, La Positiva)`,
            );
          }
        }
      } else if (s.paso === "esperando_compania_seguro") {
        s.companiaSeguro = texto.trim();
        s.paso = "esperando_numero_poliza";
        resp.message(
          `Por favor indícame tu *número de póliza* ` +
            `(lo encuentras en tu carnet del seguro o en tu app de la aseguradora).\n\n` +
            `Si es SOAT, indica el número de la *placa del vehículo* involucrado.`,
        );
      } else if (s.paso === "esperando_numero_poliza") {
        s.numeroPoliza = texto.trim();
        s.paso = "esperando_especialidad";
        resp.message(
          `Registrado. ⚠️ Recuerda que para pacientes con seguro, nuestra administración ` +
            `verificará tu póliza directamente con *${s.companiaSeguro}* y tramitará la ` +
            `Carta de Garantía (proceso de 1 a 3 días hábiles).\n\n` +
            getMensajeEspecialidades(),
        );
      } else if (s.paso === "esperando_especialidad") {
        const num = parseInt(texto, 10);
        const esp =
          num >= 1 && num <= ESPECIALIDADES.length
            ? ESPECIALIDADES[num - 1]
            : ESPECIALIDADES.find((e) =>
                e.toLowerCase().includes(texto.toLowerCase()),
              ) || null;

        if (!esp) {
          resp.message(
            `No reconocí esa especialidad. Responde con un número del 1 al ${ESPECIALIDADES.length}.`,
          );
        } else {
          s.especialidad = esp;
          s.paso = "esperando_preferencia_horaria";
          resp.message(
            `Perfecto, *${esp}*. Por último: ¿prefieres tu cita en la *mañana* o en la *tarde*?\n\n` +
              `1️⃣ Mañana\n2️⃣ Tarde`,
          );
        }
      } else if (s.paso === "esperando_preferencia_horaria") {
        const prefMap = {
          1: "Mañana",
          mañana: "Mañana",
          manana: "Mañana",
          2: "Tarde",
          tarde: "Tarde",
        };
        const pref = prefMap[texto.toLowerCase().trim()];

        if (!pref) {
          resp.message("Por favor responde 1 para *Mañana* o 2 para *Tarde*.");
        } else {
          s.preferenciaHoraria = pref;
          await registrarFlujoCompleto(s);

          resp.message(
            `✅ ¡Listo! Hemos registrado la solicitud de *${s.especialidad}* (preferencia: ${pref}) ` +
              `para *${s.nombresPaciente}*.\n\n` +
              `🔔 Nuestra secretaría coordinará la agenda con el médico y te escribirá ` +
              `por este WhatsApp con la fecha y hora exactas.\n\n` +
              `Si tienes dudas, llámanos al *(044) 284331*. ¡Gracias por confiar en nosotros! 🏥`,
          );
          sesiones.delete(telefonoWA);
        }
      } else {
        const iaResp = await aiService.procesarMensaje(texto);
        resp.message(iaResp);
      }

      const tiempoMs = Date.now() - startTime;
      pool
        .query(
          `UPDATE Logs_WhatsApp SET tiempo_respuesta_ms = $1
         WHERE id = (SELECT id FROM Logs_WhatsApp WHERE telefono = $2 AND direccion = 'IN' ORDER BY fecha DESC LIMIT 1)`,
          [tiempoMs, telefono],
        )
        .catch(() => {});

      res.type("text/xml");
      return res.send(resp.toString());
    } catch (err) {
      console.error("[WhatsApp] Error en recibirMensaje:", err.message);
      console.error("[WhatsApp] Código Postgres:", err.code || "N/A");
      console.error("[WhatsApp] Detalle:", err.detail || "N/A");
      console.error("[WhatsApp] Constraint violado:", err.constraint || "N/A");
      console.error("[WhatsApp] Paso de la sesión al fallar:", s.paso);
      console.error("[WhatsApp] Stack:", err.stack);

      resp.message(
        "Ocurrió un error interno. Por favor llámanos al (044) 284331.",
      );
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
    PENDIENTE_COORDINACION: "Tu solicitud está siendo revisada por Secretaria.",
    PENDIENTE_CARTA:
      "Tu solicitud está siendo revisada por Secretaria (seguro/SOAT).",
    PENDIENTE_APROBACION_CARTA:
      "Tu cita ya tiene médico y fecha. Administración está aprobando tu Carta de Garantía (1-3 días hábiles).",
    PENDIENTE_ELECCION_PAGO:
      "Tu cita ya está coordinada. Por favor responde 1 (digital) o 2 (presencial) para elegir tu método de pago.",
    PENDIENTE_PAGO:
      "Tu cita está coordinada y esperando tu pago. Revisa el link que te enviamos.",
    PAGO_EXPIRADO:
      'Tu enlace de pago anterior venció. Responde "regenerar" para intentar obtener uno nuevo, si tu horario sigue disponible.',
    CITA_COORDINADA:
      "Tu cita ya está confirmada. Si necesitas ayuda llámanos al (044) 284331.",
  };
  return (
    `ℹ️ Ya tienes una solicitud en proceso:\n${msgs[estado] || `Estado: ${estado}`}\n\n` +
    `Ref. #${idCita} — Clínica Santa Ana.`
  );
}

async function iniciarFlujoAgendamiento(s, vinculados, resp, res) {
  if (vinculados.length === 0) {
    s.paso = "esperando_dni";
    resp.message(
      `¡Perfecto! Para agendar tu cita, indícame el *DNI* de la persona ` +
        `que se atenderá (puede ser el tuyo o el de un familiar).`,
    );
  } else if (vinculados.length === 1) {
    const p = vinculados[0];
    s.paso = "confirmar_paciente_conocido";
    s._candidato = p;
    resp.message(
      `¡Perfecto! ¿Esta cita es para *${p.nombres} ${p.apellidos}*?\n\n` +
        `1️⃣ Sí, es para ${p.nombres}\n` +
        `2️⃣ No, es para otra persona (nuevo DNI)`,
    );
  } else {
    s.paso = "elegir_paciente_familiar";
    s._candidatos = vinculados;
    const lista = vinculados
      .map((p, i) => `${i + 1}. ${p.nombres} ${p.apellidos}`)
      .join("\n");
    resp.message(
      `¡Perfecto! ¿Para quién es esta cita?\n\n${lista}\n\n` +
        `${vinculados.length + 1}. Otra persona (nuevo DNI)\n\n` +
        `Responde con el número de tu elección.`,
    );
  }

  res.type("text/xml");
  return res.send(resp.toString());
}

async function registrarFlujoCompleto(s) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (s._esPacienteNuevo) {
      await pacienteIdentidadService.registrarPaciente(
        {
          dni: s.dniPaciente,
          nombres: s._nombresReales,
          apellidos: s._apellidosReales,
          fechaNacimiento: s._fechaNacimiento,
          esMenorEdad: s.esMenorEdad,
          dniApoderado: s.dniApoderado,
        },
        client,
      );
    }
    await pacienteIdentidadService.vincularTelefono(
      s.telefono,
      s.dniPaciente,
      {
        esTitular: !s.esMenorEdad,
        parentesco: s.esMenorEdad ? "Apoderado" : null,
      },
      client,
    );

    const esp = await client.query(
      "SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1",
      [s.especialidad],
    );
    if (esp.rows.length === 0)
      throw new Error(`Especialidad '${s.especialidad}' no existe.`);

    const estadoInicial =
      s.tipoPaciente === "Seguro" || s.tipoPaciente === "Seguro SOAT"
        ? "PENDIENTE_CARTA"
        : "PENDIENTE_COORDINACION";

    await client.query(
      `INSERT INTO Citas
         (dni_paciente, id_especialidad, id_medico, tipo_paciente,
          preferencia_horaria, tarifa_aplicada, estado_cita,
          numero_poliza, compania_seguro)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8)`,
      [
        s.dniPaciente,
        esp.rows[0].id,
        s.tipoPaciente,
        s.preferenciaHoraria || "No especificado",
        esp.rows[0].tarifa_base,
        estadoInicial,
        s.numeroPoliza || null,
        s.companiaSeguro || null,
      ],
    );

    await client.query("COMMIT");

    console.log(
      `[WhatsApp] Cita registrada: DNI=${s.dniPaciente} (apoderado=${s.dniApoderado || "N/A"}), ` +
        `esp=${s.especialidad}, tipo=${s.tipoPaciente}, pref=${s.preferenciaHoraria}`,
    );
  } catch (err) {
    await client.query("ROLLBACK");

    console.error("[registrarFlujoCompleto] Error:", err.message);
    console.error(
      "[registrarFlujoCompleto] Código Postgres:",
      err.code || "N/A",
    );
    console.error("[registrarFlujoCompleto] Detalle:", err.detail || "N/A");
    console.error(
      "[registrarFlujoCompleto] Constraint:",
      err.constraint || "N/A",
    );
    console.error(
      "[registrarFlujoCompleto] Datos de sesión:",
      JSON.stringify(s, null, 2),
    );

    try {
      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, dni_implicado, mensaje_log, estado_http)
         VALUES ('REGISTRO_CITA_WHATSAPP_FALLIDO', $1, $2, 500)`,
        [
          s.dniPaciente || null,
          `Fallo: ${err.message} | constraint: ${err.constraint || "N/A"}`,
        ],
      );
    } catch (logErr) {
      console.error(
        "[registrarFlujoCompleto] Error registrando auditoría:",
        logErr.message,
      );
    }

    throw err;
  } finally {
    client.release();
  }
}

module.exports = whatsappController;
