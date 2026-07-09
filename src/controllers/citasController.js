const pool = require("../config/database");
const paymentService = require("../services/paymentService");
const whatsappService = require("../services/whatsappService");
const pacienteIdentidadService = require("../services/pacienteIdentidadService");

const citasController = {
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
      telefono,
      numero_poliza,
      placa_vehiculo,
      compania_seguro,
      dni_apoderado,
      es_menor_edad,
      fecha_orden_medica,
    } = payload;

    if (dni)
      dni = String(dni)
        .replace(/[^0-9]/g, "")
        .trim();

    if (!dni || !nombre_especialidad || !tipo_paciente) {
      return res.status(400).json({
        error:
          "Faltan campos obligatorios: dni, nombre_especialidad, tipo_paciente.",
      });
    }

    if (es_menor_edad && !dni_apoderado) {
      return res.status(400).json({
        error: "Un paciente menor de edad requiere dni_apoderado.",
      });
    }

    if (tipo_paciente === "Seguro SOAT" && fecha_orden_medica) {
      const fechaOrden = new Date(fecha_orden_medica);
      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      const limiteMinimo = new Date(hoy);
      limiteMinimo.setDate(limiteMinimo.getDate() + 5);
      if (isNaN(fechaOrden.getTime())) {
        return res.status(400).json({ error: "Formato de fecha_orden_medica inválido." });
      }
      if (fechaOrden < hoy) {
        return res.status(400).json({ error: "La fecha de la orden médica no puede ser en el pasado." });
      }
      if (fechaOrden < limiteMinimo) {
        return res.status(400).json({ error: "La fecha de la orden médica debe ser al menos 5 días a partir de hoy." });
      }
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      let idEspecialidad = null;
      let tarifaAplicada = null;
      let servicioSoat = null;

      if (tipo_paciente === "Seguro SOAT") {
        servicioSoat = nombre_especialidad;
        tarifaAplicada = 0;
      } else {
        const esp = await client.query(
          "SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1",
          [nombre_especialidad],
        );
        if (esp.rows.length === 0) {
          throw new Error(
            `Especialidad '${nombre_especialidad}' no existe en el catálogo.`,
          );
        }
        idEspecialidad = esp.rows[0].id;
        tarifaAplicada = esp.rows[0].tarifa_base;
      }

      const check = await client.query(
        "SELECT dni FROM Pacientes WHERE dni = $1",
        [dni],
      );
      if (check.rows.length === 0) {
        if (!nombres || !apellidos || !fecha_nacimiento) {
          throw new Error(
            "Paciente nuevo requiere: nombres, apellidos, fecha_nacimiento.",
          );
        }
        await pacienteIdentidadService.registrarPaciente(
          {
            dni,
            nombres: nombres.trim(),
            apellidos: apellidos.trim(),
            fechaNacimiento: fecha_nacimiento,
            esMenorEdad: es_menor_edad,
            dniApoderado: dni_apoderado,
          },
          client,
        );
      }

      if (telefono) {
        await pacienteIdentidadService.vincularTelefono(
          telefono,
          dni,
          {
            esTitular: !es_menor_edad,
            parentesco: es_menor_edad ? "Apoderado" : null,
          },
          client,
        );
      }

      const estadoInicial =
        tipo_paciente === "Seguro SOAT"
          ? "PENDIENTE_CARTA"
          : "PENDIENTE_COORDINACION";

      const fechaOrdenISO = fecha_orden_medica
        ? new Date(fecha_orden_medica).toISOString().split("T")[0]
        : null;

      const insertResult = await client.query(
        `INSERT INTO Citas
           (dni_paciente, id_especialidad, id_medico, tipo_paciente,
            preferencia_horaria, tarifa_aplicada, estado_cita,
            numero_poliza, placa_vehiculo, compania_seguro, servicio_soat,
            fecha_orden_medica)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          dni,
          idEspecialidad,
          tipo_paciente,
          preferencia_horaria || "No especificado",
          tarifaAplicada,
          estadoInicial,
          numero_poliza || null,
          placa_vehiculo || null,
          compania_seguro || null,
          servicioSoat,
          fechaOrdenISO,
        ],
      );

      await client.query("COMMIT");

      return res.status(201).json({
        success: true,
        citaId: insertResult.rows[0].id,
        estadoAsignado: estadoInicial,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[registrarPacienteCita]", err.message);

      try {
        await pool.query(
          `INSERT INTO Logs_Auditoria (tipo_evento, dni_implicado, mensaje_log, estado_http)
           VALUES ('REGISTRO_CITA_FALLIDO', $1, $2, 400)`,
          [dni || null, `Fallo al registrar cita: ${err.message}`],
        );
      } catch (logErr) {
        console.error(
          "[registrarPacienteCita] Error registrando auditoría:",
          logErr.message,
        );
      }

      return res.status(400).json({ error: err.message });
    } finally {
      client.release();
    }
  },

  async coordinarCita(req, res) {
    const { id } = req.params;
    const id_medico = req.body.medico_id || req.body.id_medico || null;
    const medico_nombre_manual = req.body.medico_nombre_manual?.trim() || null;
    const fecha_hora = req.body.fecha_hora || null;
    const observaciones = req.body.observaciones || null;
    const compania_seguro = req.body.compania_seguro || null;
    const numero_poliza = req.body.numero_poliza || null;
    const placa_vehiculo = req.body.placa_vehiculo || null;

    if ((!id_medico && !medico_nombre_manual) || !fecha_hora) {
      return res
        .status(400)
        .json({ error: "Se requiere médico (id o nombre) y fecha_hora para coordinar." });
    }

    const fechaHoraElegida = new Date(fecha_hora);
    if (isNaN(fechaHoraElegida.getTime())) {
      return res
        .status(400)
        .json({ error: "El formato de fecha_hora no es válido." });
    }
    if (fechaHoraElegida < new Date()) {
      return res.status(400).json({
        error:
          "No se puede coordinar una cita en una fecha u hora que ya pasó.",
      });
    }

    const { fecha_cita, hora_inicio, hora_fin } = parsearFechaHora(fecha_hora);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT c.estado_cita, c.tipo_paciente, c.tarifa_aplicada,
                p.nombres, p.dni, p.es_menor_edad, p.dni_apoderado,
                COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
         FROM Citas c
         JOIN Pacientes p     ON c.dni_paciente = p.dni
         LEFT JOIN Especialidades e ON c.id_especialidad = e.id
         WHERE c.id = $1 AND c.eliminado = FALSE`,
        [id],
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      const cita = result.rows[0];
      const {
        estado_cita,
        tarifa_aplicada,
        nombres,
        dni,
        nombre_especialidad,
        es_menor_edad,
        dni_apoderado,
      } = cita;

      if (
        estado_cita !== "PENDIENTE_COORDINACION" &&
        estado_cita !== "PENDIENTE_CARTA"
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Solo se puede coordinar desde PENDIENTE_COORDINACION o PENDIENTE_CARTA. Estado actual: "${estado_cita}".`,
        });
      }

      let proximoEstado;
      let notificacion;

      if (estado_cita === "PENDIENTE_COORDINACION") {
        proximoEstado = "PENDIENTE_ELECCION_PAGO";
        notificacion = "preguntar_canal_pago";
      } else {
        proximoEstado = "PENDIENTE_APROBACION_CARTA";
        notificacion = "coordinada_pendiente_carta";
      }

      const obsFinal = medico_nombre_manual
        ? `Médico externo: ${medico_nombre_manual}${observaciones ? `\n${observaciones}` : ""}`
        : observaciones;

      await client.query(
        `UPDATE Citas
         SET estado_cita      = $1,
             id_medico        = $2,
             fecha_cita       = $3,
             hora_inicio_cita = $4,
             hora_fin_cita    = $5,
             observaciones    = COALESCE($6, observaciones),
             coordinado_por   = $7,
             compania_seguro  = COALESCE($8, compania_seguro),
             numero_poliza    = COALESCE($9, numero_poliza),
             placa_vehiculo   = COALESCE($10, placa_vehiculo)
         WHERE id = $11`,
        [
          proximoEstado,
          id_medico,
          fecha_cita,
          hora_inicio,
          hora_fin,
          obsFinal,
          req.usuario?.id || null,
          compania_seguro,
          numero_poliza,
          placa_vehiculo,
          id,
        ],
      );

      await registrarLog(client, {
        tipo: "COORDINAR_CITA",
        usuario: req.usuario,
        dni,
        idCita: id,
        mensaje: `Cita #${id} coordinada por ${req.usuario?.nombre || "sistema"} (Secretaria)`,
        estadoAnterior: estado_cita,
        estadoNuevo: proximoEstado,
      });

      await client.query("COMMIT");

      const dniParaContacto =
        es_menor_edad && dni_apoderado ? dni_apoderado : dni;
      const telefono =
        await pacienteIdentidadService.obtenerTelefonoMasReciente(
          dniParaContacto,
        );

      if (notificacion && telefono) {
        enviarNotificacionAsync(notificacion, {
          telefono,
          nombres,
          nombre_especialidad,
          tarifa_aplicada,
          fecha_cita,
          hora_inicio,
          dni,
        });
      }

      return res.status(200).json({ success: true, proximoEstado });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[coordinarCita]", err.message);
      return res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      client.release();
    }
  },

  async procesarEleccionCanalPago(dniPaciente, canalElegido) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT c.id, c.estado_cita, c.tarifa_aplicada, c.fecha_cita, c.hora_inicio_cita,
                c.id_medico,
                p.nombres, COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
         FROM Citas c
         JOIN Pacientes p     ON c.dni_paciente = p.dni
         LEFT JOIN Especialidades e ON c.id_especialidad = e.id
         WHERE c.dni_paciente = $1 AND c.estado_cita = 'PENDIENTE_ELECCION_PAGO'
         ORDER BY c.id DESC LIMIT 1`,
        [dniPaciente],
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return {
          success: false,
          error: "No tienes ninguna cita esperando elección de pago.",
        };
      }

      const cita = result.rows[0];
      const proximoEstado =
        canalElegido === "digital" ? "PENDIENTE_PAGO" : "CITA_COORDINADA";

      const fechaLimitePago =
        canalElegido === "digital"
          ? new Date(Date.now() + 24 * 60 * 60 * 1000)
          : null;

      await client.query(
        `UPDATE Citas SET estado_cita = $1, canal_pago = $2, fecha_limite_pago = $3 WHERE id = $4`,
        [proximoEstado, canalElegido, fechaLimitePago, cita.id],
      );

      await registrarLog(client, {
        tipo: "ELEGIR_CANAL_PAGO",
        usuario: null,
        dni: dniPaciente,
        idCita: cita.id,
        mensaje: `Paciente eligió canal de pago: ${canalElegido}`,
        estadoAnterior: "PENDIENTE_ELECCION_PAGO",
        estadoNuevo: proximoEstado,
      });

      await client.query("COMMIT");

      let linkPago = null;
      if (canalElegido === "digital") {
        linkPago = await paymentService.generarEnlaceCobro(
          dniPaciente,
          cita.nombre_especialidad,
          parseFloat(cita.tarifa_aplicada || 150),
        );
      }

      return {
        success: true,
        proximoEstado,
        cita,
        linkPago,
      };
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[procesarEleccionCanalPago]", err.message);
      return {
        success: false,
        error: "Error interno al procesar tu elección.",
      };
    } finally {
      client.release();
    }
  },

  async aprobarCartaSeguro(req, res) {
    const { id } = req.params;
    const { numero_autorizacion } = req.body;

    if (!numero_autorizacion || !numero_autorizacion.trim()) {
      return res
        .status(400)
        .json({ error: "Se requiere el número de autorización de la carta." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT c.estado_cita, c.tarifa_aplicada, c.fecha_cita, c.hora_inicio_cita,
                p.nombres, p.dni, p.es_menor_edad, p.dni_apoderado,
                COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
         FROM Citas c
         JOIN Pacientes p     ON c.dni_paciente = p.dni
         LEFT JOIN Especialidades e ON c.id_especialidad = e.id
         WHERE c.id = $1 AND c.eliminado = FALSE`,
        [id],
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      const cita = result.rows[0];
      const {
        estado_cita,
        tarifa_aplicada,
        fecha_cita,
        hora_inicio_cita,
        nombres,
        dni,
        nombre_especialidad,
        es_menor_edad,
        dni_apoderado,
      } = cita;

      if (estado_cita !== "PENDIENTE_APROBACION_CARTA") {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Solo se puede aprobar la carta desde PENDIENTE_APROBACION_CARTA. Estado actual: "${estado_cita}".`,
        });
      }

      await client.query(
        `UPDATE Citas
         SET estado_cita         = 'CITA_COORDINADA',
             numero_autorizacion = $1,
             aprobado_por        = $2
         WHERE id = $3`,
        [numero_autorizacion.trim(), req.usuario?.id || null, id],
      );

      await registrarLog(client, {
        tipo: "APROBAR_CARTA_SEGURO",
        usuario: req.usuario,
        dni,
        idCita: id,
        mensaje: `Carta de garantía aprobada para cita #${id} por ${req.usuario?.nombre || "sistema"} (Administración)`,
        estadoAnterior: estado_cita,
        estadoNuevo: "CITA_COORDINADA",
      });

      await client.query("COMMIT");

      const dniParaContacto =
        es_menor_edad && dni_apoderado ? dni_apoderado : dni;
      const telefono =
        await pacienteIdentidadService.obtenerTelefonoMasReciente(
          dniParaContacto,
        );

      if (telefono) {
        enviarNotificacionAsync("carta_aprobada", {
          telefono,
          nombres,
          nombre_especialidad,
          tarifa_aplicada,
          fecha_cita,
          hora_inicio: hora_inicio_cita,
          dni,
        });
      }

      return res
        .status(200)
        .json({ success: true, proximoEstado: "CITA_COORDINADA" });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[aprobarCartaSeguro]", err.message);
      return res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      client.release();
    }
  },

  async rechazarCartaSeguro(req, res) {
    const { id } = req.params;
    const { motivo_rechazo } = req.body;

    if (!motivo_rechazo || !motivo_rechazo.trim()) {
      return res
        .status(400)
        .json({ error: "Debe indicar el motivo del rechazo." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT c.estado_cita, c.dni_paciente, p.nombres, p.es_menor_edad, p.dni_apoderado
         FROM Citas c JOIN Pacientes p ON c.dni_paciente = p.dni
         WHERE c.id = $1 AND c.eliminado = FALSE`,
        [id],
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      const {
        estado_cita,
        dni_paciente,
        nombres,
        es_menor_edad,
        dni_apoderado,
      } = result.rows[0];

      if (estado_cita !== "PENDIENTE_APROBACION_CARTA") {
        await client.query("ROLLBACK");
        return res
          .status(400)
          .json({
            error: `Solo se puede rechazar desde PENDIENTE_APROBACION_CARTA. Estado actual: "${estado_cita}".`,
          });
      }

      await client.query(
        `UPDATE Citas SET estado_cita = 'CANCELADO', observaciones = $1 WHERE id = $2`,
        [motivo_rechazo.trim(), id],
      );

      await registrarLog(client, {
        tipo: "RECHAZAR_CARTA_SEGURO",
        usuario: req.usuario,
        dni: dni_paciente,
        idCita: id,
        mensaje: `Carta de garantía rechazada para cita #${id}: ${motivo_rechazo.trim()}`,
        estadoAnterior: estado_cita,
        estadoNuevo: "CANCELADO",
      });

      await client.query("COMMIT");

      const dniContacto =
        es_menor_edad && dni_apoderado ? dni_apoderado : dni_paciente;
      const telefono =
        await pacienteIdentidadService.obtenerTelefonoMasReciente(dniContacto);

      if (telefono) {
        const whatsappService = require("../services/whatsappService");
        whatsappService
          .enviar(
            telefono,
            `⚠️ Hola ${nombres}, lamentamos informarte que tu carta de garantía no fue aprobada.\n\n` +
              `Motivo: ${motivo_rechazo.trim()}\n\n` +
              `Puedes contactarnos al (044) 284331 para más información o reagendar como paciente particular.`,
          )
          .catch(() => {});
      }

      return res
        .status(200)
        .json({
          success: true,
          message: "Carta rechazada. El paciente ha sido notificado.",
        });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[rechazarCartaSeguro]", err.message);
      return res.status(500).json({ error: "Error interno de base de datos." });
    } finally {
      client.release();
    }
  },

  async marcarAtendido(req, res) {
    return cambiarEstadoFinal(req, res, "CITA_COORDINADA", "CONFIRMADA", null);
  },

  async marcarNoAsistio(req, res) {
    return cambiarEstadoFinal(
      req,
      res,
      "CITA_COORDINADA",
      "NO_ASISTIO",
      "no_asistio",
    );
  },

  async confirmarPagoPresencial(req, res) {
    const { id } = req.params;
    try {
      const result = await pool.query(
        `UPDATE Citas
         SET pago_confirmado = TRUE,
             pago_confirmado_por = $1,
             pago_confirmado_fecha = CURRENT_TIMESTAMP
         WHERE id = $2 AND eliminado = FALSE AND estado_cita = 'CITA_COORDINADA'
         RETURNING id, dni_paciente, pago_confirmado`,
        [req.usuario?.id || null, id],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "Cita no encontrada, o no está en estado CITA_COORDINADA.",
        });
      }

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, dni_implicado, id_cita, mensaje_log, estado_http)
         VALUES ('PAGO_PRESENCIAL_CONFIRMADO', $1, $2, $3, $4, 200)`,
        [
          req.usuario?.id,
          result.rows[0].dni_paciente,
          id,
          `Pago presencial confirmado para cita #${id}`,
        ],
      );

      return res
        .status(200)
        .json({ success: true, mensaje: "Pago presencial registrado." });
    } catch (err) {
      console.error("[confirmarPagoPresencial]", err.message);
      return res.status(500).json({ error: "Error interno." });
    }
  },

  async editarCita(req, res) {
    const { id } = req.params;
    const { medico_id, fecha_hora, observaciones } = req.body;
    const { fecha_cita, hora_inicio, hora_fin } = parsearFechaHora(fecha_hora);

    try {
      const existe = await pool.query(
        "SELECT id, dni_paciente, estado_cita FROM Citas WHERE id = $1 AND eliminado = FALSE",
        [id],
      );
      if (existe.rows.length === 0) {
        return res.status(404).json({ error: "Cita no encontrada." });
      }

      const estadosEditables = [
        "PENDIENTE_COORDINACION",
        "PENDIENTE_CARTA",
        "PENDIENTE_APROBACION_CARTA",
        "PENDIENTE_ELECCION_PAGO",
        "ALERTA_SLA",
        "PENDIENTE_PAGO",
        "CITA_COORDINADA",
      ];
      if (!estadosEditables.includes(existe.rows[0].estado_cita)) {
        return res.status(400).json({
          error: `No se puede editar una cita en estado "${existe.rows[0].estado_cita}".`,
        });
      }

      await pool.query(
        `UPDATE Citas
         SET id_medico = COALESCE($1, id_medico),
             fecha_cita = COALESCE($2, fecha_cita),
             hora_inicio_cita = COALESCE($3, hora_inicio_cita),
             hora_fin_cita = COALESCE($4, hora_fin_cita)
         WHERE id = $5`,
        [medico_id, fecha_cita, hora_inicio, hora_fin, id],
      );

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, dni_implicado, id_cita, mensaje_log, estado_http)
         VALUES ('EDITAR_CITA', $1, $2, $3, $4, 200)`,
        [
          req.usuario?.id,
          existe.rows[0].dni_paciente,
          id,
          `Cita #${id} editada por ${req.usuario?.nombre || "sistema"}. Obs: ${observaciones || "N/A"}`,
        ],
      );

      return res
        .status(200)
        .json({ success: true, mensaje: "Cita actualizada." });
    } catch (err) {
      console.error("[editarCita]", err.message);
      return res
        .status(500)
        .json({ error: "Error interno al editar la cita." });
    }
  },

  async eliminarCita(req, res) {
    const { id } = req.params;
    const { motivo } = req.body;

    if (!motivo || motivo.trim().length < 5) {
      return res.status(400).json({
        error:
          "Debes indicar un motivo de al menos 5 caracteres para eliminar la cita.",
      });
    }

    try {
      const existe = await pool.query(
        `SELECT c.id, c.dni_paciente, c.estado_cita, c.es_menor_edad, c.dni_apoderado,
                p.nombres
         FROM Citas c
         JOIN Pacientes p ON c.dni_paciente = p.dni
         WHERE c.id = $1 AND c.eliminado = FALSE`,
        [id],
      );
      if (existe.rows.length === 0) {
        return res
          .status(404)
          .json({ error: "Cita no encontrada o ya eliminada." });
      }

      const { dni_paciente, nombres, es_menor_edad, dni_apoderado } = existe.rows[0];

      await pool.query(
        `UPDATE Citas
         SET eliminado = TRUE,
             eliminado_por = $1,
             eliminado_fecha = CURRENT_TIMESTAMP,
             motivo_eliminacion = $2,
             estado_cita = 'CANCELADO'
         WHERE id = $3`,
        [req.usuario?.id || null, motivo.trim(), id],
      );

      await pool.query(
        `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, dni_implicado, id_cita, mensaje_log, estado_http)
         VALUES ('ELIMINAR_CITA', $1, $2, $3, $4, 200)`,
        [
          req.usuario?.id,
          dni_paciente,
          id,
          `Cita #${id} eliminada (soft delete) por ${req.usuario?.nombre || "sistema"}. Motivo: ${motivo}`,
        ],
      );

      const dniContacto = es_menor_edad && dni_apoderado ? dni_apoderado : dni_paciente;
      const telefono = await pacienteIdentidadService.obtenerTelefonoMasReciente(dniContacto);

      if (telefono) {
        whatsappService
          .enviar(
            telefono,
            `Hola ${nombres}, te informamos que tu cita en la Clínica Fátima ha sido cancelada.\n\n` +
              `📋 Motivo: ${motivo.trim()}\n\n` +
              `Si deseas reagendar, escríbenos a este mismo número o comunícate al (044) 284331.`,
          )
          .catch(() => {});
      }

      return res
        .status(200)
        .json({ success: true, mensaje: "Cita cancelada correctamente." });
    } catch (err) {
      console.error("[eliminarCita]", err.message);
      return res
        .status(500)
        .json({ error: "Error interno al eliminar la cita." });
    }
  },

  async obtenerCitas(req, res) {
    const { estado } = req.query;
    try {
      let q = `
        SELECT c.id, c.dni_paciente,
               p.nombres, p.apellidos, p.es_menor_edad, p.dni_apoderado,
               COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad,
               c.tipo_paciente, c.preferencia_horaria, c.estado_cita,
               c.fecha_cita, c.hora_inicio_cita, c.hora_fin_cita,
               c.tarifa_aplicada, c.canal_pago, c.numero_autorizacion,
               c.numero_poliza, c.placa_vehiculo, c.compania_seguro,
               c.fecha_orden_medica, c.id_cita_madre, c.observaciones,
               c.pago_confirmado, c.id_medico, c.fecha_registro,
               COALESCE(m.nombres || ' ' || m.apellidos, NULL) AS medico_nombre,
               (SELECT ct.telefono FROM Contactos_Telefonicos ct
                WHERE ct.dni_paciente = c.dni_paciente
                ORDER BY ct.fecha_registro DESC LIMIT 1) AS telefono_paciente
        FROM Citas c
        JOIN Pacientes p    ON c.dni_paciente = p.dni
        LEFT JOIN Especialidades e ON c.id_especialidad = e.id
        LEFT JOIN Medicos m  ON c.id_medico = m.id
        WHERE c.eliminado = FALSE
      `;
      const params = [];
      if (estado) {
        q += " AND c.estado_cita = $1";
        params.push(estado);
      }
      q += " ORDER BY c.fecha_registro ASC";

      const result = await pool.query(q, params);
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error("[obtenerCitas]", err.message);
      return res.status(500).json({ error: "Error al consultar citas." });
    }
  },

  async obtenerMedicos(req, res) {
    const { especialidad } = req.query;
    try {
      let q = `
        SELECT m.id, m.id_especialidad,
               m.nombres || ' ' || m.apellidos AS nombre_completo,
               e.nombre_especialidad AS especialidad
        FROM Medicos m
        JOIN Especialidades e ON m.id_especialidad = e.id
        WHERE m.activo = TRUE
      `;
      const params = [];
      if (especialidad) {
        q += " AND e.nombre_especialidad = $1";
        params.push(especialidad);
      }
      q += " ORDER BY nombre_completo ASC";

      const result = await pool.query(q, params);
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error("[obtenerMedicos]", err.message);
      return res.status(500).json({ error: "Error al obtener médicos." });
    }
  },

  async obtenerLogs(req, res) {
    try {
      const { tipo, limite } = req.query;
      const max = Math.min(parseInt(limite) || 200, 500);
      let q = `
        SELECT l.id, l.tipo_evento, l.dni_implicado, l.id_cita, l.mensaje_log,
               l.estado_http, l.estado_anterior, l.estado_nuevo, l.fecha_evento,
               u.nombre_completo AS usuario_nombre
        FROM Logs_Auditoria l
        LEFT JOIN Usuarios u ON l.id_usuario = u.id
      `;
      const params = [];
      if (tipo) {
        q += " WHERE l.tipo_evento = $1";
        params.push(tipo);
      }
      q += ` ORDER BY l.id DESC LIMIT ${max}`;

      const result = await pool.query(q, params);
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error("[obtenerLogs]", err.message);
      return res.status(500).json({ error: "Error al consultar logs." });
    }
  },

  async expirarPagosVencidos() {
    try {
      const result = await pool.query(
        `UPDATE Citas
         SET estado_cita = 'PAGO_EXPIRADO'
         WHERE estado_cita = 'PENDIENTE_PAGO'
           AND (
             (fecha_limite_pago IS NOT NULL AND fecha_limite_pago < CURRENT_TIMESTAMP)
             OR
             (fecha_limite_pago IS NULL AND canal_pago = 'digital'
              AND fecha_registro < CURRENT_TIMESTAMP - INTERVAL '24 hours')
           )
         RETURNING id, dni_paciente, fecha_cita, hora_inicio_cita`,
      );

      if (result.rows.length === 0) return { procesadas: 0 };

      for (const cita of result.rows) {
        await pool.query(
          `INSERT INTO Logs_Auditoria (tipo_evento, dni_implicado, id_cita, mensaje_log, estado_http)
           VALUES ('PAGO_EXPIRADO', $1, $2, $3, 200)`,
          [
            cita.dni_paciente,
            cita.id,
            `Link de pago vencido sin completar para cita #${cita.id}`,
          ],
        );

        const telefono =
          await pacienteIdentidadService.obtenerTelefonoMasReciente(
            cita.dni_paciente,
          );
        if (telefono) {
          await whatsappService.enviar(
            telefono,
            `⏰ Hola, tu enlace de pago para la cita del *${cita.fecha_cita}* a las ` +
              `*${formatHora12(cita.hora_inicio_cita)}* venció sin completarse.\n\n` +
              `Si todavía deseas asistir, responde *"regenerar"* y verificaremos si tu ` +
              `horario sigue disponible para enviarte un nuevo enlace.\n\n` +
              `Si ya no necesitas la cita, no es necesario que hagas nada.`,
          );
        }
      }

      console.log(
        `[expirarPagosVencidos] ${result.rows.length} cita(s) marcadas como PAGO_EXPIRADO.`,
      );
      return { procesadas: result.rows.length };
    } catch (err) {
      console.error("[expirarPagosVencidos] Error:", err.message);
      return { procesadas: 0, error: err.message };
    }
  },

  async obtenerReportes(req, res) {
    try {
      const [resumen, porEspecialidad, porCanal, porTipo, porMes] =
        await Promise.all([
          pool.query(`
          SELECT
            COUNT(*) FILTER (WHERE eliminado = FALSE) AS total_citas,
            COUNT(*) FILTER (WHERE estado_cita = 'CONFIRMADA' AND eliminado = FALSE) AS atendidas,
            COUNT(*) FILTER (WHERE estado_cita = 'NO_ASISTIO' AND eliminado = FALSE) AS no_asistieron,
            COUNT(*) FILTER (WHERE estado_cita = 'CANCELADO') AS canceladas,
            COALESCE(SUM(tarifa_aplicada) FILTER (WHERE pago_confirmado = TRUE AND eliminado = FALSE), 0) AS ingresos_confirmados,
            COUNT(*) FILTER (WHERE pago_confirmado = TRUE AND eliminado = FALSE) AS pagos_confirmados,
            COUNT(*) FILTER (WHERE estado_cita IN ('PENDIENTE_COORDINACION','PENDIENTE_CARTA','PENDIENTE_APROBACION_CARTA','PENDIENTE_ELECCION_PAGO','PENDIENTE_PAGO','CITA_COORDINADA') AND eliminado = FALSE) AS en_proceso
          FROM Citas
        `),
          pool.query(`
          SELECT COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad, COUNT(*) AS total,
                 COUNT(*) FILTER (WHERE c.estado_cita = 'CONFIRMADA') AS atendidas,
                 COUNT(*) FILTER (WHERE c.estado_cita = 'NO_ASISTIO') AS no_asistieron
          FROM Citas c
          LEFT JOIN Especialidades e ON c.id_especialidad = e.id
          WHERE c.eliminado = FALSE
          GROUP BY COALESCE(e.nombre_especialidad, c.servicio_soat)
          ORDER BY total DESC
        `),
          pool.query(`
          SELECT
            COALESCE(canal_pago, 'sin_asignar') AS canal,
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE pago_confirmado = TRUE) AS confirmados
          FROM Citas
          WHERE eliminado = FALSE
          GROUP BY canal_pago
        `),
          pool.query(`
          SELECT tipo_paciente, COUNT(*) AS total
          FROM Citas
          WHERE eliminado = FALSE
          GROUP BY tipo_paciente
          ORDER BY total DESC
        `),
          pool.query(`
          SELECT
            TO_CHAR(fecha_registro, 'YYYY-MM') AS mes,
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE estado_cita = 'CONFIRMADA') AS atendidas,
            COUNT(*) FILTER (WHERE estado_cita = 'NO_ASISTIO') AS no_asistieron,
            COALESCE(SUM(tarifa_aplicada) FILTER (WHERE pago_confirmado = TRUE), 0) AS ingresos
          FROM Citas
          WHERE eliminado = FALSE
          GROUP BY TO_CHAR(fecha_registro, 'YYYY-MM')
          ORDER BY mes DESC
          LIMIT 12
        `),
        ]);

      return res.status(200).json({
        resumen: resumen.rows[0],
        porEspecialidad: porEspecialidad.rows,
        porCanal: porCanal.rows,
        porTipo: porTipo.rows,
        porMes: porMes.rows.reverse(),
      });
    } catch (err) {
      console.error("[obtenerReportes]", err.message);
      return res.status(500).json({ error: "Error al generar reportes." });
    }
  },

  async obtenerEspecialidades(req, res) {
    try {
      const result = await pool.query(
        "SELECT id, nombre_especialidad, tarifa_base FROM Especialidades ORDER BY nombre_especialidad ASC",
      );
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error("[obtenerEspecialidades]", err.message);
      return res
        .status(500)
        .json({ error: "Error al consultar especialidades." });
    }
  },

  async registrarCitaManual(req, res) {
    let {
      dni,
      nombres,
      apellidos,
      fecha_nacimiento,
      nombre_especialidad,
      tipo_paciente,
      preferencia_horaria,
      telefono,
      numero_poliza,
      placa_vehiculo,
      compania_seguro,
      dni_apoderado,
      es_menor_edad,
      fecha_orden_medica,
    } = req.body;

    if (dni)
      dni = String(dni)
        .replace(/[^0-9]/g, "")
        .trim();
    if (telefono) telefono = String(telefono).replace(/[^0-9]/g, "");

    if (!dni || !nombre_especialidad || !tipo_paciente) {
      return res.status(400).json({
        error:
          "Faltan campos obligatorios: dni, nombre_especialidad, tipo_paciente.",
      });
    }

    if (es_menor_edad && !dni_apoderado) {
      return res.status(400).json({
        error: "Un paciente menor de edad requiere dni_apoderado.",
      });
    }

    if (tipo_paciente === "Seguro SOAT" && fecha_orden_medica) {
      const fechaOrden = new Date(fecha_orden_medica);
      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      const limiteMinimo = new Date(hoy);
      limiteMinimo.setDate(limiteMinimo.getDate() + 5);
      if (isNaN(fechaOrden.getTime())) {
        return res.status(400).json({ error: "Formato de fecha_orden_medica inválido." });
      }
      if (fechaOrden < hoy) {
        return res.status(400).json({ error: "La fecha de la orden médica no puede ser en el pasado." });
      }
      if (fechaOrden < limiteMinimo) {
        return res.status(400).json({ error: "La fecha de la orden médica debe ser al menos 5 días a partir de hoy." });
      }
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      let idEspecialidad = null;
      let tarifaAplicada = null;
      let servicioSoat = null;

      if (tipo_paciente === "Seguro SOAT") {
        servicioSoat = nombre_especialidad;
      } else {
        const esp = await client.query(
          "SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1",
          [nombre_especialidad],
        );
        if (esp.rows.length === 0) {
          throw new Error(
            `Especialidad '${nombre_especialidad}' no existe en el catálogo.`,
          );
        }
        idEspecialidad = esp.rows[0].id;
        tarifaAplicada = esp.rows[0].tarifa_base;
      }

      const check = await client.query(
        "SELECT dni FROM Pacientes WHERE dni = $1",
        [dni],
      );
      if (check.rows.length === 0) {
        if (!nombres || !apellidos || !fecha_nacimiento) {
          throw new Error(
            "Paciente nuevo requiere: nombres, apellidos, fecha_nacimiento.",
          );
        }
        await pacienteIdentidadService.registrarPaciente(
          {
            dni,
            nombres: nombres.trim(),
            apellidos: apellidos.trim(),
            fechaNacimiento: fecha_nacimiento,
            esMenorEdad: es_menor_edad,
            dniApoderado: dni_apoderado,
          },
          client,
        );
      }

      if (telefono) {
        await pacienteIdentidadService.vincularTelefono(
          telefono,
          dni,
          {
            esTitular: !es_menor_edad,
            parentesco: es_menor_edad ? "Apoderado" : null,
          },
          client,
        );
      }

      const estadoInicial =
        tipo_paciente === "Seguro SOAT"
          ? "PENDIENTE_CARTA"
          : "PENDIENTE_COORDINACION";

      const fechaOrdenISO = fecha_orden_medica
        ? new Date(fecha_orden_medica).toISOString().split("T")[0]
        : null;

      const insertResult = await client.query(
        `INSERT INTO Citas
           (dni_paciente, id_especialidad, id_medico, tipo_paciente,
            preferencia_horaria, tarifa_aplicada, estado_cita,
            numero_poliza, placa_vehiculo, compania_seguro, servicio_soat,
            fecha_orden_medica)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          dni,
          idEspecialidad,
          tipo_paciente,
          preferencia_horaria || "No especificado",
          tarifaAplicada,
          estadoInicial,
          numero_poliza || null,
          placa_vehiculo || null,
          compania_seguro || null,
          servicioSoat,
          fechaOrdenISO,
        ],
      );

      await registrarLog(client, {
        tipo: "REGISTRO_CITA_MANUAL",
        usuario: req.usuario,
        dni,
        idCita: insertResult.rows[0].id,
        mensaje: `Cita #${insertResult.rows[0].id} registrada manualmente por ${req.usuario?.nombre || "sistema"} (Secretaria)`,
        estadoAnterior: null,
        estadoNuevo: estadoInicial,
      });

      await client.query("COMMIT");

      return res.status(201).json({
        success: true,
        citaId: insertResult.rows[0].id,
        estadoAsignado: estadoInicial,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[registrarCitaManual]", err.message);

      try {
        await pool.query(
          `INSERT INTO Logs_Auditoria (tipo_evento, id_usuario, dni_implicado, mensaje_log, estado_http)
           VALUES ('REGISTRO_CITA_MANUAL_FALLIDO', $1, $2, $3, 400)`,
          [
            req.usuario?.id || null,
            dni || null,
            `Fallo al registrar cita manual: ${err.message}`,
          ],
        );
      } catch (logErr) {
        console.error(
          "[registrarCitaManual] Error registrando auditoría:",
          logErr.message,
        );
      }

      return res.status(400).json({ error: err.message });
    } finally {
      client.release();
    }
  },

  async regenerarLinkPago(dniPaciente) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT c.id, c.id_medico, c.fecha_cita, c.hora_inicio_cita, c.tarifa_aplicada,
                c.estado_cita AS estado_cita_actual, COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
         FROM Citas c
         LEFT JOIN Especialidades e ON c.id_especialidad = e.id
         WHERE c.dni_paciente = $1 AND c.estado_cita IN ('PAGO_EXPIRADO', 'PENDIENTE_PAGO')
         ORDER BY c.id DESC LIMIT 1`,
        [dniPaciente],
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return {
          success: false,
          error: "No tienes ningún pago vencido pendiente de regenerar.",
        };
      }

      const cita = result.rows[0];

      const conflicto = await client.query(
        `SELECT id FROM Citas
         WHERE id_medico = $1 AND fecha_cita = $2 AND hora_inicio_cita = $3
           AND id != $4
           AND estado_cita NOT IN ('CANCELADO', 'PAGO_EXPIRADO', 'NO_ASISTIO')`,
        [cita.id_medico, cita.fecha_cita, cita.hora_inicio_cita, cita.id],
      );

      if (conflicto.rows.length > 0) {
        await client.query("ROLLBACK");
        return {
          success: false,
          cupoOcupado: true,
          error:
            "Tu horario ya no está disponible — otro paciente lo tomó. Debes coordinar una nueva fecha con nuestra secretaría.",
        };
      }

      const nuevaFechaLimite = new Date(Date.now() + 24 * 60 * 60 * 1000);

      await client.query(
        `UPDATE Citas SET estado_cita = 'PENDIENTE_PAGO', fecha_limite_pago = $1 WHERE id = $2`,
        [nuevaFechaLimite, cita.id],
      );

      await registrarLog(client, {
        tipo: "REGENERAR_LINK_PAGO",
        usuario: null,
        dni: dniPaciente,
        idCita: cita.id,
        mensaje: `Paciente solicitó regenerar link de pago`,
        estadoAnterior: cita.estado_cita_actual || "PAGO_EXPIRADO",
        estadoNuevo: "PENDIENTE_PAGO",
      });

      await client.query("COMMIT");

      const link = await paymentService.generarEnlaceCobro(
        dniPaciente,
        cita.nombre_especialidad,
        parseFloat(cita.tarifa_aplicada || 150),
      );

      return { success: true, linkPago: link, cita };
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[regenerarLinkPago] Error:", err.message);
      return {
        success: false,
        error: "Error interno al regenerar tu link de pago.",
      };
    } finally {
      client.release();
    }
  },
};

function formatHora12(hora24) {
  if (!hora24) return "hora por confirmar";
  const [h, m] = hora24.split(":").map(Number);
  if (isNaN(h)) return hora24;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

function parsearFechaHora(fecha_hora) {
  if (!fecha_hora?.includes("T")) {
    return { fecha_cita: null, hora_inicio: null, hora_fin: null };
  }
  const [fp, hp] = fecha_hora.split("T");
  const hora_inicio = hp.substring(0, 5);
  const [h, m] = hp.split(":").map(Number);
  let fm = m + 30,
    fh = h;
  if (fm >= 60) {
    fm -= 60;
    fh += 1;
  }
  const hora_fin = `${String(fh).padStart(2, "0")}:${String(fm).padStart(2, "0")}:00`;
  return { fecha_cita: fp, hora_inicio, hora_fin };
}

async function registrarLog(
  client,
  { tipo, usuario, dni, idCita, mensaje, estadoAnterior, estadoNuevo },
) {
  await client.query(
    `INSERT INTO Logs_Auditoria
       (tipo_evento, id_usuario, dni_implicado, id_cita, mensaje_log, estado_anterior, estado_nuevo, estado_http)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 200)`,
    [
      tipo,
      usuario?.id || null,
      dni,
      idCita,
      mensaje,
      estadoAnterior,
      estadoNuevo,
    ],
  );
}

async function cambiarEstadoFinal(
  req,
  res,
  estadoRequerido,
  estadoNuevo,
  notificacionTipo,
) {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const result = await client.query(
      `SELECT c.estado_cita, c.tarifa_aplicada, c.fecha_cita, c.hora_inicio_cita,
              p.nombres, p.dni, p.es_menor_edad, p.dni_apoderado,
              COALESCE(e.nombre_especialidad, c.servicio_soat) AS nombre_especialidad
       FROM Citas c
       JOIN Pacientes p     ON c.dni_paciente = p.dni
       LEFT JOIN Especialidades e ON c.id_especialidad = e.id
       WHERE c.id = $1 AND c.eliminado = FALSE`,
      [id],
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Cita no encontrada." });
    }

    const cita = result.rows[0];
    if (cita.estado_cita !== estadoRequerido) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: `Solo se puede marcar "${estadoNuevo}" desde "${estadoRequerido}". Estado actual: "${cita.estado_cita}".`,
      });
    }

    await client.query("UPDATE Citas SET estado_cita = $1 WHERE id = $2", [
      estadoNuevo,
      id,
    ]);

    await registrarLog(client, {
      tipo: `MARCAR_${estadoNuevo}`,
      usuario: req.usuario,
      dni: cita.dni,
      idCita: id,
      mensaje: `Cita #${id} marcada como ${estadoNuevo} por ${req.usuario?.nombre || "sistema"}`,
      estadoAnterior: estadoRequerido,
      estadoNuevo,
    });

    await client.query("COMMIT");

    if (notificacionTipo) {
      const dniParaContacto =
        cita.es_menor_edad && cita.dni_apoderado
          ? cita.dni_apoderado
          : cita.dni;
      const telefono =
        await pacienteIdentidadService.obtenerTelefonoMasReciente(
          dniParaContacto,
        );
      if (telefono) {
        enviarNotificacionAsync(notificacionTipo, {
          telefono,
          nombres: cita.nombres,
          nombre_especialidad: cita.nombre_especialidad,
          tarifa_aplicada: cita.tarifa_aplicada,
          fecha_cita: cita.fecha_cita,
          hora_inicio: cita.hora_inicio_cita,
          dni: cita.dni,
        });
      }
    }

    return res.status(200).json({ success: true, proximoEstado: estadoNuevo });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[cambiarEstadoFinal]", err.message);
    return res.status(500).json({ error: "Error interno de base de datos." });
  } finally {
    client.release();
  }
}

function enviarNotificacionAsync(tipo, datos) {
  setImmediate(async () => {
    try {
      const {
        telefono,
        nombres,
        nombre_especialidad,
        tarifa_aplicada,
        fecha_cita,
        hora_inicio,
      } = datos;
      const fechaLeg = fecha_cita
        ? new Date(fecha_cita + "T12:00:00").toLocaleDateString("es-PE", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })
        : "fecha por confirmar";

      if (tipo === "preguntar_canal_pago") {
        await whatsappService.enviar(
          telefono,
          `¡Hola ${nombres}! 👋\n\nTu cita de *${nombre_especialidad}* fue coordinada para el ` +
            `*${fechaLeg}* a las *${formatHora12(hora_inicio)}*.\n\n` +
            `¿Cómo deseas pagar tu consulta de *S/ ${parseFloat(tarifa_aplicada || 150).toFixed(2)}*?\n\n` +
            `1️⃣ *Pago digital* — te enviamos un link de Mercado Pago. Debes pagar dentro ` +
            `de las próximas *24 horas* para asegurar tu cupo.\n` +
            `2️⃣ *Pago presencial* — pagas en Caja el día de tu cita.\n\n` +
            `Responde con el número de tu elección.`,
        );
      }

      if (tipo === "coordinada_pendiente_carta") {
        await whatsappService.enviar(
          telefono,
          `¡Hola ${nombres}! 👋\n\nTu cita de *${nombre_especialidad}* fue programada para el ` +
            `*${fechaLeg}* a las *${formatHora12(hora_inicio)}*.\n\n` +
            `🔄 Estamos tramitando la aprobación de tu *Carta de Garantía* con la aseguradora ` +
            `(proceso de 1 a 3 días hábiles). Te confirmaremos en cuanto sea aprobada.`,
        );
      }

      if (tipo === "carta_aprobada") {
        await whatsappService.enviar(
          telefono,
          `¡Hola ${nombres}! ✅\n\nTu *Carta de Garantía* fue aprobada.\n\n📅 *${fechaLeg}*\n🕐 *${formatHora12(hora_inicio)}*\n\n` +
            `Llega 10 min antes con tu DNI y carnet del seguro. 🏥`,
        );
      }

      if (tipo === "no_asistio") {
        await whatsappService.enviar(
          telefono,
          `Hola ${nombres}, lamentamos que no pudieras asistir. 😔\n\n` +
            `Tu consulta sigue registrada. Si deseas *reagendar*, escríbenos o llama al (044) 284331.`,
        );
      }
    } catch (err) {
      console.error("[enviarNotificacionAsync] Error:", err.message);
    }
  });
}

module.exports = citasController;
