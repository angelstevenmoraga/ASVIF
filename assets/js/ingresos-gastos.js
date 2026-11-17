let dinero = new Intl.NumberFormat("es-NI", { style: "currency", currency: "NIO", minimumFractionDigits: 2 });
let movimientos = [];
let categorias = [];
let grafico;

const hoyISO = () => new Date().toISOString().slice(0, 10);
const escapar = (valor) => { const span = document.createElement("span"); span.textContent = valor ?? ""; return span.innerHTML; };
const mesActual = () => hoyISO().slice(0, 7);
const periodoSeleccionado = () => `${document.getElementById("filtroAnio").value}-${document.getElementById("filtroMes").value}`;

function mostrarIndicadores() {
    const periodo = periodoSeleccionado();
    const datosPeriodo = movimientos.filter((movimiento) => movimiento.fecha.slice(0, 7) === periodo);
    const gastos = datosPeriodo.filter((movimiento) => movimiento.tipo === "gasto");
    const ingresosRegistrados = datosPeriodo.filter((movimiento) => movimiento.tipo === "ingreso").reduce((total, movimiento) => total + Number(movimiento.monto), 0);
    const salario = Number(window.perfilASVIF?.salario_local) > 0 && window.perfilASVIF.ingreso_recurrente ? Number(window.perfilASVIF.salario_local) : 0;
    const ingresos = ingresosRegistrados + salario;
    const totalGastos = gastos.reduce((total, movimiento) => total + Number(movimiento.monto), 0);
    const balance = ingresos - totalGastos;
    document.getElementById("totalIngreso").textContent = dinero.format(ingresos);
    document.getElementById("totalGasto").textContent = dinero.format(totalGastos);
    document.getElementById("residuo").textContent = dinero.format(balance);
    document.getElementById("porcentajeUtilizado").textContent = `${ingresos > 0 ? (totalGastos / ingresos * 100).toFixed(0) : 0}% utilizado`;
    document.querySelector(".indicador-destacado").classList.toggle("negativo", balance < 0);
    actualizarGrafico(gastos);
}

function actualizarGrafico(gastos) {
    const agrupados = new Map();
    gastos.forEach((gasto) => {
        const categoria = categorias.find((item) => item.id === gasto.categoria_id || item.nombre === gasto.categoria);
        const clave = categoria?.id || gasto.categoria;
        if (!agrupados.has(clave)) agrupados.set(clave, { nombre: categoria?.nombre || gasto.categoria, color: categoria?.color || "#2f7568", total: 0 });
        agrupados.get(clave).total += Number(gasto.monto);
    });
    const datos = [...agrupados.values()];
    grafico.data.labels = datos.length ? datos.map((dato) => dato.nombre) : ["Sin gastos"];
    grafico.data.datasets[0].data = datos.length ? datos.map((dato) => dato.total) : [1];
    grafico.data.datasets[0].backgroundColor = datos.length ? datos.map((dato) => dato.color) : ["#dce8e2"];
    grafico.options.plugins.tooltip.callbacks.label = (contexto) => {
        const total = datos.reduce((suma, dato) => suma + dato.total, 0);
        return ` ${dinero.format(contexto.raw)} (${total ? (contexto.raw / total * 100).toFixed(1) : 0}%)`;
    };
    grafico.update();
}

function renderizarCategorias() {
    const selector = document.getElementById("gastoCategoria");
    const filtro = document.getElementById("filtroCategoria");
    selector.innerHTML = categorias.filter((categoria) => categoria.activa).map((categoria) => `<option value="${categoria.id}">${escapar(categoria.nombre)}</option>`).join("");
    filtro.innerHTML = `<option value="">Todas las categorías</option>${categorias.map((categoria) => `<option value="${categoria.id}">${escapar(categoria.nombre)}</option>`).join("")}`;
    document.getElementById("listaCategorias").innerHTML = categorias.map((categoria) => `<article class="categoria-chip"><span style="background:${categoria.color}"><i class="fa-solid ${escapar(categoria.icono || "fa-tag")}"></i></span><strong>${escapar(categoria.nombre)}</strong><small>${categoria.activa ? "Activa" : "Inactiva"}</small><button type="button" data-editar-categoria="${categoria.id}" aria-label="Editar categoría"><i class="fa-solid fa-pen"></i></button><button type="button" data-categoria="${categoria.id}" aria-label="Desactivar categoría"><i class="fa-solid fa-eye-slash"></i></button></article>`).join("");
    document.querySelectorAll("[data-editar-categoria]").forEach((boton) => boton.addEventListener("click", async () => {
        const categoria = categorias.find((item) => String(item.id) === boton.dataset.editarCategoria);
        const nombre = window.prompt("Nombre de la categoría", categoria.nombre);
        if (!nombre?.trim()) return;
        const color = window.prompt("Color hexadecimal", categoria.color) || categoria.color;
        await solicitarApi(`/api/categorias-gasto/${categoria.id}`, { method: "PUT", body: JSON.stringify({ nombre: nombre.trim(), color, descripcion: categoria.descripcion || "", icono: categoria.icono || "" }) });
        await cargarCategorias();
    }));
    document.querySelectorAll("[data-categoria]").forEach((boton) => boton.addEventListener("click", async () => {
        await solicitarApi(`/api/categorias-gasto/${boton.dataset.categoria}`, { method: "DELETE" });
        await cargarCategorias();
    }));
}

async function cargarCategorias() {
    const datos = await solicitarApi("/api/categorias-gasto");
    categorias = datos.categorias;
    renderizarCategorias();
    const servicioCategoria = document.getElementById("servicioCategoria");
    if (servicioCategoria) servicioCategoria.innerHTML = categorias.filter((categoria) => categoria.activa).map((categoria) => `<option value="${categoria.id}">${escapar(categoria.nombre)}</option>`).join("");
}

async function cargarServicios() {
    const datos = await solicitarApi("/api/servicios-recurrentes");
    const lista = document.getElementById("listaServicios");
    lista.innerHTML = datos.servicios.length ? "" : "<p>Aún no tienes servicios recurrentes.</p>";
    datos.servicios.forEach((servicio) => {
        const categoria = categorias.find((item) => item.id === servicio.categoria_id);
        const elemento = document.createElement("article");
        elemento.innerHTML = `<span class="servicio-icono" style="background:${categoria?.color || "#2f7568"}"><i class="fa-solid fa-repeat"></i></span><div><strong>${escapar(servicio.nombre)}</strong><small>${dinero.format(Number(servicio.monto))} · ${escapar(servicio.frecuencia)} · vence ${escapar(servicio.fecha_vencimiento)}</small></div><button type="button" data-confirmar-servicio="${servicio.id}">${servicio.ultima_confirmacion === hoyISO() ? "Confirmado hoy" : "Confirmar pago"}</button>`;
        lista.append(elemento);
    });
    lista.querySelectorAll("[data-confirmar-servicio]").forEach((boton) => boton.addEventListener("click", async () => {
        boton.disabled = true;
        await solicitarApi(`/api/servicios-recurrentes/${boton.dataset.confirmarServicio}/confirmar`, { method: "POST" });
        await cargarServicios();
        await cargarMovimientos();
    }));
}

function renderizarHistorial() {
    const cuerpo = document.getElementById("historialMovimientos");
    const categoriaFiltro = document.getElementById("filtroCategoria").value;
    const desde = document.getElementById("filtroDesde").value;
    const hasta = document.getElementById("filtroHasta").value;
    const gastos = movimientos.filter((movimiento) => movimiento.tipo === "gasto" && (!categoriaFiltro || String(movimiento.categoria_id) === categoriaFiltro) && (!desde || movimiento.fecha >= desde) && (!hasta || movimiento.fecha <= hasta));
    cuerpo.innerHTML = gastos.length ? "" : '<tr><td colspan="6">No hay gastos con estos filtros.</td></tr>';
    gastos.forEach((gasto) => {
        const categoria = categorias.find((item) => item.id === gasto.categoria_id || item.nombre === gasto.categoria);
        const fila = document.createElement("tr");
        fila.innerHTML = `<td>${escapar(gasto.fecha)}</td><td><strong>${escapar(gasto.descripcion || gasto.categoria)}</strong>${gasto.metodo_pago ? `<small>${escapar(gasto.metodo_pago)}</small>` : ""}</td><td><span class="categoria-tabla" style="--color-categoria:${categoria?.color || "#2f7568"}">${escapar(gasto.categoria)}</span></td><td>${dinero.format(Number(gasto.monto))}</td><td>${gasto.comprobante_nombre ? `<i class="fa-solid fa-paperclip" title="${escapar(gasto.comprobante_nombre)}"></i>` : "—"}</td><td><button class="tabla-editar" data-editar="${gasto.id}"><i class="fa-solid fa-pen"></i></button><button class="tabla-eliminar" data-eliminar="${gasto.id}"><i class="fa-solid fa-trash"></i></button></td>`;
        cuerpo.appendChild(fila);
    });
    cuerpo.querySelectorAll("[data-eliminar]").forEach((boton) => boton.addEventListener("click", async () => {
        if (!window.confirm("¿Eliminar este gasto?")) return;
        await solicitarApi(`/api/movimientos/${boton.dataset.eliminar}`, { method: "DELETE" });
        await cargarMovimientos();
    }));
    cuerpo.querySelectorAll("[data-editar]").forEach((boton) => boton.addEventListener("click", () => {
        const gasto = movimientos.find((movimiento) => String(movimiento.id) === boton.dataset.editar);
        if (gasto) cargarGastoEnFormulario(gasto);
    }));
}

function cargarGastoEnFormulario(gasto) {
    document.getElementById("gastoDescripcion").value = gasto.descripcion || gasto.categoria;
    document.getElementById("gastoMonto").value = gasto.monto;
    document.getElementById("gastoFecha").value = gasto.fecha.slice(0, 10);
    document.getElementById("gastoCategoria").value = gasto.categoria_id || categorias.find((categoria) => categoria.nombre === gasto.categoria)?.id || "";
    document.getElementById("gastoMetodo").value = gasto.metodo_pago || "";
    document.getElementById("gastoNotas").value = gasto.notas || "";
    document.getElementById("formularioGasto").dataset.edicion = gasto.id;
    document.querySelector("#formularioGasto button[type=submit]").innerHTML = '<i class="fa-solid fa-pen"></i> Guardar cambios';
    document.getElementById("formularioGasto").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function cargarMovimientos() {
    const datos = await solicitarApi("/api/movimientos");
    movimientos = datos.movimientos;
    mostrarIndicadores();
    renderizarHistorial();
}

async function guardarGasto(evento) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    const categoria = categorias.find((item) => String(item.id) === document.getElementById("gastoCategoria").value);
    const archivo = document.getElementById("gastoComprobante").files[0];
    const datos = { tipo: "gasto", categoria: categoria?.nombre || "Otros", categoriaId: categoria?.id, descripcion: document.getElementById("gastoDescripcion").value, monto: document.getElementById("gastoMonto").value, fecha: document.getElementById("gastoFecha").value, metodoPago: document.getElementById("gastoMetodo").value, notas: document.getElementById("gastoNotas").value, comprobanteNombre: archivo?.name || "" };
    try {
        await solicitarApi(formulario.dataset.edicion ? `/api/movimientos/${formulario.dataset.edicion}` : "/api/movimientos", { method: formulario.dataset.edicion ? "PUT" : "POST", body: JSON.stringify(datos) });
        formulario.reset();
        delete formulario.dataset.edicion;
        document.querySelector("#formularioGasto button[type=submit]").innerHTML = '<i class="fa-solid fa-plus"></i> Guardar gasto';
        document.getElementById("mensajeGasto").textContent = "Gasto guardado correctamente.";
        await cargarMovimientos();
    } catch (error) {
        document.getElementById("mensajeGasto").textContent = error.message;
    }
}

function prepararPeriodos() {
    const ahora = new Date();
    document.getElementById("filtroMes").innerHTML = Array.from({ length: 12 }, (_, indice) => `<option value="${String(indice + 1).padStart(2, "0")}">${new Date(2020, indice).toLocaleDateString("es-NI", { month: "long" })}</option>`).join("");
    document.getElementById("filtroAnio").innerHTML = Array.from({ length: 5 }, (_, indice) => `<option>${ahora.getFullYear() - indice}</option>`).join("");
    document.getElementById("filtroMes").value = String(ahora.getMonth() + 1).padStart(2, "0");
    document.getElementById("filtroAnio").value = String(ahora.getFullYear());
    document.getElementById("gastoFecha").value = hoyISO();
}

document.addEventListener("DOMContentLoaded", async () => {
    grafico = new Chart(document.getElementById("grafico"), { type: "doughnut", data: { labels: [], datasets: [{ data: [], backgroundColor: [] }] }, options: { responsive: true, cutout: "66%", plugins: { legend: { position: "bottom" }, tooltip: { callbacks: {} } }, onClick: (_, elementos) => { if (elementos.length) document.getElementById("detalleCategoria").textContent = grafico.data.labels[elementos[0].index]; } } });
    document.getElementById("formularioGasto").addEventListener("submit", guardarGasto);
    document.getElementById("filtroCategoria").addEventListener("change", renderizarHistorial);
    document.getElementById("filtroDesde").addEventListener("change", renderizarHistorial);
    document.getElementById("filtroHasta").addEventListener("change", renderizarHistorial);
    document.getElementById("filtroMes").addEventListener("change", mostrarIndicadores);
    document.getElementById("filtroAnio").addEventListener("change", mostrarIndicadores);
    document.getElementById("mostrarCategoria").addEventListener("click", () => { document.getElementById("formularioCategoria").hidden = !document.getElementById("formularioCategoria").hidden; });
    document.getElementById("formularioCategoria").addEventListener("submit", async (evento) => {
        evento.preventDefault();
        const formulario = evento.currentTarget;
        const mensaje = document.getElementById("mensajeCategoria");
        const boton = formulario.querySelector("button[type=submit]");
        boton.disabled = true;
        mensaje.textContent = "";
        try {
            await solicitarApi("/api/categorias-gasto", { method: "POST", body: JSON.stringify({ nombre: document.getElementById("categoriaNombre").value, color: document.getElementById("categoriaColor").value, descripcion: document.getElementById("categoriaDescripcion").value }) });
            formulario.reset();
            formulario.hidden = true;
            await cargarCategorias();
        } catch (error) {
            mensaje.textContent = error.message;
        } finally {
            boton.disabled = false;
        }
    });
    document.getElementById("servicioFecha").value = hoyISO();
    document.getElementById("formularioServicio").addEventListener("submit", async (evento) => { evento.preventDefault(); await solicitarApi("/api/servicios-recurrentes", { method: "POST", body: JSON.stringify({ nombre: document.getElementById("servicioNombre").value, monto: document.getElementById("servicioMonto").value, categoriaId: document.getElementById("servicioCategoria").value, frecuencia: document.getElementById("servicioFrecuencia").value, fechaVencimiento: document.getElementById("servicioFecha").value }) }); evento.currentTarget.reset(); document.getElementById("servicioFecha").value = hoyISO(); await cargarServicios(); });
    document.getElementById("exportarHistorial").addEventListener("click", () => {
        const filas = [["Fecha", "Descripción", "Categoría", "Monto"], ...movimientos.filter((movimiento) => movimiento.tipo === "gasto").map((gasto) => [gasto.fecha, gasto.descripcion || gasto.categoria, gasto.categoria, gasto.monto])];
        const enlace = document.createElement("a"); enlace.href = URL.createObjectURL(new Blob([filas.map((fila) => fila.map((valor) => `"${String(valor).replaceAll('"', '""')}"`).join(",")).join("\n")], { type: "text/csv" })); enlace.download = "gastos-asvif.csv"; enlace.click(); URL.revokeObjectURL(enlace.href);
    });
    try {
        const perfil = await solicitarApi("/api/auth/me");
        window.perfilASVIF = perfil.usuario;
        await solicitarApi("/api/finanzas/reiniciar-periodo", { method: "POST" });
        const moneda = /^[A-Z]{3}$/.test(perfil.usuario.moneda_local || "") ? perfil.usuario.moneda_local : "NIO";
        dinero = new Intl.NumberFormat("es-NI", { style: "currency", currency: moneda, minimumFractionDigits: 2 });
        const bienvenida = document.querySelector(".encabezado-modulo p:last-child");
        if (bienvenida && perfil.usuario.nombre) bienvenida.textContent = `Hola, ${perfil.usuario.nombre}. Revisa tus ingresos y gastos reales para tomar mejores decisiones.`;
        prepararPeriodos();
        await cargarCategorias();
        await cargarMovimientos();
        await cargarServicios();
    } catch (error) {
        document.getElementById("mensajeGasto").textContent = error.message;
    }
});
