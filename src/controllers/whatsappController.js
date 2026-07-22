const { twiml } = require("twilio");
const aiService = require("../services/aiService");
const pacienteIdentidadService = require("../services/pacienteIdentidadService");
const citasController = require("./citasController");
const pool = require("../config/database");
const whatsappService = require("../services/whatsappService");

const ESPECIALIDADES = [
  "Alergología",
  "Anestesiología",
  "Cirugía General",
  "Cirugía Pediátrica",
  "Cirugía Plástica",
  "Cirugía Tórax y Cardiovascular",
  "Gastroenterología",
  "Ginecología",
  "Hematología",
  "Medicina General",
  "Medicina Intensiva (UCI)",
  "Medicina Interna",
  "Neurocirugía",
  "Neurología",
  "Obstetricia",
  "Odontología",
  "Oftalmología",
  "Otorrinolaringología",
  "Pediatría",
  "Psicología",
  "Traumatología",
  "Urología",
];

const SERVICIOS_SOAT = [
  "Traumatología",
  "Fisioterapia",
  "Rehabilitación",
  "Neurocirugía",
  "Neurología",
  "Cirugía General",
  "Cirugía Plástica",
  "Medicina General",
  "Psicología",
  "Oftalmología",
  "Otorrinolaringología",
  "Medicina Intensiva",
];

function distanciaLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0),
      );
  return dp[m][n];
}

function normalizarTexto(t) {
  return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function encontrarServicioSOAT(texto) {
  const limpio = normalizarTexto(texto.trim());
  if (limpio.length < 3) return null;

  for (const servicio of SERVICIOS_SOAT) {
    const norm = normalizarTexto(servicio);
    if (norm.includes(limpio) || limpio.includes(norm.split(" ")[0]))
      return servicio;
  }

  let mejor = null;
  let mejorDist = Infinity;
  for (const servicio of SERVICIOS_SOAT) {
    const norm = normalizarTexto(servicio);
    const primera = norm.split(" ")[0];
    const truncada = primera.slice(0, limpio.length);
    const d = Math.min(
      distanciaLevenshtein(limpio, primera),
      distanciaLevenshtein(limpio, truncada),
    );
    if (d < mejorDist) {
      mejorDist = d;
      mejor = servicio;
    }
  }

  const umbral = Math.max(2, Math.floor(limpio.length * 0.35));
  return mejorDist <= umbral ? mejor : null;
}

const ASEGURADORAS_SOAT = [
  "Interseguro",
  "La Positiva",
  "Protecta Seguros",
  "Rímac Seguros",
  "Pacífico Seguros",
  "Qualitas Seguros",
  "Vivir Seguros",
  "Mapfre Seguros",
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
    placaVehiculo: null,
    companiaSeguro: null,
    fechaOrdenMedica: null,
    especialidad: null,
    preferenciaHoraria: null,
    _saludoEnviado: false,
  };
}

const PALABRAS_INTENCION_PARTICULAR = [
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
  "particular",
];

const PALABRAS_INTENCION_SOAT = [
  "reprogramar",
  "reagendar",
  "cambiar mi cita",
  "cambiar cita",
  "control",
  "orden médica",
  "orden medica",
  "soat",
  "accidente",
  "seguro",
];

function detectarIntencion(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio === "1") return "Particular";
  if (limpio === "2") return "Seguro SOAT";
  if (PALABRAS_INTENCION_SOAT.some((p) => limpio.includes(p)))
    return "Seguro SOAT";
  if (PALABRAS_INTENCION_PARTICULAR.some((p) => limpio.includes(p)))
    return "Particular";
  return null;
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

function esPreguntaExplicita(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio.length <= 3 || /^\d+$/.test(limpio)) return false;
  if (limpio.includes("?") || limpio.includes("¿")) return true;
  return PALABRAS_INTERROGATIVAS.some(
    (p) => limpio.startsWith(p) || limpio.includes(` ${p} `),
  );
}

const PALABRAS_REINICIO = [
  "hola",
  "buenas",
  "buenos",
  "buen dia",
  "buenas tardes",
  "buenas noches",
  "cancelar",
  "salir",
  "menu",
  "menú",
  "inicio",
  "volver",
  "reiniciar",
  "empezar",
  "no quiero",
  "no deseo",
  "ya no",
  "no gracias",
  "otra cosa",
];

function quiereReiniciar(texto) {
  const limpio = texto.trim().toLowerCase();
  if (limpio === "no") return true;
  return PALABRAS_REINICIO.some((p) => limpio === p || limpio.includes(p));
}

function avanzarDespuesDePaciente(s) {
  if (s.tipoPaciente === "Seguro SOAT") {
    s.paso = "esperando_compania_seguro";
    return getMensajeAseguradorasSOAT();
  }
  s.paso = "esperando_especialidad";
  return getMensajeEspecialidades();
}

function getMensajeRecordatorioPaso(paso) {
  const recordatorios = {
    confirmar_paciente_conocido:
      "Cuando gustes, responde *1* para confirmar o *2* para ingresar otro DNI.",
    elegir_paciente_familiar:
      "Cuando gustes, responde con el *número* de la persona que se atenderá.",
    esperando_dni:
      "Cuando gustes, indícame el *DNI* de la persona que se atenderá para continuar.",
    esperando_dni_apoderado:
      "Cuando gustes, indícame el *DNI del apoderado* para continuar.",
    esperando_compania_seguro: `Cuando gustes, continuemos:\n\n${getMensajeAseguradorasSOAT()}`,
    confirmar_aseguradora:
      "Cuando gustes, confirma si la aseguradora es correcta: *1* (sí) o *2* (no, cambiar).",
    esperando_placa_vehiculo:
      "Cuando gustes, indícame la *placa del vehículo* involucrado para continuar (formato: *ABC-123*).",
    confirmar_placa:
      "Cuando gustes, confirma si la placa es correcta: *1* (sí) o *2* (no, corregir).",
    esperando_fecha_orden:
      "Cuando gustes, indícame la *fecha escrita en tu orden médica* (DD/MM/AAAA) para continuar.",
    confirmar_fecha_orden:
      "Cuando gustes, confirma si la fecha es correcta: *1* (sí) o *2* (no, corregir).",
    confirmar_servicio_soat:
      "Cuando gustes, confirma si el servicio es correcto: *1* (sí) o *2* (no, cambiar).",
    confirmar_especialidad:
      "Cuando gustes, confirma si la especialidad es correcta: *1* (sí) o *2* (no, cambiar).",
    esperando_servicio_soat:
      "Cuando gustes, escríbeme la *especialidad o servicio* para tu control (ej: fisioterapia, traumatología).",
    esperando_especialidad: `Cuando gustes, continuemos:\n\n${getMensajeEspecialidades()}`,
    esperando_preferencia_horaria:
      "Cuando gustes, indícame si prefieres tu cita en la *mañana* o en la *tarde*.",
  };
  return recordatorios[paso] || null;
}

async function enviarRespuesta(res, resp, telefonoWA) {
  const xml = resp.toString();
  const matches = xml.match(/<Message[^>]*>([\s\S]*?)<\/Message>/g) || [];
  for (const m of matches) {
    const body = m.replace(/<Message[^>]*>|<\/Message>/g, "").trim();
    if (body) await whatsappService.enviar(telefonoWA, body);
  }
  res.type("text/xml").status(200).send("<Response></Response>");
}

const whatsappController = {
  async recibirMensaje(req, res) {
    const startTime = Date.now();
    const texto = (req.body.Body || "").trim();
    const telefonoWA = req.body.From || "";
    const telefono = telefonoWA.replace("whatsapp:", "");
    const resp = new twiml.MessagingResponse();

    console.log(`[WhatsApp IN] De: ${telefono} | Mensaje: "${texto}"`);

    if (!sesiones.has(telefonoWA)) {
      sesiones.set(telefonoWA, nuevaSesion());
      console.log(`[WhatsApp] Nueva sesión creada para ${telefono}`);
    }
    const s = sesiones.get(telefonoWA);
    s.telefono = telefono;
    console.log(
      `[WhatsApp] Paso actual: ${s.paso} | Tipo: ${s.tipoPaciente || "ninguno"}`,
    );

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
            return enviarRespuesta(res, resp, telefonoWA);
          } else if (pareceUnaPregunta(texto)) {
            const iaResp = await aiService.procesarMensaje(texto);
            resp.message(
              `${iaResp}\n\n---\n` +
                `Tienes una cita coordinada esperando tu elección de pago. ` +
                `Responde:\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`,
            );
            return enviarRespuesta(res, resp, telefonoWA);
          } else {
            resp.message(
              `Tienes una cita coordinada esperando tu elección de pago. ` +
                `Por favor responde:\n\n1️⃣ Pago digital (24h para pagar)\n2️⃣ Pago presencial (en Caja)`,
            );
            return enviarRespuesta(res, resp, telefonoWA);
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
          return enviarRespuesta(res, resp, telefonoWA);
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
          return enviarRespuesta(res, resp, telefonoWA);
        }
      }

      const pasosConEscape = [
        "confirmar_paciente_conocido",
        "elegir_paciente_familiar",
        "esperando_dni",
        "esperando_dni_apoderado",
        "esperando_compania_seguro",
        "confirmar_aseguradora",
        "esperando_placa_vehiculo",
        "confirmar_placa",
        "esperando_fecha_orden",
        "confirmar_fecha_orden",
        "esperando_servicio_soat",
        "confirmar_servicio_soat",
        "esperando_especialidad",
        "confirmar_especialidad",
        "esperando_preferencia_horaria",
      ];

      if (s.paso === "confirmar_cambio_flujo") {
        const limpio = texto.trim().toLowerCase();
        if (limpio === "1") {
          const intencion = s._intencionPendiente;
          delete s._intencionPendiente;
          delete s._pasoAnterior;
          sesiones.delete(telefonoWA);
          sesiones.set(telefonoWA, nuevaSesion());
          const ns = sesiones.get(telefonoWA);
          ns.telefono = telefono;
          ns._saludoEnviado = true;
          ns.tipoPaciente = intencion;
          ns.paso = "inicio";
          return await iniciarFlujoAgendamiento(
            ns,
            pacientesVinculados,
            resp,
            res,
            telefonoWA,
          );
        } else if (limpio === "2") {
          s.paso = s._pasoAnterior;
          delete s._intencionPendiente;
          delete s._pasoAnterior;
          const recordatorio = getMensajeRecordatorioPaso(s.paso);
          resp.message(recordatorio || "Continuemos donde nos quedamos.");
          return enviarRespuesta(res, resp, telefonoWA);
        } else if (limpio === "3") {
          sesiones.delete(telefonoWA);
          sesiones.set(telefonoWA, nuevaSesion());
          const ns = sesiones.get(telefonoWA);
          ns.telefono = telefono;
          ns._saludoEnviado = true;
          resp.message(getMensajeBienvenida());
          return enviarRespuesta(res, resp, telefonoWA);
        } else {
          resp.message("Responde *1*, *2* o *3* por favor.");
          return enviarRespuesta(res, resp, telefonoWA);
        }
      }

      if (pasosConEscape.includes(s.paso)) {
        const textoLimpio = texto.trim();
        const intencionNueva =
          textoLimpio !== "1" && textoLimpio !== "2"
            ? detectarIntencion(texto)
            : null;
        if (intencionNueva && intencionNueva !== s.tipoPaciente) {
          const nombreIntencion =
            intencionNueva === "Particular"
              ? "agendar una cita particular"
              : "reprogramar un control SOAT";
          s._intencionPendiente = intencionNueva;
          s._pasoAnterior = s.paso;
          s.paso = "confirmar_cambio_flujo";
          resp.message(
            `Parece que quieres *${nombreIntencion}*.\n\n` +
              `1️⃣ Sí, quiero ${nombreIntencion}\n` +
              `2️⃣ No, quiero continuar con lo que estaba haciendo\n` +
              `3️⃣ Volver al menú principal`,
          );
          return enviarRespuesta(res, resp, telefonoWA);
        }

        if (quiereReiniciar(texto)) {
          sesiones.delete(telefonoWA);
          sesiones.set(telefonoWA, nuevaSesion());
          const ns = sesiones.get(telefonoWA);
          ns.telefono = telefono;
          ns._saludoEnviado = true;
          resp.message(getMensajeBienvenida());
          return enviarRespuesta(res, resp, telefonoWA);
        }

        if (pareceUnaPregunta(texto)) {
          const iaResp = await aiService.procesarMensaje(texto);
          const recordatorio = getMensajeRecordatorioPaso(s.paso);
          resp.message(
            recordatorio ? `${iaResp}\n\n---\n${recordatorio}` : iaResp,
          );
          return enviarRespuesta(res, resp, telefonoWA);
        }
      }

      if (s.paso === "esperando_intencion") {
        const intencion = detectarIntencion(texto);

        if (intencion) {
          s._saludoEnviado = true;
          s.tipoPaciente = intencion;
          s.paso = "inicio";
          return await iniciarFlujoAgendamiento(
            s,
            pacientesVinculados,
            resp,
            res,
            telefonoWA,
          );
        }

        if (esPreguntaExplicita(texto)) {
          s._saludoEnviado = true;
          const iaResp = await aiService.procesarMensaje(texto);
          resp.message(
            `${iaResp}\n\n---\n` +
              `Responde *1* para agendar una cita particular o *2* para reprogramar un control SOAT.`,
          );
        } else if (!s._saludoEnviado || quiereReiniciar(texto)) {
          s._saludoEnviado = true;
          resp.message(getMensajeBienvenida());
        } else {
          const iaResp = await aiService.procesarMensaje(texto);
          resp.message(
            `${iaResp}\n\n---\n` +
              `Responde *1* para agendar una cita particular o *2* para reprogramar un control SOAT.`,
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
          resp.message(avanzarDespuesDePaciente(s));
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
          resp.message(avanzarDespuesDePaciente(s));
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
          return enviarRespuesta(res, resp, telefonoWA);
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
          return enviarRespuesta(res, resp, telefonoWA);
        }

        const identidad =
          await pacienteIdentidadService.validarYClasificarPaciente(dniLimpio);

        if (!identidad.existe) {
          resp.message(
            `No pudimos verificar ese DNI en el Registro Nacional. ` +
              `Por favor verifica el número, o llámanos al (044) 284331.`,
          );
          return enviarRespuesta(res, resp, telefonoWA);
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
              `responsable para continuar.`,
          );
        } else {
          resp.message(
            `Gracias. Identifiqué a *${s.nombresPaciente}*.\n\n${avanzarDespuesDePaciente(s)}`,
          );
        }
      } else if (s.paso === "esperando_dni_apoderado") {
        const dniApoderadoLimpio = texto.replace(/[^0-9]/g, "");

        if (!/^\d{8}$/.test(dniApoderadoLimpio)) {
          resp.message(
            "El DNI del apoderado debe tener 8 dígitos. Inténtalo de nuevo.",
          );
          return enviarRespuesta(res, resp, telefonoWA);
        }

        const identidadApoderado =
          await pacienteIdentidadService.validarYClasificarPaciente(
            dniApoderadoLimpio,
          );

        if (!identidadApoderado.existe) {
          resp.message(
            "No pudimos verificar el DNI del apoderado. Por favor revisa el número.",
          );
          return enviarRespuesta(res, resp, telefonoWA);
        }

        if (identidadApoderado.esMenorEdad) {
          resp.message(
            "El apoderado debe ser una persona mayor de edad. Por favor proporciona otro DNI.",
          );
          return enviarRespuesta(res, resp, telefonoWA);
        }

        s.dniApoderado = dniApoderadoLimpio;
        resp.message(
          `Apoderado registrado: *${identidadApoderado.nombres} ${identidadApoderado.apellidos}*.\n\n` +
            avanzarDespuesDePaciente(s),
        );
      } else if (s.paso === "esperando_compania_seguro") {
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
      } else if (s.paso === "confirmar_aseguradora") {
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
      } else if (s.paso === "esperando_placa_vehiculo") {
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
      } else if (s.paso === "confirmar_placa") {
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
      } else if (s.paso === "esperando_fecha_orden") {
        const fecha = parsearFecha(texto);

        if (!fecha) {
          resp.message(
            "No reconocí esa fecha. Por favor escríbela en formato *DD/MM/AAAA* (ejemplo: 15/07/2026).",
          );
        } else {
          const hoy = new Date();
          hoy.setHours(0, 0, 0, 0);

          if (fecha < hoy) {
            resp.message(
              `Esa fecha ya pasó. Por favor ingresa una fecha válida.\n\n` +
                `Escríbela en formato *DD/MM/AAAA* (ejemplo: 15/07/2026).`,
            );
          } else {
            const limiteMinimo = new Date(hoy);
            limiteMinimo.setDate(limiteMinimo.getDate() + 5);

            if (fecha < limiteMinimo) {
              resp.message(
                `La reprogramación requiere un mínimo de *5 a 7 días* de anticipación.\n\n` +
                  `Por favor ingresa una fecha con al menos 5 días a partir de hoy, o contacta ` +
                  `a admisión al *(044) 284331* o al *948325205*.`,
              );
            } else {
              const fechaStr = fecha.toLocaleDateString("es-PE", {
                weekday: "long",
                day: "2-digit",
                month: "long",
                year: "numeric",
              });
              s._fechaPendiente = fecha;
              s.paso = "confirmar_fecha_orden";
              resp.message(
                `La fecha ingresada es: *${fechaStr}*\n\n` +
                  `¿Es correcta?\n` +
                  `1️⃣ Sí, es correcta\n` +
                  `2️⃣ No, quiero corregirla`,
              );
            }
          }
        }
      } else if (s.paso === "confirmar_fecha_orden") {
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
      } else if (s.paso === "esperando_servicio_soat") {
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
      } else if (s.paso === "confirmar_servicio_soat") {
        const r = texto.trim();
        if (r === "1" || /^s[ií]/i.test(r)) {
          s.especialidad = s._servicioPendiente;
          delete s._servicioPendiente;
          delete s._servicioLibre;
          s.paso = "esperando_preferencia_horaria";
          resp.message(
            `Servicio confirmado: *${s.especialidad}*.\n\n` +
              `Por último: ¿prefieres tu cita en la *mañana* o en la *tarde*?\n\n` +
              `1️⃣ Mañana\n2️⃣ Tarde`,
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
      } else if (s.paso === "esperando_especialidad") {
        const num = parseInt(texto, 10);
        const textoNorm = normalizarTexto(texto.trim());
        let esp = null;

        if (num >= 1 && num <= ESPECIALIDADES.length) {
          esp = ESPECIALIDADES[num - 1];
        } else if (textoNorm.length >= 3) {
          let mejorMatch = null;
          let mejorLargo = Infinity;
          for (const e of ESPECIALIDADES) {
            const eNorm = normalizarTexto(e);
            if (eNorm === textoNorm) {
              mejorMatch = e;
              break;
            }
            if (eNorm.includes(textoNorm) || textoNorm.includes(eNorm)) {
              if (eNorm.length < mejorLargo) {
                mejorLargo = eNorm.length;
                mejorMatch = e;
              }
            }
          }
          esp = mejorMatch;

          if (!esp) {
            let mejor = null;
            let mejorDist = Infinity;
            for (const e of ESPECIALIDADES) {
              const eNorm = normalizarTexto(e);
              const palabras = eNorm.split(" ");
              for (const palabra of palabras) {
                if (palabra.length < 3) continue;
                const d = distanciaLevenshtein(textoNorm, palabra);
                if (d < mejorDist) {
                  mejorDist = d;
                  mejor = e;
                }
              }
            }
            const umbral = Math.max(2, Math.floor(textoNorm.length * 0.3));
            if (mejorDist <= umbral) esp = mejor;
          }
        }

        if (!esp) {
          resp.message(
            `No reconocí "*${texto.trim()}*". Responde con un número del 1 al ${ESPECIALIDADES.length} o escribe el nombre.\n\n` +
              `Ejemplo: pediatría, ginecología, traumatología, psicología, etc.`,
          );
        } else {
          s._especialidadPendiente = esp;
          s.paso = "confirmar_especialidad";
          resp.message(
            `Especialidad seleccionada: *${esp}*\n\n` +
              `¿Es correcta?\n` +
              `1️⃣ Sí, es correcta\n` +
              `2️⃣ No, quiero cambiarla`,
          );
        }
      } else if (s.paso === "confirmar_especialidad") {
        const r = texto.trim();
        if (r === "1" || /^s[ií]/i.test(r)) {
          s.especialidad = s._especialidadPendiente;
          delete s._especialidadPendiente;
          s.paso = "esperando_preferencia_horaria";
          resp.message(
            `Especialidad confirmada: *${s.especialidad}*.\n\n` +
              `Por último: ¿prefieres tu cita en la *mañana* o en la *tarde*?\n\n` +
              `1️⃣ Mañana\n2️⃣ Tarde`,
          );
        } else if (r === "2" || /^no/i.test(r)) {
          delete s._especialidadPendiente;
          s.paso = "esperando_especialidad";
          resp.message(
            `Selecciona nuevamente la especialidad:\n\n` +
              getMensajeEspecialidades(),
          );
        } else {
          resp.message(
            "Responde *1* (sí, es correcta) o *2* (no, quiero cambiarla).",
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

          if (s.tipoPaciente === "Seguro SOAT") {
            resp.message(
              `✅ ¡Listo! Hemos registrado tu solicitud de control de *${s.especialidad}* ` +
                `(preferencia: ${pref}) para *${s.nombresPaciente}*.\n\n` +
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
            resp.message(
              `✅ ¡Listo! Hemos registrado la solicitud de *${s.especialidad}* (preferencia: ${pref}) ` +
                `para *${s.nombresPaciente}*.\n\n` +
                `🔔 Nuestra secretaría coordinará la agenda con el médico y te escribirá ` +
                `por este WhatsApp con la fecha y hora exactas.\n\n` +
                `Si tienes dudas, llámanos al *(044) 284331*. ¡Gracias por confiar en nosotros! 🏥`,
            );
          }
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

      const xmlResp = resp.toString();
      console.log(
        `[WhatsApp OUT] Paso: ${s.paso} | Tiempo: ${tiempoMs}ms | Telefono: ${telefono}`,
      );
      console.log(
        `[WhatsApp OUT] Respuesta XML (${xmlResp.length} chars): ${xmlResp.substring(0, 300)}`,
      );

      return enviarRespuesta(res, resp, telefonoWA);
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
      return enviarRespuesta(res, resp, telefonoWA);
    }
  },
};

function getMensajeBienvenida() {
  return (
    `¡Hola! 👋 Soy el asistente virtual de la *Clínica Fátima*.\n\n` +
    `¿En qué puedo ayudarte?\n\n` +
    `1️⃣ Agendar una cita particular\n` +
    `2️⃣ Reprogramar cita de control (SOAT)\n\n` +
    `También puedo resolver dudas sobre horarios, precios, especialidades o ubicación. Solo pregúntame. 😊`
  );
}

function getMensajeAseguradorasSOAT() {
  return (
    `¿Con cuál aseguradora SOAT estás cubierto?\n\n` +
    ASEGURADORAS_SOAT.map((a, i) => `${i + 1}. ${a}`).join("\n") +
    `\n\nResponde con el número.`
  );
}

function encontrarAseguradoraSOAT(texto) {
  const num = parseInt(texto.trim(), 10);
  if (num >= 1 && num <= ASEGURADORAS_SOAT.length) {
    return ASEGURADORAS_SOAT[num - 1];
  }

  const limpio = texto
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

  return (
    ASEGURADORAS_SOAT.find((a) => {
      const norm = a.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      return norm.includes(limpio) || limpio.includes(norm.split(" ")[0]);
    }) || null
  );
}

function parsearFecha(texto) {
  const limpio = texto.trim();
  const match = limpio.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (!match) return null;

  const dia = parseInt(match[1], 10);
  const mes = parseInt(match[2], 10);
  const anio = parseInt(match[3], 10);

  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  const fecha = new Date(anio, mes - 1, dia);
  if (
    fecha.getDate() !== dia ||
    fecha.getMonth() !== mes - 1 ||
    fecha.getFullYear() !== anio
  )
    return null;

  return fecha;
}

function getMensajeEspecialidades() {
  return (
    `¿Para qué especialidad es la consulta?\n\n` +
    ESPECIALIDADES.map((e, i) => `${i + 1}. ${e}`).join("\n") +
    `\n\nResponde con el *número* o escribe el *nombre*.`
  );
}

function getMensajeCitaActiva(estado, idCita) {
  const msgs = {
    PENDIENTE_COORDINACION: "Tu solicitud está siendo revisada por Secretaria.",
    PENDIENTE_CARTA: "Tu solicitud está siendo revisada por Secretaria (SOAT).",
    PENDIENTE_APROBACION_CARTA:
      "Tu cita ya tiene médico y fecha. Administración está aprobando tu Carta de Garantía (hasta 72 horas hábiles).",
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
    `Ref. #${idCita} — Clínica Fátima.`
  );
}

async function iniciarFlujoAgendamiento(s, vinculados, resp, res, telefonoWA) {
  const accion =
    s.tipoPaciente === "Seguro SOAT"
      ? "reprogramar tu cita de control"
      : "agendar tu cita";

  if (vinculados.length === 0) {
    s.paso = "esperando_dni";
    resp.message(
      `¡Perfecto! Para ${accion}, indícame el *DNI* de la persona ` +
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

  return enviarRespuesta(res, resp, telefonoWA);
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

    let idEspecialidad = null;
    let tarifaAplicada = null;
    let servicioSoat = null;

    if (s.tipoPaciente === "Seguro SOAT") {
      servicioSoat = s.especialidad;
      tarifaAplicada = 0;
    } else {
      const esp = await client.query(
        "SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1",
        [s.especialidad],
      );
      if (esp.rows.length === 0)
        throw new Error(`Especialidad '${s.especialidad}' no existe.`);
      idEspecialidad = esp.rows[0].id;
      tarifaAplicada = esp.rows[0].tarifa_base;
    }

    const estadoInicial =
      s.tipoPaciente === "Seguro SOAT"
        ? "PENDIENTE_CARTA"
        : "PENDIENTE_COORDINACION";

    let idCitaMadre = null;
    if (s.tipoPaciente === "Seguro SOAT") {
      const citaMadre = await client.query(
        `SELECT id FROM Citas
         WHERE dni_paciente = $1 AND tipo_paciente = 'Seguro SOAT'
         AND estado_cita IN ('CONFIRMADA', 'NO_ASISTIO', 'CITA_COORDINADA')
         ORDER BY id DESC LIMIT 1`,
        [s.dniPaciente],
      );
      if (citaMadre.rows.length > 0) {
        idCitaMadre = citaMadre.rows[0].id;
      }
    }

    const fechaOrdenISO = s.fechaOrdenMedica
      ? s.fechaOrdenMedica.toISOString().split("T")[0]
      : null;

    await client.query(
      `INSERT INTO Citas
         (dni_paciente, id_especialidad, id_medico, tipo_paciente,
          preferencia_horaria, tarifa_aplicada, estado_cita,
          placa_vehiculo, compania_seguro, fecha_orden_medica, id_cita_madre,
          servicio_soat)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        s.dniPaciente,
        idEspecialidad,
        s.tipoPaciente,
        s.preferenciaHoraria || "No especificado",
        tarifaAplicada,
        estadoInicial,
        s.placaVehiculo || null,
        s.companiaSeguro || null,
        fechaOrdenISO,
        idCitaMadre,
        servicioSoat,
      ],
    );

    await client.query("COMMIT");

    console.log(
      `[WhatsApp] Cita registrada: DNI=${s.dniPaciente} (apoderado=${s.dniApoderado || "N/A"}), ` +
        `esp=${s.especialidad}, tipo=${s.tipoPaciente}, pref=${s.preferenciaHoraria}` +
        (s.placaVehiculo ? `, placa=${s.placaVehiculo}` : "") +
        (idCitaMadre ? `, citaMadre=#${idCitaMadre}` : ""),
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
