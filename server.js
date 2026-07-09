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
} = require("./src/services/cronExpiracionPagos");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const authRoutes = require("./src/routes/authRoutes");
app.use("/api/auth", authRoutes);

const apiRoutes = require("./src/routes/api");
app.use("/api", apiRoutes);

app.get("/health", (req, res) => {
  res.status(200).json({ status: "OK", message: "Servidor operativo" });
});

app.listen(PORT, () => {
  console.log(`Servidor REST Core corriendo exitosamente en el puerto ${PORT}`);

  iniciarCronExpiracionPagos();
});
