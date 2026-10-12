const pacientesRepository = require("../repositories/patients.repository");
const reniecService = require("../services/reniec.service");
const incidenciasService = require("../services/incidents.service");

const pacientesController = {
  async validarPaciente(req, res) {
    const payload = req.body.args || req.body;
    let documento = payload.dni || payload.documento;
    const tipoDoc = (payload.tipo_documento || "DNI").toUpperCase();

    if (documento)
      documento = String(documento)
        .replace(/[^a-zA-Z0-9]/g, "")
        .trim();

    if (tipoDoc === "DNI") {
      if (!documento || documento.length !== 8 || !/^\d{8}$/.test(documento)) {
        return res.status(400).json({
          error:
            "Formato de DNI inválido. Deben ser exactamente 8 dígitos numéricos.",
        });
      }
    } else if (tipoDoc === "CE") {
      if (!documento || documento.length < 6 || documento.length > 12) {
        return res.status(400).json({
          error:
            "Carné de Extranjería inválido. Debe tener entre 6 y 12 caracteres.",
        });
      }
    } else if (tipoDoc === "PASAPORTE") {
      if (!documento || documento.length < 5 || documento.length > 20) {
        return res.status(400).json({
          error: "Pasaporte inválido. Debe tener entre 5 y 20 caracteres.",
        });
      }
    } else {
      return res.status(400).json({
        error: "Tipo de documento inválido. Opciones: DNI, CE, PASAPORTE.",
      });
    }

    try {
      const paciente = await pacientesRepository.buscarPorDni(documento);

      if (paciente) {
        return res.status(200).json({
          existe: true,
          nuevo: false,
          nombres: paciente.nombres,
          apellidos: paciente.apellidos,
          esMenorEdad: paciente.es_menor_edad,
          dniApoderado: paciente.dni_apoderado,
          mensaje: "Paciente antiguo verificado localmente.",
        });
      }

      if (tipoDoc === "DNI") {
        const reniecResult = await reniecService.consultarDniExterno(documento);

        if (!reniecResult.success && reniecResult.fallaServicio) {
          await incidenciasService.registrar({
            tipo: "RENIEC",
            pasoSesion: "validar_paciente",
            dni: documento,
            mensaje: reniecResult.error,
            codigo: reniecResult.codigo,
          });
          return res.status(503).json({
            existe: false,
            error: "No se pudo consultar el registro nacional en este momento. Intenta de nuevo en unos minutos.",
          });
        }

        if (!reniecResult.success) {
          return res.status(404).json({
            existe: false,
            nuevo: true,
            error:
              "El DNI ingresado no corresponde a ningún ciudadano en el Registro Nacional.",
          });
        }

        return res.status(200).json({
          existe: true,
          nuevo: true,
          nombres: reniecResult.nombres,
          apellidos:
            `${reniecResult.apellidoPaterno} ${reniecResult.apellidoMaterno}`.trim(),
          fecha_nacimiento: reniecResult.fechaNacimiento,
          esMayorDeEdad: reniecResult.esMayorDeEdad,
          mensaje: "Datos de identidad recuperados con éxito desde RENIEC.",
        });
      }

      return res.status(200).json({
        existe: false,
        nuevo: true,
        requiereDatosManuales: true,
        mensaje:
          "Documento extranjero no encontrado en el sistema. Ingrese los datos manualmente.",
      });
    } catch (err) {
      console.error("[validarPaciente]", err.message);
      return res
        .status(500)
        .json({ error: "Error interno en el servidor de admisión clínica." });
    }
  },
};

module.exports = pacientesController;
