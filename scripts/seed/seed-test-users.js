require("dotenv").config();
const bcrypt = require("bcrypt");
const pool = require("../../src/config/database");

const USUARIOS_PRUEBA = [
  { nombre: "Secretaria Demo", email: "secretaria@clinicasantaana.pe", rol: "SECRETARIA" },
  { nombre: "Administracion Demo", email: "administracion@clinicasantaana.pe", rol: "ADMINISTRACION" },
  { nombre: "Dueño Clinica", email: "dueno@clinicasantaana.pe", rol: "DUENO" },
  { nombre: "Dev Tester", email: "developer@clinicasantaana.pe", rol: "DEVELOPER" },
];

const reiniciarPasswords = process.argv.includes("--reset-passwords");
const variableDe = (rol) => `SEED_PASSWORD_${rol}`;

async function main() {
  const faltantes = USUARIOS_PRUEBA.map((u) => variableDe(u.rol)).filter((v) => !process.env[v]);
  if (faltantes.length > 0) {
    console.error(`Faltan estas variables en .env: ${faltantes.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  for (const u of USUARIOS_PRUEBA) {
    const hash = await bcrypt.hash(process.env[variableDe(u.rol)], 12);
    const r = await pool.query(
      `INSERT INTO Usuarios (nombre_completo, email, password_hash, rol)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO ${reiniciarPasswords ? "UPDATE SET password_hash = EXCLUDED.password_hash" : "NOTHING"}
       RETURNING (xmax = 0) AS creado`,
      [u.nombre, u.email, hash, u.rol],
    );
    if (r.rows.length === 0) console.log(`Ya existe: ${u.email} (${u.rol})`);
    else if (r.rows[0].creado) console.log(`Creado: ${u.email} (${u.rol})`);
    else console.log(`Contraseña reiniciada: ${u.email} (${u.rol})`);
  }
}

main()
  .catch((err) => {
    console.error("Error creando usuarios de prueba:", err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
