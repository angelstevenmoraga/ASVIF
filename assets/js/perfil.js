document.addEventListener("DOMContentLoaded", async () => {
    const formulario = document.getElementById("formularioPerfil");
    const mensaje = document.getElementById("mensajePerfil");
    const ingresoRecurrente = document.getElementById("perfilIngresoRecurrente");
    const formularioTarjeta = document.getElementById("formularioTarjeta");
    const listaTarjetas = document.getElementById("listaTarjetas");
    const mensajeTarjeta = document.getElementById("mensajeTarjeta");
    const formularioEliminarCuenta = document.getElementById("formularioEliminarCuenta");
    let graficas = [];
    try {
        const datos = await solicitarApi("/api/auth/me");
        const usuario = datos.usuario;
        document.getElementById("perfilNombre").value = usuario.nombre;
        document.getElementById("perfilCorreo").value = usuario.correo;
        document.getElementById("perfilTelefono").value = usuario.telefono;
        document.getElementById("perfilProfesion").value = usuario.profesion || "No registrada";
        document.getElementById("perfilMoneda").value = usuario.moneda_local || "No registrada";
        const moneda = usuario.moneda_local || "USD";
        document.getElementById("perfilSalario").value = usuario.salario_local
            ? new Intl.NumberFormat("es", { style: "currency", currency: moneda }).format(Number(usuario.salario_local))
            : "No registrado";
        document.getElementById("perfilSalarioUsd").value = usuario.salario_usd
            ? `$${Number(usuario.salario_usd).toFixed(2)} USD`
            : "No registrado";
        ingresoRecurrente.checked = usuario.ingreso_recurrente !== false;
        document.getElementById("perfilFrecuenciaPago").value = usuario.frecuencia_pago || "mensual";
        document.getElementById("perfilDiaPago").value = usuario.dia_pago_nomina || 1;
    } catch (error) {
        mensaje.textContent = "No se pudo cargar el perfil.";
    }

    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        try {
            await solicitarApi("/api/auth/profile", {
                method: "PUT",
                body: JSON.stringify({
                    nombre: document.getElementById("perfilNombre").value,
                    telefono: document.getElementById("perfilTelefono").value,
                    ingresoRecurrente: ingresoRecurrente.checked
                    , frecuenciaPago: document.getElementById("perfilFrecuenciaPago").value
                    , diaPagoNomina: document.getElementById("perfilDiaPago").value
                })
            });
            mensaje.textContent = "Cambios guardados correctamente.";
            const sesion = obtenerSesion();
            if (sesion) {
                sesion.nombre = document.getElementById("perfilNombre").value.trim();
                sessionStorage.setItem("asvifSesion", JSON.stringify(sesion));
            }
        } catch (error) {
            mensaje.textContent = error.message;
        }
    });

    async function cargarControlFinanciero() {
        const [movimientosData, tarjetasData, resumen] = await Promise.all([
            solicitarApi("/api/movimientos"),
            solicitarApi("/api/tarjetas-control"),
            solicitarApi("/api/dashboard/summary")
        ]);
        const movimientos = movimientosData.movimientos;
        const ingresos = Number(resumen.ingresos);
        const gastos = Number(resumen.gastos);
        const dinero = new Intl.NumberFormat("es", {
            style: "currency",
            currency: resumen.moneda || "USD"
        });
        document.getElementById("controlIngresos").textContent = dinero.format(ingresos);
        document.getElementById("controlGastos").textContent = dinero.format(gastos);
        document.getElementById("controlSaldo").textContent = dinero.format(ingresos - gastos);
        const categorias = {};
        movimientos.filter((item) => item.tipo === "gasto").forEach((item) => {
            categorias[item.categoria] = (categorias[item.categoria] || 0) + Number(item.monto);
        });
        if (window.Chart) {
            graficas.forEach((grafica) => grafica.destroy());
            graficas = [new Chart(document.getElementById("graficaBalance"), {
                type: "bar",
                data: { labels: ["Ingresos", "Gastos"], datasets: [{ data: [ingresos, gastos], backgroundColor: ["#2f8f78", "#e9b949"], borderRadius: 8 }] },
                options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
            }), new Chart(document.getElementById("graficaCategorias"), {
                type: "doughnut",
                data: { labels: Object.keys(categorias).length ? Object.keys(categorias) : ["Sin gastos"], datasets: [{ data: Object.values(categorias).length ? Object.values(categorias) : [1], backgroundColor: ["#155e55", "#2f8f78", "#e9b949", "#9ac7b5", "#8aa39c", "#d9b56d"] }] },
                options: { plugins: { legend: { position: "bottom" } } }
            })];
        }
        renderizarTarjetas(tarjetasData.tarjetas);
    }

    function renderizarTarjetas(tarjetas) {
        listaTarjetas.innerHTML = tarjetas.length ? "" : '<p class="vacio">Aún no tienes tarjetas de control registradas.</p>';
        tarjetas.forEach((tarjeta) => {
            const elemento = document.createElement("article");
            elemento.className = "tarjeta-control";
            elemento.innerHTML = `<div><span class="tarjeta-chip"><i class="fa-solid fa-credit-card"></i></span><h3>${escapar(tarjeta.alias)}</h3><small>${escapar(tarjeta.entidad || "Referencia personal")}</small></div><p><strong>Corte:</strong> día ${tarjeta.dia_corte}<br><strong>Pago:</strong> día ${tarjeta.dia_pago}<br><strong>Próximo pago:</strong> ${fechaDelMes(tarjeta.dia_pago)}<br><strong>Límite:</strong> ${dinero.format(Number(tarjeta.limite))}</p><button type="button" class="eliminar-tarjeta" data-id="${tarjeta.id}" aria-label="Eliminar ${escapar(tarjeta.alias)}"><i class="fa-solid fa-trash"></i></button>`;
            listaTarjetas.append(elemento);
        });
    }

    function fechaDelMes(dia) {
        const hoy = new Date();
        let mes = hoy.getMonth();
        let anio = hoy.getFullYear();
        const maximo = new Date(anio, mes + 1, 0).getDate();
        if (hoy.getDate() > Math.min(Number(dia), maximo)) mes += 1;
        if (mes > 11) {
            mes = 0;
            anio += 1;
        }
        const fecha = new Date(anio, mes, Math.min(Number(dia), new Date(anio, mes + 1, 0).getDate()));
        return fecha.toLocaleDateString("es-NI", { day: "2-digit", month: "short", year: "numeric" });
    }

    function escapar(valor) {
        const contenedor = document.createElement("span");
        contenedor.textContent = String(valor);
        return contenedor.innerHTML;
    }

    const dinero = new Intl.NumberFormat("es-NI", { style: "currency", currency: "NIO" });
    formularioTarjeta.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        try {
            await solicitarApi("/api/tarjetas-control", { method: "POST", body: JSON.stringify({
                alias: document.getElementById("tarjetaAlias").value,
                entidad: document.getElementById("tarjetaEntidad").value,
                limite: document.getElementById("tarjetaLimite").value,
                diaCorte: document.getElementById("tarjetaCorte").value,
                diaPago: document.getElementById("tarjetaPago").value
            }) });
            formularioTarjeta.reset();
            mensajeTarjeta.textContent = "Tarjeta de control agregada.";
            await cargarControlFinanciero();
        } catch (error) {
            mensajeTarjeta.textContent = error.message;
        }
    });

    listaTarjetas.addEventListener("click", async (evento) => {
        const boton = evento.target.closest(".eliminar-tarjeta");
        if (!boton) return;
        try {
            await solicitarApi(`/api/tarjetas-control/${boton.dataset.id}`, { method: "DELETE" });
            await cargarControlFinanciero();
        } catch (error) {
            mensajeTarjeta.textContent = error.message;
        }
    });

    formularioEliminarCuenta.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        if (!window.confirm("Esta acción es permanente y no se puede deshacer. ¿Deseas eliminar tu cuenta?")) return;
        const mensaje = document.getElementById("mensajeEliminarCuenta");
        try {
            await solicitarApi("/api/auth/account", {
                method: "DELETE",
                body: JSON.stringify({
                    password: document.getElementById("eliminarPassword").value,
                    confirmacion: document.getElementById("eliminarConfirmacion").value.trim()
                })
            });
            sessionStorage.removeItem("asvifSesion");
            window.location.href = "login.html";
        } catch (error) {
            mensaje.textContent = error.message;
        }
    });

    try {
        await cargarControlFinanciero();
    } catch (error) {
        mensajeTarjeta.textContent = "No se pudo cargar el control financiero.";
    }
});
