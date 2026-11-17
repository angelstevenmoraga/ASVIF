# Informe general de herramientas utilizadas en el desarrollo de ASVIF

**Fecha:** 13 de noviembre de 2026  
**Proyecto:** ASVIF — Asistente Virtual Financiero

## 1. Resumen

ASVIF se ha desarrollado como una aplicación web orientada a la gestión financiera personal. La solución combina un frontend multipágina, un servidor backend ligero, una base de datos PostgreSQL y automatización de entornos de prueba para las solicitudes de cambio.

La arquitectura actual prioriza tecnologías web estándar y una cantidad reducida de dependencias externas. Esto facilita el mantenimiento y la ejecución local, aunque también deja algunas tareas pendientes antes de utilizar la aplicación en un entorno de producción.

## 2. Herramientas y tecnologías principales

### HTML5

HTML se utiliza para construir la estructura de la página principal y de los módulos funcionales, entre ellos:

- Inicio y presentación del sistema.
- Inicio de sesión, registro y recuperación de contraseña.
- Panel principal.
- Ingresos y gastos.
- Ahorro y metas financieras.
- Deudas.
- Punto de equilibrio.
- Perfil y configuración del usuario.
- Conversor de monedas.

La organización por páginas permite separar cada funcionalidad y mantener una estructura clara para el usuario.

### CSS

Los estilos están organizados en archivos específicos dentro de `assets/css/`. Esta separación permite adaptar la presentación visual de cada módulo sin concentrar todo el diseño en un único archivo.

También se utilizan recursos externos para:

- **Google Fonts**, con las familias DM Sans y Manrope.
- **Font Awesome**, para iconos de la interfaz.
- **Flag Icons**, presente como dependencia del proyecto para representar países y banderas.

### JavaScript del navegador

Los archivos de `assets/js/` implementan la interacción de la interfaz. Entre sus responsabilidades están:

- Validación y envío de formularios.
- Actualización dinámica del contenido.
- Menús, modales y navegación.
- Cálculos de ahorro y punto de equilibrio.
- Gestión de movimientos, metas, tarjetas y deudas.
- Comunicación con la API mediante `fetch`.
- Almacenamiento local de ciertos datos de sesión o preferencias.

Para representar información financiera mediante gráficos se utiliza **Chart.js**, cargado desde jsDelivr en las páginas que lo necesitan.

### Node.js

Node.js funciona como entorno de ejecución del backend. El proyecto requiere Node.js 22 o superior y se inicia mediante:

```bash
npm start
```

El backend utiliza módulos nativos de Node.js, como `http`, `fs`, `path` y `crypto`. Por ello no depende de un framework web grande como Express. El servidor:

- Sirve los archivos estáticos del frontend.
- Expone las rutas de la API bajo `/api/`.
- Gestiona registro, inicio y cierre de sesión.
- Administra perfiles, movimientos, metas, tarjetas y deudas.
- Controla la recuperación de contraseña.
- Inicializa la base de datos al arrancar.

### npm

npm administra la dependencia del backend y el comando de inicio. El proyecto mantiene `package.json` y `package-lock.json` para declarar y fijar la instalación reproducible de paquetes.

La dependencia principal declarada es `pg`, el cliente de PostgreSQL para Node.js.

### PostgreSQL

PostgreSQL es el sistema de persistencia principal. El archivo `db.js` crea y mantiene las tablas necesarias, incluyendo:

- Usuarios y sesiones.
- Movimientos de ingresos y gastos.
- Metas de ahorro.
- Tarjetas de control.
- Países.
- Tokens de recuperación.
- Alarmas.
- Deudas y abonos.

El código utiliza consultas parametrizadas y una capa pequeña de acceso a datos para separar operaciones como obtener un registro, listar resultados y ejecutar cambios.

### Neon

Neon se utiliza como servicio administrado de PostgreSQL. La conexión se configura mediante la variable de entorno `DATABASE_URL`, evitando guardar credenciales en el repositorio.

Una característica importante es la creación de ramas temporales de base de datos para cada Pull Request. Esto permite que los cambios de una propuesta se prueben en una base aislada sin afectar directamente la base principal.

### API externa de tipos de cambio

El backend consulta `open.er-api.com` para convertir el salario registrado por el usuario a dólares estadounidenses. Si el servicio no responde o devuelve una tasa inválida, la API informa explícitamente que el tipo de cambio no está disponible.

El conversor de monedas del frontend mantiene tasas de referencia declaradas en su JavaScript, por lo que puede actualizarse posteriormente para usar una fuente dinámica.

## 3. Control de versiones y automatización

### Git y GitHub

Git se utiliza para controlar las versiones del código, mientras que GitHub aloja el repositorio y centraliza el trabajo mediante ramas y Pull Requests.

### GitHub Actions

El archivo `.github/workflows/neon_workflow.yml` define un flujo automatizado que se ejecuta en eventos de Pull Request:

1. Obtiene el nombre de la rama.
2. Crea una rama de Neon con el formato asociado al Pull Request.
3. Define una expiración de 14 días para esa rama temporal.
4. Elimina la rama de Neon cuando el Pull Request se cierra.

El flujo usa las acciones `tj-actions/branch-names`, `neondatabase/create-branch-action` y `neondatabase/delete-branch-action`. La clave de Neon se obtiene desde un secreto de GitHub y el identificador del proyecto desde una variable del repositorio.

El propio flujo deja preparada la posibilidad de añadir migraciones, pruebas y comparación de esquemas. Actualmente esas etapas aparecen documentadas como opciones, pero no están activadas.

## 4. Seguridad implementada

Se observan varias medidas de seguridad en el backend:

- Las contraseñas se derivan con `scrypt` y una sal aleatoria.
- Las sesiones utilizan tokens aleatorios almacenados en la base de datos mediante su hash.
- La cookie de sesión usa `HttpOnly` y `SameSite=Lax`.
- Las consultas a la base de datos se parametrizan.
- Se validan formatos de nombres, correos, teléfonos, contraseñas, monedas y cantidades.
- Los secretos se manejan mediante variables de entorno y secretos de GitHub.

## 5. Ejecución y publicación

Para el desarrollo local se necesita:

1. Node.js 22 o superior.
2. Una base PostgreSQL accesible, como Neon.
3. La variable `DATABASE_URL`.
4. Ejecutar `npm start`.
5. Abrir `http://localhost:3000`.

GitHub Pages aparece documentado como alternativa para publicar los archivos estáticos. Sin embargo, GitHub Pages por sí solo no ejecuta el servidor Node.js ni las rutas de API, por lo que no reemplaza un servicio de backend cuando se requieren autenticación, persistencia y operaciones con Neon.

## 6. Evaluación general

### Fortalezas

- Arquitectura sencilla y fácil de entender.
- Separación clara entre páginas, estilos, scripts, servidor y base de datos.
- Uso de PostgreSQL para conservar información de forma estructurada.
- Entornos de base de datos aislados para Pull Requests mediante Neon.
- Dependencias externas limitadas.
- Validaciones y controles básicos de seguridad ya incorporados.

### Aspectos por completar o mejorar

- Activar pruebas automatizadas y migraciones dentro de GitHub Actions.
- Incorporar un proceso formal de linting y pruebas en el flujo de integración continua.
- Configurar HTTPS, gestión de secretos y protección contra abuso para producción.
- Completar la integración de correo para recuperación de contraseña.
- Definir una estrategia de despliegue que incluya tanto el frontend como el backend.
- Evaluar el uso de una API de tipos de cambio con disponibilidad y límites adecuados para producción.

## 7. Conclusión

Las herramientas utilizadas hasta el momento forman una base funcional para una aplicación financiera web: HTML, CSS y JavaScript cubren la experiencia del usuario; Node.js proporciona el servidor y la API; PostgreSQL y Neon resuelven la persistencia; y GitHub Actions automatiza la creación y eliminación de bases aisladas para Pull Requests.

El proyecto cuenta con una base técnica suficiente para continuar el desarrollo. La siguiente etapa debería concentrarse principalmente en automatizar la validación del código, fortalecer la configuración de producción y consolidar el proceso de despliegue completo.
