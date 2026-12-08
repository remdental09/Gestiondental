/** Fotos y PDF que llegan al pegar (p. ej. un examen copiado desde WhatsApp). */
const IMAGE = /^image\/(png|jpeg|webp)$/;

/** De un evento «pegar»: Safari en iPhone a veces entrega el archivo solo en `files` y el PDF sin tipo. */
export function filesFromPaste(data: DataTransfer | null): File[] {
  if (!data) return [];
  const isPdf = (file: File) => file.type === "application/pdf" || (!file.type && file.name.toLowerCase().endsWith(".pdf"));
  const wanted = (file: File) => file.type.startsWith("image/") || isPdf(file);
  const fix = (file: File) => file.type || !isPdf(file) ? file : new File([file], file.name, { type: "application/pdf" });
  const fromItems = [...data.items].filter(item => item.kind === "file").map(item => item.getAsFile()).filter((file): file is File => !!file).filter(wanted).map(fix);
  return fromItems.length ? fromItems : [...data.files].filter(wanted).map(fix);
}

/** Del portapapeles al tocar «Pegar»: el navegador solo entrega imágenes (nunca un PDF). */
export async function filesFromClipboard(items: ReadonlyArray<Pick<ClipboardItem, "types" | "getType">>, name: string): Promise<File[]> {
  const files: File[] = [];
  for (const item of items) {
    const type = item.types.find(value => IMAGE.test(value));
    if (type) files.push(new File([await item.getType(type)], `${name}${files.length ? `-${files.length + 1}` : ""}.${type === "image/jpeg" ? "jpg" : type.slice(6)}`, { type }));
  }
  return files;
}
