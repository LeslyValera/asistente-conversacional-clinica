process.env.WHATSAPP_DRY_RUN = "1";
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const pool = require("../../src/config/database");
const reniecService = require("../../src/services/reniec.service");
const whatsappService = require("../../src/services/whatsapp.service");
const whatsappController = require("../../src/controllers/whatsapp.controller");
const consentimientoService = require("../../src/services/consent.service");
const avisoPacienteService = require("../../src/services/patient-notice.service");

const TELEFONO_A = "+51999000331";
const TELEFONO_B = "+51999000332";
const DNI_1 = "79999951";
const DNI_2 = "79999952";

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let contadorSid = 0;
const consultasReniec = [];
reniecService.consultarDniExterno = async (dni) => {
  consultasReniec.push(dni);
  return {
    success: true,
    nombres: "Paciente",
    apellidoPaterno: "De",
    apellidoMaterno: "Prueba",
    fechaNacimiento: "1990-01-01",
    esMayorDeEdad: true,
  };
};

function respuestaFalsa() {
  let resolver;
  const promesa = new Promise((r) => (resolver = r));
  const res = {
    statusCode: 200,
    status(c) { this.statusCode = c; return this; },
    type() { return this; },
    send(d) { resolver({ status: this.statusCode, data: d }); return this; },
  };
  return { res, promesa };
}

async function escribir(telefono, texto, payload = null) {
  contadorSid += 1;
  const body = {
    From: `whatsapp:${telefono}`,
    Body: texto,
    MessageSid: `SMAVISO${String(contadorSid).padStart(6, "0")}`,
  };
  if (payload) body.ButtonPayload = payload;
  const inicio = whatsappService.bandejaPruebas.length;
  const { res, promesa } = respuestaFalsa();
  whatsappController.recibirMensaje({ body }, res);
  await promesa;
  await esperar(150);
  return whatsappService.bandejaPruebas.slice(inicio).filter((m) => m.telefono === telefono);
}

(async () => {
  const client = await pool.connect();
  const q = client.query.bind(client);
  const mapa = { BEGIN: "SAVEPOINT sp", COMMIT: "RELEASE SAVEPOINT sp", ROLLBACK: "ROLLBACK TO SAVEPOINT sp" };
  const compartido = {
    query: (sql, ...a) => q(typeof sql === "string" && mapa[sql.trim()] ? mapa[sql.trim()] : sql, ...a),
    release() {},
  };
  pool.connect = async () => compartido;
  pool.query = (...a) => compartido.query(...a);

  const resultados = [];
  const check = (prueba, ok, detalle = "") => resultados.push({ prueba, ok: ok ? "✔" : "✘", detalle: String(detalle).slice(0, 110) });
  const avisos = async (tel, dni) =>
    (await q("SELECT dni, version, boton, button_payload, message_sid, id_sesion FROM Avisos_Paciente WHERE telefono = $1 AND dni = $2", [tel, dni])).rows;
  const hayAviso = (m) => m.some((x) => x.tipo === "AVISO_PACIENTE");
  const textos = (m) => m.map((x) => x.contenido).join(" || ");

  await q("BEGIN");
  try {
    const existe = (await q("SELECT to_regclass('public.avisos_paciente') AS t")).rows[0].t;
    if (!existe) {
      const sql = fs.readFileSync(path.join(__dirname, "../../database/migrations/011_patient_notices.sql"), "utf8")
        .replace(/^\s*BEGIN;\s*$/m, "")
        .replace(/^\s*COMMIT;\s*$/m, "");
      await q(sql);
    }
    if (!(await consentimientoService.obtenerVigente())) {
      await q(
        `INSERT INTO Politicas_Privacidad (version, estado, resumen_chat, contenido, cuerpo_whatsapp, publicado_por_nombre, fecha_publicacion)
         VALUES (1, 'PUBLICADA', 'Texto de prueba', 'Política de prueba', 'Texto de prueba', 'Prueba automática', CURRENT_TIMESTAMP)`,
      );
    }
    const vigente = await consentimientoService.obtenerVigente();
    for (const tel of [TELEFONO_A, TELEFONO_B]) {
      await consentimientoService.registrar({ telefono: tel, version: vigente.version, decision: "ACEPTO", payload: "PRUEBA" });
    }

    let m = await escribir(TELEFONO_A, "hola");
    m = await escribir(TELEFONO_A, "1");
    m = await escribir(TELEFONO_A, DNI_1);
    check("DNI nuevo para el número: muestra el aviso corto", hayAviso(m), textos(m));
    check("El aviso lleva el enlace a la política", m.some((x) => x.contenido.includes(consentimientoService.urlPublica())));
    check("Antes de responder no se consulta RENIEC ni se registra nada", consultasReniec.length === 0 && (await avisos(TELEFONO_A, DNI_1)).length === 0);

    m = await escribir(TELEFONO_A, "qué es esto?");
    check("Otra respuesta: recuerda las dos opciones", /1\* Continuar/.test(textos(m)) && (await avisos(TELEFONO_A, DNI_1)).length === 0, textos(m));

    m = await escribir(TELEFONO_A, avisoPacienteService.TITULO_CONTINUAR, avisoPacienteService.PAYLOAD_CONTINUAR);
    const fila = (await avisos(TELEFONO_A, DNI_1))[0];
    check("Continuar registra DNI, teléfono, botón, versión y mensaje", fila && fila.version === vigente.version && fila.boton === "CONTINUAR" && fila.button_payload === avisoPacienteService.PAYLOAD_CONTINUAR && /^SMAVISO/.test(fila.message_sid) && fila.id_sesion, JSON.stringify(fila));
    check("Continuar sigue el flujo (identifica al paciente)", /Identifiqué a \*Paciente\*/.test(textos(m)) && consultasReniec.length === 1, textos(m));

    await escribir(TELEFONO_A, "no");
    await escribir(TELEFONO_A, "1");
    m = await escribir(TELEFONO_A, DNI_1);
    check("Mismo número y mismo DNI: ya no muestra el aviso", !hayAviso(m) && /Identifiqué/.test(textos(m)), textos(m));

    await escribir(TELEFONO_A, "no");
    await escribir(TELEFONO_A, "1");
    const antesReniec = consultasReniec.length;
    m = await escribir(TELEFONO_A, "7999 9952");
    check("Otro DNI desde el mismo número: vuelve a mostrar el aviso", hayAviso(m));
    const sesionB = (await q("SELECT id_sesion FROM Logs_WhatsApp WHERE telefono = $1 AND mensaje = '7999 9952' ORDER BY id DESC LIMIT 1", [TELEFONO_A])).rows[0]?.id_sesion;
    m = await escribir(TELEFONO_A, "2");
    check("Prefiero llamar: responde con el teléfono de la clínica", /\(044\) 284331/.test(textos(m)) && /No registramos la cita/.test(textos(m)), textos(m));
    check("Prefiero llamar: no registra aviso ni consulta RENIEC", (await avisos(TELEFONO_A, DNI_2)).length === 0 && consultasReniec.length === antesReniec);
    const chat = (await q("SELECT mensaje FROM Logs_WhatsApp WHERE id_sesion = $1 ORDER BY id", [sesionB])).rows.map((r) => r.mensaje);
    check("Prefiero llamar: el DNI queda oculto en el historial", sesionB && !chat.some((t) => (t || "").replace(/\D/g, "").includes(DNI_2)) && chat.includes("****9952"), chat.join(" | "));
    check("No queda paciente ni cita de ese DNI", (await q("SELECT (SELECT COUNT(*) FROM Pacientes WHERE dni = $1) + (SELECT COUNT(*) FROM Citas WHERE dni_paciente = $1) AS n", [DNI_2])).rows[0].n === "0");
    m = await escribir(TELEFONO_A, "hola");
    check("Tras Prefiero llamar la conversación vuelve al inicio", /En qué puedo ayudarte/.test(textos(m)), textos(m));

    await escribir(TELEFONO_B, "hola");
    await escribir(TELEFONO_B, "1");
    m = await escribir(TELEFONO_B, DNI_1);
    check("El mismo DNI desde otro número también ve el aviso", hayAviso(m));

    await q("SAVEPOINT inmutable");
    let error = "";
    try {
      await q("UPDATE Avisos_Paciente SET dni = '00000000' WHERE telefono = $1", [TELEFONO_A]);
    } catch (e) {
      error = e.message;
    }
    await q("ROLLBACK TO SAVEPOINT inmutable");
    check("El registro de avisos no se puede editar", /solo agregar/.test(error), error);
  } catch (e) {
    check("EXCEPCIÓN", false, e.stack);
  } finally {
    await q("ROLLBACK");
    client.release();
    console.table(resultados);
    const fallos = resultados.filter((r) => r.ok !== "✔").length;
    console.log(fallos ? `\n${fallos} prueba(s) fallaron.` : "\nTodas las pruebas pasaron (cambios revertidos).");
    process.exit(fallos ? 1 : 0);
  }
})();
