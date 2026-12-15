const pool = require("../../src/config/database");
const { GoogleGenAI } = require("@google/genai");

const credentials = JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON);
const ai = new GoogleGenAI({
  vertexai: true,
  project: credentials.project_id,
  location: "us-central1",
  googleAuthOptions: { credentials },
});

const EMBEDDING_MODEL = "text-embedding-004";
const EMBEDDING_DIMENSIONS = 768;

const datasetFAQs = [
  {
    categoria: "HORARIOS",
    pregunta_tipo: "¿Cómo agendo una cita y en qué horario atienden?",
    texto:
      "Para reservar o agendar una cita en la Clínica Fátima, el paciente puede llamar al teléfono 948325205, escribir por WhatsApp al mismo número, o contactar por redes sociales oficiales (Facebook e Instagram). También es posible pre-agendar citas por canales digitales como WhatsApp. El horario de atención administrativa es de 08:00 a.m. a 06:00 p.m. La atención médica de emergencias está disponible las 24 horas del día, los 7 días de la semana. Sí se brinda atención programada los días sábados y domingos. No hay atención administrativa ni médica regular en días feriados. El paciente debe llegar 15 minutos antes de la hora programada de su cita. El tiempo de espera promedio en la sala de admisión presencial es de 15 a 20 minutos.",
  },
  {
    categoria: "POLITICAS",
    pregunta_tipo: "¿Puedo reprogramar o cancelar mi cita médica?",
    texto:
      "El paciente sí puede reprogramar su cita médica, pero debe avisar al personal administrativo con una anticipación de 5 a 7 días previos al día original de su cita. Para cancelar formalmente una cita, el paciente puede hacerlo de manera presencial en el área de admisión de la clínica, o mediante depósitos o transferencias a las cuentas corrientes de la institución, Yape o Plin.",
  },
  {
    categoria: "ESPECIALIDADES",
    pregunta_tipo: "¿Qué especialidades médicas tiene la clínica?",
    texto:
      "La Clínica Fátima cuenta con una amplia lista de especialidades médicas operativas, las cuales incluyen: Alergología, Anestesiología, Cirugía General, Cirugía Pediátrica, Cirugía Plástica, Cirugía de Tórax y Cardiovascular, Gastroenterología, Ginecología, Hematología, Medicina General, Medicina Intensiva, Medicina Interna, Neurocirugía, Neurología, Obstetricia, Odontología, Otorrinolaringología, Pediatría, Psicología, Traumatología y Urología. La especialidad de Pediatría está disponible de acuerdo a solicitud del paciente. Ginecología incluye servicios de ecografía obstétrica y plan de cirugía cesárea. Las consultas de Medicina General están disponibles diariamente las 24 horas. El nombre del médico especialista que atenderá al paciente es proporcionado por el área de Admisión antes de la cita.",
  },
  {
    categoria: "PRECIOS",
    pregunta_tipo: "¿Cuánto cuesta la consulta, qué métodos de pago aceptan y emiten boleta o factura?",
    texto:
      "El costo estándar de una consulta médica particular es de S/ 150.00, uniforme para todas las especialidades. Los métodos de pago aceptados de forma presencial son: efectivo, tarjeta de débito y crédito, Plin y Yape. La clínica sí acepta transacciones con tarjetas Visa y Mastercard. La clínica emite boletas y facturas electrónicas de forma digital o presencial en caja. Sí existen políticas de descuento para adultos mayores y convenios especiales. La institución también ofrece promociones y paquetes de salud vigentes. Para consultas sobre descuentos, convenios, promociones o paquetes de salud, el paciente debe comunicarse al número 948325205 o acercarse de manera presencial a la clínica.",
  },
  {
    categoria: "SEGUROS",
    pregunta_tipo: "¿Trabajan con seguros médicos, EPS o SOAT? ¿Qué documentos necesita un paciente asegurado?",
    texto:
      "La Clínica Fátima no acepta seguros de salud privados para atención regular y no trabaja con Entidades Prestadoras de Salud (EPS). Únicamente cuenta con convenios institucionales vigentes para seguros SOAT con las siguientes compañías aseguradoras: Interseguro, La Positiva, Protecta Seguros, Rímac Seguros, Pacífico Seguros, Qualitas Seguros, Vivir Seguros y Mapfre Seguros. Los documentos obligatorios que debe presentar el paciente asegurado por SOAT al momento de su admisión son: copia del SOAT original, DNI del paciente, tarjeta de propiedad del vehículo asegurado, y posteriormente la denuncia policial certificada. No se cuenta con proceso de validación de coaseguro o deducible.",
  },
  {
    categoria: "UBICACION",
    pregunta_tipo: "¿Dónde queda la clínica, cuáles son sus teléfonos y correo electrónico?",
    texto:
      "La Clínica Fátima está ubicada en la Avenida Fátima N° 494, Urbanización California, en la ciudad de Trujillo, Perú. Como referencia, se encuentra pasando una cuadra de la Iglesia Fátima. El establecimiento sí cuenta con zona de estacionamiento privado para uso de pacientes. El número telefónico oficial es 948325205, el cual también tiene línea de WhatsApp habilitada para consultas. El correo electrónico institucional es clinicafatima01@gmail.com.",
  },
  {
    categoria: "GENERAL",
    pregunta_tipo: "¿Qué documentos necesito llevar a mi cita? ¿Cómo saco copia de mi historia clínica o certificado médico?",
    texto:
      "Es obligatorio presentar el DNI físico para registrar la admisión del paciente. Si el paciente tiene exámenes ya realizados debe traerlos a la cita, y si toma medicamentos con anterioridad debe traer la receta médica. Para solicitar copia de la Historia Clínica, el paciente debe llenar una solicitud personalmente; la historia clínica se entrega únicamente al paciente titular. Si un tercero la solicita, debe presentar una carta poder notariada. Este trámite se realiza en el área de Atención al Cliente. Para obtener un Certificado Médico oficial se requiere: llenar una solicitud de descanso médico, comprar el formato médico y presentar copia de DNI, para que sea llenado por el médico.",
  },
  {
    categoria: "GENERAL",
    pregunta_tipo: "¿Atienden emergencias las 24 horas? ¿Qué hago si tengo una emergencia?",
    texto:
      "La clínica sí cuenta con un área dedicada para la atención de emergencias, disponible las 24 horas del día, los 7 días de la semana. En caso de presentar una emergencia, el paciente debe acudir directamente al área de Emergencias del establecimiento o comunicarse al número 948325205.",
  },
  {
    categoria: "GENERAL",
    pregunta_tipo: "¿Hacen análisis de laboratorio, ecografías, rayos X o tomografías? ¿Cómo recojo mis resultados?",
    texto:
      "La clínica sí realiza análisis clínicos de laboratorio dentro del establecimiento, con un tiempo promedio de procesamiento y entrega de resultados de 2 a 3 horas, dependiendo del tipo de examen. Se cuenta con el servicio de ecografías, disponible según programación y disponibilidad del médico ecografista. El servicio de Rayos X está operativo las 24 horas. También se realizan exámenes avanzados de Tomografía Axial Computarizada (TAC). Para los análisis comunes, la preparación previa requiere que el paciente cene por la noche como último alimento y asista en ayuno sin consumir alimentos. Los resultados pueden obtenerse de forma presencial directamente en el laboratorio, o también por correo electrónico o WhatsApp.",
  },
  {
    categoria: "GENERAL",
    pregunta_tipo: "¿Tienen farmacia? ¿Puedo comprar medicamentos o pedir copia de mi receta?",
    texto:
      "El establecimiento cuenta con una Farmacia interna disponible exclusivamente para pacientes. No es posible comprar medicamentos de venta libre sin haber tenido una consulta previa. Para solicitar una copia oficial de la receta médica, el paciente debe dirigirse directamente al área de farmacia. La renovación de recetas para pacientes crónicos debe coordinarse con el médico tratante que lleva su tratamiento.",
  },
  {
    categoria: "GENERAL",
    pregunta_tipo: "¿Hacen chequeos preventivos, vacunas o exámenes ocupacionales? ¿Hay descuentos para adultos mayores?",
    texto:
      "La clínica no cuenta con programas o infraestructura específica para la atención de niños. Sí brinda atención para adultos mayores con tarifas preferenciales. La institución ofrece chequeos médicos preventivos integrales. Para consultas sobre los protocolos de atención preferencial, chequeos preventivos o paquetes de salud, el paciente debe comunicarse al número 948325205 o acercarse de manera presencial a la clínica. No se cuenta con calendario ni programas de vacunación. No se realizan exámenes médicos ocupacionales para empresas ni ingresos laborales corporativos.",
  },
];

async function generarEmbedding(texto) {
  const result = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: texto,
    config: {
      outputDimensionality: EMBEDDING_DIMENSIONS,
      taskType: "RETRIEVAL_DOCUMENT",
    },
  });
  return result.embeddings[0].values;
}

async function iniciarCarga() {
  console.log("Iniciando carga del Corpus de Conocimiento (RAG)...\n");

  const client = await pool.connect();
  let exitosos = 0;
  let fallidos = 0;

  try {
    console.log("Limpiando registros antiguos...");
    await client.query("TRUNCATE TABLE Conocimiento_Vectorial;");

    for (const faq of datasetFAQs) {
      try {
        const textoParaEmbedding = `${faq.pregunta_tipo}\n\n${faq.texto}`;
        const vector = await generarEmbedding(textoParaEmbedding);

        if (vector.length !== EMBEDDING_DIMENSIONS) {
          throw new Error(
            `Dimensión inesperada: ${vector.length} (se esperaban ${EMBEDDING_DIMENSIONS})`
          );
        }

        await client.query(
          `INSERT INTO Conocimiento_Vectorial
             (categoria, pregunta_tipo, chunk_contenido, embedding, activo)
           VALUES ($1, $2, $3, $4, TRUE)`,
          [faq.categoria, faq.pregunta_tipo, faq.texto, JSON.stringify(vector)]
        );

        console.log(`✓ [${faq.categoria}] ${faq.pregunta_tipo}`);
        exitosos++;

      } catch (err) {
        console.error(`✗ Error en [${faq.categoria}]:`, err.message);
        fallidos++;
      }
    }

    console.log(`\nInsertados: ${exitosos}  |  Fallidos: ${fallidos}`);

  } finally {
    client.release();
    await pool.end();
    console.log("Pool de conexión cerrado.");
    process.exit(fallidos > 0 ? 1 : 0);
  }
}

iniciarCarga();