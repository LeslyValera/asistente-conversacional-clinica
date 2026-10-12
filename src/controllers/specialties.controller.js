const transaccion = require("../repositories/transaction");
const especialidadesRepository = require("../repositories/specialties.repository");
const auditoriaService = require("../services/audit.service");
const especialidadesService = require("../services/specialties.service");
const fechas = require("../utils/dates");

const NOMBRE_REGEX = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ()' .,/-]+$/;
const FECHA_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TARIFA_MAXIMA = 99999.99;

function limpiarNombre(valor) {
  return String(valor ?? "").trim().replace(/\s+/g, " ");
}

function validarDatos(body) {
  const nombre = limpiarNombre(body.nombre_especialidad);
  if (!nombre) return { error: "El nombre de la especialidad es obligatorio." };
  if (nombre.length < 3 || nombre.length > 100) return { error: "El nombre debe tener entre 3 y 100 caracteres." };
  if (!NOMBRE_REGEX.test(nombre)) return { error: "El nombre solo puede contener letras, espacios y paréntesis." };

  const tarifaTexto = String(body.tarifa_base ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(tarifaTexto)) return { error: "La tarifa debe ser un número con hasta 2 decimales." };
  const tarifa = Number(tarifaTexto);
  if (tarifa <= 0 || tarifa > TARIFA_MAXIMA)
    return { error: `La tarifa debe ser mayor a 0 y menor a S/ ${TARIFA_MAXIMA}.` };

  return { datos: { nombre_especialidad: nombre, tarifa_base: tarifa.toFixed(2) } };
}

async function buscarDuplicado(db, nombre, excluirId = null) {
  const objetivo = especialidadesService.normalizar(nombre);
  const existentes = await especialidadesRepository.listarNombres(db);
  return (
    existentes.find(
      (e) => e.id !== excluirId && especialidadesService.normalizar(e.nombre_especialidad) === objetivo,
    ) || null
  );
}

const especialidadesController = {
  async listar(req, res) {
    const { estado = "activas", q } = req.query;
    try {
      const especialidades = await especialidadesRepository.listarGestion({ estado, busqueda: limpiarNombre(q) });
      return res.status(200).json(especialidades);
    } catch (err) {
      console.error("[especialidades.listar]", err.message);
      return res.status(500).json({ error: "Error al consultar especialidades." });
    }
  },

  async impacto(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });
    try {
      const especialidad = await especialidadesRepository.obtenerImpacto(id);
      if (!especialidad) return res.status(404).json({ error: "Especialidad no encontrada." });
      return res.status(200).json(especialidad);
    } catch (err) {
      console.error("[especialidades.impacto]", err.message);
      return res.status(500).json({ error: "Error al consultar la especialidad." });
    }
  },

  async crear(req, res) {
    const { datos, error } = validarDatos(req.body);
    if (error) return res.status(400).json({ error });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const duplicado = await buscarDuplicado(tx.db, datos.nombre_especialidad);
      if (duplicado) {
        await tx.revertir();
        return res.status(409).json({ error: `Ya existe la especialidad "${duplicado.nombre_especialidad}".` });
      }

      const especialidad = await especialidadesRepository.crear(datos, tx.db);

      await auditoriaService.registrar(tx.db, {
        tipo: "ESPECIALIDAD_CREADA",
        usuario: req.usuario,
        mensaje:
          `Especialidad #${especialidad.id} creada por ${req.usuario?.nombre || "sistema"}. ` +
          `Valores: ${JSON.stringify(datos)}`,
        estadoNuevo: "ACTIVA",
        estadoHttp: 201,
      });

      await tx.confirmar();
      especialidadesService.invalidarCache();
      return res.status(201).json({ success: true, especialidad });
    } catch (err) {
      await tx.revertir();
      if (err.code === "23505") {
        return res.status(409).json({ error: `Ya existe la especialidad "${datos.nombre_especialidad}".` });
      }
      console.error("[especialidades.crear]", err.message);
      return res.status(500).json({ error: "Error interno al crear la especialidad." });
    } finally {
      tx.liberar();
    }
  },

  async editar(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const { datos, error } = validarDatos(req.body);
    if (error) return res.status(400).json({ error });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const actual = await especialidadesRepository.bloquearParaEditar(id, tx.db);
      if (!actual) {
        await tx.revertir();
        return res.status(404).json({ error: "Especialidad no encontrada." });
      }
      const antes = {
        nombre_especialidad: actual.nombre_especialidad,
        tarifa_base: Number(actual.tarifa_base).toFixed(2),
      };

      const duplicado = await buscarDuplicado(tx.db, datos.nombre_especialidad, id);
      if (duplicado) {
        await tx.revertir();
        return res.status(409).json({ error: `Ya existe la especialidad "${duplicado.nombre_especialidad}".` });
      }

      const cambiosAntes = {};
      const cambiosDespues = {};
      for (const campo of Object.keys(datos)) {
        if (String(antes[campo]) !== String(datos[campo])) {
          cambiosAntes[campo] = antes[campo];
          cambiosDespues[campo] = datos[campo];
        }
      }

      if (Object.keys(cambiosDespues).length === 0) {
        await tx.revertir();
        return res.status(200).json({ success: true, mensaje: "No hay cambios para guardar." });
      }

      await especialidadesRepository.actualizar(id, datos, tx.db);

      await auditoriaService.registrar(tx.db, {
        tipo: "ESPECIALIDAD_EDITADA",
        usuario: req.usuario,
        mensaje:
          `Especialidad #${id} editada por ${req.usuario?.nombre || "sistema"}. ` +
          `Antes: ${JSON.stringify(cambiosAntes)} | Después: ${JSON.stringify(cambiosDespues)}`,
      });

      await tx.confirmar();
      especialidadesService.invalidarCache();
      return res.status(200).json({ success: true, mensaje: "Especialidad actualizada." });
    } catch (err) {
      await tx.revertir();
      if (err.code === "23505") {
        return res.status(409).json({ error: `Ya existe la especialidad "${datos.nombre_especialidad}".` });
      }
      console.error("[especialidades.editar]", err.message);
      return res.status(500).json({ error: "Error interno al editar la especialidad." });
    } finally {
      tx.liberar();
    }
  },

  async inhabilitar(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const fechaFin = req.body?.fecha_fin_atencion ? String(req.body.fecha_fin_atencion) : null;
    if (fechaFin) {
      if (!FECHA_REGEX.test(fechaFin) || isNaN(new Date(`${fechaFin}T12:00:00`).getTime()))
        return res.status(400).json({ error: "La fecha de último día de atención no es válida." });
      if (fechaFin < fechas.hoyLima())
        return res.status(400).json({ error: "El último día de atención no puede ser una fecha pasada." });
    }

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();

      const esp = await especialidadesRepository.bloquearConImpacto(id, tx.db);
      if (!esp) {
        await tx.revertir();
        return res.status(404).json({ error: "Especialidad no encontrada." });
      }
      if (!esp.activo) {
        await tx.revertir();
        return res.status(409).json({ error: "La especialidad ya está inhabilitada." });
      }
      if (fechaFin && esp.ultima_cita && fechaFin < esp.ultima_cita) {
        await tx.revertir();
        return res.status(400).json({
          error:
            `Hay citas programadas hasta el ${esp.ultima_cita.split("-").reverse().join("/")}. ` +
            `El último día de atención no puede ser anterior; reasigna o cancela esas citas primero.`,
        });
      }

      await especialidadesRepository.inhabilitar(id, fechaFin, tx.db);

      await auditoriaService.registrar(tx.db, {
        tipo: "ESPECIALIDAD_INHABILITADA",
        usuario: req.usuario,
        mensaje:
          `Especialidad "${esp.nombre_especialidad}" (#${id}) inhabilitada por ${req.usuario?.nombre || "sistema"}. ` +
          `Último día de atención: ${fechaFin || "sin definir"}. ` +
          `Médicos activos: ${esp.medicos_activos}, citas programadas: ${esp.citas_programadas}, ` +
          `solicitudes sin fecha: ${esp.solicitudes_sin_fecha}.`,
        estadoAnterior: "ACTIVA",
        estadoNuevo: "INACTIVA",
      });

      await tx.confirmar();
      especialidadesService.invalidarCache();
      return res.status(200).json({ success: true });
    } catch (err) {
      await tx.revertir();
      console.error("[especialidades.inhabilitar]", err.message);
      return res.status(500).json({ error: "Error interno al inhabilitar la especialidad." });
    } finally {
      tx.liberar();
    }
  },

  async rehabilitar(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inválido." });

    const tx = await transaccion.abrir();
    try {
      await tx.iniciar();
      const esp = await especialidadesRepository.bloquearEstado(id, tx.db);
      if (!esp) {
        await tx.revertir();
        return res.status(404).json({ error: "Especialidad no encontrada." });
      }
      if (esp.activo) {
        await tx.revertir();
        return res.status(409).json({ error: "La especialidad ya está activa." });
      }

      await especialidadesRepository.rehabilitar(id, tx.db);

      await auditoriaService.registrar(tx.db, {
        tipo: "ESPECIALIDAD_REHABILITADA",
        usuario: req.usuario,
        mensaje: `Especialidad "${esp.nombre_especialidad}" (#${id}) rehabilitada por ${req.usuario?.nombre || "sistema"}.`,
        estadoAnterior: "INACTIVA",
        estadoNuevo: "ACTIVA",
      });

      await tx.confirmar();
      especialidadesService.invalidarCache();
      return res.status(200).json({ success: true });
    } catch (err) {
      await tx.revertir();
      console.error("[especialidades.rehabilitar]", err.message);
      return res.status(500).json({ error: "Error interno al rehabilitar la especialidad." });
    } finally {
      tx.liberar();
    }
  },
};

module.exports = especialidadesController;
