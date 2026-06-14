const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;

//agregamos middlewares
app.use(cors());
app.use(express.json()); 
app.use(express.urlencoded({ extended: true }));

const apiRoutes = require("./src/routes/api");
app.use("/api", apiRoutes);

app.get("/health", (req, res) => {
  res.status(200).json({ status: "OK", message: "Servidor operativo en Render" });
});

app.listen(PORT, () => {
  console.log(`Servidor REST Core corriendo exitosamente en el puerto ${PORT}`);
});