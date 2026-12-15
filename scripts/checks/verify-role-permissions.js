require("dotenv").config();
const jwt = require("jsonwebtoken");
const { Client } = require("pg");

const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const ROLES = ["DUENO", "SECRETARIA", "DEVELOPER", "ADMINISTRACION"];

const PERMITIDOS = {
  gestion: ["DUENO"],
  reasignacion: ["SECRETARIA"],
  desarrollo: ["DEVELOPER"],
  lectura: ROLES,
};

const RUTAS = [
  { area: "gestion", method: "GET", path: "/api/medicos/gestion" },
  { area: "gestion", method: "POST", path: "/api/medicos/gestion", body: {} },
  { area: "gestion", method: "PUT", path: "/api/medicos/gestion/0", body: {} },
  { area: "gestion", method: "GET", path: "/api/medicos/gestion/0/citas-futuras" },
  { area: "gestion", method: "PATCH", path: "/api/medicos/gestion/0/inhabilitar" },
  { area: "gestion", method: "PATCH", path: "/api/medicos/gestion/0/rehabilitar" },
  { area: "gestion", method: "GET", path: "/api/bitacora/dueno" },
  { area: "desarrollo", method: "GET", path: "/api/logs-sesiones" },
  { area: "gestion", method: "GET", path: "/api/privacidad/gestion" },
  { area: "gestion", method: "PUT", path: "/api/privacidad/gestion/borrador", body: { resumen_chat: "x".repeat(5000), contenido: "" }, soloDenegacion: true },
  { area: "gestion", method: "POST", path: "/api/privacidad/gestion/publicar", soloDenegacion: true },
  { area: "gestion", method: "GET", path: "/api/privacidad/gestion/versiones/0" },
  { area: "gestion", method: "GET", path: "/api/especialidades/gestion" },
  { area: "gestion", method: "POST", path: "/api/especialidades/gestion", body: {} },
  { area: "gestion", method: "PUT", path: "/api/especialidades/gestion/0", body: {} },
  { area: "gestion", method: "GET", path: "/api/especialidades/gestion/0/impacto" },
  { area: "gestion", method: "PATCH", path: "/api/especialidades/gestion/0/inhabilitar" },
  { area: "gestion", method: "PATCH", path: "/api/especialidades/gestion/0/rehabilitar" },
  { area: "reasignacion", method: "GET", path: "/api/reasignacion/medicos" },
  { area: "reasignacion", method: "GET", path: "/api/reasignacion/afectadas" },
  { area: "reasignacion", method: "POST", path: "/api/reasignacion/citas/0/enviar" },
  { area: "reasignacion", method: "POST", path: "/api/reasignacion/medicos/0/enviar-todas" },
  { area: "reasignacion", method: "GET", path: "/api/reasignacion/pendientes" },
  { area: "reasignacion", method: "PATCH", path: "/api/reasignacion/citas/0/asignar", body: {} },
  { area: "reasignacion", method: "POST", path: "/api/reasignacion/citas/0/cancelar" },
  { area: "lectura", method: "GET", path: "/api/medicos" },
  { area: "lectura", method: "GET", path: "/api/especialidades" },
];

async function usuariosActivosPorRol() {
  const db = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    const r = await db.query("SELECT DISTINCT ON (rol) id, rol FROM Usuarios WHERE activo = TRUE ORDER BY rol, id");
    return Object.fromEntries(r.rows.map((u) => [u.rol, u.id]));
  } finally {
    await db.end();
  }
}

function tokenPara(rol, idUsuario) {
  return jwt.sign(
    { sub: idUsuario, rol },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "5m" },
  );
}

function esperado(ruta, rol) {
  if (!PERMITIDOS[ruta.area].includes(rol)) return { texto: "403", ok: (s) => s === 403 };
  if (ruta.method === "GET" && !ruta.path.includes("/0")) return { texto: "200", ok: (s) => s === 200 };
  return { texto: "≠401/403", ok: (s) => s !== 401 && s !== 403 && s < 500 };
}

async function llamar(ruta, token) {
  const res = await fetch(`${BASE_URL}${ruta.path}`, {
    method: ruta.method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: ruta.body ? JSON.stringify(ruta.body) : undefined,
  });
  return res.status;
}

(async () => {
  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET no está definido en .env");
    process.exit(1);
  }

  const ids = await usuariosActivosPorRol();
  const faltan = ROLES.filter((r) => !ids[r]);
  if (faltan.length > 0) {
    console.error(`No hay usuario activo para: ${faltan.join(", ")}`);
    process.exit(1);
  }
  const tokens = Object.fromEntries(ROLES.map((r) => [r, tokenPara(r, ids[r])]));
  const filas = [];
  let fallos = 0;

  for (const ruta of RUTAS) {
    const fila = { Ruta: `${ruta.method} ${ruta.path}` };
    for (const rol of ROLES) {
      if (ruta.soloDenegacion && PERMITIDOS[ruta.area].includes(rol)) {
        fila[rol] = "omitido";
        continue;
      }
      const status = await llamar(ruta, tokens[rol]);
      const exp = esperado(ruta, rol);
      const ok = exp.ok(status);
      if (!ok) fallos++;
      fila[rol] = `${status} ${ok ? "✔" : `✘ (esp. ${exp.texto})`}`;
    }
    const sinToken = await llamar(ruta, null);
    if (sinToken !== 401) fallos++;
    fila["Sin token"] = `${sinToken} ${sinToken === 401 ? "✔" : "✘"}`;
    filas.push(fila);
  }

  console.log(`\nMatriz de permisos — ${BASE_URL}\n`);
  console.table(filas);
  console.log(fallos === 0 ? "\nResultado: TODO OK" : `\nResultado: ${fallos} discrepancia(s)`);
  process.exit(fallos === 0 ? 0 : 1);
})().catch((err) => {
  console.error("Error ejecutando la verificación:", err.message);
  process.exit(1);
});
