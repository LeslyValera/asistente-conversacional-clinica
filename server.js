const express = require("express");
const cors = require("cors");
require("dotenv").config();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error(
    "JWT_SECRET no está definido o es demasiado corto (mínimo 32 caracteres).",
  );
}

const {
  iniciarCronExpiracionPagos,
} = require("./src/jobs/payment-expiration.job");

const app = express();
const PORT = process.env.PORT || 3000;

const origenesPermitidos = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const ORIGEN_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

if (origenesPermitidos.length === 0) {
  console.warn("[CORS] CORS_ORIGINS no está definido: solo se aceptan peticiones del panel en localhost.");
}

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
  });
  if (req.secure) res.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  next();
});

app.use(
  cors({
    origin: origenesPermitidos.length > 0 ? origenesPermitidos : ORIGEN_LOCAL,
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const authRoutes = require("./src/routes/auth.routes");
app.use("/api/auth", authRoutes);

const apiRoutes = require("./src/routes");
app.use("/api", apiRoutes);

const paymentProxyRoutes = require("./src/routes/payment-proxy.routes");
app.use("/pago", paymentProxyRoutes);

const privacyPageRoutes = require("./src/routes/privacy-page.routes");
app.use("/privacidad", privacyPageRoutes);

app.get("/health", (req, res) => {
  res.status(200).json({ status: "OK", message: "Servidor operativo" });
});

app.use((req, res) => {
  res.status(404).json({ error: "Recurso no encontrado." });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const esPeticionMalFormada = err.type === "entity.parse.failed" || err.status === 400 || err.status === 413;
  console.error(`[Error] ${req.method} ${req.path}: ${err.message}`);
  return res
    .status(esPeticionMalFormada ? err.status || 400 : 500)
    .json({ error: esPeticionMalFormada ? "La petición no tiene un formato válido." : "Error interno del servidor." });
});

app.listen(PORT, () => {
  console.log(`Servidor REST Core corriendo exitosamente en el puerto ${PORT}`);

  iniciarCronExpiracionPagos();
});
