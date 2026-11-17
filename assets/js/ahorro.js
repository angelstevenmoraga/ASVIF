function generarTabla(evento) {
    if (evento) evento.preventDefault();

    const ahorroMensual = Number(document.getElementById("ahorro").value);
    const interesMensual = Number(document.getElementById("interes").value) / 100;
    const meses = Number.parseInt(document.getElementById("tiempo").value, 10);

    const tbody = document.querySelector("#tablaAhorro tbody");
    tbody.innerHTML = "";

    if (!Number.isFinite(ahorroMensual) || ahorroMensual < 0 ||
        !Number.isFinite(interesMensual) || interesMensual < 0 ||
        !Number.isInteger(meses) || meses < 1 || meses > 600) {
        tbody.innerHTML = '<tr><td colspan="5">Ingresa valores válidos. El plazo debe estar entre 1 y 600 meses.</td></tr>';
        return;
    }

    guardarDatosUsuario("ahorro", { ahorroMensual, interesMensual, meses });
    let compuesto = 0;

    for (let i = 1; i <= meses; i++) {
        const interesGenerado = compuesto * interesMensual;
        const totalMes = compuesto + interesGenerado + ahorroMensual;
        const fila = document.createElement("tr");
        [i, `C$ ${compuesto.toFixed(2)}`, `C$ ${interesGenerado.toFixed(2)}`,
            `C$ ${ahorroMensual.toFixed(2)}`, `C$ ${totalMes.toFixed(2)}`]
            .forEach((valor) => {
                const celda = document.createElement("td");
                celda.textContent = valor;
                fila.appendChild(celda);
            });
        tbody.appendChild(fila);
        compuesto = totalMes;
    }
}

async function cargarMetas() {
    const lista = document.getElementById("listaMetas");
    if (!lista || typeof solicitarApi !== "function") return;
    try {
        const datos = await solicitarApi("/api/metas");
        lista.innerHTML = datos.metas.length ? "" : "<p>Aún no tienes metas creadas.</p>";
        datos.metas.forEach((meta) => {
            const elemento = document.createElement("article");
            const avance = Math.min(100, (meta.monto_actual / meta.monto_objetivo) * 100);
            elemento.innerHTML = `<strong></strong><span></span><div class="meta-progreso"><i></i></div>`;
            elemento.querySelector("strong").textContent = meta.nombre;
            elemento.querySelector("span").textContent = `C$ ${Number(meta.monto_actual).toLocaleString("es-NI")} de C$ ${Number(meta.monto_objetivo).toLocaleString("es-NI")} · ${avance.toFixed(0)}%`;
            elemento.querySelector("i").style.width = `${avance}%`;
            lista.appendChild(elemento);
        });
    } catch (error) {
        lista.innerHTML = "<p>Inicia sesión desde el servidor para consultar tus metas.</p>";
    }
}

async function guardarMeta(evento) {
    evento.preventDefault();
    const estado = document.getElementById("estadoMeta");
    try {
        await solicitarApi("/api/metas", {
            method: "POST",
            body: JSON.stringify({
                nombre: document.getElementById("metaNombre").value,
                montoObjetivo: document.getElementById("metaObjetivo").value,
                fechaObjetivo: document.getElementById("metaFecha").value
            })
        });
        document.getElementById("formularioMeta").reset();
        estado.textContent = "Meta guardada";
        cargarMetas();
    } catch (error) {
        estado.textContent = error.message;
    }
}

const fondoClave = () => `asvifFondoEmergencia-${obtenerSesion()?.usuario || "local"}`;
const fechaClave = (fecha) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
const fechaFondo = (valor) => new Date(`${String(valor).slice(0, 10)}T00:00:00`);
let fondo = { saldo: 0, objetivo: 0, movimientos: [] };
let mesFondo = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let diaFondoSeleccionado = null;

function cargarFondo() {
    try {
        const guardado = JSON.parse(localStorage.getItem(fondoClave()) || "null");
        if (guardado && Array.isArray(guardado.movimientos)) fondo = { saldo: Number(guardado.saldo) || 0, objetivo: Number(guardado.objetivo) || 0, movimientos: guardado.movimientos };
    } catch (error) {
        localStorage.removeItem(fondoClave());
    }
}

function guardarFondo() {
    localStorage.setItem(fondoClave(), JSON.stringify(fondo));
}

function mostrarAlarmaFondo(titulo, texto) {
    const alarma = document.getElementById("alarma-fondo");
    document.getElementById("alarma-fondo-titulo").textContent = titulo;
    document.getElementById("alarma-fondo-texto").textContent = texto;
    alarma.hidden = false;
    window.requestAnimationFrame(() => alarma.classList.add("visible"));
}

function renderizarFondo() {
    const moneda = (valor) => `C$ ${Number(valor).toLocaleString("es-NI", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const avance = fondo.objetivo > 0 ? Math.min(100, (fondo.saldo / fondo.objetivo) * 100) : 0;
    document.getElementById("fondo-saldo").textContent = moneda(fondo.saldo);
    document.getElementById("fondo-meta").textContent = moneda(fondo.objetivo);
    document.getElementById("fondo-avance").textContent = `${avance.toFixed(0)}%`;
    document.getElementById("fondo-progreso-barra").style.width = `${avance}%`;
    document.getElementById("fondoObjetivo").value = fondo.objetivo || "";
    renderizarCalendarioFondo();
    renderizarTablaFondo();
}

function renderizarTablaFondo() {
    const tabla = document.getElementById("tablaMovimientosFondo");
    const movimientos = [...fondo.movimientos].sort((a, b) => b.fecha.localeCompare(a.fecha));
    let saldo = 0;
    const saldos = new Map();
    [...fondo.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha)).forEach((movimiento) => {
        saldo += movimiento.tipo === "ingreso" ? Number(movimiento.monto) : -Number(movimiento.monto);
        saldos.set(movimiento, saldo);
    });
    document.getElementById("totalMovimientosFondo").textContent = `${movimientos.length} movimiento${movimientos.length === 1 ? "" : "s"}`;
    tabla.innerHTML = movimientos.length ? "" : '<tr><td colspan="4">Aún no hay movimientos.</td></tr>';
    movimientos.forEach((movimiento) => {
        const fila = document.createElement("tr");
        fila.innerHTML = `<td>${movimiento.fecha}</td><td><span class="tipo-movimiento ${movimiento.tipo}"><i class="fa-solid ${movimiento.tipo === "ingreso" ? "fa-arrow-trend-up" : "fa-arrow-trend-down"}"></i>${movimiento.tipo === "ingreso" ? "Ingreso" : "Retiro"}</span></td><td class="${movimiento.tipo}">${movimiento.tipo === "ingreso" ? "+" : "-"} C$ ${Number(movimiento.monto).toLocaleString("es-NI", { minimumFractionDigits: 2 })}</td><td>C$ ${Number(saldos.get(movimiento)).toLocaleString("es-NI", { minimumFractionDigits: 2 })}</td>`;
        tabla.append(fila);
    });
}

function renderizarDetalleFondo(fecha, movimientos) {
    const contenedor = document.getElementById("movimientos-dia");
    contenedor.innerHTML = movimientos.length
        ? `<strong>Movimientos del ${fecha.toLocaleDateString("es-NI", { day: "numeric", month: "long" })}</strong>`
        : "No hay movimientos registrados para este día.";
    movimientos.forEach((movimiento) => {
        const fila = document.createElement("div");
        fila.className = `movimiento-fondo ${movimiento.tipo}`;
        fila.innerHTML = `<i class="fa-solid ${movimiento.tipo === "ingreso" ? "fa-arrow-trend-up" : "fa-arrow-trend-down"}"></i><span>${movimiento.tipo === "ingreso" ? "Ingreso al fondo" : "Retiro del fondo"}<small> · ${movimiento.fecha}</small></span><strong>${movimiento.tipo === "ingreso" ? "+" : "-"} C$ ${Number(movimiento.monto).toLocaleString("es-NI", { minimumFractionDigits: 2 })}</strong>`;
        contenedor.append(fila);
    });
}

function renderizarCalendarioFondo() {
    const calendario = document.getElementById("calendario-fondo");
    const pagos = new Map();
    fondo.movimientos.forEach((movimiento) => {
        if (!pagos.has(movimiento.fecha)) pagos.set(movimiento.fecha, []);
        pagos.get(movimiento.fecha).push(movimiento);
    });
    const diasMes = new Date(mesFondo.getFullYear(), mesFondo.getMonth() + 1, 0).getDate();
    const primerDia = mesFondo.getDay();
    document.getElementById("fondo-mes-visible").textContent = mesFondo.toLocaleDateString("es-NI", { month: "long", year: "numeric" });
    calendario.innerHTML = "";
    ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].forEach((dia) => {
        const encabezado = document.createElement("span");
        encabezado.className = "dia-semana-ahorro";
        encabezado.textContent = dia;
        calendario.append(encabezado);
    });
    for (let i = 0; i < primerDia; i++) calendario.append(Object.assign(document.createElement("span"), { className: "dia-fondo vacio" }));
    for (let dia = 1; dia <= diasMes; dia++) {
        const fecha = new Date(mesFondo.getFullYear(), mesFondo.getMonth(), dia);
        const clave = fechaClave(fecha);
        const movimientos = pagos.get(clave) || [];
        const boton = document.createElement("button");
        boton.type = "button";
        boton.className = `dia-fondo${clave === diaFondoSeleccionado ? " seleccionado" : ""}${movimientos.some((movimiento) => movimiento.tipo === "ingreso") ? " ingreso" : ""}${movimientos.some((movimiento) => movimiento.tipo === "retiro") ? " retiro" : ""}`;
        boton.textContent = dia;
        boton.addEventListener("click", () => { diaFondoSeleccionado = clave; renderizarDetalleFondo(fecha, movimientos); renderizarCalendarioFondo(); });
        calendario.append(boton);
    }
}

function registrarMovimientoFondo(evento) {
    evento.preventDefault();
    const monto = Number(document.getElementById("fondoMonto").value);
    const tipo = document.getElementById("fondoTipo").value;
    const objetivo = Number(document.getElementById("fondoObjetivo").value) || 0;
    const mensaje = document.getElementById("fondo-mensaje");
    if (!Number.isFinite(monto) || monto <= 0 || !Number.isFinite(objetivo) || objetivo < 0) {
        mensaje.textContent = "Ingresa un monto válido.";
        return;
    }
    if (tipo === "retiro" && monto > fondo.saldo) {
        mensaje.textContent = "No puedes retirar más de lo que tienes ahorrado.";
        return;
    }
    fondo.objetivo = objetivo;
    fondo.saldo = Math.max(0, fondo.saldo + (tipo === "ingreso" ? monto : -monto));
    fondo.movimientos.push({ tipo, monto, fecha: fechaClave(new Date()) });
    guardarFondo();
    document.getElementById("formularioFondo").reset();
    document.getElementById("fondoObjetivo").value = fondo.objetivo || "";
    mensaje.textContent = tipo === "ingreso" ? "Tu ahorro creció. ¡Cada aporte cuenta!" : "Retiro registrado correctamente.";
    const alcancia = document.getElementById("alcancia-visual");
    alcancia.classList.remove("animar");
    window.requestAnimationFrame(() => alcancia.classList.add("animar"));
    window.setTimeout(() => alcancia.classList.remove("animar"), 750);
    mostrarAlarmaFondo(tipo === "ingreso" ? "¡Aporte guardado!" : "Retiro registrado", tipo === "ingreso" ? `Sumaste ${monto.toLocaleString("es-NI", { style: "currency", currency: "NIO" })} a tu fondo.` : `Retiraste ${monto.toLocaleString("es-NI", { style: "currency", currency: "NIO" })} de tu fondo.`);
    renderizarFondo();
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("formularioMeta")?.addEventListener("submit", guardarMeta);
    cargarFondo();
    renderizarFondo();
    document.getElementById("formularioFondo").addEventListener("submit", registrarMovimientoFondo);
    document.getElementById("fondo-mes-anterior").addEventListener("click", () => { mesFondo.setMonth(mesFondo.getMonth() - 1); renderizarCalendarioFondo(); });
    document.getElementById("fondo-mes-siguiente").addEventListener("click", () => { mesFondo.setMonth(mesFondo.getMonth() + 1); renderizarCalendarioFondo(); });
    document.getElementById("cerrar-alarma-fondo").addEventListener("click", () => {
        const alarma = document.getElementById("alarma-fondo");
        alarma.classList.remove("visible");
        window.setTimeout(() => { alarma.hidden = true; }, 220);
    });
    cargarMetas();
    const datos = obtenerDatosUsuario("ahorro", null);
    if (datos && document.getElementById("formularioAhorro")) {
        document.getElementById("ahorro").value = datos.ahorroMensual;
        document.getElementById("interes").value = datos.interesMensual * 100;
        document.getElementById("tiempo").value = datos.meses;
        generarTabla();
    }
});
