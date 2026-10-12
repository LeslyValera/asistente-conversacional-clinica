const axios = require("axios");
const fechas = require("../utils/dates");

const reniecService = {
  BASE_URL: "https://api.verificape.com/v2/dni",

  async consultarDniExterno(dni) {
    try {
      const response = await axios.get(`${this.BASE_URL}/${dni}`, {
        headers: {
          Authorization: `Bearer ${process.env.VERIFICAPE_API_KEY}`,
          "Content-Type": "application/json",
        },
      });

      const resultado = response.data;


      if (resultado && resultado.success && resultado.data) {
        const info = resultado.data;

        let esMayor = true;
        let fechaNacimientoFormateada = "2000-01-01";

        if (info.birthDate) {
          const partes = info.birthDate.split("/");
          if (partes.length === 3) {
            const [dia, mes, anio] = partes.map((x) => String(parseInt(x, 10)));
            fechaNacimientoFormateada = `${anio.padStart(4, "0")}-${mes.padStart(2, "0")}-${dia.padStart(2, "0")}`;

            const hoy = fechas.hoyLima();
            let edad = Number(hoy.slice(0, 4)) - Number(anio);
            if (hoy.slice(5) < fechaNacimientoFormateada.slice(5)) edad--;

            esMayor = edad >= 18;
          }
        }

        return {
          success: true,
          nombres: info.names || info.fullName || "",
          apellidoPaterno: info.paternalSurname || "",
          apellidoMaterno: info.maternalSurname || "",
          fechaNacimiento: fechaNacimientoFormateada,
          esMayorDeEdad: esMayor,
        };
      } else {
        return { success: false, error: "DNI no encontrado en el registro nacional.", fallaServicio: false };
      }
    } catch (error) {
      const status = error.response?.status;
      const noEncontrado = status === 404 || status === 422;
      console.error("Error consultando VerificaPE:", status || "sin respuesta", error.message);
      return {
        success: false,
        error: noEncontrado ? "DNI no encontrado en el registro nacional." : error.message,
        fallaServicio: !noEncontrado,
        codigo: status || error.code,
      };
    }
  },
};

module.exports = reniecService;
