// Os dois espaços da biblioteca: Local (neste navegador, a raiz de sempre) e Nuvem (uma
// pasta especial "cloud" por conta, com tudo dela embaixo, sincronizada com o Supabase).
import type { Folder } from "./db";

export const isCloudRoot = (f: Folder | undefined) => f?.kind === "cloud";

/** Raiz da Nuvem que contém a pasta (ou null = Local). */
export function spaceOf(folderId: number | null, folders: Folder[] | Map<number, Folder>): number | null {
  const get = (id: number) => (folders instanceof Map ? folders.get(id) : folders.find((f) => f.id === id));
  let cur = folderId;
  for (let i = 0; cur !== null && i < 64; i++) {
    const f = get(cur);
    if (!f) return null;
    if (f.kind === "cloud") return f.id!;
    cur = f.parentId;
  }
  return null;
}

/** Pastas de um espaço (null = Local; a raiz Local entra como null). */
export function spaceFolderIds(root: number | null, folders: Folder[]): Set<number | null> {
  const map = new Map(folders.map((f) => [f.id!, f]));
  const out = new Set<number | null>();
  if (root === null) out.add(null);
  for (const f of folders) if (spaceOf(f.id!, map) === root) out.add(f.id!);
  return out;
}
