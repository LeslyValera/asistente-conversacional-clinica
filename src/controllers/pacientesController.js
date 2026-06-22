const pool = require("../config/database");
const reniecService = require("../services/reniecService");

const pacientesController = {
  async validarPaciente(req, res) {
    const payload = req.body.args || req.body;
    let dni = payload.dni;

    if (dni) dni = String(dni).replace(/[^0-9]/g, "").trim();

    if (!dni || dni.length !== 8) {
      return res.status(400).json({
        error: "Formato de DNI inválido. Deben ser exactamente 8 dígitos numéricos.",
      });
    }

    try {
      const result = await pool.query(
        "SELECT dni, nombres, apellidos, fecha_nacimiento, es_menor_edad, dni_apoderado FROM Pacientes WHERE dni = $1",
        [dni]
      );

      if (result.rows.length > 0) {
        const paciente = result.rows[0];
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

      const reniecResult = await reniecService.consultarDniExterno(dni);

      if (!reniecResult.success) {
        return res.status(404).json({
          existe: false,
          nuevo: true,
          error: "El DNI ingresado no corresponde a ningún ciudadano en el Registro Nacional.",
        });
      }

      return res.status(200).json({
        existe: true,
        nuevo: true,
        nombres: reniecResult.nombres,
        apellidos: `${reniecResult.apellidoPaterno} ${reniecResult.apellidoMaterno}`.trim(),
        fecha_nacimiento: reniecResult.fechaNacimiento,
        esMayorDeEdad: reniecResult.esMayorDeEdad,
        mensaje: "Datos de identidad recuperados con éxito desde RENIEC.",
      });

    } catch (err) {
      console.error("[validarPaciente]", err.message);
      return res.status(500).json({ error: "Error interno en el servidor de admisión clínica." });
    }
  },

};

module.exports = pacientesController;