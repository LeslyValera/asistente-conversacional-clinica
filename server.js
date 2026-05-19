const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

pool.connect((err, client, release) => {
    if (err) {
        return console.error('❌ Error crítico de adquisición de conexión en PostgreSQL Cloud:', err.stack);
    }
    console.log('🚀 Pool de persistencia relacional conectado con éxito a Render PostgreSQL.');
    release();
});

app.post('/api/validar-paciente', async (req, res) => {
    const payload = req.body.args || req.body;
    let dni = payload.dni;
    console.log(`📥 [Validar] DNI recibido en bruto desde Retell: "${dni}"`);

    if (dni) {
        dni = String(dni).replace(/[^0-9]/g, '').trim();
    }
    console.log(`🧼 [Validar] DNI sanitizado en Backend: "${dni}" (Longitud: ${dni ? dni.length : 0})`);

    if (!dni || dni.length !== 8) {
        console.warn(`⚠️ [Validar] Petición rechazada de inmediato. Formato inválido.`);
        return res.status(400).json({ error: 'Formato de DNI inválido. Deben ser exactamente 8 dígitos numéricos limpios.' });
    }

    try {
        const result = await pool.query('SELECT dni, nombres, apellidos FROM Pacientes WHERE dni = $1', [dni]);
        if (result.rows.length > 0) {
            console.log(`✅ Paciente Antiguo Encontrado: ${result.rows[0].nombres} ${result.rows[0].apellidos}`);
            return res.status(200).json({ existe: true, paciente: result.rows[0] });
        } else {
            console.log(`🆕 Identificado como Paciente NUEVO.`);
            return res.status(200).json({ existe: false, mensaje: 'Paciente nuevo. Proceder con pre-admisión.' });
        }
    } catch (err) {
        console.error('❌ Error crítico en consulta SQL validar-paciente:', err.message);
        res.status(500).json({ error: 'Error interno del servidor de base de datos.' });
    }
});

app.get('/api/validar-seguro/:dni', async (req, res) => {
    let { dni } = req.params;
    console.log(`📥 [Seguro] Parámetro DNI recibido en URL: "${dni}"`);

    if (dni) {
        dni = String(dni).replace(/[^0-9]/g, '').trim();
    }
    console.log(`🧼 [Seguro] Parámetro DNI sanitizado: "${dni}"`);

    if (!dni || dni.length !== 8) {
        return res.status(400).json({ error: 'Formato de DNI inválido.' });
    }

    try {
        const result = await pool.query('SELECT compania_seguro, estado_poliza FROM Seguros_Validacion WHERE dni_remoto = $1', [dni]);
        if (result.rows.length > 0) {
            return res.status(200).json({ seguroEncontrado: true, datos: result.rows[0] });
        } else {
            return res.status(200).json({ seguroEncontrado: false, estado_poliza: 'INACTIVO', mensaje: 'Documento no registra póliza SOAT vigente.' });
        }
    } catch (err) {
        console.error('❌ Error en el gateway de validación de seguros:', err.message);
        res.status(500).json({ error: 'Error en el gateway de validación de seguros.' });
    }
});

app.post('/api/registrar-paciente-cita', async (req, res) => {
    const payload = req.body.args || req.body;
    let { dni, nombres, apellidos, fecha_nacimiento, nombre_especialidad, tipo_paciente, preferencia_horaria, dias_para_control } = payload;
    
    console.log(`📥 [Cita] Solicitud transaccional en bruto para DNI: "${dni}"`);

    if (dni) {
        dni = String(dni).replace(/[^0-9]/g, '').trim();
    }
    console.log(`🧼 [Cita] DNI sanitizado para inserción: "${dni}"`);
    
    if (!dni || !nombre_especialidad || !tipo_paciente) {
        console.warn(`⚠️ [Cita] Rechazado por ausencia de parámetros mandatorios.`);
        return res.status(400).json({ error: 'Faltan parámetros mandatorios de negocio para procesar el agendamiento.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN'); 

        let pacienteCheck = await client.query('SELECT dni FROM Pacientes WHERE dni = $1', [dni]);
        if (pacienteCheck.rows.length === 0) {
            if (!nombres || !apellidos || !fecha_nacimiento) {
                throw new Error('Para pre-admitir un paciente nuevo es obligatorio registrar nombres, apellidos y fecha de nacimiento.');
            }
            await client.query(
                'INSERT INTO Pacientes (dni, nombres, apellidos, fecha_nacimiento) VALUES ($1, $2, $3, $4)',
                [dni, nombres.trim(), apellidos.trim(), fecha_nacimiento]
            );
            console.log(`💾 Sub-proceso A completo: Registro de Historia Clínica exitoso.`);
        }

        const espCheck = await client.query('SELECT id, tarifa_base FROM Especialidades WHERE nombre_especialidad = $1', [nombre_especialidad]);
        if (espCheck.rows.length === 0) {
            throw new Error(`La especialidad médica '${nombre_especialidad}' no se encuentra activa en el catálogo institucional.`);
        }
        const idEspecialidad = espCheck.rows[0].id;
        const tarifaAplicada = espCheck.rows[0].tarifa_base;

        const estadoInicial = (tipo_paciente === 'Seguro SOAT') ? 'PENDIENTE_CARTA' : 'PENDIENTE_COORDINACION';

        const insertCitaQuery = `
            INSERT INTO Citas (dni_paciente, id_especialidad, id_medico, tipo_paciente, preferencia_horaria, fecha_cita, hora_inicio_cita, hora_fin_cita, dias_para_control, tarifa_aplicada, estado_cita) 
            VALUES ($1, $2, NULL, $3, $4, NULL, NULL, NULL, $5, $6, $7) RETURNING id;
        `;
        const citaResult = await client.query(insertCitaQuery, [dni, idEspecialidad, tipo_paciente, preferencia_horaria || 'No especificado', dias_para_control || 0, tarifaAplicada, estadoInicial]);

        await client.query('COMMIT');
        console.log(`✅ Cita número ${citaResult.rows[0].id} agendada con éxito.`);
        res.status(201).json({ success: true, citaId: citaResult.rows[0].id, estadoAsignado: estadoInicial });

    } catch (err) {
        await client.query('ROLLBACK'); 
        console.error('⚠️ Transacción abortada críticamente:', err.message);
        
        // BLINDAJE DEFINITIVO: Si el log falla, no rompe la API principal
        try {
            await pool.query(
                `INSERT INTO Logs_Auditoria (tipo_evento, dni_implicado, mensaje_log, estado_http) VALUES ($1, $2, $3, $4)`,
                ['ERROR_CITA', dni || 'Desconocido', err.message, 400]
            );
        } catch (logErr) {
            console.error('❌ Error fatal de infraestructura: No se pudo escribir en Logs_Auditoria. ¿La tabla existe?', logErr.message);
        }

        // Siempre devolver JSON estructurado, jamás dejar que Express lance un HTML 500
        return res.status(400).json({ error: err.message });
    } finally {
        client.release(); 
    }
});



app.listen(PORT, () => {
    console.log(`✅ Servidor REST core corriendo exitosamente en el puerto ${PORT}`);
});