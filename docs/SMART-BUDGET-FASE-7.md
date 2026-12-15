# Smart Budget — fase 7: integración clínica y financiera
Estado: diseño técnico preparado; no implementado ni publicado. Base independiente de fase 6. No modifica datos de pacientes.

## Diagnóstico del código vigente
- `BudgetItem.itemId` existe, se asigna al guardar; `payment_allocations` conserva item_index, item_label, amount. `resolveIndex` busca índice/nombre y luego la primera coincidencia por nombre. Dos prestaciones homónimas pueden ser ambiguas si se reordenaron anteriormente.
- `preservesPaidBudgetRows` impide modificar posiciones o identidad clínica de filas con abonos. Mantener esta protección durante la migración.
- La cartola separa monto total, abonado, realizado, saldo, pendiente y anticipo. No cambiar fórmulas ni reescribir recibos. Los abonos libres conservan el criterio de distribución vigente.
- Cuotas y asignaciones de cuotas son distintas de las asignaciones por prestación; no migrarlas como si fueran lo mismo.

## Incrementos (orden obligatorio)
1. Añadir item_id nullable a payment_allocations, sin borrar índice/etiqueta ni montos. Verificar número de migración libre al implementar (fase 6 propone 0065). Añadir índices apropiados por espacio y presupuesto. Incluir campo en respaldo/restore y política de datos.
2. Crear simulador de migración de solo lectura por owner_id, budget_id. Asignar IDs faltantes a filas de un plan de forma estable en una transacción cuando sea posible. Solo vincular asignaciones antiguas si el destino es inequívoco: índice y etiqueta coinciden y no existen duplicados ambiguos, o coincidencia única documentada. No inventar una asignación si faltan datos, hay homónimos o se desconoce el historial. Registrar conteos de ambigüedad sin exponer nombres o RUT en logs.
3. Nuevas asignaciones deben transportar itemId, índice y etiqueta histórica. Validar en servidor que el ID pertenece a ese presupuesto del paciente y espacio autorizado, y comprobar saldo y suma. Una fila con ID no puede caer silenciosamente a otra por etiqueta; si falta el destino, mostrar discrepancia y conservar el abono total, sin convertir una asignación explícita en abono libre inadvertidamente.
4. Lectura dual: compatibilidad de registros antiguos y nuevos. Comparar cartola anterior/nueva en una copia sintética; diferencias requieren investigación, no ajustes automáticos. Mantener restricciones sobre filas pagadas hasta demostrar equivalencia y cubrir carreras con registro de pagos.
5. Integración clínica: vincular prestaciones planificadas y realizadas por ID sin alterar la historia clínica; mostrar estado y monto por etapa, pieza, grupo o arcada. Los cambios de estado no registran pagos.
6. Integración Nisa: consultar cartola y estado del plan; no crear, cobrar, anular ni mover abonos automáticamente. Reutilizar motor y permisos existentes. Emitir avisos informativos sin obstaculizar acciones manuales válidas.
7. Pruebas y publicación: gate completo, segunda revisión independiente, Chromium desktop/móvil, comprobación de migración/rollback y conservación exacta de montos. Fusión solo tras autorización expresa; ninguna migración en producción en esta etapa de diseño.

## Casos mínimos de aceptación
- Homónimos en dos dientes, dos etapas y dos presupuestos; ningún cruce de ID entre pacientes o espacios.
- Datos antiguos sin ID, índices obsoletos, filas ausentes, varias coincidencias: no adivinar.
- Reordenación, cambio de precio, abonos parciales, descuentos fijos/porcentuales, abonos libres, anticipo y cuotas. Identidad estable, sumas conservadas.
- Dos dispositivos editan plan/abonos simultáneamente: detectar conflicto sin sobrescribir ni duplicar pagos.
- Restauración desde respaldo antiguo y nuevo; mismos totales y asignaciones verificables.
- Nisa no escribe movimientos financieros; consulta con permisos y confirma únicamente datos efectivamente recuperados.
