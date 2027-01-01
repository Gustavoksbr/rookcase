// Sincronização da pasta Nuvem com o Supabase (tabelas folders e games).
// Cada mudança grava primeiro no navegador e entra numa fila (store "outbox"); a fila sobe
// em lotes alguns segundos depois. Sem internet, espera; com a Nuvem cheia, pausa — nada se
// perde, fica tudo aqui. Ao abrir (e de tempos em tempos) desce o que mudou em outro aparelho.
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import * as db from "./db";
import { supabase } from "./cloud";
import { importPgnText } from "./pgn";
import { spaceOf } from "./spaces";

export type SyncStatus = "off" | "loading" | "idle" | "saving" | "offline" | "full" | "login" | "error";

interface State {
  status: SyncStatus;
  user: User | null;
  rootId: number | null;
  pending: number;
  error?: string;
  /** muda quando algo desceu da nuvem (as telas recarregam) */
  version: number;
  lastSync?: number;
}

const state: State = { status: "off", user: null, rootId: null, pending: 0, version: 0 };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const set = (p: Partial<State>) => {
  Object.assign(state, p);
  notify();
};

export const syncState = () => state;

export function useSync(): State {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((x) => x + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return state;
}

// ------------------------------------------------------------------ fila
interface OutItem {
  k: string;
  store: "folders" | "games";
  op: "put" | "del";
  id?: number;
  rid?: string;
  at: number;
}

async function outbox() {
  return (await db.raw.db()).transaction("outbox", "readwrite").objectStore("outbox");
}
async function enqueue(items: Omit<OutItem, "at">[]) {
  if (!items.length) return;
  const tx = (await db.raw.db()).transaction("outbox", "readwrite");
  const at = Date.now();
  for (const it of items) {
    await tx.store.put({ ...it, at });
    if (it.op === "del" && it.id !== undefined) await tx.store.delete(`${it.store[0]}:${it.id}`);
  }
  await tx.done;
  set({ pending: await (await db.raw.db()).count("outbox") });
  schedulePush();
}
const putItem = (store: "folders" | "games", id: number) => ({ k: `${store[0]}:${id}`, store, op: "put" as const, id });
const delItem = (store: "folders" | "games", rid: string, id?: number) => ({ k: `d${store[0]}:${rid}`, store, op: "del" as const, rid, id });

// -------------------------------------------------------- escuta mudanças
let folderCache: Map<number, db.Folder> | null = null;
async function folderMap() {
  folderCache ??= new Map((await db.allFolders()).map((f) => [f.id!, f]));
  return folderCache;
}
const inCloud = (id: number | null | undefined, m: Map<number, db.Folder>) =>
  state.rootId !== null && id !== undefined && spaceOf(id ?? null, m) === state.rootId;

db.onChanges(async (changes) => {
  if (changes.some((c) => c.store === "folders")) folderCache = null;
  if (state.rootId === null) return;
  const m = await folderMap();
  const items: Omit<OutItem, "at">[] = [];
  for (const c of changes) {
    if (c.store === "folders" && c.id === state.rootId) continue;
    if (c.op === "del") {
      if (c.rid) items.push(delItem(c.store, c.rid, c.id));
      else items.push({ k: `${c.store[0]}:${c.id}`, store: c.store, op: "del", id: c.id }); // nunca subiu: só sai da fila
      continue;
    }
    const nowIn = inCloud(c.after, m) || (c.store === "folders" && inCloud(c.id, m));
    const wasIn = c.before !== undefined && (c.store === "folders" ? inCloud(c.before, m) || c.before === state.rootId : inCloud(c.before, m));
    if (nowIn) {
      items.push(putItem(c.store, c.id));
      // pasta que entrou na Nuvem: sobe tudo o que está dentro
      if (c.store === "folders" && !wasIn) items.push(...(await subtreeItems(c.id, "put")));
    } else if (wasIn) {
      // saiu da Nuvem (movida para Local): some de lá e deixa de ter id remoto
      items.push(...(await subtreeItems(c.store === "folders" ? c.id : -1, "del", c.store === "games" ? c.id : undefined)));
    }
  }
  // a fila descarta o "del" sem rid (nunca subiu)
  const real = items.filter((i) => !(i.op === "del" && !i.rid));
  const dropped = items.filter((i) => i.op === "del" && !i.rid);
  if (dropped.length) {
    const store = await outbox();
    for (const d of dropped) await store.delete(d.k);
  }
  await enqueue(real);
});

/** Itens da fila para a pasta e tudo dentro (ou uma partida só). */
async function subtreeItems(folderId: number, op: "put" | "del", gameId?: number): Promise<Omit<OutItem, "at">[]> {
  const out: Omit<OutItem, "at">[] = [];
  const clearRid = async (g: db.Game) => {
    if (g.rid) out.push(delItem("games", g.rid, g.id));
    await db.raw.putGames([{ ...g, rid: undefined }]);
  };
  if (gameId !== undefined) {
    const g = await db.getGame(gameId);
    if (g && op === "del") await clearRid(g);
    return out;
  }
  const all = await db.allFolders();
  for (const fid of db.descendantIds(folderId, all)) {
    const f = all.find((x) => x.id === fid)!;
    if (op === "put") out.push(putItem("folders", fid));
    else if (f.rid) {
      out.push(delItem("folders", f.rid, fid));
      await db.raw.putFolder({ ...f, rid: undefined });
    }
    for (const g of await db.gamesIn(fid)) {
      if (op === "put") out.push(putItem("games", g.id!));
      else await clearRid(g);
    }
  }
  return out;
}

// ---------------------------------------------------------------- envio
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushing = false;
let retryMs = 5000;

function schedulePush(ms = 1500) {
  if (!state.user || state.status === "full") return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(push, ms);
}

function classify(e: any): { status: SyncStatus; msg: string } {
  const msg = String(e?.message ?? e?.error_description ?? e ?? "");
  if (/rookcase_quota/i.test(msg)) return { status: "full", msg: "A Nuvem está cheia (limite da conta)." };
  if (/disk|storage.*(full|limit|quota)|read-only|exceeded/i.test(msg)) return { status: "full", msg: "O espaço da Nuvem acabou." };
  if (e?.code === "42501" || /permission denied/i.test(msg)) return { status: "error", msg: "A Nuvem recusou o acesso às tabelas (permissão no Supabase)." };
  if (/jwt|401|not authenticated|invalid claim|token.*expired/i.test(msg)) return { status: "login", msg: "A sessão expirou: entre de novo." };
  if (/fetch|network|failed to fetch|load failed|timeout|offline/i.test(msg) || !navigator.onLine) return { status: "offline", msg: "Sem conexão com a Nuvem." };
  return { status: "error", msg };
}

const gameRow = (g: db.Game, rid: string, folderRid: string | null) => ({
  id: rid,
  folder_id: folderRid,
  pgn: g.pgn,
  white: g.white ?? "",
  black: g.black ?? "",
  result: g.result ?? "*",
  date: g.date ?? "",
  event: g.event ?? "",
  opening: g.opening ?? "",
  eco: g.eco ?? "",
  white_elo: g.whiteElo ?? "",
  black_elo: g.blackElo ?? "",
  speed: g.speed ?? "",
  subject: g.subject ?? "",
  key: g.key ?? "",
  tour: g.tour ?? "",
  uid: g.uid ?? "",
  deleted: false,
});

async function push() {
  pushTimer = null;
  if (pushing || !state.user || state.rootId === null) return;
  pushing = true;
  try {
    const items = (await (await db.raw.db()).getAll("outbox")) as OutItem[];
    if (!items.length) {
      set({ status: "idle", pending: 0, error: undefined, lastSync: Date.now() });
      return;
    }
    set({ status: "saving", pending: items.length });
    const all = await db.allFolders();
    const byId = new Map(all.map((f) => [f.id!, f]));
    const done: OutItem[] = [];

    // 1) pastas, das de cima para as de baixo (a de cima precisa do id remoto antes)
    const depth = (id: number) => db.folderPath(id, all).length;
    const fPuts = items.filter((i) => i.store === "folders" && i.op === "put").sort((a, b) => depth(a.id!) - depth(b.id!));
    const fRows: any[] = [];
    for (const it of fPuts) {
      const f = byId.get(it.id!);
      if (!f || spaceOf(f.id!, byId) !== state.rootId || f.id === state.rootId) {
        done.push(it);
        continue;
      }
      if (!f.rid) {
        f.rid = crypto.randomUUID();
        await db.raw.putFolder(f);
      }
      const parentRid = f.parentId === state.rootId || f.parentId === null ? null : (byId.get(f.parentId)?.rid ?? null);
      fRows.push({ id: f.rid, parent_id: parentRid, name: f.name.slice(0, 300) || "?", kind: ["", "player", "source"].includes(f.kind ?? "") ? f.kind ?? "" : "", meta: f.meta ?? {}, deleted: false });
      done.push(it);
    }
    for (let i = 0; i < fRows.length; i += 200) {
      const { error } = await supabase.from("folders").upsert(fRows.slice(i, i + 200));
      if (error) throw error;
    }

    // 2) partidas
    const gPuts = items.filter((i) => i.store === "games" && i.op === "put");
    for (let i = 0; i < gPuts.length; i += 200) {
      const part = gPuts.slice(i, i + 200);
      const rows: any[] = [];
      const newRids: db.Game[] = [];
      for (const it of part) {
        const g = await db.getGame(it.id!);
        if (!g || spaceOf(g.folderId, byId) !== state.rootId) {
          done.push(it);
          continue;
        }
        const folderRid = g.folderId === state.rootId || g.folderId === null ? null : (byId.get(g.folderId)?.rid ?? null);
        if (g.folderId !== state.rootId && g.folderId !== null && !folderRid) continue; // a pasta sobe primeiro
        if (!g.rid) {
          g.rid = crypto.randomUUID();
          newRids.push(g);
        }
        rows.push(gameRow(g, g.rid, folderRid));
        done.push(it);
      }
      if (newRids.length) await db.raw.putGames(newRids);
      if (rows.length) {
        const { error } = await supabase.from("games").upsert(rows);
        if (error) throw error;
      }
      set({ pending: Math.max(0, items.length - done.length) });
    }

    // 3) o que saiu (marca como apagado lá, para os outros aparelhos saberem)
    for (const store of ["games", "folders"] as const) {
      const dels = items.filter((i) => i.store === store && i.op === "del" && i.rid);
      for (let i = 0; i < dels.length; i += 200) {
        const part = dels.slice(i, i + 200);
        const { error } = await supabase.from(store).update({ deleted: true }).in("id", part.map((d) => d.rid!));
        if (error) throw error;
        done.push(...part);
      }
    }

    // tira da fila só o que não mudou enquanto subia
    const tx = (await db.raw.db()).transaction("outbox", "readwrite");
    for (const it of done) {
      const cur = (await tx.store.get(it.k)) as OutItem | undefined;
      if (cur && cur.at === it.at) await tx.store.delete(it.k);
    }
    await tx.done;
    const left = await (await db.raw.db()).count("outbox");
    retryMs = 5000;
    set({ status: left ? "saving" : "idle", pending: left, error: undefined, lastSync: Date.now() });
    if (left) schedulePush(500);
  } catch (e) {
    const c = classify(e);
    set({ status: c.status, error: c.msg });
    if (c.status === "offline" || c.status === "error") {
      schedulePush(retryMs);
      retryMs = Math.min(retryMs * 2, 120000);
    }
  } finally {
    pushing = false;
  }
}

/** Tentar de novo (Nuvem cheia ou erro): o botão do aviso chama. */
export function retry() {
  if (!state.user) return;
  set({ status: "saving" });
  retryMs = 5000;
  schedulePush(0);
}

// ---------------------------------------------------------------- descida
let pulling = false;
async function pull() {
  if (pulling || !state.user || state.rootId === null) return;
  pulling = true;
  try {
    const root = (await db.getFolder(state.rootId))!;
    const since: string = root.meta?.lastPull ?? "1970-01-01T00:00:00Z";
    let newest = since;
    const pendingKeys = new Set(((await (await db.raw.db()).getAllKeys("outbox")) as string[]));
    let changed = false;

    const fetchAll = async (table: "folders" | "games") => {
      const rows: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from(table).select("*").gt("updated_at", since).order("updated_at").range(from, from + 999);
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return rows;
    };

    // pastas (várias passadas: a de cima pode vir depois da de baixo)
    let fRows = await fetchAll("folders");
    for (let pass = 0; pass < 20 && fRows.length; pass++) {
      const later: any[] = [];
      for (const r of fRows) {
        if (r.updated_at > newest) newest = r.updated_at;
        const local = await db.raw.folderByRid(r.id);
        if (local && pendingKeys.has(`f:${local.id}`)) continue; // a mudança daqui vale (vai subir)
        if (r.deleted) {
          if (local) {
            for (const g of await db.gamesIn(local.id!)) await db.raw.deleteGame(g.id!);
            await db.raw.deleteFolder(local.id!);
            changed = true;
          }
          continue;
        }
        let parentId: number | null = state.rootId;
        if (r.parent_id) {
          const p = await db.raw.folderByRid(r.parent_id);
          if (!p) {
            later.push(r);
            continue;
          }
          parentId = p.id!;
        }
        await db.raw.putFolder({ ...(local ?? { createdAt: Date.parse(r.created_at) }), id: local?.id, parentId, name: r.name, kind: r.kind || "", meta: r.meta ?? {}, rid: r.id } as db.Folder);
        changed = true;
      }
      if (later.length === fRows.length) break;
      fRows = later;
    }
    folderCache = null;

    // partidas
    const gRows = await fetchAll("games");
    const batch: db.Game[] = [];
    for (const r of gRows) {
      if (r.updated_at > newest) newest = r.updated_at;
      const local = await db.raw.gameByRid(r.id);
      if (local && pendingKeys.has(`g:${local.id}`)) continue;
      if (r.deleted) {
        if (local) {
          await db.raw.deleteGame(local.id!);
          changed = true;
        }
        continue;
      }
      const folder = r.folder_id ? await db.raw.folderByRid(r.folder_id) : null;
      // a própria mudança daqui voltando: nada a fazer
      if (local && local.pgn === r.pgn && local.folderId === (folder?.id ?? state.rootId)) continue;
      batch.push({
        ...(local ?? {}),
        id: local?.id,
        folderId: folder?.id ?? state.rootId,
        pgn: r.pgn,
        white: r.white,
        black: r.black,
        result: r.result,
        date: r.date,
        event: r.event,
        opening: r.opening,
        eco: r.eco,
        whiteElo: r.white_elo,
        blackElo: r.black_elo,
        speed: r.speed,
        subject: r.subject,
        key: r.key || undefined,
        tour: r.tour || undefined,
        uid: r.uid,
        rid: r.id,
        updatedAt: Date.parse(r.updated_at),
      } as db.Game);
      if (batch.length >= 500) {
        await db.raw.putGames(batch.splice(0));
        changed = true;
      }
    }
    if (batch.length) {
      await db.raw.putGames(batch);
      changed = true;
    }

    const fresh = (await db.getFolder(state.rootId))!;
    await db.raw.putFolder({ ...fresh, meta: { ...(fresh.meta ?? {}), lastPull: newest } });
    if (changed) set({ version: state.version + 1 });
    if (state.status === "offline" || state.status === "loading") set({ status: state.pending ? "saving" : "idle", error: undefined });
  } catch (e) {
    const c = classify(e);
    if (c.status !== "error" || state.status === "loading") set({ status: c.status === "error" ? "idle" : c.status, error: c.msg });
  } finally {
    pulling = false;
  }
}

// ------------------------------------------------------------- começo e fim
async function ensureRoot(user: User): Promise<number> {
  const all = await db.allFolders();
  const found = all.find((f) => f.kind === "cloud" && f.meta?.uid === user.id);
  if (found) return found.id!;
  return db.raw.putFolder({ parentId: null, name: "Nuvem", kind: "cloud", meta: { uid: user.id, email: user.email }, createdAt: Date.now() });
}

/** Primeira vez na conta: o backup antigo (rookcase.pgn) vira o conteúdo da Nuvem. */
async function migrateOldBackup(user: User) {
  const root = (await db.getFolder(state.rootId!))!;
  if (root.meta?.migrated) return;
  const [{ count: nf }, { count: ng }] = await Promise.all([
    supabase.from("folders").select("id", { count: "exact", head: true }),
    supabase.from("games").select("id", { count: "exact", head: true }),
  ]);
  if (!nf && !ng) {
    const { data } = await supabase.storage.from("backups").download(`${user.id}/rookcase.pgn`);
    if (data) await importPgnText(await data.text(), state.rootId);
  }
  const fresh = (await db.getFolder(state.rootId!))!;
  await db.raw.putFolder({ ...fresh, meta: { ...(fresh.meta ?? {}), migrated: true } });
  set({ version: state.version + 1 });
}

let timer: ReturnType<typeof setInterval> | null = null;
let lastFocusPull = 0;

let startingFor: string | null = null;
async function start(user: User) {
  // getSession e onAuthStateChange chegam juntos: começa uma vez só
  if (startingFor === user.id || state.user?.id === user.id) return;
  startingFor = user.id;
  const rootId = await ensureRoot(user);
  folderCache = null;
  set({ user, rootId, status: "loading", pending: await (await db.raw.db()).count("outbox"), version: state.version + 1 });
  await pull();
  try {
    await migrateOldBackup(user);
  } catch { /* sem backup antigo */ }
  schedulePush(300);
  timer ??= setInterval(() => document.visibilityState === "visible" && pull(), 60000);
  startingFor = null;
}

function stop() {
  startingFor = null;
  if (timer) clearInterval(timer);
  timer = null;
  set({ user: null, rootId: null, status: "off", pending: 0, error: undefined, version: state.version + 1 });
}

window.addEventListener("focus", () => {
  if (Date.now() - lastFocusPull > 20000) {
    lastFocusPull = Date.now();
    pull();
  }
});
window.addEventListener("online", () => schedulePush(500));

let started = false;
export function initSync() {
  if (started) return;
  started = true;
  supabase.auth.getSession().then(({ data }) => (data.session?.user ? start(data.session.user) : set({ status: "off" })));
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") stop();
    else if (event === "SIGNED_IN" && session?.user && session.user.id !== state.user?.id) start(session.user);
  });
}

/** Sair e apagar a cópia da Nuvem deste navegador (computador compartilhado). */
export async function forgetLocalCopy() {
  const rootId = state.rootId;
  if (rootId === null) return;
  const all = await db.allFolders();
  for (const fid of db.descendantIds(rootId, all)) {
    for (const g of await db.gamesIn(fid)) await db.raw.deleteGame(g.id!);
    await db.raw.deleteFolder(fid);
  }
  const store = await outbox();
  await store.clear();
}
