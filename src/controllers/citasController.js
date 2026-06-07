const pool = require("../config/database");

const citasController = {
  // POST /api/registrar-paciente-cita (Invocado por las Custom Tools del bot)
  async registrarPacienteCita(req, res) {
    const payload = req.body.args || req.body;
    let {
      dni,
      nombres,
      apellidos,
      fecha_nacimiento,
      nombre_especialidad,
      tipo_paciente,
      preferencia_horaria,
      dias_para_control,
    } = payload;

    if (dni) {
      dni = String(dni).replace(/[^0-9]/g, "").trim();
    }

    if (!dni || !nombre_especialidad || !tipo_paciente) {
      return res.status(400).json({
        error: "Faltan parámetros mandatorios de negocio para procesar el agendamiento.",
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      let pacienteCheck = await client.query(
        "SELECT dni FROM Pacientes WHERE dni = $1",
        [dni],
      );
      if (pacienteCheck.rows.length === 0) {
        if (!nombres || !apellidos || !fecha_nacimiento) {
          throw new Error("Para pre-admitir un paciente nuevo es obligatorio registrar nombres, apellidos y fecha de nacimiento.");
        }
        await client.query(
          "INSERT INTO Pacientes (dni, nombres, apellidos, fecha_nacimiento) VALUES ($1, $2, $3, $4)",
          [dni, nombres.trim(), apellidos.trim(), fecha_nacimiento],
        );
      }

      const espCheck = await client.query(
        "SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1",
        [nombre_especialidad],
      );
      if (espCheck.rows.length === 0) {
        throw new Error(`La especialidad médica '${nombre_especialidad}' no se encuentra activa en el catálogo institucional.`);
      }
      const idEspecialidad = espCheck.rows[0].id;
      const tarifaAplicada = espCheck.rows[0].tarifa_base;

      const estadoInicial = tipo_paciente === "Seguro SOAT" ? "PENDIENTE_CARTA" : "PENDIENTE_COORDINACION";

      const insertCitaQuery = `
        INSERT INTO Citas (dni_paciente, id_especialidad, id_medico, tipo_paciente, preferencia_horaria, fecha_cita, hora_inicio_cita, hora_fin_cita, dias_para_control, tarifa_aplicada, estado_cita) 
        VALUES ($1, $2, NULL, $3, $4, NULL, NULL, NULL, $5, $6, $7) RETURNING id;
      `;
      const citaResult = await client.query(insertCitaQuery, [
        dni,
        idEspecialidad,
        tipo_paciente,
        preferencia_horaria || "No especificado",
        dias_para_control || 0,
        tarifaAplicada,
        estadoInicial,
      ]);

      await client.query("COMMIT");
      res.status(201).json({
        success: true,
        citaId: citaResult.rows[0].id,
        estadoAsignado: estadoInicial,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("⚠️ Transacción abortada críticamente:", err.message);
      return res.status(400).json({ error: err.message });
    } finally {
      client.release();
    }
  },

  // GET /api/citas (Alimenta las tablas del Dashboard de React/Vite)
  async obtenerCitas(req, res) {
    const { estado } = req.query;
    try {
      let queryText = `
        SELECT 
            c.id, 
            c.dni_paciente, 
            p.nombres, 
            p.apellidos, 
            e.nombre_especialidad, 
            c.tipo_paciente, 
            c.preferencia_horaria, 
            c.estado_cita,
            c.fecha_cita,
            c.hora_inicio_cita,
            c.hora_fin_cita,
            c.tarifa_aplicada,
            c.id_medico,
            COALESCE(m.nombres || ' ' || m.apellidos, 'Médico ID: ' || c.id_medico || ' (No existe)') AS medico_nombre
        FROM Citas c
        INNER JOIN Pacientes p ON c.dni_paciente = p.dni
        INNER JOIN Especialidades e ON c.id_especialidad = e.id
        LEFT JOIN Medicos m ON c.id_medico = m.id
      `;

      const queryParams = [];
      if (estado) {
        queryText += ` WHERE c.estado_cita = $1`;
        queryParams.push(estado);
      }
      queryText += ` ORDER BY c.id DESC;`;

      const result = await pool.query(queryText, queryParams);
      res.status(200).json(result.rows);
    } catch (err) {
      console.error("❌ Error en GET /api/citas:", err.message);
      res.status(500).json({ error: "Error al consultar citas." });
    }
  },

  // PATCH /api/citas/:id (Controlador de la Máquina de Estados FSM)
  async actualizarCita(req, res) {
    const { id } = req.params;
    const id_medico = req.body.medico_id || req.body.id_medico || null;
    const fecha_hora = req.body.fecha_hora || null;

    let fecha_cita = null;
    let hora_inicio_cita = null;
    let hora_fin_cita = null;

    if (fecha_hora && fecha_hora.includes("T")) {
      const [fechaParte, horaParte] = fecha_hora.split("T");
      fecha_cita = fechaParte;
      hora_inicio_cita = horaParte;

      const [horas, minutos] = horaParte.split(":").map(Number);
      let finMin = minutos + 30;
      let finHora = horas;
      if (finMin >= 60) {
        finMin -= 60;
        finHora += 1;
      }
      hora_fin_cita = `${String(finHora).padStart(2, "0")}:${String(finMin).padStart(2, "0")}:00`;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const citaActual = await client.query(
        "SELECT estado_cita, tipo_paciente FROM Citas WHERE id = $1",
        [id],
      );
      if (citaActual.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "La cita especificada no existe." });
      }

      const { estado_cita: estadoActual, tipo_paciente: tipoPaciente } = citaActual.rows[0];

      let proximoEstado;
      if (estadoActual === "PENDIENTE_COORDINACION") {
        proximoEstado = tipoPaciente === "Seguro SOAT" ? "PENDIENTE_CARTA" : "CITA_COORDINADA";
      } else if (estadoActual === "PENDIENTE_CARTA") {
        proximoEstado = "CITA_COORDINADA";
      } else if (estadoActual === "CITA_COORDINADA") {
        proximoEstado = "CONFIRMADA";
      } else {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: `Transición no permitida desde: ${estadoActual}` });
      }

      const updateQuery = `
        UPDATE Citas
        SET estado_cita      = $1,
            id_medico         = COALESCE($2, id_medico),
            fecha_cita        = COALESCE($3, fecha_cita),
            hora_inicio_cita  = COALESCE($4, hora_inicio_cita),
            hora_fin_cita     = COALESCE($5, hora_fin_cita)
        WHERE id = $6
        RETURNING *;
      `;
      const result = await client.query(updateQuery, [proximoEstado, id_medico, fecha_cita, hora_inicio_cita, hora_fin_cita, id]);

      await client.query("COMMIT");
      res.status(200).json({ success: true, proximoEstado, cita: result.rows[0] });
    } catch (err) {
      await client.query("ROLLBACK");
      res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      client.release();
    }
  },

  // GET /api/medicos (Carga el selector de asignación del Dashboard)
  async obtenerMedicos(req, res) {
    try {
      const query = `
        SELECT m.id, m.id_especialidad, m.nombres || ' ' || m.apellidos AS nombre_completo, e.nombre_especialidad AS especialidad
        FROM medicos m
        INNER JOIN especialidades e ON m.id_especialidad = e.id
        ORDER BY nombre_completo ASC;
      `;
      const result = await pool.query(query);
      res.status(200).json(result.rows);
    } catch (err) {
      res.status(500).json({ error: "Error interno al obtener médicos." });
    }
  },

  // GET /api/logs-auditoria
  async obtenerLogs(req, res) {
    try {
      const result = await pool.query(
        "SELECT id, tipo_evento, dni_implicado, mensaje_log, estado_http FROM Logs_Auditoria ORDER BY id DESC LIMIT 50;",
      );
      res.status(200).json(result.rows);
    } catch (err) {
      res.status(500).json({ error: "Error interno al consultar logs." });
    }
  }
};

module.exports = citasController;