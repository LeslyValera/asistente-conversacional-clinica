process.env.WHATSAPP_DRY_RUN = "1";
require("dotenv").config();

const pool = require("../../src/config/database");
const whatsappService = require("../../src/services/whatsapp.service");
const whatsappController = require("../../src/controllers/whatsapp.controller");
const privacidadController = require("../../src/controllers/privacy.controller");

const TELEFONO_A = "+51999000111";
const TELEFONO_B = "+51999000222";
const DUENO = { id: null, nombre: "Prueba automática", rol: "DUENO" };

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let contadorSid = 0;

function respuestaFalsa() {
  let resolver;
  const promesa = new Promise((r) => (resolver = r));
  const res = {
    statusCode: 200,
    status(c) { this.statusCode = c; return this; },
    type() { return this; },
    json(d) { resolver({ status: this.statusCode, data: d }); return this; },
    send(d) { resolver({ status: this.statusCode, data: d }); return this; },
  };
  return { res, promesa };
}

async function llamarPanel(metodo, { body = {}, params = {} } = {}) {
  const { res, promesa } = respuestaFalsa();
  privacidadController[metodo]({ body, params, usuario: DUENO }, res);
  return promesa;
}

async function escribir(telefono, texto, payload = null) {
  contadorSid += 1;
  const body = {
    From: `whatsapp:${telefono}`,
    Body: texto,
    MessageSid: `SMENTRANTE${String(contadorSid).padStart(6, "0")}`,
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
  const check = (prueba, ok, detalle = "") => resultados.push({ prueba, ok: ok ? "✔" : "✘", detalle });
  const decisiones = async (tel) =>
    (await q("SELECT version, decision, message_sid, button_payload FROM Consentimientos WHERE telefono = $1 ORDER BY id", [tel])).rows;
  const logs = async (tel) => (await q("SELECT COUNT(*)::int n FROM Logs_WhatsApp WHERE telefono = $1", [tel])).rows[0].n;

  await q("BEGIN");
  try {
    await q("LOCK TABLE Politicas_Privacidad IN SHARE ROW EXCLUSIVE MODE");
    const base = (await q("SELECT COALESCE(MAX(version), 0)::int n FROM Politicas_Privacidad WHERE estado = 'PUBLICADA'")).rows[0].n;
    const v1 = base + 1;
    const v2 = base + 2;

    await llamarPanel("guardarBorrador", {
      body: { resumen_chat: "EJEMPLO – validar con asesor legal. Texto", contenido: "Texto" },
    });
    let r = await llamarPanel("publicar");
    check("No publica con la marca de EJEMPLO", r.status === 400, r.data.error);

    r = await llamarPanel("guardarBorrador", { body: { resumen_chat: "", contenido: "Texto" } });
    r = await llamarPanel("publicar");
    check("No publica con el mensaje vacío", r.status === 400, r.data.error);

    let enviados;
    if (base === 0) {
      enviados = await escribir(TELEFONO_A, "Hola, quiero agendar una cita");
      check("Sin versión publicada, el bot no avanza", enviados.length === 1 && /no podemos atenderte/i.test(enviados[0].contenido));
    }

    await llamarPanel("guardarBorrador", {
      body: { resumen_chat: "Aviso de prueba versión 1.", contenido: "Responsable:\nClínica de prueba." },
    });
    r = await llamarPanel("publicar");
    check(`Publica la versión ${v1}`, r.status === 201 && r.data.version === v1, JSON.stringify(r.data));

    r = await llamarPanel("publicar");
    check("No republica un texto idéntico", r.status === 409, r.data.error);

    enviados = await escribir(TELEFONO_A, "Hola, quiero agendar una cita");
    check("Primer mensaje: envía el aviso con botones", enviados.some((m) => m.tipo === "CONSENTIMIENTO"));
    check("Antes de aceptar no se guarda el chat", (await logs(TELEFONO_A)) === 0);

    enviados = await escribir(TELEFONO_A, "¿qué es esto?");
    check("Si escribe otra cosa, explica y reofrece", enviados.length === 2 && enviados[1].tipo === "CONSENTIMIENTO");
    check("Sigue sin guardarse el chat", (await logs(TELEFONO_A)) === 0);

    enviados = await escribir(TELEFONO_A, "Continuar", `CONSENT_ACEPTO_v${v1}`);
    let d = await decisiones(TELEFONO_A);
    check("Continuar registra ACEPTO con evidencia", d.length === 1 && d[0].decision === "ACEPTO" && d[0].message_sid?.startsWith("SMENTRANTE"), JSON.stringify(d[0]));
    check("Tras aceptar retoma el pedido original (pide DNI)", enviados.some((m) => /DNI/.test(m.contenido)));
    check("Tras aceptar sí se guarda el chat", (await logs(TELEFONO_A)) > 0);

    enviados = await escribir(TELEFONO_A, "No acepto", `CONSENT_RECHAZO_v${v1}`);
    d = await decisiones(TELEFONO_A);
    check("Tras Continuar, No acepto del mismo aviso no cuenta", d.length === 1 && d[0].decision === "ACEPTO" && enviados.some((m) => /ya está registrada/.test(m.contenido)));

    enviados = await escribir(TELEFONO_B, "hola");
    enviados = await escribir(TELEFONO_B, "No acepto", `CONSENT_RECHAZO_v${v1}`);
    d = await decisiones(TELEFONO_B);
    check("No acepto registra RECHAZO", d.length === 1 && d[0].decision === "RECHAZO");
    check("Tras rechazar no se guarda el chat", (await logs(TELEFONO_B)) === 0);
    const bloqueado = await whatsappService.enviar(TELEFONO_B, "Aviso desde el panel");
    check("Tras rechazar, el panel no le envía mensajes", bloqueado === null);

    enviados = await escribir(TELEFONO_B, "Continuar", `CONSENT_ACEPTO_v${v1}`);
    d = await decisiones(TELEFONO_B);
    check("Tras No acepto, Continuar del mismo aviso no cuenta", d.length === 1 && d[0].decision === "RECHAZO");
    check("…y se le reenvía el aviso", enviados.some((m) => m.tipo === "CONSENTIMIENTO"));

    await escribir(TELEFONO_B, "2");
    enviados = await escribir(TELEFONO_B, "hola de nuevo");
    check("Si vuelve a escribir tras rechazar, se reenvía el aviso", enviados.some((m) => m.tipo === "CONSENTIMIENTO"));

    await llamarPanel("guardarBorrador", {
      body: { resumen_chat: "Aviso de prueba versión 2.", contenido: "Responsable:\nClínica de prueba (v2)." },
    });
    r = await llamarPanel("publicar");
    check(`Publica la versión ${v2}`, r.status === 201 && r.data.version === v2);

    enviados = await escribir(TELEFONO_A, "hola");
    check("Versión nueva: vuelve a pedir consentimiento", enviados.some((m) => m.tipo === "CONSENTIMIENTO"));

    enviados = await escribir(TELEFONO_A, "Continuar", `CONSENT_ACEPTO_v${v1}`);
    d = await decisiones(TELEFONO_A);
    check("Un botón de la versión anterior no cuenta", d.length === 1 && enviados.some((m) => /versión anterior/.test(m.contenido)));

    enviados = await escribir(TELEFONO_A, "Continuar", `CONSENT_ACEPTO_v${v2}`);
    d = await decisiones(TELEFONO_A);
    check(`Acepta la versión ${v2}`, d.length === 2 && d[1].version === v2 && d[1].decision === "ACEPTO");

    enviados = await escribir(TELEFONO_A, "Borrar mis datos");
    d = await decisiones(TELEFONO_A);
    check("Revocar registra REVOCO", d.at(-1).decision === "REVOCO" && d.at(-1).version === v2);
    check("Revocar anonimiza el chat (no queda el teléfono)", (await logs(TELEFONO_A)) === 0);
    const anonimos = (await q("SELECT COUNT(*)::int n FROM Logs_WhatsApp WHERE telefono LIKE 'anon-%' AND mensaje IS NOT NULL")).rows[0].n;
    check("Los mensajes anonimizados no conservan texto", anonimos === 0);
    const alPanel = await whatsappService.enviar(TELEFONO_A, "Tu cita fue coordinada");
    check("Tras revocar, el panel no le envía mensajes", alPanel === null);

    await q("SAVEPOINT inmutable");
    let errUpdate = null;
    try { await q("UPDATE Consentimientos SET decision = 'ACEPTO' WHERE telefono = $1", [TELEFONO_A]); } catch (e) { errUpdate = e.message; }
    await q("ROLLBACK TO SAVEPOINT inmutable");
    check("El registro de consentimientos no se puede editar", Boolean(errUpdate), errUpdate);

    let errPolitica = null;
    try { await q("UPDATE Politicas_Privacidad SET contenido = 'x' WHERE version = $1", [v1]); } catch (e) { errPolitica = e.message; }
    await q("ROLLBACK TO SAVEPOINT inmutable");
    check("Una versión publicada no se puede editar", Boolean(errPolitica), errPolitica);

    r = await llamarPanel("obtenerGestion");
    const c1 = r.data.versiones.find((v) => v.version === v1);
    const c2 = r.data.versiones.find((v) => v.version === v2);
    check("Contadores por versión", c1.aceptaron === 1 && c1.rechazaron === 1 && c2.aceptaron === 1 && c2.revocaron === 1, JSON.stringify([c1, c2]));
    check("Los contadores no exponen teléfonos", !JSON.stringify(r.data).includes("99900"));

    const auditoria = (await q("SELECT estado_nuevo FROM Logs_Auditoria WHERE tipo_evento = 'POLITICA_PUBLICADA' AND estado_nuevo = ANY($1) ORDER BY id", [[`AVISO-v${v1}`, `AVISO-v${v2}`]])).rows;
    check("Auditoría de cada publicación", auditoria.map((a) => a.estado_nuevo).join(",") === `AVISO-v${v1},AVISO-v${v2}`);
  } catch (err) {
    check("Excepción inesperada", false, err.message);
  } finally {
    await q("ROLLBACK");
    client.release();
    console.log("\nPrueba del flujo de consentimiento (todo se revirtió, no quedó nada en la base):\n");
    console.table(resultados);
    const fallas = resultados.filter((x) => x.ok !== "✔").length;
    console.log(fallas ? `\n${fallas} prueba(s) fallaron.` : "\nTodas las pruebas pasaron.");
    await esperar(200);
    process.exit(fallas ? 1 : 0);
  }
})();
