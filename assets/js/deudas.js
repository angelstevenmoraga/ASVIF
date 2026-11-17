document.addEventListener("DOMContentLoaded", async () => {
    if (!haySesion()) { window.location.href = "login.html"; return; }
    const lista = document.getElementById("lista-deudas");
    const formulario = document.getElementById("form-deuda");
    const mensaje = document.getElementById("mensaje-deuda");
    const calendario = document.getElementById("calendario");
    const mesVisible = document.getElementById("mes-visible");
    const detalleCalendario = document.getElementById("calendario-detalle");
    const pagosDelDia = document.getElementById("pagos-del-dia");
    const contador = document.getElementById("contador-deudas");
    const alarmaCuota = document.getElementById("alarma-cuota");
    const cerrarAlarma = document.getElementById("cerrar-alarma-cuota");
    let deudasActuales = [];
    let mesCalendario = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    let diaSeleccionado = null;
    let deudaEnEdicion = null;
    const estadosPagos = new Map();

    const mostrarAlarma = () => {
        alarmaCuota.hidden = false;
        window.requestAnimationFrame(() => alarmaCuota.classList.add("visible"));
    };
    cerrarAlarma.addEventListener("click", () => {
        alarmaCuota.classList.remove("visible");
        window.setTimeout(() => { alarmaCuota.hidden = true; }, 220);
    });

    const claveFecha = (fecha) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
    const fechaLocal = (valor) => {
        const fechaTexto = String(valor || "").slice(0, 10);
        return new Date(`${fechaTexto}T00:00:00`);
    };
    const avanzarFecha = (fecha, frecuencia) => {
        const siguiente = new Date(fecha);
        if (frecuencia === "semanal") siguiente.setDate(siguiente.getDate() + 7);
        else if (frecuencia === "quincenal") siguiente.setDate(siguiente.getDate() + 14);
        else {
            const dia = siguiente.getDate();
            siguiente.setDate(1);
            siguiente.setMonth(siguiente.getMonth() + 1);
            siguiente.setDate(Math.min(dia, new Date(siguiente.getFullYear(), siguiente.getMonth() + 1, 0).getDate()));
        }
        return siguiente;
    };
    const pagosDelMes = () => {
        const inicio = new Date(mesCalendario.getFullYear(), mesCalendario.getMonth(), 1);
        const fin = new Date(mesCalendario.getFullYear(), mesCalendario.getMonth() + 1, 0);
        const pagos = new Map();
        deudasActuales.forEach((deuda) => {
            let fecha = fechaLocal(deuda.fecha_inicio);
            while (fecha <= fin) {
                if (fecha >= inicio) {
                    const clave = claveFecha(fecha);
                    if (!pagos.has(clave)) pagos.set(clave, []);
                    pagos.get(clave).push(deuda);
                }
                fecha = avanzarFecha(fecha, deuda.frecuencia);
            }
        });
        return pagos;
    };
    const renderizarCalendario = () => {
        const pagos = pagosDelMes();
        const hoy = claveFecha(new Date());
        const primerDia = new Date(mesCalendario).getDay();
        const diasMes = new Date(mesCalendario.getFullYear(), mesCalendario.getMonth() + 1, 0).getDate();
        mesVisible.textContent = mesCalendario.toLocaleDateString("es-NI", { month: "long", year: "numeric" });
        calendario.innerHTML = "";
        ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].forEach((dia) => {
            const encabezado = document.createElement("span");
            encabezado.className = "dia-semana";
            encabezado.textContent = dia;
            calendario.append(encabezado);
        });
        for (let i = 0; i < primerDia; i++) calendario.append(Object.assign(document.createElement("span"), { className: "dia-calendario vacio" }));
        for (let dia = 1; dia <= diasMes; dia++) {
            const fecha = new Date(mesCalendario.getFullYear(), mesCalendario.getMonth(), dia);
            const clave = claveFecha(fecha);
            const boton = document.createElement("button");
            boton.type = "button";
            boton.className = `dia-calendario${clave === hoy ? " hoy" : ""}${clave === diaSeleccionado ? " seleccionado" : ""}`;
            boton.innerHTML = `<span>${dia}</span>${pagos.has(clave) ? `<b class="cantidad-pagos">${pagos.get(clave).length}</b><i class="punto-pago" aria-label="Tiene pagos programados"></i>` : ""}`;
            boton.addEventListener("click", () => {
                diaSeleccionado = clave;
                const pagosDia = pagos.get(clave) || [];
                renderizarDetalleDia(fecha, pagosDia);
                renderizarCalendario();
            });
            calendario.append(boton);
        }
    };
    const renderizarDetalleDia = (fecha, pagos) => {
        detalleCalendario.textContent = pagos.length
            ? `Pagos del ${fecha.toLocaleDateString("es-NI", { day: "numeric", month: "long" })}`
            : "No hay pagos programados para este día.";
        pagosDelDia.innerHTML = "";
        pagos.forEach((pago) => {
            const clave = `${pago.id}-${claveFecha(fecha)}`;
            const realizado = estadosPagos.get(clave) === true;
            const tarjeta = document.createElement("article");
            tarjeta.className = `pago-dia-card${realizado ? " realizado" : ""}`;
            tarjeta.innerHTML = `<span class="pago-dia-icono"><i class="fa-solid ${realizado ? "fa-check" : "fa-calendar-day"}"></i></span><div class="pago-dia-info"><strong></strong><small></small></div><button type="button" class="confirmar-pago">${realizado ? "Realizado" : "Marcar realizado"}</button>`;
            tarjeta.querySelector("strong").textContent = pago.nombre;
            tarjeta.querySelector("small").textContent = `C$ ${Number(pago.cuota).toLocaleString("es-NI")} · ${pago.frecuencia}`;
            tarjeta.querySelector("button").addEventListener("click", () => {
                estadosPagos.set(clave, !realizado);
                renderizarDetalleDia(fecha, pagos);
                renderizarCalendario();
            });
            pagosDelDia.append(tarjeta);
        });
    };
    const fechaSiguiente = (fecha, frecuencia, hoy) => {
        const siguiente = fechaLocal(fecha);
        while (siguiente < hoy) {
            const anterior = siguiente.getTime();
            siguiente.setTime(avanzarFecha(siguiente, frecuencia).getTime());
            if (siguiente.getTime() <= anterior) break;
        }
        return siguiente;
    };
    const formatoFecha = (fecha) => Number.isNaN(fecha.getTime())
        ? "Fecha no disponible"
        : fecha.toLocaleDateString("es-NI", { day: "numeric", month: "long", year: "numeric" });
    const proximasFechas = (deuda, cantidad = 6) => {
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        const fechas = [];
        let fecha = fechaSiguiente(deuda.fecha_inicio, deuda.frecuencia, hoy);
        for (let i = 0; i < cantidad; i++) {
            fechas.push(new Date(fecha));
            fecha = avanzarFecha(fecha, deuda.frecuencia);
        }
        return fechas;
    };
    const limpiarEdicion = () => {
        deudaEnEdicion = null;
        formulario.reset();
        document.getElementById("deuda-saldo").disabled = false;
        document.getElementById("guardar-deuda").textContent = "Guardar deuda";
        document.getElementById("cancelar-edicion").hidden = true;
    };
    const iniciarEdicion = (deuda) => {
        deudaEnEdicion = deuda.id;
        document.getElementById("deuda-nombre").value = deuda.nombre;
        document.getElementById("deuda-saldo").value = deuda.saldo_inicial;
        document.getElementById("deuda-cuota").value = deuda.cuota;
        document.getElementById("deuda-fecha").value = String(deuda.fecha_inicio).slice(0, 10);
        document.getElementById("deuda-frecuencia").value = deuda.frecuencia;
        document.getElementById("deuda-recordatorio").value = deuda.dias_recordatorio;
        document.getElementById("deuda-saldo").disabled = true;
        document.getElementById("guardar-deuda").textContent = "Guardar cambios";
        document.getElementById("cancelar-edicion").hidden = false;
        formulario.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    const renderizar = (deudas) => {
        deudasActuales = deudas;
        contador.textContent = `${deudas.length} compromiso${deudas.length === 1 ? "" : "s"}`;
        renderizarCalendario();
        const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        lista.innerHTML = deudas.length ? "" : "<p>Aún no tienes deudas registradas.</p>";
        deudas.forEach((deuda) => {
            const fecha = fechaSiguiente(deuda.fecha_inicio, deuda.frecuencia, hoy);
            const dias = Math.ceil((fecha - hoy) / 86400000);
            const alerta = dias === 0
                ? "Cuota vence hoy: registra el abono"
                : dias <= Number(deuda.dias_recordatorio)
                    ? `Recordatorio: abona en ${dias} día${dias === 1 ? "" : "s"}`
                    : `Próxima cuota en ${dias} día${dias === 1 ? "" : "s"}`;
            const tarjeta = document.createElement("article");
            tarjeta.className = "deuda-card";
            const fechas = proximasFechas(deuda);
            tarjeta.innerHTML = `<h3>${escapar(deuda.nombre)}</h3><p class="proximo-pago"><i class="fa-solid fa-calendar-day"></i><span>Próximo día de pago<br><strong>${formatoFecha(fecha)}</strong></span></p><details class="lista-fechas"><summary>Ver días de pago</summary><ul>${fechas.map((fechaProgramada) => `<li>${formatoFecha(fechaProgramada)}</li>`).join("")}</ul></details><div class="deuda-meta"><span>Saldo: ${Number(deuda.saldo_pendiente).toFixed(2)}</span><span>Cuota: ${Number(deuda.cuota).toFixed(2)}</span><span>${deuda.frecuencia}</span></div><div class="deuda-alerta">${alerta}</div><form class="abono-form" data-id="${deuda.id}"><label>Registrar abono<input name="monto" type="number" min="0.01" max="${deuda.saldo_pendiente}" step="0.01" required></label><button type="submit">Abonar</button></form><div class="deuda-acciones"><button type="button" class="editar-deuda"><i class="fa-solid fa-pen"></i> Editar</button><button type="button" class="eliminar-deuda"><i class="fa-solid fa-trash"></i> Eliminar</button></div>`;
            tarjeta.querySelector(".editar-deuda").addEventListener("click", () => iniciarEdicion(deuda));
            tarjeta.querySelector(".eliminar-deuda").addEventListener("click", async () => {
                if (!window.confirm(`¿Eliminar el compromiso "${deuda.nombre}"?`)) return;
                try { await solicitarApi(`/api/deudas/${deuda.id}`, { method: "DELETE" }); if (deudaEnEdicion === deuda.id) limpiarEdicion(); mensaje.textContent = "Compromiso eliminado."; await cargar(); } catch (error) { mensaje.textContent = error.message; }
            });
            tarjeta.querySelector("form").addEventListener("submit", async (evento) => {
                evento.preventDefault();
                try { await solicitarApi(`/api/deudas/${deuda.id}/abonos`, { method: "POST", body: JSON.stringify({ monto: evento.target.monto.value }) }); await cargar(); } catch (error) { mensaje.textContent = error.message; }
            });
            lista.append(tarjeta);
        });
    };
    const escapar = (valor) => { const span = document.createElement("span"); span.textContent = valor; return span.innerHTML; };
    const cargar = async () => { const datos = await solicitarApi("/api/deudas"); renderizar(datos.deudas); };
    document.getElementById("mes-anterior").addEventListener("click", () => { mesCalendario.setMonth(mesCalendario.getMonth() - 1); renderizarCalendario(); });
    document.getElementById("mes-siguiente").addEventListener("click", () => { mesCalendario.setMonth(mesCalendario.getMonth() + 1); renderizarCalendario(); });
    document.getElementById("cancelar-edicion").addEventListener("click", limpiarEdicion);
    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault(); mensaje.textContent = "";
        const datos = { nombre: document.getElementById("deuda-nombre").value, saldoInicial: document.getElementById("deuda-saldo").value, cuota: document.getElementById("deuda-cuota").value, fechaInicio: document.getElementById("deuda-fecha").value, frecuencia: document.getElementById("deuda-frecuencia").value, diasRecordatorio: document.getElementById("deuda-recordatorio").value };
        try {
            if (deudaEnEdicion) {
                await solicitarApi(`/api/deudas/${deudaEnEdicion}`, { method: "PUT", body: JSON.stringify(datos) });
                mensaje.textContent = "Cambios guardados.";
            } else {
                await solicitarApi("/api/deudas", { method: "POST", body: JSON.stringify(datos) });
                mensaje.textContent = "Deuda guardada.";
                mostrarAlarma();
            }
            limpiarEdicion();
            await cargar();
        } catch (error) { mensaje.textContent = error.message; }
    });
    try { await cargar(); } catch (error) { lista.textContent = error.message; }
});
