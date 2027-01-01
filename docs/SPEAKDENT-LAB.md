# SpeakDent LAB (privado)
Laboratorio completo basado en las rutas reales de la app, separado del arnés local wrangler.staging.jsonc. Prueba de voz periodontal sobre 801ecbb4188d. En PC iniciar la guía, en Android e iOS dejar a Niza dirigir el examen. Usar solo datos ficticios.

## Recursos aislados
- Worker: speakdent-lab; dominio propuesto staging.speakdent.cl. Sin workers.dev, previews, cron, correo, Google, KV, MCP externo o bucket de respaldo clínico.
- D1: speakdent-lab (nueva, independiente de producción y del arnés sintético).
- R2: speakdent-lab-attachments (privado).
- Access: aplicación independiente, política de acceso inicial del titular. El Worker valida emisor, audiencia, firma y email del JWT, elimina cabeceras de identidad del navegador y crea un owner_id lab: distinto. Rechaza toda solicitud si los marcadores de D1/R2 no existen. Solo el dominio LAB funciona.
- La UI dice LAB y no ofrece el manifiesto instalable. No copiar datos reales. Pacientes deben empezar con LAB; no RUN/teléfono ni correo real.
- Fase 1: rutas de lectura, presupuestos, abonos, scanner, imágenes y parte de dictado/Niza permitidas explícitamente. Acciones de agenda con sincronización, links de cobro, correos, importación, firma, Drive y demás integraciones quedan bloqueadas. Ampliar la lista solo después de revisar cada ruta y sus dependencias. La interfaz completa no implica paridad funcional.
- IA: 40 llamadas, 200.000 tokens y 10 minutos de audio diarios por cuenta (límites de app, no garantía de tope monetario). Usar clave exclusiva del mismo proyecto OpenAI, nunca mostrarla ni copiar secretos de producción.

## Activación
1. Validar checks del PR LAB y workflow de build. Script de migraciones valida SQLite vacío desde 0000 antes de tocar D1 y exige el marcador LAB. No usar script de producción.
2. Crear secreto de GitHub Actions OPENAI_LAB_API_KEY del mismo proyecto de SpeakDent; no pegar la clave en chat ni código. Alternativamente colocar OPENAI_API_KEY directamente en el Worker LAB una vez desplegado.
3. Definir variable de repositorio SPEAKDENT_LAB_DEPLOY=1, y ejecutar el workflow SpeakDent LAB en la rama feat/speakdent-lab (un nuevo push también lo ejecuta). Se reutiliza el token CI existente si no hay CLOUDFLARE_LAB_API_TOKEN; preferir token limitado al laboratorio cuando sea posible. El workflow verifica el config compilado antes de publicar; jamás publica main ni producción.
4. Verificar que URL sin credenciales queda bloqueada, que la UI autenticada muestra franja LAB, crear un paciente ficticio y presupuesto y probar voucher sintético con motor real, saldo y duplicado. Verificar que no existen cambios en producción y que rutas externas dan 403. Antes de habilitar el uso habitual, comprobar también cierre de sesión y permisos en móvil. Las pruebas automatizadas actuales no sustituyen estas verificaciones.
