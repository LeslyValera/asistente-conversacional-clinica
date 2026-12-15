require("dotenv").config();
const pool = require("../../src/config/database");

const EMAILS_PRUEBA = [
  "admin@clinicasantaana.pe",
  "secretaria@clinicasantaana.pe",
  "developer@clinicasantaana.pe",
  "dueno@clinicasantaana.pe",
  "administracion@clinicasantaana.pe" 
];

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("   ELIMINANDO USUARIOS DE PRUEBA Y DEPENDENCIAS (LOGS)");
  console.log("═══════════════════════════════════════════════════════");

  try {
    const usuariosRes = await pool.query(
      "SELECT id FROM Usuarios WHERE email = ANY($1::text[])",
      [EMAILS_PRUEBA]
    );

    if (usuariosRes.rows.length === 0) {
      console.log("ℹ️  No se encontraron usuarios de prueba para eliminar.");
      return;
    }

    const idsUsuarios = usuariosRes.rows.map(row => row.id);

    console.log("🧹 Limpiando registros de auditoría vinculados...");
    await pool.query(
      "DELETE FROM Logs_Auditoria WHERE id_usuario = ANY($1::int[])",
      [idsUsuarios]
    );

    console.log("🧹 Limpiando sesiones activas...");
    await pool.query(
      "DELETE FROM Sesiones_Refresh WHERE id_usuario = ANY($1::int[])",
      [idsUsuarios]
    );

    console.log("🗑️  Procediendo a la remoción de usuarios...");
    const result = await pool.query(
      `DELETE FROM Usuarios WHERE id = ANY($1::int[]) RETURNING email, rol`,
      [idsUsuarios]
    );

    result.rows.forEach(u => console.log(`🗑️  Eliminado exitosamente: ${u.email} (${u.rol})`));
    console.log(`\n✅ Total de usuarios de prueba eliminados: ${result.rows.length}`);

  } catch (err) {
    console.error("\n❌ Error eliminando usuarios de prueba:", err.message);
  } finally {
    await pool.end();
  }
}

main();