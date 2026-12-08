/**
 * La ficha se estaba editando mientras se copiaba (varios guardados seguidos): no es una falla, queda para el
 * siguiente intento. El panel lo muestra sin alarma.
 */
export const isBackupDeferred = (detail: string | null | undefined) => /La ficha cambió durante el respaldo/.test(detail ?? "");
