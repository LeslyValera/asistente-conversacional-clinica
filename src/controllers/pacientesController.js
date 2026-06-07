const pool = require("../config/database");

const pacientesController = {
  async validarPaciente(req, res) {
    const payload = req.body.args || req.body;
    let dni = payload.dni;
    console.log(`[Validar] DNI recibido en bruto desde Retell: "${dni}"`);

    if (dni) {
      dni = String(dni).replace(/[^0-9]/g, "").trim();
    }
    console.log(`[Validar] DNI sanitizado en Backend: "${dni}"`);

    if (!dni || dni.length !== 8) {
      return res.status(400).json({
        error: "Formato de DNI inválido. Deben ser exactamente 8 dígitos numéricos limpios.",
      });
    }

    try {
      const result = await pool.query(
        "SELECT dni, nombres, apellidos FROM Pacientes WHERE dni = $1",
        [dni],
      );
      if (result.rows.length > 0) {
        console.log(`Paciente Antiguo Encontrado: ${result.rows[0].nombres} ${result.rows[0].apellidos}`);
        return res.status(200).json({ existe: true, paciente: result.rows[0] });
      } else {
        console.log(`Identificado como Paciente NUEVO.`);
        return res.status(200).json({
          existe: false,
          mensaje: "Paciente nuevo. Proceder con pre-admisión.",
        });
      }
    } catch (err) {
      console.error("❌ Error crítico en consulta SQL validar-paciente:", err.message);
      res.status(500).json({ error: "Error interno del servidor de base de datos." });
    }
  },

  // GET /api/validar-seguro/:dni
  async validarSeguro(req, res) {
    let { dni } = req.params;
    console.log(`[Seguro] Parámetro DNI recibido en URL: "${dni}"`);

    if (dni) {
      dni = String(dni).replace(/[^0-9]/g, "").trim();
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
        return res.status(200).json({ seguroEncontrado: true, datos: result.rows[0] });
      } else {
        return res.status(200).json({
          seguroEncontrado: false,
          estado_poliza: "INACTIVO",
          mensaje: "Documento no registra póliza SOAT vigente.",
        });
      }
    } catch (err) {
      console.error("❌ Error en el gateway de validación de seguros:", err.message);
      res.status(500).json({ error: "Error en el gateway de validación de seguros." });
    }
  }
};

module.exports = pacientesController;