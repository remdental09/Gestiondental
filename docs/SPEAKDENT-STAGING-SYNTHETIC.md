# SpeakDent — staging sintético aislado

## Infraestructura creada el 12-12-2026
- D1 independiente: speakdent-staging-synthetic. No replica ni importa la base clínica.
- Configuración wrangler.staging.jsonc: Worker de prueba local, sin rutas públicas ni previews, únicamente D1. No incluye cron, correo, Google, KV, R2 ni credenciales de IA.
- Este arnés no es una copia desplegada de la interfaz completa de SpeakDent. No se debe desplegar con wrangler deploy ni conectar a producción.
- Ejecutar desde una copia de desarrollo con dependencias instaladas: node scripts/run-staging-pharmacology.mjs. Arranca Wrangler en 127.0.0.1, --local, persistencia temporal nueva y entorno sin credenciales Cloudflare; llama al arnés una vez y elimina el estado temporal. La prueba invoca loadRxSnapshot, screenRx, rxFingerprint e issueReviewedRx reales y el batch del binding D1. Rechaza una base que ya contiene tablas.
- Próximo paso: probar las rutas HTTP y la interfaz de la aplicación completa con autenticación de prueba aislada; verificar permisos, revisión de pautas, voz y navegación. No usar datos clínicos reales.

## Evidencia de prueba remota D1 (12-12-2026)
Ejecutadas contra la D1 sintética recién creada las consultas SQL exactas de app/pharmacology-issuance-db.ts de la rama feature/niza-control-emision-farmacologica (PR #831). La API D1 aceptó diez casos: emisión + recibo (1,1), intento duplicado (0,0), cambio de receta, alergia, anamnesis, eliminación de anamnesis, habilitación, espacio y autor (todos 0,0), fallo de recibo mediante trigger (reversión: borrador, cero recibos). Se eliminaron las filas ficticias y el trigger al concluir. No se probó la ruta HTTP real de emisión ni el runtime Worker mediante esa prueba REST; eso requiere el arnés local y luego la interfaz aislada. No se alteró la base de producción ni se autorizó ninguna posología.

El entorno local no necesita acceder a la D1 remota; su ID está reservado exclusivamente a staging. La disponibilidad técnica no demuestra seguridad clínica.

## Ampliación de cobertura de rutas
El arnés añade 19 escenarios mediante los manejadores POST reales de revision-emision y emitir y GET de verificar, en el mismo Worker temporal (29 escenarios totales). Solo se sustituye el contexto de cabeceras de Next mediante alias exclusivos de wrangler.staging.jsonc; las identidades son fijas, ficticias e internas al arnés. Comprueba sesiones ausentes, roles de apoyo, origen externo, paciente/espacio ajeno, autoría, habilitación, falta de revisión/fundamento, huella obsoleta, vista previa sin escritura, emisión, reintento y QR sin contenido clínico. No prueba login real, middleware de producción ni interacción de navegador; no despliega una aplicación pública. El Gate debe aprobar la última revisión para considerar estas pruebas ejecutadas satisfactoriamente.

## Chromium visible en Windows
Desde una copia local de la rama `feature/speakdent-staging-aislado`, con Node.js 22.13 o superior y npm, ejecutar en PowerShell desde la raíz: `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-staging-browser-visible.ps1`. El lanzador instala dependencias si faltan, conserva Playwright 1.51.1 fuera del repositorio, instala Chromium y ejecuta el mismo arnés de navegador con `--visible`, slowMo de 450 ms y viewport móvil. No requiere credenciales de Cloudflare ni conexión a la base clínica: intercepta las APIs con respuestas ficticias y usa localhost. No intervenir durante la ejecución. El modo por defecto del CI sigue siendo headless. La ejecución visible debe verificarse en el PC; no está validada por el runner Linux.
