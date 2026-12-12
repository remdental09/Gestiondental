---
name: speakdent-autonomous-development
description: Ejecutar cambios de SpeakDent de punta a punta cuando el usuario autoriza el modo autónomo completo: diagnóstico, implementación, PR, CI, correcciones, pruebas funcionales, fusión, despliegue Cloudflare y verificación. También permite continuar un PR previamente autorizado sin pedir aprobaciones intermedias innecesarias.
---

# Desarrollo autónomo de SpeakDent

## Activación y alcance

- «Modo autónomo completo: …» autoriza implementar, probar, fusionar y publicar exclusivamente el cambio solicitado, si supera las verificaciones obligatorias.
- «Modo desarrollo: …» autoriza implementar y abrir PR, no fusionar. «Modo diagnóstico: …» es solo lectura.
- En ausencia de autorización expresa, conservar la regla de AGENTS.md de no fusionar sin solicitud del usuario. Una petición de estado no autoriza cambios nuevos.
- Registrar en el cuerpo del PR **AUTONOMO-COMPLETO** únicamente cuando el usuario haya autorizado ese modo para ese alcance; anotar alcance, criterios de aceptación, riesgos y verificaciones pendientes. No aplicar la marca a otros PR por inferencia.
- Detenerse ante cambios de alcance, credenciales, acceso de terceros, permisos, borrados, datos clínicos reales, migraciones destructivas, cambios clínicos de alto impacto sin revisión independiente, o decisiones de arquitectura materialmente nuevas. Nunca saltar una protección de rama ni reducir controles para obtener un resultado verde.

## Ciclo

1. Leer AGENTS.md, docs/PROJECT_STATE.md y la fuente remota; comprobar la rama base, cambios concurrentes y PR relacionados. Reproducir y diagnosticar el problema.
2. Implementar la mínima solución sólida en rama propia, preservando D1/R2, permisos y privacidad. Agregar pruebas de regresión que comprueben el comportamiento. No incluir datos de pacientes, secretos ni capturas identificables.
3. Ejecutar comprobaciones locales disponibles (pnpm responsive, pnpm exec tsc --noEmit, pnpm test, compilación). Si no existe entorno local, abrir PR y verificar el gate remoto; declarar esa limitación.
4. Abrir PR y registrar SHA, URL, criterios y evidencia. Consultar GitHub Actions para el **SHA actual**. No confundir ausencia de resultados con éxito. Leer logs de trabajos fallidos, distinguir defecto de código, prueba obsoleta e infraestructura. Corregir la causa dentro del alcance; volver a ejecutar. Si persiste tras tres intentos razonados o no existe evidencia suficiente, detener y explicar.
5. Realizar pruebas de navegador Chromium/Playwright cuando exista entorno autorizado, con datos ficticios, roles pertinentes y sin escrituras clínicas reales. Para cambios de UI probar escritorio y móvil; para permisos probar acceso permitido y denegado. Si es imposible, declarar qué falta; si es requisito crítico del cambio, no fusionar sin esa evidencia o autorización expresa del usuario para aceptar la limitación.
6. Fusionar solo con autorización del alcance, gate completo aprobado para el SHA vigente, requisitos de rama cumplidos, revisión independiente cuando AGENTS.md la exige, y ausencia de conflictos o hallazgos bloqueantes. Usar SHA esperado para evitar fusionar cambios no comprobados. No fusionar PR ajenos ni habilitar auto-merge general.
7. Confirmar SHA de fusión y workflow de publicación de Cloudflare para ese commit. No desplegar manualmente en paralelo al workflow existente. Respetar la skill publicar-ficha para operaciones de publicación y recursos privados.
8. Verificar resultado terminal del despliegue, versión/commit servido y flujo afectado en producción cuando exista acceso autorizado. No decir publicado solo por haber fusionado; no decir validado solo porque cargó una página.
9. Actualizar la trazabilidad en el PR y docs/PROJECT_STATE.md solo para decisiones duraderas. Reportar estado real, evidencia y limitaciones: diagnóstico, PR, SHA, gate, navegador, fusión, despliegue, comprobación en producción.
10. Si el proceso externo sigue ejecutándose al terminar una sesión, usar una automatización de seguimiento disponible y autorizada, con alcance explícito y comprobaciones idempotentes. No prometer trabajo de fondo sin programarlo. Reanudar desde el último estado comprobado, no repetir acciones ya terminadas. En cada ejecución, confirmar el estado antes de cualquier escritura. Si no hay acceso o la automatización no existe, reportar el bloqueo.

## Estados y evidencia

- DIAGNÓSTICO → IMPLEMENTADO → PR ABIERTO → CI EN CURSO → CI APROBADO → PRUEBA FUNCIONAL → FUSIONADO → DESPLIEGUE EN CURSO → PUBLICADO → VERIFICADO.
- Un fallo vuelve a la etapa de corrección. Un bloqueo se registra como BLOQUEADO, indicando causa y siguiente acción concreta. Nunca simular pasos.
- El seguimiento puede notificar solo cambios de estado relevantes o bloqueos. Limitar reintentos y evitar avisos duplicados. Una automatización no equivale a ejecución continua: respetar su frecuencia y límites.
- La marca AUTONOMO-COMPLETO no basta por sí sola: debe acompañar una autorización del usuario para ese PR y alcance. Si hay duda de procedencia, consultar o no fusionar.
