const pool = require("../config/database");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const aiService = {
  async generarEmbeddingPregunta(texto) {
    const model = genAI.getGenerativeModel({ model: "gemini-embedding-001" });
    const result = await model.embedContent(texto);
    
    return result.embedding.values.slice(0, 768);
  },

  async procesarMensaje(textoPaciente) {
    const client = await pool.connect();
    
    try {
      const vectorPregunta = await this.generarEmbeddingPregunta(textoPaciente);

      const querySQL = `
        SELECT chunk_contenido 
        FROM clinica_conocimiento_vectorial 
        WHERE activo = TRUE
        ORDER BY embedding <=> $1::vector 
        LIMIT 1;
      `;

      const dbResult = await client.query(querySQL, [
        JSON.stringify(vectorPregunta),
      ]);

      let contextoRecuperado = "Información general de atención de la Clínica Fátima.";
      if (dbResult.rows.length > 0) {
        contextoRecuperado = dbResult.rows[0].chunk_contenido;
      }

      const modelGemini = genAI.getGenerativeModel({
        model: "gemini-3.5-flash",
      });
      
      const promptRAG = `
        Eres el asistente virtual inteligente de la Clínica Fátima ubicada en Trujillo, Perú.
        Tu tono es profesional, empático y directo.
        
        REGLA DE CONTROL DE ALUCINACIONES: Responde la consulta del paciente apoyándote estrictamente en el siguiente contexto autorizado. Si la respuesta no está en el contexto, invítalo amablemente a comunicarse con la central telefónica.
        
        [CONTEXTO CLÍNICO AUTORIZADO]:
        ${contextoRecuperado}
        
        [MENSAJE DEL PACIENTE]:
        "${textoPaciente}"
        
        Respuesta breve y natural en formato listo para chat:
      `;

      const resultGemini = await modelGemini.generateContent(promptRAG);
      return resultGemini.response.text();
      
    } catch (error) {
      console.error("Error en pipeline RAG de aiService:", error);
      return "Hola. En este momento presentamos intermitencia en nuestros servicios de información. Por favor, comunícate con la central telefónica de la clínica para ayudarte.";
    } finally {
      client.release();
    }
  },
};

module.exports = aiService;