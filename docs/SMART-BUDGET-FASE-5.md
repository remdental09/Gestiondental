# Gestión documental — primera entrega
- Conserva folio (ID del presupuesto), formatos, firma, descarga, impresión y autoría actuales.
- La vista previa genera una huella SHA-256 de los bytes y una fecha de emisión del servidor. El correo regenera en el servidor con esa fecha y verifica la huella exacta y destinatario/remitente confirmados. Si cambió el documento, se solicita actualizarlo. No se acepta un PDF enviado por el cliente ni se publica ningún enlace.
- Compartir entrega exclusivamente el archivo de la vista previa al menú nativo del dispositivo (WhatsApp si está disponible); si no es compatible, indica descargar y adjuntar manualmente. No confirma entrega al paciente.
- No almacena todavía versiones históricas ni aceptaciones del paciente. No cambia el esquema ni integra Nisa. Pendientes de esta fase: archivo de emisiones, aceptación, trazabilidad/idempotencia persistente de correo, prueba real con datos ficticios.
- Rama independiente de #851/#853, sin cambios en el motor de presupuesto ni los protocolos. Gate, revisión y autorización antes de fusionar.
