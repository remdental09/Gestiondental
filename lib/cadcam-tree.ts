// Recorrido puro de carpetas de Drive (sin red): se prueba con carpetas de mentira.
const FOLDER = "application/vnd.google-apps.folder";
export type TreeFile = { id: string; name?: string; mimeType?: string; size?: string; trashed?: boolean };
export type TreeEntry = { id: string; path: string; name: string; size: number };
type ListChildren = (folderId: string) => Promise<TreeFile[]>;
export const TREE_MAX_ENTRIES = 300;
export const TREE_MAX_DEPTH = 6;

/** Recorre una carpeta y sus subcarpetas: devuelve los archivos con su ruta. Puro: `list` entrega los hijos de una carpeta. */
export async function walkTree(list: ListChildren, folderId: string): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const entries: TreeEntry[] = [];
  let truncated = false;
  const visit = async (id: string, prefix: string, depth: number): Promise<void> => {
    for (const child of await list(id)) {
      if (child.trashed || !child.id) continue;
      const name = child.name ?? "sin nombre";
      if (child.mimeType === FOLDER) { if (depth < TREE_MAX_DEPTH) await visit(child.id, `${prefix}${name}/`, depth + 1); else truncated = true; continue; }
      if (entries.length >= TREE_MAX_ENTRIES) { truncated = true; return; }
      entries.push({ id: child.id, path: prefix + name, name, size: Number(child.size) || 0 });
    }
  };
  await visit(folderId, "", 0);
  entries.sort((a, b) => a.path.localeCompare(b.path, "es"));
  return { entries, truncated };
}
/** ¿El archivo está dentro de esa carpeta (a cualquier profundidad razonable)? Evita leer archivos ajenos a la carpeta del registro. */
export async function isInsideFolder(getParents: (id: string) => Promise<string[] | null>, fileId: string, folderId: string): Promise<boolean> {
  let level = [fileId];
  for (let depth = 0; depth <= TREE_MAX_DEPTH + 1; depth++) {
    const next: string[] = [];
    for (const id of level) {
      const parents = await getParents(id);
      if (!parents) continue;
      if (parents.includes(folderId)) return true;
      next.push(...parents);
    }
    if (!next.length) return false;
    level = next;
  }
  return false;
}
