# Motor universal de migración — núcleo v1

## Alcance
Infraestructura interna, sin pantalla ni ruta pública, no activa los importadores existentes ni guarda fichas. Un adaptador produce un sobre versionado; el núcleo prepara un plan estructural de revisión. No representa una migración ejecutada.

```json
{
  "version": 1,
  "source": {"system":"fixture","dataset":"synthetic-clinic"},
  "records": [
    {"kind":"patient","id":"P001","provenance":{"file":"patients.csv","row":2},"data":{}},
    {"kind":"budget","id":"B001","patientId":"P001","provenance":{"file":"budgets.csv","row":2},"data":{}},
    {"kind":"payment","id":"PAY001","patientId":"P001","budgetId":"B001","provenance":{"file":"payments.csv","row":2},"data":{"amountMinor":5000,"currency":"CLP"}}
  ]
}
```

- `source.dataset` identifica de forma estable el conjunto de origen, no el archivo ni el intento de importación. Su asignación y validación pertenecen a la etapa de identidad.
- Los identificadores de origen son cadenas opacas, preservan ceros y mayúsculas; nunca se fabrican a partir de nombres o títulos de planes. Si la plataforma no exporta ID estable, el adaptador debe presentar una incidencia y no adivinar.
- Los registros admiten paciente, evolución, cita, presupuesto, pago, arancel, odontograma, periodontograma y adjunto. Salvo paciente y arancel, todos requieren referencia explícita a paciente. El pago puede indicar presupuesto del mismo paciente. La moneda se expresa con código de tres letras y monto positivo en unidades menores enteras; validar el catálogo ISO, escala y tratamiento de devoluciones corresponde a la etapa financiera. Un pago sin presupuesto no se asigna automáticamente.
- `data` conserva los campos de cada dominio como objeto JSON; esta versión no certifica su semántica clínica. Un adaptador futuro debe conservar el original, campos no reconocidos y procedencia. Los adjuntos solo contienen metadatos/referencias, no bytes.
- `prepareMigration` no escribe, no usa red y no interpreta clínicamente. Devuelve cantidades por tipo, incidencias por índice y orden para revisión: primero identidad, después datos dependientes. IDs repetidos bloquean todas sus apariciones, también si una está malformada. Referencias ausentes, ambiguas o incompatibles se bloquean. No fusiona por nombre.
- El plan está en memoria y las claves ordenadas contienen IDs de origen: tratarlas como datos privados; no enviar a telemetría ni a IA. El informe de incidencias no copia texto clínico. No pasar objetos ejecutables; consumir JSON analizado o adaptadores internos. Límites actuales: 20.000 filas por sobre, 256 KiB por registro; los lotes parciales con referencias externas se bloquean hasta que exista un registro persistente de identidad.
- `reviewable` significa únicamente estructura y referencias internas revisables; NO significa importable, validado clínicamente o guardado. Aún no se valida destino, identidad real, saldos, nomenclatura, fechas, documentos ni permisos. No existe garantía de idempotencia de escritura hasta implementar el ledger.

## Desarrollo siguiente
1. Descubrimiento: inventario local de archivos y clasificación de encabezados, tamaños y formatos; aprovechar los lectores CSV/Excel/ZIP existentes, con límites de expansión y sin enviar datos de pacientes a terceros.
2. Adaptadores: convertir archivos de origen al sobre v1; demostrar compatibilidad con muestras sintéticas o anonimizadas; nunca deducir que una plataforma específica exporta los campos.
3. Identidad: correspondencias persistentes por espacio autorizado + sistema + conjunto + tipo + ID; revisión manual de RUT/documentos en conflicto; sin fusiones automáticas.
4. Validadores de dominio clínico, financiero y multimedia, preservando la procedencia, documentos originales y datos desconocidos.
5. Preparación persistente, confirmación, ejecución por lotes con ledger idempotente y conciliación por registro, reanudación y reversión segura sin borrar modificaciones posteriores. Antes de escribir, controlar permisos, concurrencia y cuotas.
6. Solo al final, acceso discreto en Configuración → Exportar / Importar → Migrar a SpeakDent; sin publicidad, banners ni cambios de inicio.

## Verificación
`node --test tests/migration-core.test.mjs`. Incluye 12.000 registros ficticios, referencias cruzadas y duplicados. Ejecutar gate completo antes de abrir PR; no fusionar sin autorización.
