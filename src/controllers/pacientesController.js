const pool = require("../config/database");
const reniecService = require("../services/reniecService");

const pacientesController = {
  async validarPaciente(req, res) {
    const payload = req.body.args || req.body;
    let dni = payload.dni;
    console.log(`[Validar] DNI recibido en bruto desde Retell: "${dni}"`);

    if (dni) {
      dni = String(dni)
        .replace(/[^0-9]/g, "")
        .trim();
    }
    console.log(`[Validar] DNI sanitizado en Backend: "${dni}"`);

    if (!dni || dni.length !== 8) {
      return res.status(400).json({
        error:
          "Formato de DNI inválido. Deben ser exactamente 8 dígitos numéricos limpios.",
      });
    }

    try {
      const result = await pool.query(
        "SELECT dni, nombres, apellidos, fecha_nacimiento FROM Pacientes WHERE dni = $1",
        [dni],
      );

      if (result.rows.length > 0) {
        const paciente = result.rows[0];
        console.log(
          `[Validar] Paciente Antiguo Encontrado localmente: ${paciente.nombres}`,
        );

        return res.status(200).json({
          existe: true,
          nuevo: false,
          nombres: paciente.nombres,
          apellidos: paciente.apellidos,
          mensaje: "Paciente antiguo verificado localmente.",
        });
      }

      console.log(
        `[Validar] Identificado como Paciente NUEVO. Consultando API VerificaPE...`,
      );

      const reniecResult = await reniecService.consultarDniExterno(dni);

      if (!reniecResult.success) {
        console.warn(`[Validar] DNI no encontrado en VerificaPE/RENIEC.`);
        return res.status(404).json({
          existe: false,
          nuevo: true,
          error:
            "El DNI ingresado no corresponde a ningún ciudadano en el Registro Nacional.",
        });
      }

      const nombresOficiales = reniecResult.nombres;
      const apellidosOficiales =
        `${reniecResult.apellidoPaterno} ${reniecResult.apellidoMaterno}`.trim();
      console.log(
        `[Validar] Datos oficiales obtenidos: ${nombresOficiales} ${apellidosOficiales}`,
      );

      return res.status(200).json({
        existe: true,
        nuevo: true,
        nombres: nombresOficiales,
        apellidos: apellidosOficiales,
        fecha_nacimiento: reniecResult.fechaNacimiento,
        esMayorDeEdad: reniecResult.esMayorDeEdad,
        mensaje: "Datos de identidad recuperados con éxito desde la RENIEC.",
      });
    } catch (err) {
      console.error(
        "Error crítico en orquestación validar-paciente:",
        err.message,
      );
      return res
        .status(500)
        .json({ error: "Error interno en el servidor de admisión clínica." });
    }
  },

  async validarSeguro(req, res) {
    let { dni } = req.params;
    console.log(`[Seguro] Parámetro DNI recibido en URL: "${dni}"`);

    if (dni) {
      dni = String(dni)
        .replace(/[^0-9]/g, "")
        .trim();
    }

    if (!dni || dni.length !== 8) {
      return res.status(400).json({ error: "Formato de DNI inválido." });
    }

    try {
      const result = await pool.query(
        "SELECT compania_seguro, estado_poliza FROM Seguros_Validacion WHERE dni_remoto = $1",
        [dni],
      );
      if (result.rows.length > 0) {
        return res
          .status(200)
          .json({ seguroEncontrado: true, datos: result.rows[0] });
      } else {
        return res.status(200).json({
          seguroEncontrado: false,
          estado_poliza: "INACTIVO",
          mensaje: "Documento no registra póliza SOAT vigente.",
        });
      }
    } catch (err) {
      console.error(
        "Error en el gateway de validación de seguros:",
        err.message,
      );
      res
        .status(500)
        .json({ error: "Error en el gateway de validación de seguros." });
    }
  },
};

module.exports = pacientesController;
