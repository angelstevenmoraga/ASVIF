require("dotenv").config();

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { Resend } = require("resend");
const database = require("./db");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;
const scrypt = promisify(crypto.scrypt);
const sessions = new Map();
const SUPPORTED_CURRENCIES = new Set(["USD", "MXN", "GTQ", "HNL", "NIO", "CRC", "PAB", "COP", "VES", "PEN", "BOB", "PYG", "ARS", "CLP", "BRL", "UYU", "BZD", "CUP"]);
function normalizeUsernameBase(name) {
    return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function generateUsername(name) {
    const base = normalizeUsernameBase(name).slice(0, 27);
    if (base.length < 3) throw new Error("El nombre no permite generar un usuario válido.");
    for (let attempt = 0; attempt < 20; attempt += 1) {
        const suffix = crypto.randomInt(100, 1000).toString();
        const usuario = `${base}${suffix}`;
        if (!await database.get("SELECT id FROM usuarios WHERE usuario = ?", [usuario])) return usuario;
    }
    throw new Error("No fue posible generar un usuario disponible.");
}

function sendJson(response, status, body) {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(body));
}

function readJson(request) {
    return new Promise((resolve, reject) => {
        let content = "";
        request.on("data", (chunk) => {
            content += chunk;
            if (content.length > 100000) request.destroy();
        });
        request.on("end", () => {
            try {
                resolve(content ? JSON.parse(content) : {});
            } catch (error) {
                reject(error);
            }
        });
        request.on("error", reject);
    });
}

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

async function sendRecoveryEmail(user, code) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
        throw new Error("RESEND_API_KEY y RESEND_FROM_EMAIL son obligatorias.");
    }

    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({
            from,
            to: [user.correo],
            subject: "Código para recuperar tu cuenta de ASVIF",
            html: `
                <p>Hola, ${user.nombre}.</p>
                <p>Recibimos una solicitud para cambiar la contraseña de tu cuenta.</p>
                <p>Tu código de verificación es:</p>
                <p style="font-size: 28px; font-weight: bold; letter-spacing: 8px;">${code}</p>
                <p>El código vence en 15 minutos y solo puede usarse una vez. Si no solicitaste este cambio, puedes ignorar este mensaje.</p>
            `
    });

    if (error) throw new Error(`Resend rechazó el correo: ${error.message}`);
}

async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derivedKey = await scrypt(password, salt, 64);
    return `${salt}:${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
    const [salt, hash] = storedHash.split(":");
    if (!salt || !hash) return false;
    const derivedKey = await scrypt(password, salt, 64);
    return crypto.timingSafeEqual(Buffer.from(hash, "hex"), derivedKey);
}

function readCookie(request, name) {
    const cookies = request.headers.cookie || "";
    const match = cookies.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
    return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

async function setSession(response, userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
    await database.run("INSERT INTO sesiones (token_hash, usuario_id, expira_en) VALUES (?, ?, ?)", [tokenHash, userId, expiresAt]);
    response.setHeader("Set-Cookie", `asvif_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`);
}

async function getCurrentUser(request) {
    const token = readCookie(request, "asvif_session");
    if (!token) return null;
    const session = await database.get(`
        SELECT usuarios.id, usuarios.nombre, usuarios.usuario, usuarios.correo, usuarios.telefono, usuarios.nacionalidad,
               usuarios.profesion, usuarios.salario_local, usuarios.moneda_local, usuarios.salario_usd,
               usuarios.ingreso_recurrente, usuarios.frecuencia_pago, usuarios.dia_pago_nomina
        FROM sesiones JOIN usuarios ON usuarios.id = sesiones.usuario_id
        WHERE sesiones.token_hash = ? AND sesiones.expira_en > NOW()
    `, [hashToken(token)]);
    return session || null;
}

async function requireUser(request, response) {
    const user = await getCurrentUser(request);
    if (!user) sendJson(response, 401, { error: "Sesión no válida." });
    return user;
}

async function handleApi(request, response, pathname) {
    if (request.method === "GET" && pathname === "/api/paises") {
        const paises = await database.all("SELECT id, nombre FROM paises ORDER BY nombre");
        return sendJson(response, 200, { paises });
    }

    if (request.method === "POST" && pathname === "/api/auth/register") {
        const body = await readJson(request);
        const fields = ["nombre", "correo", "telefono", "password"];
        if (fields.some((field) => typeof body[field] !== "string" || !body[field].trim())) {
            return sendJson(response, 400, { error: "Todos los campos son obligatorios." });
        }
        if (!/^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s'-]{2,80}$/.test(body.nombre.trim())) {
            return sendJson(response, 400, { error: "El nombre solo puede contener letras y espacios." });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.correo.trim())) {
            return sendJson(response, 400, { error: "Escribe un correo electrónico válido." });
        }
        if (!/^[+]?[0-9][0-9\s().-]{6,19}$/.test(body.telefono.trim())) {
            return sendJson(response, 400, { error: "El número de teléfono no es válido." });
        }
        if (body.password.length < 8 || body.password.length > 72 || !/[A-Za-z]/.test(body.password) || !/\d/.test(body.password)) {
            return sendJson(response, 400, { error: "La contraseña debe tener 8-72 caracteres, una letra y un número." });
        }
        try {
            const passwordHash = await hashPassword(body.password);
            const usuario = await generateUsername(body.nombre.trim());
            const result = await database.run(`
                INSERT INTO usuarios (nombre, usuario, correo, telefono, password_hash)
                VALUES (?, ?, ?, ?, ?)
                RETURNING id
            `, [body.nombre.trim(), usuario, body.correo.trim().toLowerCase(), body.telefono.trim(), passwordHash]);
            return sendJson(response, 201, { id: result.recordset[0].id, usuario, mensaje: "Cuenta creada." });
        } catch (error) {
            if (String(error.message).includes("UNIQUE")) return sendJson(response, 409, { error: "El usuario o correo ya está registrado." });
            throw error;
        }
    }

    if (request.method === "POST" && pathname === "/api/auth/login") {
        const body = await readJson(request);
        const identificador = String(body.usuario || "").trim().toLowerCase();
        const user = await database.get(
            "SELECT * FROM usuarios WHERE LOWER(usuario) = ? OR LOWER(correo) = ?",
            [identificador, identificador]
        );
        if (!user || !(await verifyPassword(String(body.password || ""), user.password_hash))) {
            return sendJson(response, 401, { error: "Usuario o contraseña incorrectos." });
        }
        await setSession(response, user.id);
        return sendJson(response, 200, {
            usuario: {
                nombre: user.nombre, usuario: user.usuario, correo: user.correo,
                perfilCompleto: user.usuario === "admin" || Boolean(user.profesion && user.salario_local && user.moneda_local)
                , ingresoRecurrente: user.ingreso_recurrente
            }
        });
    }

    if (request.method === "PUT" && pathname === "/api/auth/onboarding") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const profesion = String(body.profesion || "").trim();
        const salario = Number(body.salario);
        const moneda = String(body.moneda || "").trim().toUpperCase();
        if (!/^[\p{L}\p{N}][\p{L}\p{N}\s&.'-]{1,119}$/u.test(profesion) || !moneda ||
            !SUPPORTED_CURRENCIES.has(moneda) ||
            !Number.isFinite(salario) || salario <= 0 || salario > 100000000000) {
            return sendJson(response, 400, { error: "Completa una profesión válida y un salario mayor que cero." });
        }
        let tasa;
        try {
            const tasaResponse = await fetch(`https://open.er-api.com/v6/latest/${moneda}`);
            const tasas = await tasaResponse.json();
            tasa = Number(tasas?.rates?.USD);
            if (!tasaResponse.ok || !Number.isFinite(tasa) || tasa <= 0) throw new Error("Tipo de cambio no disponible.");
        } catch (error) {
            console.error("No se pudo consultar el tipo de cambio:", error);
            return sendJson(response, 503, { error: "No se pudo consultar el tipo de cambio. Inténtalo nuevamente." });
        }
        const salarioUsd = Math.round(salario * tasa * 100) / 100;
        await database.run(
            "UPDATE usuarios SET profesion = ?, salario_local = ?, moneda_local = ?, salario_usd = ? WHERE id = ?",
            [profesion, salario, moneda, salarioUsd, user.id]
        );
        return sendJson(response, 200, { correcto: true, moneda, salarioLocal: salario, salarioUsd });
    }

    if (request.method === "POST" && pathname === "/api/auth/recovery/request") {
        const body = await readJson(request);
        const correo = String(body.correo || "").trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) {
            return sendJson(response, 400, { error: "Escribe un correo electrónico válido." });
        }
        if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
            return sendJson(response, 503, { error: "La recuperación no está configurada en el servidor." });
        }
        const user = await database.get("SELECT id, nombre, correo FROM usuarios WHERE LOWER(correo) = ?", [correo]);
        if (user) {
            const code = crypto.randomInt(100000, 1000000).toString();
            await database.run("DELETE FROM tokens_recuperacion WHERE usuario_id = ?", [user.id]);
            await database.run(
                "INSERT INTO tokens_recuperacion (token_hash, usuario_id, expira_en) VALUES (?, ?, ?)",
                [hashToken(code), user.id, new Date(Date.now() + 15 * 60 * 1000).toISOString()]
            );
            try {
                await sendRecoveryEmail(user, code);
            } catch (error) {
                await database.run("DELETE FROM tokens_recuperacion WHERE usuario_id = ?", [user.id]);
                console.error("No se pudo enviar el correo de recuperación:", error);
                return sendJson(response, 503, { error: "No se pudo enviar el correo de recuperación. Inténtalo nuevamente." });
            }
        }
        return sendJson(response, 200, { mensaje: "Si el correo está registrado, recibirás instrucciones." });
    }

    if (request.method === "POST" && pathname === "/api/auth/recovery/reset") {
        const body = await readJson(request);
        const correo = String(body.correo || "").trim().toLowerCase();
        const code = String(body.codigo || "").trim();
        const password = String(body.password || "");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo) || !/^\d{6}$/.test(code) ||
            password.length < 8 || password.length > 72 ||
            !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
            return sendJson(response, 400, { error: "El correo, el código o la contraseña no son válidos." });
        }
        const recovery = await database.get(
            `SELECT tokens_recuperacion.token_hash, tokens_recuperacion.usuario_id
             FROM tokens_recuperacion
             JOIN usuarios ON usuarios.id = tokens_recuperacion.usuario_id
             WHERE LOWER(usuarios.correo) = ? AND tokens_recuperacion.expira_en > NOW()
             AND tokens_recuperacion.intentos < 5`,
            [correo]
        );
        if (!recovery) return sendJson(response, 400, { error: "El código no es válido o ya expiró." });
        if (recovery.token_hash !== hashToken(code)) {
            await database.run("UPDATE tokens_recuperacion SET intentos = intentos + 1 WHERE token_hash = ?", [recovery.token_hash]);
            return sendJson(response, 400, { error: "El código no es válido o ya expiró." });
        }
        await database.run("UPDATE usuarios SET password_hash = ? WHERE id = ?", [await hashPassword(password), recovery.usuario_id]);
        await database.run("DELETE FROM tokens_recuperacion WHERE token_hash = ?", [recovery.token_hash]);
        await database.run("DELETE FROM sesiones WHERE usuario_id = ?", [recovery.usuario_id]);
        return sendJson(response, 200, { mensaje: "Contraseña actualizada." });
    }

    if (request.method === "POST" && pathname === "/api/auth/logout") {
        const token = readCookie(request, "asvif_session");
        if (token) await database.run("DELETE FROM sesiones WHERE token_hash = ?", [hashToken(token)]);
        response.setHeader("Set-Cookie", "asvif_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "GET" && pathname === "/api/auth/me") {
        const user = await requireUser(request, response);
        if (!user) return;
        return sendJson(response, 200, {
            usuario: {
                ...user,
                perfilCompleto: user.usuario === "admin" || Boolean(user.profesion && user.salario_local && user.moneda_local)
            }
        });
    }

    if (request.method === "DELETE" && pathname === "/api/auth/account") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const cuenta = await database.get("SELECT password_hash FROM usuarios WHERE id = ?", [user.id]);
        if (!cuenta || !(await verifyPassword(String(body.password || ""), cuenta.password_hash)) || body.confirmacion !== "ELIMINAR") {
            return sendJson(response, 400, { error: "Confirma la eliminación y escribe ELIMINAR correctamente." });
        }
        await database.run("DELETE FROM usuarios WHERE id = ?", [user.id]);
        response.setHeader("Set-Cookie", "asvif_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "PUT" && pathname === "/api/auth/profile") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const nombre = String(body.nombre || "").trim();
        const telefono = String(body.telefono || "").trim();
        const ingresoRecurrente = body.ingresoRecurrente !== false;
        const frecuenciaPago = String(body.frecuenciaPago || "mensual");
        const diaPagoNomina = Number(body.diaPagoNomina);
        if (nombre.length < 2 || telefono.length < 7 || !["quincenal", "mensual"].includes(frecuenciaPago) || !Number.isInteger(diaPagoNomina) || diaPagoNomina < 1 || diaPagoNomina > 31) {
            return sendJson(response, 400, { error: "Completa los datos del perfil." });
        }
        await database.run("UPDATE usuarios SET nombre = ?, telefono = ?, ingreso_recurrente = ?, frecuencia_pago = ?, dia_pago_nomina = ? WHERE id = ?", [nombre, telefono, ingresoRecurrente, frecuenciaPago, diaPagoNomina, user.id]);
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "POST" && pathname === "/api/finanzas/reiniciar-periodo") {
        const user = await requireUser(request, response);
        if (!user) return;
        const ahora = new Date();
        const dia = Math.min(Number(user.dia_pago_nomina) || 1, new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).getDate());
        let inicio = new Date(ahora.getFullYear(), ahora.getMonth(), dia);
        if (ahora < inicio) inicio = new Date(ahora.getFullYear(), ahora.getMonth() - 1, dia);
        if (user.frecuencia_pago === "quincenal") {
            const segundoPago = new Date(inicio);
            segundoPago.setDate(segundoPago.getDate() + 14);
            if (ahora >= segundoPago) inicio = segundoPago;
        }
        const fechaInicio = `${inicio.getFullYear()}-${String(inicio.getMonth() + 1).padStart(2, "0")}-${String(inicio.getDate()).padStart(2, "0")}`;
        await database.run("DELETE FROM movimientos WHERE usuario_id = ? AND fecha < ?", [user.id, fechaInicio]);
        return sendJson(response, 200, { correcto: true, fechaInicio, frecuencia: user.frecuencia_pago });
    }

    if (request.method === "GET" && pathname === "/api/dashboard/summary") {
        const user = await requireUser(request, response);
        if (!user) return;
        const resumen = await database.get(`
            SELECT
                COALESCE(SUM(CASE WHEN tipo = 'ingreso' THEN monto ELSE 0 END), 0) AS ingresos,
                COALESCE(SUM(CASE WHEN tipo = 'gasto' THEN monto ELSE 0 END), 0) AS gastos,
                COUNT(*) AS movimientos
            FROM movimientos
            WHERE usuario_id = ?
        `, [user.id]);
        const salarioBase = user.salario_local && user.ingreso_recurrente ? Number(user.salario_local) : 0;
        const ingresosRegistrados = Number(resumen.ingresos);
        const gastosRegistrados = Number(resumen.gastos);
        const ingresosTotales = ingresosRegistrados + salarioBase;
        const metas = await database.get(`
            SELECT COUNT(*) AS cantidad,
                COALESCE(SUM(monto_objetivo), 0) AS objetivo,
                COALESCE(SUM(monto_actual), 0) AS ahorrado
            FROM metas_ahorro
            WHERE usuario_id = ?
        `, [user.id]);
        return sendJson(response, 200, {
            ingresos: ingresosTotales,
            gastos: gastosRegistrados,
            saldo: ingresosTotales - gastosRegistrados,
            salarioBase,
            disponibleMensual: salarioBase - gastosRegistrados,
            moneda: user.moneda_local || "USD",
            ingresoRecurrente: Boolean(user.ingreso_recurrente),
            movimientos: resumen.movimientos,
            metas
        });
    }

    if (request.method === "POST" && pathname === "/api/movimientos") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const monto = Number(body.monto);
        if (!['ingreso', 'gasto'].includes(body.tipo) || !String(body.categoria || '').trim() || !Number.isFinite(monto) || monto < 0) {
            return sendJson(response, 400, { error: "El movimiento no es válido." });
        }
        const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.fecha || "")) ? body.fecha : new Date().toISOString().slice(0, 10);
        const descripcion = String(body.descripcion || body.categoria || "").trim().slice(0, 160);
        const categoriaId = Number.isInteger(Number(body.categoriaId)) ? Number(body.categoriaId) : null;
        if (categoriaId && !await database.get("SELECT id FROM categorias_gasto WHERE id = ? AND usuario_id = ? AND activa = TRUE", [categoriaId, user.id])) {
            return sendJson(response, 400, { error: "La categoría no pertenece a tu cuenta." });
        }
        const result = await database.run(`
            INSERT INTO movimientos (usuario_id, tipo, categoria, monto, fecha, descripcion, metodo_pago, notas, comprobante_nombre, categoria_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            RETURNING id
        `, [user.id, body.tipo, String(body.categoria).trim(), monto, fecha, descripcion, String(body.metodoPago || "").trim().slice(0, 40) || null, String(body.notas || "").trim().slice(0, 500) || null, String(body.comprobanteNombre || "").trim().slice(0, 180) || null, categoriaId]);
        return sendJson(response, 201, { id: result.recordset[0].id });
    }

    if (request.method === "GET" && pathname === "/api/categorias-gasto") {
        const user = await requireUser(request, response);
        if (!user) return;
        const cantidad = await database.get("SELECT COUNT(*) AS cantidad FROM categorias_gasto WHERE usuario_id = ?", [user.id]);
        if (Number(cantidad.cantidad) === 0) {
            const iniciales = [["Alimentación", "#e9b949", "fa-utensils"], ["Servicios", "#4b8fa8", "fa-bolt"], ["Transporte", "#8b70b5", "fa-car"], ["Alquiler", "#d78368", "fa-house"], ["Salud", "#5a9b78", "fa-heart-pulse"], ["Entretenimiento", "#c66b9a", "fa-film"]];
            for (const [nombre, color, icono] of iniciales) await database.run("INSERT INTO categorias_gasto (usuario_id, nombre, color, icono) VALUES (?, ?, ?, ?)", [user.id, nombre, color, icono]);
        }
        return sendJson(response, 200, { categorias: await database.all("SELECT id, nombre, color, icono, descripcion, activa FROM categorias_gasto WHERE usuario_id = ? ORDER BY activa DESC, nombre", [user.id]) });
    }

    if (request.method === "POST" && pathname === "/api/categorias-gasto") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const nombre = String(body.nombre || "").trim();
        const color = /^#[0-9a-f]{6}$/i.test(String(body.color || "")) ? body.color : "#2f7568";
        if (!nombre || nombre.length > 80) return sendJson(response, 400, { error: "El nombre de la categoría no es válido." });
        const result = await database.run(`
            INSERT INTO categorias_gasto (usuario_id, nombre, color, icono, descripcion)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (usuario_id, nombre) DO UPDATE SET
                color = EXCLUDED.color,
                icono = EXCLUDED.icono,
                descripcion = EXCLUDED.descripcion,
                activa = TRUE
            RETURNING id
        `, [user.id, nombre, color, String(body.icono || "").trim().slice(0, 50) || null, String(body.descripcion || "").trim().slice(0, 180) || null]);
        return sendJson(response, 201, { id: result.recordset[0].id });
    }

    const categoriaMatch = pathname.match(/^\/api\/categorias-gasto\/(\d+)$/);
    if (request.method === "PUT" && categoriaMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const nombre = String(body.nombre || "").trim();
        const color = /^#[0-9a-f]{6}$/i.test(String(body.color || "")) ? body.color : "#2f7568";
        if (!nombre || nombre.length > 80) return sendJson(response, 400, { error: "La categoría no es válida." });
        await database.run("UPDATE categorias_gasto SET nombre = ?, color = ?, icono = ?, descripcion = ? WHERE id = ? AND usuario_id = ?", [nombre, color, String(body.icono || "").trim().slice(0, 50) || null, String(body.descripcion || "").trim().slice(0, 180) || null, Number(categoriaMatch[1]), user.id]);
        return sendJson(response, 200, { correcto: true });
    }
    if (request.method === "DELETE" && categoriaMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        await database.run("UPDATE categorias_gasto SET activa = FALSE WHERE id = ? AND usuario_id = ?", [Number(categoriaMatch[1]), user.id]);
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "GET" && pathname === "/api/servicios-recurrentes") {
        const user = await requireUser(request, response);
        if (!user) return;
        const servicios = await database.all("SELECT id, nombre, categoria_id, monto, frecuencia, fecha_vencimiento, ultima_confirmacion, activo FROM servicios_recurrentes WHERE usuario_id = ? ORDER BY activo DESC, fecha_vencimiento", [user.id]);
        return sendJson(response, 200, { servicios });
    }
    if (request.method === "POST" && pathname === "/api/servicios-recurrentes") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const nombre = String(body.nombre || "").trim();
        const monto = Number(body.monto);
        const frecuencia = String(body.frecuencia || "");
        const fecha = String(body.fechaVencimiento || "");
        if (!nombre || !Number.isFinite(monto) || monto <= 0 || !["semanal", "quincenal", "mensual"].includes(frecuencia) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return sendJson(response, 400, { error: "Los datos del servicio no son válidos." });
        const result = await database.run("INSERT INTO servicios_recurrentes (usuario_id, nombre, categoria_id, monto, frecuencia, fecha_vencimiento) VALUES (?, ?, ?, ?, ?, ?) RETURNING id", [user.id, nombre, Number(body.categoriaId) || null, monto, frecuencia, fecha]);
        return sendJson(response, 201, { id: result.recordset[0].id });
    }
    const servicioMatch = pathname.match(/^\/api\/servicios-recurrentes\/(\d+)\/confirmar$/);
    if (request.method === "POST" && servicioMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        const servicio = await database.get("SELECT s.*, c.nombre AS categoria FROM servicios_recurrentes s LEFT JOIN categorias_gasto c ON c.id = s.categoria_id WHERE s.id = ? AND s.usuario_id = ? AND s.activo = TRUE", [Number(servicioMatch[1]), user.id]);
        if (!servicio) return sendJson(response, 404, { error: "El servicio no existe." });
        const fecha = new Date().toISOString().slice(0, 10);
        await database.run("INSERT INTO movimientos (usuario_id, tipo, categoria, categoria_id, monto, fecha, descripcion) VALUES (?, 'gasto', ?, ?, ?, ?, ?)", [user.id, servicio.categoria || "Servicios", servicio.categoria_id, servicio.monto, fecha, servicio.nombre]);
        await database.run("UPDATE servicios_recurrentes SET ultima_confirmacion = ? WHERE id = ? AND usuario_id = ?", [fecha, servicio.id, user.id]);
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "PUT" && pathname === "/api/movimientos/snapshot") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const fecha = new Date().toISOString().slice(0, 10);
        const ingresos = Array.isArray(body.ingresos) ? body.ingresos : [];
        const gastos = Array.isArray(body.gastos) ? body.gastos : [];
        const categoriasIngresos = ["Salario", "Acciones", "Otros"];
        const categoriasGastos = ["Alquiler", "Alimento", "Servicios", "Vehículo", "Mantenimiento", "Gasolina", "Ocio"];
        try {
            await database.run("DELETE FROM movimientos WHERE usuario_id = ? AND fecha = ?", [user.id, fecha]);
            // El salario recurrente del perfil ya se suma en /api/dashboard/summary.
            // Solo se persisten aquí ingresos adicionales para evitar duplicarlo.
            for (const [index, monto] of ingresos.entries()) {
                if (index === 0) continue;
                if (Number(monto) > 0) await database.run("INSERT INTO movimientos (usuario_id, tipo, categoria, monto, fecha) VALUES (?, ?, ?, ?, ?)", [user.id, "ingreso", categoriasIngresos[index] || "Otros", Number(monto), fecha]);
            }
            for (const [index, monto] of gastos.entries()) {
                if (Number(monto) > 0) await database.run("INSERT INTO movimientos (usuario_id, tipo, categoria, monto, fecha) VALUES (?, ?, ?, ?, ?)", [user.id, "gasto", categoriasGastos[index] || "Otros", Number(monto), fecha]);
            }
        } catch (error) {
            throw error;
        }
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "POST" && pathname === "/api/metas") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const objetivo = Number(body.montoObjetivo);
        if (!String(body.nombre || "").trim() || !Number.isFinite(objetivo) || objetivo <= 0) {
            return sendJson(response, 400, { error: "La meta no es válida." });
        }
        const result = await database.run(`
            INSERT INTO metas_ahorro (usuario_id, nombre, monto_objetivo, fecha_objetivo)
            VALUES (?, ?, ?, ?)
            RETURNING id
        `, [user.id, String(body.nombre).trim(), objetivo, body.fechaObjetivo || null]);
        return sendJson(response, 201, { id: result.recordset[0].id });
    }

    if (request.method === "GET" && pathname === "/api/movimientos") {
        const user = await requireUser(request, response);
        if (!user) return;
        const movimientos = await database.all("SELECT id, tipo, categoria, categoria_id, monto, fecha, descripcion, metodo_pago, notas, comprobante_nombre FROM movimientos WHERE usuario_id = ? ORDER BY fecha DESC, id DESC", [user.id]);
        return sendJson(response, 200, { movimientos });
    }

    const movimientoMatch = pathname.match(/^\/api\/movimientos\/(\d+)$/);
    if (request.method === "PUT" && movimientoMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const monto = Number(body.monto);
        if (body.tipo !== "gasto" || !String(body.categoria || "").trim() || !Number.isFinite(monto) || monto <= 0) return sendJson(response, 400, { error: "El gasto no es válido." });
        const categoriaId = Number(body.categoriaId) || null;
        if (categoriaId && !await database.get("SELECT id FROM categorias_gasto WHERE id = ? AND usuario_id = ? AND activa = TRUE", [categoriaId, user.id])) return sendJson(response, 400, { error: "La categoría no pertenece a tu cuenta." });
        const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.fecha || "")) ? body.fecha : new Date().toISOString().slice(0, 10);
        await database.run("UPDATE movimientos SET categoria = ?, categoria_id = ?, monto = ?, fecha = ?, descripcion = ?, metodo_pago = ?, notas = ?, comprobante_nombre = ? WHERE id = ? AND usuario_id = ? AND tipo = 'gasto'", [String(body.categoria).trim(), categoriaId, monto, fecha, String(body.descripcion || "").trim().slice(0, 160), String(body.metodoPago || "").trim().slice(0, 40) || null, String(body.notas || "").trim().slice(0, 500) || null, String(body.comprobanteNombre || "").trim().slice(0, 180) || null, Number(movimientoMatch[1]), user.id]);
        return sendJson(response, 200, { correcto: true });
    }
    if (request.method === "DELETE" && movimientoMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        await database.run("DELETE FROM movimientos WHERE id = ? AND usuario_id = ? AND tipo = 'gasto'", [Number(movimientoMatch[1]), user.id]);
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "GET" && pathname === "/api/metas") {
        const user = await requireUser(request, response);
        if (!user) return;
        const metas = await database.all("SELECT id, nombre, monto_objetivo, monto_actual, fecha_objetivo FROM metas_ahorro WHERE usuario_id = ? ORDER BY id DESC", [user.id]);
        return sendJson(response, 200, { metas });
    }

    if (request.method === "GET" && pathname === "/api/deudas") {
        const user = await requireUser(request, response);
        if (!user) return;
        const deudas = await database.all(`
            SELECT id, nombre, saldo_inicial, saldo_pendiente, cuota, fecha_inicio,
                   frecuencia, dias_recordatorio, activa
            FROM deudas WHERE usuario_id = ? AND activa = TRUE ORDER BY fecha_inicio
        `, [user.id]);
        return sendJson(response, 200, { deudas });
    }

    if (request.method === "POST" && pathname === "/api/deudas") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const nombre = String(body.nombre || "").trim();
        const saldo = Number(body.saldoInicial);
        const cuota = Number(body.cuota);
        const frecuencia = String(body.frecuencia || "");
        const fecha = String(body.fechaInicio || "");
        const diasRecordatorio = Number(body.diasRecordatorio ?? 3);
        if (!nombre || nombre.length > 120 || !Number.isFinite(saldo) || saldo <= 0 ||
            !Number.isFinite(cuota) || cuota <= 0 || cuota > saldo ||
            !["semanal", "quincenal", "mensual"].includes(frecuencia) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isInteger(diasRecordatorio) ||
            diasRecordatorio < 0 || diasRecordatorio > 30) {
            return sendJson(response, 400, { error: "Los datos de la deuda no son válidos." });
        }
        const result = await database.run(`
            INSERT INTO deudas (usuario_id, nombre, saldo_inicial, saldo_pendiente, cuota, fecha_inicio, frecuencia, dias_recordatorio)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
        `, [user.id, nombre, saldo, saldo, cuota, fecha, frecuencia, diasRecordatorio]);
        return sendJson(response, 201, { id: result.recordset[0].id });
    }

    const deudaMatch = pathname.match(/^\/api\/deudas\/(\d+)$/);
    if (request.method === "PUT" && deudaMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        const deudaId = Number(deudaMatch[1]);
        const body = await readJson(request);
        const nombre = String(body.nombre || "").trim();
        const cuota = Number(body.cuota);
        const frecuencia = String(body.frecuencia || "");
        const fecha = String(body.fechaInicio || "");
        const diasRecordatorio = Number(body.diasRecordatorio ?? 3);
        const deuda = await database.get("SELECT saldo_pendiente FROM deudas WHERE id = ? AND usuario_id = ? AND activa = TRUE", [deudaId, user.id]);
        if (!deuda || !nombre || nombre.length > 120 || !Number.isFinite(cuota) || cuota <= 0 ||
            cuota > Number(deuda.saldo_pendiente) || !["semanal", "quincenal", "mensual"].includes(frecuencia) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isInteger(diasRecordatorio) ||
            diasRecordatorio < 0 || diasRecordatorio > 30) {
            return sendJson(response, 400, { error: "Los datos del compromiso no son válidos." });
        }
        await database.run(`
            UPDATE deudas SET nombre = ?, cuota = ?, fecha_inicio = ?, frecuencia = ?, dias_recordatorio = ?
            WHERE id = ? AND usuario_id = ? AND activa = TRUE
        `, [nombre, cuota, fecha, frecuencia, diasRecordatorio, deudaId, user.id]);
        return sendJson(response, 200, { correcto: true });
    }

    if (request.method === "DELETE" && deudaMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        const result = await database.run("DELETE FROM deudas WHERE id = ? AND usuario_id = ? RETURNING id", [Number(deudaMatch[1]), user.id]);
        if (!result.recordset.length) return sendJson(response, 404, { error: "El compromiso no existe o ya fue eliminado." });
        return sendJson(response, 200, { correcto: true });
    }

    const abonoMatch = pathname.match(/^\/api\/deudas\/(\d+)\/abonos$/);
    if (request.method === "POST" && abonoMatch) {
        const user = await requireUser(request, response);
        if (!user) return;
        const deudaId = Number(abonoMatch[1]);
        const body = await readJson(request);
        const monto = Number(body.monto);
        const deuda = await database.get("SELECT saldo_pendiente FROM deudas WHERE id = ? AND usuario_id = ? AND activa = TRUE", [deudaId, user.id]);
        if (!deuda || !Number.isFinite(monto) || monto <= 0 || monto > Number(deuda.saldo_pendiente)) {
            return sendJson(response, 400, { error: "El abono no es válido." });
        }
        await database.run("INSERT INTO abonos_deuda (deuda_id, usuario_id, monto, fecha, nota) VALUES (?, ?, ?, ?, ?)", [deudaId, user.id, monto, new Date().toISOString().slice(0, 10), String(body.nota || "").trim() || null]);
        const saldo = Number(deuda.saldo_pendiente) - monto;
        await database.run("UPDATE deudas SET saldo_pendiente = ?, activa = ? WHERE id = ?", [saldo, saldo > 0, deudaId]);
        return sendJson(response, 200, { correcto: true, saldoPendiente: saldo });
    }

    if (request.method === "GET" && pathname === "/api/tarjetas-control") {
        const user = await requireUser(request, response);
        if (!user) return;
        const tarjetas = await database.all(`
            SELECT id, alias, entidad, limite, dia_corte, dia_pago
            FROM tarjetas_control WHERE usuario_id = ? ORDER BY dia_pago, id
        `, [user.id]);
        return sendJson(response, 200, { tarjetas });
    }

    if (request.method === "POST" && pathname === "/api/tarjetas-control") {
        const user = await requireUser(request, response);
        if (!user) return;
        const body = await readJson(request);
        const alias = String(body.alias || "").trim();
        const entidad = String(body.entidad || "").trim() || null;
        const limite = Number(body.limite);
        const diaCorte = Number(body.diaCorte);
        const diaPago = Number(body.diaPago);
        if (!alias || alias.length > 80 || !Number.isFinite(limite) || limite < 0 ||
            !Number.isInteger(diaCorte) || diaCorte < 1 || diaCorte > 31 ||
            !Number.isInteger(diaPago) || diaPago < 1 || diaPago > 31) {
            return sendJson(response, 400, { error: "Los datos de la tarjeta de control no son válidos." });
        }
        const result = await database.run(`
            INSERT INTO tarjetas_control (usuario_id, alias, entidad, limite, dia_corte, dia_pago)
            VALUES (?, ?, ?, ?, ?, ?) RETURNING id
        `, [user.id, alias, entidad, limite, diaCorte, diaPago]);
        return sendJson(response, 201, { id: result.recordset[0].id });
    }

    if (request.method === "DELETE" && pathname.startsWith("/api/tarjetas-control/")) {
        const user = await requireUser(request, response);
        if (!user) return;
        const id = Number(pathname.split("/").pop());
        if (!Number.isInteger(id) || id < 1) return sendJson(response, 400, { error: "Tarjeta no válida." });
        await database.run("DELETE FROM tarjetas_control WHERE id = ? AND usuario_id = ?", [id, user.id]);
        return sendJson(response, 200, { correcto: true });
    }

    sendJson(response, 404, { error: "Ruta no encontrada." });
}

function serveStatic(response, pathname) {
    let filePath = pathname === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, pathname);
    if (!filePath.startsWith(ROOT)) return sendJson(response, 403, { error: "Acceso no permitido." });
    fs.stat(filePath, (error, stats) => {
        if (error || !stats.isFile()) return sendJson(response, 404, { error: "Archivo no encontrado." });
        const extensions = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
        response.writeHead(200, { "Content-Type": `${extensions[path.extname(filePath)] || "application/octet-stream"}; charset=utf-8` });
        fs.createReadStream(filePath).pipe(response);
    });
}

const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    try {
        if (requestUrl.pathname.startsWith("/api/")) await handleApi(request, response, requestUrl.pathname);
        else serveStatic(response, decodeURIComponent(requestUrl.pathname));
    } catch (error) {
        console.error(error);
        if (!response.headersSent) sendJson(response, 500, { error: "Error interno del servidor." });
    }
});

async function ensureDefaultUser() {
    const usuarioDemo = await database.get("SELECT id FROM usuarios WHERE LOWER(usuario) = LOWER(?)", ["admin"]);
    if (usuarioDemo) return;
    await database.run(`
        INSERT INTO usuarios (nombre, usuario, correo, telefono, nacionalidad, profesion, salario_local, moneda_local, salario_usd, password_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id
    `, ["Administrador", "admin", "admin@asvif.local", "00000000", "Nicaragua", "Administrador", 0, "USD", 0, await hashPassword("asvif123")]);
}

database.init()
    .then(() => ensureDefaultUser())
    .then(() => server.listen(PORT, () => console.log(`ASVIF disponible en http://localhost:${PORT}`)))
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
