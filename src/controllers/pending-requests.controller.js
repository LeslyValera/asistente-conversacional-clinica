const solicitudesRepository = require("../repositories/pending-requests.repository");
const auditoriaService = require("../services/audit.service");
const whatsappService = require("../services/whatsapp.service");
const { TELEFONO_CLINICA } = require("../bot/messages");

const ESTADOS = ["PENDIENTE", "CONTACTADO", "RESUELTO", "DESCARTADO"];
const ESTADOS_ABIERTOS = ["PENDIENTE", "CONTACTADO"];
const ESTADOS_CON_AVISO = ["RESUELTO", "DESCARTADO"];

function mensajeDeCierre(estado, { nombres, especialidad }) {
  const primero = String(nombres || "").trim().split(/\s+/)[0].toLocaleLowerCase("es");
  const nombre = primero.charAt(0).toLocaleUpperCase("es") + primero.slice(1);
  const saludo = nombre ? `Hola ${nombre}` : "Hola";
  if (estado === "RESUELTO") {
    return (
      `¡${saludo}! 🎉\n\nConseguimos un especialista en *${especialidad}*. ` +
      `En breve te enviaremos por este chat los detalles de tu cita.`
    );
  }
  return (
    `${saludo} 👋\n\nBuscamos un especialista en *${especialidad}*, pero por ahora no conseguimos uno. 😔\n\n` +
    `Si más adelante necesitas esta especialidad, escríbenos y volveremos a buscar. ` +
    `Si necesitas atención pronto, llámanos al ${TELEFONO_CLINICA}.`
  );
}

async function avisarAlPaciente(estado, solicitud) {
  const sid = await whatsappService.enviar(solicitud.telefono, mensajeDeCierre(estado, solicitud));
  return sid ? "enviado" : "no_enviado";
}

const solicitudesController = {
  async listar(req, res) {
    let idEspecialidad = null;
    if (req.query.id_especialidad) {
      idEspecialidad = parseInt(req.query.id_especialidad, 10);
      if (!Number.isInteger(idEspecialidad) || idEspecialidad <= 0) {
        return res.status(400).json({ error: "Especialidad inválida." });
      }
    }

    try {
      const [solicitudes, demandaPorEspecialidad] = await Promise.all([
        solicitudesRepository.listar({
          estado: ESTADOS.includes(req.query.estado) ? req.query.estado : null,
          todas: req.query.estado === "TODAS",
          estadosAbiertos: ESTADOS_ABIERTOS,
          idEspecialidad,
        }),
        solicitudesRepository.demandaPorEspecialidad(ESTADOS_ABIERTOS),
      ]);
      return res.status(200).json({ solicitudes, demandaPorEspecialidad });
    } catch (err) {
      console.error("[solicitudes.listar]", err.message);
      return res.status(500).json({ error: "Error al obtener las solicitudes." });
    }
  },

  async actualizar(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Solicitud inválida." });
    }

    const { estado } = req.body;
    if (!ESTADOS.includes(estado)) {
      return res.status(400).json({ error: `El estado debe ser uno de: ${ESTADOS.join(", ")}.` });
    }

    const notas = req.body.notas === undefined ? null : String(req.body.notas).trim().slice(0, 2000) || null;
    const cierra = !ESTADOS_ABIERTOS.includes(estado);

    if (cierra && (!notas || notas.length < 5)) {
      return res.status(400).json({
        error: "Para cerrar la solicitud escribe una nota de al menos 5 caracteres (qué se hizo o por qué se descarta).",
      });
    }

    try {
      const anterior = await solicitudesRepository.obtenerEstado(id);
      if (!anterior) {
        return res.status(404).json({ error: "La solicitud no existe." });
      }

      const actualizada = await solicitudesRepository.actualizar(id, {
        estado,
        notas,
        idUsuario: req.usuario?.id ?? null,
        cierra,
      });
      if (!actualizada) {
        return res.status(404).json({ error: "La solicitud no existe." });
      }

      await auditoriaService.registrar(undefined, {
        tipo: "SOLICITUD_ACTUALIZADA",
        usuario: req.usuario,
        dni: anterior.dni_paciente,
        mensaje: `Solicitud #${id} pasó de ${anterior.estado} a ${estado} por ${req.usuario?.nombre || "sistema"}.${notas ? ` Nota: ${notas}` : ""}`,
        estadoAnterior: anterior.estado,
        estadoNuevo: estado,
      });

      const solicitud = await solicitudesRepository.obtener(id);
      const debeAvisar =
        req.body.avisar_paciente !== false &&
        ESTADOS_CON_AVISO.includes(estado) &&
        ESTADOS_ABIERTOS.includes(anterior.estado);
      const aviso = debeAvisar ? await avisarAlPaciente(estado, solicitud) : "omitido";

      return res.status(200).json({ ...solicitud, aviso });
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({
          error:
            "El paciente ya tiene otra solicitud abierta de esta especialidad. Atiende esa en lugar de reabrir esta.",
        });
      }
      console.error("[solicitudes.actualizar]", err.message);
      return res.status(500).json({ error: "Error al actualizar la solicitud." });
    }
  },
};

module.exports = solicitudesController;
