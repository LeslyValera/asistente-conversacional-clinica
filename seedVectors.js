const pool = require("./src/config/database");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const datasetFAQs = [
  {
    categoria: "citas_atencion_horarios",
    texto:
      "Para reservar o agendar una cita en la Clínica Fátima, el paciente puede hacerlo brindando su número de DNI a través de una llamada telefónica o por el canal de WhatsApp. El horario de atención administrativa estándar es de lunes a viernes de 9:00 a.m. a 6:00 p.m. y los sábados de 10:00 a.m. a 2:00 p.m. Los domingos y feriados no hay atención de citas regulares, únicamente se atienden casos de emergencia. El tiempo de espera promedio estimado requiere que el paciente llegue entre 30 a 15 minutos antes de la hora programada para su cita.",
  },
  {
    categoria: "gestion_citas_excepciones",
    texto:
      "El paciente sí puede reprogramar su cita médica, pero es una regla obligatoria avisar al personal administrativo con una anticipación de 2 a 3 días previos al día original de su cita. En caso de requerir la cancelación definitiva de una cita o coordinar alguna incidencia de espera, el usuario debe comunicarse directamente a los números de la central telefónica: (044) 284331 o al número móvil +51 948325205.",
  },
  {
    categoria: "especialidades_disponibles",
    texto:
      "La Clínica Fátima cuenta con una amplia lista de especialidades médicas operativas, las cuales incluyen: Alergología, Anestesiología, Cirugía General, Cirugía Plástica, Cirugía de Tórax y Cardiovascular, Gastroenterología, Ginecología, Hematología, Medicina General, Medicina Intensiva, Medicina Interna, Neurocirugía, Neurología, Obstetricia, Odontología, Otorrinolaringología, Pediatría, Traumatología y Urología. Sí se cuenta con médicos especialistas disponibles para Pediatría, Ginecología, Traumatología y consultas de Medicina General de forma continua. El nombre del médico específico que atenderá al paciente se le indicará de manera presencial al momento de asistir a su cita.",
  },
  {
    categoria: "politica_particular",
    texto:
      "El costo de la consulta médica particular es de S/ 150.00 de forma uniforme para todas las especialidades de la clínica. Si el agendamiento se realiza por medio de la plataforma web, se aceptan todos los medios de pago digitales. En la caja presencial del establecimiento se acepta dinero en efectivo, así como tarjetas de crédito o débito. Por el momento, la clínica no ofrece promociones vigentes ni descuentos especiales para adultos mayores.",
  },
  {
    categoria: "comprobantes_farmacia",
    texto:
      "Para la emisión de comprobantes de pago como boletas y facturas, el paciente tendrá que acercarse de manera presencial al área de caja de la clínica. El establecimiento sí cuenta con un servicio interno de Farmacia para la adquisición de medicamentos por parte de los usuarios.",
  },
  {
    categoria: "politica_seguro",
    texto:
      "La Clínica Fátima acepta seguros de salud y trabaja activamente con Entidades Prestadoras de Salud (EPS). Cuenta con convenios vigentes con las siguientes aseguradoras líderes en el Perú: MAPFRE, PACÍFICO SEGURO, LA POSITIVA SEGURO, CRECER SEGURO, RÍMAC, INTERSEGURO y PROTECTA SECURITY COMPAÑÍA DE SEGUROS. Para cualquier consulta sobre la documentación requerida, el estado de la póliza o el funcionamiento de las coberturas específicas del seguro, el sistema derivará al paciente a los números oficiales: (044) 284331 o al +51 948325205.",
  },
  {
    categoria: "ubicacion_contacto",
    texto:
      "La Clínica Fátima está ubicada en la Avenida Fátima N° 494, Urbanización California, en la ciudad de Trujillo, Perú. No se cuenta con zona de estacionamiento privado para pacientes. El número telefónico fijo de contacto oficial de la central es (044) 284331, el número celular con canal de WhatsApp habilitado es +51 948325205 y se confirma que sí atendemos consultas informativas por esta vía.",
  },
  {
    categoria: "documentacion_historias",
    texto:
      "Para recibir atención médica en el local es de carácter obligatorio que el paciente presente su documento de identidad (DNI). Para consultas sobre qué otros documentos llevar, solicitar copias de recetas médicas, renovación de recetas, obtención de certificados médicos o gestionar copias de historias clínicas, el paciente debe coordinar llamando a los números de la central: (044) 284331 o al celular +51 948325205.",
  },
  {
    categoria: "servicios_emergencias_24h",
    texto:
      "La clínica sí cuenta con un servicio de Emergencia médica grave o situaciones de riesgo inmediato disponible las 24 horas del día. En caso de presentar una emergencia, el paciente debe acudir directamente al área de Emergencias del establecimiento o comunicarse de inmediato para coordinaciones rápidas o soporte a los números oficiales de la central telefónica: (044) 284331 o al +51 948325205.",
  },
  {
    categoria: "examenes_laboratorio_ayuda",
    texto:
      "Para todas las consultas relacionadas a exámenes de ayuda diagnóstica, tales como la realización de análisis de laboratorio, tiempo de entrega de resultados, toma de ecografías, servicio de rayos X, tomografías, indicaciones de ayuno previo para análisis o los métodos de entrega de resultados (físico, correo o WhatsApp), el asistente virtual deberá derivar la comunicación para una atención personalizada a la central: (044) 284331 o al +51 948325205.",
  },
  {
    categoria: "servicios_especiales_preventivos",
    texto:
      "La clínica brinda atención especializada para niños (Pediatría) y adultos mayores de manera regular. Para consultas respecto a la realización de chequeos médicos preventivos, programas de vacunación vigentes o ejecución de exámenes médicos ocupacionales corporativos, se solicita al paciente comunicarse con la central de atención: (044) 284331 o al celular +51 948325205.",
  },
];

async function iniciarCarga() {
  console.log(
    "Iniciando nueva carga de datos del nuevo Corpus de Conocimiento en Render...",
  );
  const model = genAI.getGenerativeModel({ model: "gemini-embedding-001" });

  const client = await pool.connect();

  try {
    console.log("Limpiando registros antiguos...");
    await client.query("TRUNCATE TABLE clinica_conocimiento_vectorial;");

    for (const faq of datasetFAQs) {
      try {
        const resultEmbedding = await model.embedContent(faq.texto);

        const rawValues = resultEmbedding.embedding.values;
        const vectorNumerico = rawValues.slice(0, 768);

        const sql = `
          INSERT INTO clinica_conocimiento_vectorial (chunk_contenido, categoria, embedding)
          VALUES ($1, $2, $3);
        `;

        await client.query(sql, [
          faq.texto,
          faq.categoria,
          JSON.stringify(vectorNumerico),
        ]);
        console.log(`Chunk estructurado e insertado: [${faq.categoria}]`);
      } catch (err) {
        console.error(`Error en categoría [${faq.categoria}]:`, err.message);
      }
    }
  } finally {
    client.release();
    await pool.end();
    console.log(
      "Base de datos completamente sembrada y optimizada. Pool cerrado.",
    );
    process.exit(0);
  }
}

iniciarCarga();
