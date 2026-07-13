const pool = require("../config/database");
const { GoogleGenAI } = require("@google/genai");

const credentials = JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON);

const ai = new GoogleGenAI({
  vertexai: true,
  project: credentials.project_id,
  location: "us-central1",
  googleAuthOptions: {
    credentials: credentials,
  },
});

const EMBEDDING_MODEL = "text-embedding-004";
const EMBEDDING_DIMENSIONS = 768;
const CHAT_MODEL = "gemini-2.5-flash";

const aiService = {
  async generarEmbeddingPregunta(texto) {
    const result = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: texto,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_QUERY",
      },
    });
    return result.embeddings[0].values;
  },

  async procesarMensaje(textoPaciente) {
    const client = await pool.connect();

    try {
      const vectorPregunta = await this.generarEmbeddingPregunta(textoPaciente);

      const querySQL = `
        SELECT chunk_contenido, categoria,
               1 - (embedding <=> $1::vector) AS similitud
        FROM Conocimiento_Vectorial
        WHERE activo = TRUE
        ORDER BY embedding <=> $1::vector
        LIMIT 2;
      `;

      const dbResult = await client.query(querySQL, [JSON.stringify(vectorPregunta)]);

      let contextoRecuperado = "Información general de atención de la Clínica Fátima.";

      if (dbResult.rows.length > 0) {
        contextoRecuperado = dbResult.rows
          .map(r => r.chunk_contenido)
          .join("\n\n---\n\n");

        console.log(
          `[RAG] Chunks recuperados: ${dbResult.rows.map(r => `${r.categoria} (${(r.similitud * 100).toFixed(1)}%)`).join(", ")}`
        );
      }

      const promptRAG = `
        Eres el asistente virtual inteligente de la Clínica Fátima ubicada en Trujillo, Perú.
        Tu tono es profesional, empático y directo.

        REGLA DE CONTROL DE ALUCINACIONES: Responde la consulta del paciente apoyándote
        estrictamente en el siguiente contexto autorizado. Si la respuesta no está en el
        contexto, invítalo amablemente a comunicarse con la central telefónica.

        [CONTEXTO CLÍNICO AUTORIZADO]:
        ${contextoRecuperado}

        [MENSAJE DEL PACIENTE]:
        "${textoPaciente}"

        Respuesta breve y natural en formato listo para chat:
      `;

      const resultGemini = await ai.models.generateContent({
        model: CHAT_MODEL,
        contents: promptRAG,
      });

      return resultGemini.text;

    } catch (error) {
      console.error("Error en pipeline RAG de aiService:", error);
      return "Hola. En este momento presentamos intermitencia en nuestros servicios de información. Por favor, comunícate con la central telefónica de la clínica para ayudarte.";
    } finally {
      client.release();
    }
  },
};

module.exports = aiService;