# Autodiagnóstico Niza — fase 6

Ubicación: Configuración → GPT-Live → Autodiagnóstico de Niza. Ejecutar diagnóstico realiza pruebas internas de solo lectura:
- D1: SELECT 1. R2: HEAD de clave fija de prueba, sin leer archivos de pacientes.
- Orquestador: cola sintética A/B y descarte de una tarea de sesión antigua.
- Catálogo: lista herramientas por motor y detecta ausencias. Registro de herramienta no certifica su ejecución.
- GPT Live: comprueba existencia de configuración, no abre sesión. IA visual: estado de configuración, no envía imágenes. Google Calendar: sin prueba de sincronización real, no crea ni modifica citas.

Durante uso normal de Niza, se conservan en memoria de la pestaña hasta 100 muestras por acciones conocidas (categoría, resultado, duración). No se guardan identificadores, argumentos, texto de salida ni pacientes. Se borran al recargar o pulsar Limpiar métricas. La duración comienza al ejecutar la función; no incluye espera en cola ni razonamiento conversacional. Las métricas no son una auditoría clínica y no deben confundirse con certificación funcional.

Pruebas de aceptación pendientes: abrir Configuración en móvil y escritorio, ejecutar diagnóstico, usar voz con una ficha ficticia para dictar y guardar, marcar periodonto, consultar imagen, agendar/mover/cancelar una cita de prueba y comprobar su sincronización. Contrastar resultados del panel con relectura real de cada motor. No usar datos clínicos reales para pruebas de integración.
