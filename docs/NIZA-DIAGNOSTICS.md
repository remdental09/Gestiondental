# Autodiagnóstico Niza — fase 6

Ubicación: Configuración → GPT-Live → Autodiagnóstico de Niza. Ejecutar diagnóstico realiza pruebas internas de solo lectura:
- D1: SELECT 1. R2: HEAD de clave fija de prueba, sin leer archivos de pacientes.
- Orquestador: cola sintética A/B y descarte de una tarea de sesión antigua.
- Catálogo: lista herramientas por motor y detecta ausencias. Registro de herramienta no certifica su ejecución.
- GPT Live: comprueba existencia de configuración, no abre sesión. IA visual: estado de configuración, no envía imágenes. Google Calendar: sin prueba de sincronización real, no crea ni modifica citas.

Durante uso normal de Niza, se conservan en memoria de la pestaña hasta 100 muestras por acciones conocidas (categoría, resultado, duración). No se guardan identificadores, argumentos, texto de salida ni pacientes. Se borran al recargar o pulsar Limpiar métricas. La duración comienza al ejecutar la función; no incluye espera en cola ni razonamiento conversacional. Las métricas no son una auditoría clínica y no deben confundirse con certificación funcional.

Pruebas de aceptación pendientes: abrir Configuración en móvil y escritorio, ejecutar diagnóstico, usar voz con una ficha ficticia para dictar y guardar, marcar periodonto, consultar imagen, agendar/mover/cancelar una cita de prueba y comprobar su sincronización. Contrastar resultados del panel con relectura real de cada motor. No usar datos clínicos reales para pruebas de integración.

## Niveles de acceso

- Titular y administrador: Estado de Niza, ficha, agenda, imágenes y sincronización en lenguaje sencillo. Pueden copiar un reporte básico para soporte; no se envía automáticamente. No se incluyen nombres internos, tiempos ni mensajes técnicos.
- Desarrollador: además, diagnóstico técnico y métricas de la pestaña, autorizado en servidor con la misma lista DEVELOPER_EMAILS del panel del desarrollador. El permiso no se decide por parámetros del cliente. La interfaz exige también el permiso de la sesión.
- Los otros roles mantienen las restricciones de acceso a Niza existentes. No se agregan permisos clínicos.
- Las comprobaciones de disponibilidad no garantizan una conversación GPT Live ni una sincronización real con Calendar. Probar ambos perfiles y una petición directa al endpoint como administrador no desarrollador antes de considerar lista la separación.
