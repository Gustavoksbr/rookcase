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
  /** id na nuvem (pastas da Nuvem) */
  rid?: string;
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
  /** id na nuvem (partidas da Nuvem) */
  rid?: string;
}

/** Aviso de mudança (a sincronização com a Nuvem escuta). */
export interface Change {
  store: "folders" | "games";
  id: number;
  op: "put" | "del";
  rid?: string;
  /** pasta (ou pasta de cima) antes e depois da mudança */
  before?: number | null;
  after?: number | null;
}
let listener: ((c: Change[]) => void) | null = null;
export function onChanges(fn: (c: Change[]) => void) {
  listener = fn;
}
const emit = (c: Change[]) => c.length && listener?.(c);

let _db: Promise<IDBPDatabase> | null = null;

function db() {
  _db ??= openDB("rookcase", 2, {
    upgrade(d, oldVersion, _v, tx) {
      if (oldVersion < 1) {
        const f = d.createObjectStore("folders", { keyPath: "id", autoIncrement: true });
        f.createIndex("parentId", "parentId");
        const g = d.createObjectStore("games", { keyPath: "id", autoIncrement: true });
        g.createIndex("folderId", "folderId");
        g.createIndex("uid", "uid");
      }
      if (oldVersion < 2) {
        // Nuvem: id remoto de cada pasta/partida e a fila do que falta enviar
        tx.objectStore("folders").createIndex("rid", "rid");
        tx.objectStore("games").createIndex("rid", "rid");
        d.createObjectStore("outbox", { keyPath: "k" });
      }
    },
    // outra aba abriu uma versão nova do site: esta fecha o banco e recarrega
    blocking() {
      _db?.then((d) => d.close());
      location.reload();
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
  const id = (await (await db()).add("folders", { parentId: key(parentId), name, createdAt: Date.now() })) as number;
  emit([{ store: "folders", id, op: "put", after: parentId }]);
  return id;
}

export async function updateFolder(f: Folder) {
  const d = await db();
  const old = f.id === undefined ? undefined : ((await d.get("folders", f.id)) as Folder | undefined);
  const id = (await d.put("folders", { ...f, parentId: key(f.parentId) })) as number;
  emit([{ store: "folders", id, op: "put", rid: f.rid, before: old ? unkey(old.parentId as number) : undefined, after: f.parentId }]);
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
  const changes: Change[] = [];
  for (const fid of ids) {
    const f = (await tx.objectStore("folders").get(fid)) as Folder | undefined;
    await tx.objectStore("folders").delete(fid);
    changes.push({ store: "folders", id: fid, op: "del", rid: f?.rid, before: f ? unkey(f.parentId as number) : undefined });
    const games = (await tx.objectStore("games").index("folderId").getAll(fid)) as Game[];
    for (const g of games) {
      await tx.objectStore("games").delete(g.id!);
      changes.push({ store: "games", id: g.id!, op: "del", rid: g.rid, before: fid });
    }
  }
  await tx.done;
  emit(changes);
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
  const d = await db();
  const old = g.id === undefined ? undefined : ((await d.get("games", g.id)) as Game | undefined);
  const id = (await d.put("games", { ...g, folderId: key(g.folderId), updatedAt: Date.now() })) as number;
  emit([{ store: "games", id, op: "put", rid: g.rid, before: old ? unkey(old.folderId as number) : undefined, after: g.folderId }]);
  return id;
}

export async function deleteGames(ids: number[]) {
  const tx = (await db()).transaction("games", "readwrite");
  const changes: Change[] = [];
  for (const id of ids) {
    const g = (await tx.store.get(id)) as Game | undefined;
    await tx.store.delete(id);
    if (g) changes.push({ store: "games", id, op: "del", rid: g.rid, before: unkey(g.folderId as number) });
  }
  await tx.done;
  emit(changes);
}

/** Existe partida com esse BookcaseUid numa destas pastas? */
export async function uidExistsIn(uid: string, folderIds: Set<number | null>): Promise<boolean> {
  if (!uid) return false;
  const rows = (await (await db()).getAllFromIndex("games", "uid", uid)) as Game[];
  return rows.some((g) => folderIds.has(unkey(g.folderId as number)));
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
  const changes: Change[] = [];
  for (const g of list) {
    const old = g.id === undefined ? undefined : ((await tx.store.get(g.id)) as Game | undefined);
    const id = (await tx.store.put({ ...g, folderId: key(g.folderId), updatedAt: Date.now() })) as number;
    ids.push(id);
    changes.push({ store: "games", id, op: "put", rid: g.rid, before: old ? unkey(old.folderId as number) : undefined, after: g.folderId });
  }
  await tx.done;
  emit(changes);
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
  const changes: Change[] = [];
  for (const g of (await tx.store.index("folderId").getAll(key(folderId))) as Game[]) {
    await tx.store.delete(g.id!);
    changes.push({ store: "games", id: g.id!, op: "del", rid: g.rid, before: folderId });
  }
  await tx.done;
  emit(changes);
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

// ------------------------------------------------- uso da sincronização (sem avisos)
export const raw = {
  db,
  key,
  unkey,
  async folderByRid(rid: string): Promise<Folder | undefined> {
    const f = (await (await db()).getFromIndex("folders", "rid", rid)) as Folder | undefined;
    return f && { ...f, parentId: unkey(f.parentId as number) };
  },
  async gameByRid(rid: string): Promise<Game | undefined> {
    const g = (await (await db()).getFromIndex("games", "rid", rid)) as Game | undefined;
    return g && { ...g, folderId: unkey(g.folderId as number) };
  },
  async putFolder(f: Folder): Promise<number> {
    return (await (await db()).put("folders", { ...f, parentId: key(f.parentId) })) as number;
  },
  async putGames(list: Game[]): Promise<void> {
    const tx = (await db()).transaction("games", "readwrite");
    for (const g of list) await tx.store.put({ ...g, folderId: key(g.folderId) });
    await tx.done;
  },
  async deleteFolder(id: number) {
    const d = await db();
    await d.delete("folders", id);
  },
  async deleteGame(id: number) {
    await (await db()).delete("games", id);
  },
};
