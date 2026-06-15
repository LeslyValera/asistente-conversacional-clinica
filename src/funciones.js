// DATOS DE CITAS
const citas = [
  {
    dni: "48201533",
    nombre: "Carlos Mendoza",
    especialidad: "Traumatología",
    tipo: "SOAT",
    estado: "Pendiente",
    carta: "SOAT-2026-00412",
    poliza: "TRC-884920",
    seg: "La Positiva Seguros",
    monto: "S/ 1,200.00",
    vig: "04/05/2026 – 04/06/2026"
  },
  {
    dni: "71345892",
    nombre: "Ana Torres",
    especialidad: "Medicina General",
    tipo: "Particular",
    estado: "Confirmado"
  },
  {
    dni: "62890045",
    nombre: "Luis Quispe",
    especialidad: "Ortopedia",
    tipo: "SOAT",
    estado: "Pendiente",
    carta: "SOAT-2026-00389",
    poliza: "TRC-771033",
    seg: "Rimac Seguros",
    monto: "S/ 950.00",
    vig: "02/05/2026 – 02/06/2026"
  },
  {
    dni: "59012376",
    nombre: "María Ramos",
    especialidad: "Neurología",
    tipo: "Particular",
    estado: "Confirmado"
  },
  {
    dni: "80234519",
    nombre: "Jorge Vásquez",
    especialidad: "Cirugía Ortopédica",
    tipo: "SOAT",
    estado: "Pendiente",
    carta: "SOAT-2026-00401",
    poliza: "TRC-660211",
    seg: "Mapfre Perú",
    monto: "S/ 2,500.00",
    vig: "03/05/2026 – 03/06/2026"
  },
  {
    dni: "45678901",
    nombre: "Rosa Flores",
    especialidad: "Medicina General",
    tipo: "Particular",
    estado: "Confirmado"
  },
  {
    dni: "72901234",
    nombre: "Diego Castro",
    especialidad: "Traumatología",
    tipo: "SOAT",
    estado: "Pendiente",
    carta: "SOAT-2026-00418",
    poliza: "TRC-553408",
    seg: "La Positiva Seguros",
    monto: "S/ 800.00",
    vig: "04/05/2026 – 04/06/2026"
  }
];


let citaActual = null;

// RENDER DE LA TABLA
function renderTabla() {
  const tbody = document.getElementById("tabla-citas");

  tbody.innerHTML = citas.map((c, i) => `
    <tr>
      <td style="font-family: monospace; font-size: 11px; color: #6b7280;">${c.dni}</td>
      <td style="font-weight: 500;">${c.nombre}</td>
      <td style="color: #6b7280;">${c.especialidad}</td>
      <td>
        <span class="badge ${c.tipo === 'SOAT' ? 'badge-soat' : 'badge-part'}">
          ${c.tipo}
        </span>
      </td>
      <td>
        <span class="badge ${c.estado === 'Pendiente' ? 'badge-pend' : 'badge-conf'}">
          ${c.estado}
        </span>
      </td>
      <td>
        <div class="actions">
          ${c.tipo === 'SOAT' && c.estado === 'Pendiente'
            ? `<button class="btn-soat" onclick="abrirModal(${i})">Validar carta SOAT</button>`
            : ''
          }
          <button class="btn-detail">Ver detalle</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function abrirModal(i) {
  citaActual = i;
  const c = citas[i];

  document.getElementById("m-carta").textContent  = c.carta;
  document.getElementById("m-nombre").textContent = c.nombre;
  document.getElementById("m-dni").textContent    = c.dni;
  document.getElementById("m-poliza").textContent = c.poliza;
  document.getElementById("m-seg").textContent    = c.seg;
  document.getElementById("m-esp").textContent    = c.especialidad;
  document.getElementById("m-monto").textContent  = c.monto;
  document.getElementById("m-vig").textContent    = c.vig;
  document.getElementById("m-estado").textContent = "Vigente · Autorizada";

  document.getElementById("modal-overlay").classList.add("visible");
}

function cerrarModal() {
  document.getElementById("modal-overlay").classList.remove("visible");
  citaActual = null;
}

function confirmarValidacion() {
  if (citaActual !== null) {
    citas[citaActual].estado = "Confirmado";
    renderTabla();
  }
  cerrarModal();
}

document.getElementById("modal-overlay").addEventListener("click", function (e) {
  if (e.target === this) {
    cerrarModal();
  }
});

// INICIALIZACIÓN
renderTabla();