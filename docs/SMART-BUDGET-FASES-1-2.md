# Smart Budget: primera entrega (fases 1 y 2)
- Cantidad hasta 3 decimales, precio unitario hasta 2, descuento porcentual hasta 2; importe de línea en CLP enteros. El campo histórico amount permanece como importe de línea antes del descuento para mantener cartola, PDF y finanzas.
- Se conservan zonas, fases, aranceles, nombres, prestaciones existentes y datos históricos. El filtro por zona es visual y no cambia el orden guardado.
- Identificadores de prestación en nuevas escrituras manuales. Pagos históricos conservan índice/nombre; se protege la estructura de planes con abonos. La migración integral de asignaciones a IDs (incluida conciliación de duplicados históricos) queda pendiente; no habilitar reordenamiento persistente hasta entonces.
- Editor compacto de una prestación expandida y selector visual FDI/Chile (permanente/temporal).
- Se incorpora descuento fijo excluyente con porcentaje, resumen lateral en escritorio y PDF con cantidad/precio unitario. Pendientes: plantillas, pantalla principal fuera del diálogo, Niza y migración integral de pagos. Sin cambio de esquema ni envío de datos clínicos.
- Validar gate de tipos, pruebas, compilación y flujo visual con datos ficticios antes de publicar.
