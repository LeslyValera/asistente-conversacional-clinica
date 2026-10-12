const activityLogRepository = require("../repositories/activity-log.repository");
const fechas = require("../utils/dates");

const DIAS_POR_PERIODO = { hoy: 0, "7d": 6, "30d": 29 };
const MAX_DIAS_RANGO = 366;

function resolverRango(query) {
  const hoy = fechas.hoyLima();
  if (query.desde || query.hasta) {
    const desde = String(query.desde || query.hasta);
    const hasta = String(query.hasta || query.desde);
    if (!fechas.esFechaISOValida(desde) || !fechas.esFechaISOValida(hasta)) {
      return { error: "Las fechas deben tener el formato AAAA-MM-DD." };
    }
    if (desde > hasta) return { error: "La fecha «Desde» no puede ser posterior a «Hasta»." };
    if (desde > hoy) return { error: "La fecha «Desde» no puede ser futura." };
    if (fechas.sumarDias(desde, MAX_DIAS_RANGO - 1) < hasta) {
      return { error: `El rango no puede superar ${MAX_DIAS_RANGO} días.` };
    }
    return { periodo: "rango", desde, hasta: hasta > hoy ? hoy : hasta };
  }
  const periodo = Object.hasOwn(DIAS_POR_PERIODO, query.periodo) ? query.periodo : "hoy";
  return { periodo, desde: fechas.sumarDias(hoy, -DIAS_POR_PERIODO[periodo]), hasta: hoy };
}

function rangoAnterior({ desde, hasta }) {
  const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;
  return { desde: fechas.sumarDias(desde, -dias), hasta: fechas.sumarDias(desde, -1) };
}

function conversion(embudo) {
  if (!embudo || !embudo.escribieron) return null;
  return Math.round((embudo.agendaron / embudo.escribieron) * 1000) / 10;
}

function pacientesPerdidos(r) {
  if (r.sin_respuesta === null || r.sin_respuesta === undefined) return r.sin_cobertura;
  return r.sin_respuesta + r.abandonadas;
}

const bitacoraController = {
  async resumenDueno(req, res) {
    const rango = resolverRango(req.query);
    if (rango.error) return res.status(400).json({ error: rango.error });
    const { periodo } = rango;

    let idEspecialidad = null;
    if (req.query.id_especialidad) {
      idEspecialidad = parseInt(req.query.id_especialidad, 10);
      if (!Number.isInteger(idEspecialidad) || idEspecialidad <= 0) {
        return res.status(400).json({ error: "Especialidad inválida." });
      }
    }
    const params = [rango.desde, idEspecialidad, rango.hasta];
    const anterior = rangoAnterior(rango);
    const paramsAnterior = [anterior.desde, idEspecialidad, anterior.hasta];
    const conEmbudo = idEspecialidad === null;

    try {
      const [r, eventos, porTipo, rAnterior, embudo, embudoAnterior, noOfrecidas, sinFecha] = await Promise.all([
        activityLogRepository.resumen(params),
        activityLogRepository.eventos(params),
        activityLogRepository.incidenciasPorTipo(params),
        activityLogRepository.resumen(paramsAnterior),
        conEmbudo ? activityLogRepository.embudo(params) : null,
        conEmbudo ? activityLogRepository.embudo(paramsAnterior) : null,
        activityLogRepository.especialidadesNoOfrecidas(params),
        activityLogRepository.citasEsperandoFecha(idEspecialidad),
      ]);

      return res.status(200).json({
        periodo,
        rango: { desde: r.desde, hasta: r.hasta },
        anterior: {
          rango: anterior,
          citas_agendadas: rAnterior.citas_agendadas,
          ingresos: rAnterior.ingresos,
          perdidos: pacientesPerdidos(rAnterior),
          conversion: conversion(embudoAnterior),
        },
        embudo,
        conversion: conversion(embudo),
        perdidos: pacientesPerdidos(r),
        exitos: {
          citas_agendadas: r.citas_agendadas,
          ingresos: r.ingresos,
          pagos_en_linea: r.pagos_en_linea,
          especialidad_top: r.especialidad_top,
          solicitudes_resueltas: r.solicitudes_resueltas,
        },
        dolor: {
          sin_respuesta: r.sin_respuesta,
          abandonadas: r.abandonadas,
          sin_cobertura: r.sin_cobertura,
          solicitudes_sin_atender: r.solicitudes_sin_atender,
          cartas_rechazadas: r.cartas_rechazadas,
          cancelaciones: r.cancelaciones,
          inasistencias: r.inasistencias,
          incidencias: r.incidencias,
          incidencias_sin_clasificar: r.incidencias_sin_clasificar,
        },
        incidencias_por_tipo: porTipo,
        especialidades_no_ofrecidas: noOfrecidas,
        citas_esperando_fecha: sinFecha,
        minutos_inactividad: activityLogRepository.MINUTOS_INACTIVIDAD,
        eventos: eventos.map((ev) => Object.fromEntries(Object.entries(ev).filter(([k]) => k !== "orden"))),
        eventos_truncados: eventos.length === 300,
      });
    } catch (err) {
      console.error("[bitacora.resumenDueno]", err.message);
      return res.status(500).json({ error: "Error al generar la bitácora del asistente." });
    }
  },
};

module.exports = bitacoraController;
