function paginaError(titulo, mensaje, tipo = "error") {
  const color = tipo === "success" ? "#28a745" : "#e74c3c";
  const icono = tipo === "success" ? "✅" : "❌";
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${titulo} — Clínica Fátima</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f5f7fa;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
    .card{background:#fff;border-radius:12px;padding:40px 32px;max-width:420px;width:100%;text-align:center;box-shadow:0 4px 24px rgba(0,0,0,.08)}
    .icono{font-size:52px;margin-bottom:16px}
    h1{color:${color};font-size:22px;margin-bottom:12px}
    p{color:#555;line-height:1.65;font-size:15px}
    .footer{margin-top:28px;font-size:13px;color:#aaa}
  </style>
</head>
<body>
  <div class="card">
    <div class="icono">${icono}</div>
    <h1>${titulo}</h1>
    <p>${mensaje}</p>
    <div class="footer">Clínica Fátima &nbsp;·&nbsp; (044) 284331</div>
  </div>
</body>
</html>`;
}

module.exports = { paginaError };
