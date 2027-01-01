// Biblioteca no navegador (IndexedDB): pastas e partidas. Cada partida guarda o PGN
// completo (com variantes e comentários) e alguns cabeçalhos copiados para a lista.
import { openDB, type IDBPDatabase } from "idb";

export interface Folder {
  id?: number;
  parentId: number | null;
  name: string;
  createdAt: number;
  /** '' = pasta comum; 'player' = jogador estudado; 'source' = conta de onde vêm as partidas dele */
  kind?: string;
  /** dados da pasta: contas, filtros, torneios, padrões das partidas… */
  meta?: Record<string, any>;
}

export interface Game {
  id?: number;
  folderId: number | null;
  pgn: string;
  white: string;
  black: string;
  result: string;
  date: string;
  event: string;
  opening: string;
  eco: string;
  whiteElo: string;
  blackElo: string;
  /** identidade estável (cabeçalho BookcaseUid), para não duplicar ao restaurar */
  uid: string;
  updatedAt: number;
  /** Clássico, Rápido, Blitz, Bullet, Correspondência ('' = não se sabe) */
  speed?: string;
  /** cor do jogador estudado nesta partida (cabeçalho BookcaseSubject) */
  subject?: string;
  /** identidade da partida na fonte (para não baixar de novo) */
  key?: string;
  /** torneio de onde veio (FIDE) */
  tour?: string;
  round?: string;
  site?: string;
}

let _db: Promise<IDBPDatabase> | null = null;

function db() {
  _db ??= openDB("rookcase", 1, {
    upgrade(d) {
      const f = d.createObjectStore("folders", { keyPath: "id", autoIncrement: true });
      f.createIndex("parentId", "parentId");
      const g = d.createObjectStore("games", { keyPath: "id", autoIncrement: true });
      g.createIndex("folderId", "folderId");
      g.createIndex("uid", "uid");
    },
  });
  return _db;
}

/** IndexedDB não indexa null: a raiz é guardada como -1. */
const key = (id: number | null) => (id === null ? -1 : id);
const unkey = (id: number) => (id === -1 ? null : id);

export async function allFolders(): Promise<Folder[]> {
  const rows = (await (await db()).getAll("folders")) as Folder[];
  return rows.map((f) => ({ ...f, parentId: unkey(f.parentId as number) }));
}

export async function addFolder(parentId: number | null, name: string): Promise<number> {
  return (await (await db()).add("folders", { parentId: key(parentId), name, createdAt: Date.now() })) as number;
}

export async function updateFolder(f: Folder) {
  await (await db()).put("folders", { ...f, parentId: key(f.parentId) });
}

/** Apaga a pasta, as subpastas e todas as partidas dentro. */
export async function deleteFolder(id: number) {
  const folders = await allFolders();
  const ids = new Set<number>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId !== null && ids.has(f.parentId) && !ids.has(f.id!)) {
        ids.add(f.id!);
        grew = true;
      }
    }
  }
  const d = await db();
  const tx = d.transaction(["folders", "games"], "readwrite");
  for (const fid of ids) {
    await tx.objectStore("folders").delete(fid);
    const games = await tx.objectStore("games").index("folderId").getAllKeys(fid);
    for (const k of games) await tx.objectStore("games").delete(k);
  }
  await tx.done;
}

export async function gamesIn(folderId: number | null): Promise<Game[]> {
  const rows = (await (await db()).getAllFromIndex("games", "folderId", key(folderId))) as Game[];
  return rows.map((g) => ({ ...g, folderId: unkey(g.folderId as number) }));
}

export async function allGames(): Promise<Game[]> {
  const rows = (await (await db()).getAll("games")) as Game[];
  return rows.map((g) => ({ ...g, folderId: unkey(g.folderId as number) }));
}

export async function getGame(id: number): Promise<Game | undefined> {
  const g = (await (await db()).get("games", id)) as Game | undefined;
  return g && { ...g, folderId: unkey(g.folderId as number) };
}

export async function putGame(g: Game): Promise<number> {
  return (await (await db()).put("games", { ...g, folderId: key(g.folderId), updatedAt: Date.now() })) as number;
}

export async function deleteGames(ids: number[]) {
  const tx = (await db()).transaction("games", "readwrite");
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function uidExists(uid: string): Promise<boolean> {
  if (!uid) return false;
  return (await (await db()).countFromIndex("games", "uid", uid)) > 0;
}

/** Contagem de partidas por pasta (só as que estão direto nela). */
export async function countsByFolder(): Promise<Map<number | null, number>> {
  // uma contagem por pasta (rápido mesmo com dezenas de milhares de partidas)
  const m = new Map<number | null, number>();
  const d = await db();
  const tx = d.transaction(["folders", "games"]);
  const ids = [-1, ...((await tx.objectStore("folders").getAllKeys()) as number[])];
  const idx = tx.objectStore("games").index("folderId");
  const counts = await Promise.all(ids.map((id) => idx.count(id)));
  ids.forEach((id, i) => counts[i] && m.set(unkey(id), counts[i]));
  return m;
}

/** Garante o caminho "A/B/C" de pastas a partir de [base] e devolve o id da última. */
export async function ensurePath(base: number | null, path: string, cache: Folder[]): Promise<number | null> {
  let cur = base;
  for (const name of path.split("/").map((s) => s.trim()).filter(Boolean)) {
    let f = cache.find((x) => x.parentId === cur && x.name === name);
    if (!f) {
      const id = await addFolder(cur, name);
      f = { id, parentId: cur, name, createdAt: Date.now() };
      cache.push(f);
    }
    cur = f.id!;
  }
  return cur;
}

export function folderPath(id: number | null, folders: Folder[]): Folder[] {
  const out: Folder[] = [];
  let cur = id;
  while (cur !== null) {
    const f = folders.find((x) => x.id === cur);
    if (!f) break;
    out.unshift(f);
    cur = f.parentId;
  }
  return out;
}

export async function getFolder(id: number): Promise<Folder | undefined> {
  const f = (await (await db()).get("folders", id)) as Folder | undefined;
  return f && { ...f, parentId: unkey(f.parentId as number) };
}

/** Grava várias partidas de uma vez (uma transação só). Devolve os ids. */
export async function putGames(list: Game[]): Promise<number[]> {
  if (!list.length) return [];
  const tx = (await db()).transaction("games", "readwrite");
  const ids: number[] = [];
  for (const g of list) ids.push((await tx.store.put({ ...g, folderId: key(g.folderId), updatedAt: Date.now() })) as number);
  await tx.done;
  return ids;
}

/** Ids da pasta e de todas as subpastas dela. */
export function descendantIds(id: number, folders: Folder[]): Set<number> {
  const ids = new Set<number>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId !== null && ids.has(f.parentId) && !ids.has(f.id!)) {
        ids.add(f.id!);
        grew = true;
      }
    }
  }
  return ids;
}

export async function deleteGamesIn(folderId: number) {
  const d = await db();
  const tx = d.transaction("games", "readwrite");
  for (const k of await tx.store.index("folderId").getAllKeys(folderId)) await tx.store.delete(k);
  await tx.done;
}

export async function getGames(ids: number[]): Promise<Game[]> {
  const d = await db();
  const out: Game[] = [];
  for (const id of ids) {
    const g = (await d.get("games", id)) as Game | undefined;
    if (g) out.push({ ...g, folderId: unkey(g.folderId as number) });
  }
  return out;
}
