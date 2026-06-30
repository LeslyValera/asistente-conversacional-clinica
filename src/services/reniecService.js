const axios = require("axios");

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

      console.log("RESPUESTA CRUDA DE VERIFICAPE");
      console.log(JSON.stringify(resultado, null, 2));

      if (resultado && resultado.success && resultado.data) {
        const info = resultado.data;

        let esMayor = true;
        let fechaNacimientoFormateada = "2000-01-01";

        if (info.birthDate) {
          const partes = info.birthDate.split("/");
          if (partes.length === 3) {
            const dia = parseInt(partes[0], 10);
            const mes = parseInt(partes[1], 10) - 1;
            const anio = parseInt(partes[2], 10);

            const fechaNac = new Date(anio, mes, dia);
            const fechaActual = new Date();

            fechaNacimientoFormateada = `${anio}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;

            let edad = fechaActual.getFullYear() - fechaNac.getFullYear();
            const diferenciaMeses =
              fechaActual.getMonth() - fechaNac.getMonth();

            if (
              diferenciaMeses < 0 ||
              (diferenciaMeses === 0 &&
                fechaActual.getDate() < fechaNac.getDate())
            ) {
              edad--;
            }

            esMayor = edad >= 18;
            console.log(
              `[Edad Log] Edad calculada: ${edad} años. ¿Es mayor de edad?: ${esMayor}`,
            );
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
        throw new Error(
          "Estructura de respuesta no reconocida o DNI inválido.",
        );
      }
    } catch (error) {
      console.error("Error consultando VerificaPE:", error.message);
      return { success: false, error: error.message };
    }
  },
};

module.exports = reniecService;
