const pool = require("../config/database");

const knowledgeBaseRepository = {
  async buscarFragmentosSimilares(vector, db = pool) {
    const r = await db.query(
      `
        SELECT chunk_contenido, categoria,
               1 - (embedding <=> $1::vector) AS similitud
        FROM Conocimiento_Vectorial
        WHERE activo = TRUE
        ORDER BY embedding <=> $1::vector
        LIMIT 2;
      `,
      [JSON.stringify(vector)],
    );
    return r.rows;
  },
};

module.exports = knowledgeBaseRepository;
