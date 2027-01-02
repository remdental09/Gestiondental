# Velocidad de Niza web · Laboratorio del 1 de enero de 2027

La comparación usa las secuencias técnicas observadas en 172add46 (desplazamiento, lectura y bloqueo por destino ausente) y 864331ac (dos fallos al mostrar el editor antes de verificarlo). Los escenarios recrean obstáculos con controles ficticios. No se conoce la causa exacta de cada fallo. No se cargaron fichas, audios ni texto de sesiones. No se conectó a producción. GPT-Live 1.2 quedó sin cambios.

Se ejecutaron tres repeticiones por perfil y versión en Chrome sin interfaz. Android y iPhone son perfiles emulados en Chromium. Las cifras son medianas de tiempo local en milisegundos, base → candidato. No permiten estimar el tiempo de una conversación, de Skydive ni de una consulta real a D1.

| Perfil | Abrir dos pestañas | Comprobar editor | Tres lecturas | Desplazar |
|---|---:|---:|---:|---:|
| PC | 1237 → 185 | 136 → 69 | 265 → 139 | 391 → 397 |
| Pixel 7 | 1229 → 199 | 134 → 66 | 265 → 138 | 421 → 418 |
| iPhone 13 | 1229 → 178 | 133 → 67 | 267 → 137 | 372 → 393 |

El control se monta a los 35 ms. El rescate pasó de 0/9 a 9/9 con cero clics. Se probó también un objetivo inexistente, dos controles iguales, editor incorrecto y cancelación. La prueba de consultas incorpora 60 ms por lectura simulada y una dependencia entre la lista y el detalle. El cronómetro de verificación solo mide la última apertura válida.

## Repetición

Desde la raíz del candidato con esbuild y Playwright disponibles, ejecutar `node scripts/bench-niza-web.cjs`. Para la base, establecer NIZA_SOURCE en la ruta de la copia previa. Para comprobar el candidato, quitar NIZA_SOURCE y establecer REQUIRE_RECOVERY en 1. CHROMIUM y NIZA_PLAYWRIGHT permiten elegir el ejecutable y el módulo instalados. La página de prueba bloquea las solicitudes de red.

Ejecutar `node scripts/check-niza-batch.cjs` para comprobar el manejador con sesión y RPC simulados. El control de regresión se ejecuta con `npm run check`. Las pruebas originales de Miniflare, impresión y Worker requieren conexiones locales. El generador de propuestas requiere el ejecutable diff. SQLite en memoria solo permite contrastar el comportamiento de las consultas. Antes de publicar quedan pendientes el control completo en un entorno compatible, los audios autorizados, las pruebas físicas y una comparación pareada con Skydive.
