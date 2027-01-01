// Árvore de aberturas em segundo plano (Web Worker): lê as partidas, guarda um índice pequeno
// de cada uma (posições e lances da linha principal) no navegador e responde as consultas
// sem travar a tela. Com o índice guardado, entrar de novo numa pasta grande é rápido.
/// <reference lib="webworker" />
import { parsePgn, startingPosition } from "chessops/pgn";
import { parseSan } from "chessops/san";
import { makeFen } from "chessops/fen";
import type { NormalMove } from "chessops/types";

const MAX_PLY = 60;

interface Entry {
  upd: number;
  keys: Float64Array;
  moves: Uint16Array;
}

// ------------------------------------------------------------ índice guardado
let idxDb: Promise<IDBDatabase> | null = null;
function openIdx(): Promise<IDBDatabase> {
  idxDb ??= new Promise((res, rej) => {
    const r = indexedDB.open("rookcase-tree", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("idx");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return idxDb;
}
function openGames(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open("rookcase");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));

// ---------------------------------------------------------------- utilidades
/** Número (até 2^53) a partir da chave da posição. */
export function hashKey(s: string): number {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c, 2246822519) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }
  return h1 * 2097152 + (h2 & 0x1fffff);
}
const posKey = (fen: string) => fen.split(" ").slice(0, 3).join(" ");
const PROMO = { knight: 1, bishop: 2, rook: 3, queen: 4, king: 5, pawn: 0 } as const;

function indexPgn(pgn: string, upd: number): Entry {
  const keys: number[] = [];
  const moves: number[] = [];
  try {
    const game = parsePgn(pgn)[0];
    const pos = startingPosition(game.headers).unwrap();
    keys.push(hashKey(posKey(makeFen(pos.toSetup()))));
    let node = game.moves;
    while (node.children.length && moves.length < MAX_PLY) {
      const child = node.children[0];
      const move = parseSan(pos, child.data.san) as NormalMove | undefined;
      if (!move || !("from" in move)) break;
      moves.push(move.from | (move.to << 6) | ((move.promotion ? PROMO[move.promotion] : 0) << 12));
      pos.play(move);
      keys.push(hashKey(posKey(makeFen(pos.toSetup()))));
      node = child;
    }
  } catch { /* PGN que não dá para ler: fica sem lances */ }
  return { upd, keys: new Float64Array(keys), moves: new Uint16Array(moves) };
}

// -------------------------------------------------------------------- estado
const mem = new Map<number, Entry>();

interface Stat {
  move: number;
  total: number;
  white: number;
  draws: number;
  black: number;
  known: number;
  pts: number;
  lastDate: string;
}
let tree = new Map<number, Map<number, Stat>>();
let gamesAt = new Map<number, number[]>();

async function load(list: { id: number; upd: number }[], reqId: number) {
  const missing = list.filter((g) => mem.get(g.id)?.upd !== g.upd);
  if (!missing.length) return;
  const idx = await openIdx();
  // 1) o que já está guardado no navegador
  const stillMissing: { id: number; upd: number }[] = [];
  for (let i = 0; i < missing.length; i += 500) {
    const part = missing.slice(i, i + 500);
    const tx = idx.transaction("idx", "readonly");
    const store = tx.objectStore("idx");
    const found = await Promise.all(part.map((g) => req(store.get(g.id) as IDBRequest<Entry | undefined>)));
    found.forEach((e, k) => {
      if (e && e.upd === part[k].upd) mem.set(part[k].id, e);
      else stillMissing.push(part[k]);
    });
  }
  if (!stillMissing.length) return;
  // 2) lê e indexa as que faltam, aos poucos, avisando o andamento
  const gdb = await openGames();
  let done = 0;
  for (let i = 0; i < stillMissing.length; i += 300) {
    const part = stillMissing.slice(i, i + 300);
    const tx = gdb.transaction("games", "readonly");
    const store = tx.objectStore("games");
    const recs = await Promise.all(part.map((g) => req(store.get(g.id) as IDBRequest<{ pgn: string; updatedAt: number } | undefined>)));
    const entries: [number, Entry][] = [];
    recs.forEach((r, k) => {
      if (!r) return;
      const e = indexPgn(r.pgn, part[k].upd);
      mem.set(part[k].id, e);
      entries.push([part[k].id, e]);
    });
    const wtx = idx.transaction("idx", "readwrite");
    for (const [id, e] of entries) wtx.objectStore("idx").put(e, id);
    done += part.length;
    postMessage({ type: "progress", reqId, done, total: stillMissing.length });
  }
  gdb.close();
}

function build(items: { id: number; c: number; r: number; d: string }[]) {
  tree = new Map();
  gamesAt = new Map();
  for (const it of items) {
    const e = mem.get(it.id);
    if (!e) continue;
    const seen = new Set<number>();
    for (let i = 0; i < e.keys.length; i++) {
      const k = e.keys[i];
      if (seen.has(k)) continue; // a mesma posição duas vezes na partida conta uma vez
      seen.add(k);
      let list = gamesAt.get(k);
      if (!list) gamesAt.set(k, (list = []));
      list.push(it.id);
      if (i >= e.moves.length) continue;
      let byMove = tree.get(k);
      if (!byMove) tree.set(k, (byMove = new Map()));
      const mv = e.moves[i];
      let s = byMove.get(mv);
      if (!s) byMove.set(mv, (s = { move: mv, total: 0, white: 0, draws: 0, black: 0, known: 0, pts: 0, lastDate: "" }));
      s.total++;
      if (it.r === 1) s.white++;
      else if (it.r === 2) s.draws++;
      else if (it.r === 3) s.black++;
      if (it.c && it.r) {
        s.known++;
        s.pts += it.r === 2 ? 0.5 : (it.r === 1) === (it.c === 1) ? 1 : 0;
      }
      if (it.d > s.lastDate) s.lastDate = it.d;
    }
  }
}

self.onmessage = async (ev: MessageEvent) => {
  const m = ev.data;
  try {
    if (m.type === "load") {
      await load(m.games, m.reqId);
      postMessage({ type: "done", reqId: m.reqId });
    } else if (m.type === "build") {
      build(m.items);
      postMessage({ type: "done", reqId: m.reqId });
    } else if (m.type === "query") {
      const k = hashKey(posKey(m.fen));
      const moves = [...(tree.get(k)?.values() ?? [])].sort((a, b) => b.total - a.total);
      postMessage({ type: "done", reqId: m.reqId, moves, ids: gamesAt.get(k) ?? [] });
    }
  } catch (e) {
    postMessage({ type: "error", reqId: m.reqId, error: String((e as Error).message ?? e) });
  }
};
