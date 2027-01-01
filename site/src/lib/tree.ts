// Árvore de aberturas de uma pasta (como no app e no OpeningTree): para cada posição, os
// lances jogados nas partidas da pasta, com o placar. Os filtros de ver escolhem as partidas.
import { parsePgn, startingPosition } from "chessops/pgn";
import { parseSan } from "chessops/san";
import { makeFen } from "chessops/fen";
import { makeUci } from "chessops/util";
import type { Position } from "chessops/chess";
import * as db from "./db";
import { myNames } from "./settings";
import { normName } from "./names";

export interface ViewFilter {
  /** cor do jogador estudado (num jogador) ou a sua (fora dele): '', 'white', 'black' */
  color: string;
  speeds: string[];
  /** AAAA.MM.DD */
  from: string;
  to: string;
  minOpp?: number;
  maxOpp?: number;
  /** de onde vieram: 'lichess', 'chesscom', 'fide' (vazio = todas) */
  sites: string[];
  rated: string;
  /** resultado de quem é estudado: 'win', 'draw', 'loss' (vazio = todos) */
  results?: string[];
}

export const emptyFilter = (): ViewFilter => ({ color: "", speeds: [], from: "", to: "", sites: [], rated: "" });

export const filterIsEmpty = (f: ViewFilter) =>
  !f.speeds.length && !f.results?.length && !f.from && !f.to && f.minOpp == null && f.maxOpp == null && !f.sites.length && !f.rated;

export function filterSummary(f: ViewFilter): string {
  const parts: string[] = [];
  if (f.sites.length) parts.push(f.sites.map((s) => ({ lichess: "Lichess", chesscom: "Chess.com", fide: "FIDE" })[s] ?? s).join(" + "));
  if (f.speeds.length) parts.push(f.speeds.join(", "));
  const d = (s: string) => s.split(".").reverse().join("/");
  if (f.from && f.to) parts.push(`${d(f.from)} a ${d(f.to)}`);
  else if (f.from) parts.push(`desde ${d(f.from)}`);
  else if (f.to) parts.push(`até ${d(f.to)}`);
  if (f.results?.length) parts.push(f.results.map((r) => ({ win: "vitórias", draw: "empates", loss: "derrotas" })[r] ?? r).join(" + "));
  if (f.rated === "yes") parts.push("valendo rating");
  if (f.rated === "no") parts.push("sem rating");
  if (f.minOpp != null || f.maxOpp != null) parts.push(`adversário ${f.minOpp ?? 0}–${f.maxOpp ?? "∞"}`);
  return parts.join(" · ") || "Sem filtro";
}

/** Cor jogada pelo dono das partidas: a marcada na partida ou pelos seus nomes. */
export function colorOf(g: db.Game): string {
  if (g.subject === "white" || g.subject === "black") return g.subject;
  const names = myNames().map(normName);
  if (names.length) {
    if (names.includes(normName(g.white))) return "white";
    if (names.includes(normName(g.black))) return "black";
  }
  return "";
}

/** Site de onde veio a partida (pela pasta-fonte acima dela). */
export function siteOf(g: db.Game, folders: Map<number, db.Folder>): string {
  let f = g.folderId === null ? undefined : folders.get(g.folderId);
  for (let i = 0; f && i < 10; i++) {
    if (f.kind === "source") return f.meta?.site ?? "";
    f = f.parentId === null ? undefined : folders.get(f.parentId);
  }
  return "";
}

function rated(g: db.Game): boolean | undefined {
  const m = g.pgn.match(/\[Rated\s+"(\w+)"\]/);
  if (m) return m[1] === "true";
  const e = g.event.toLowerCase();
  if (e.includes("casual")) return false;
  if (e.includes("rated")) return true;
  return undefined;
}

export function matches(g: db.Game, f: ViewFilter, folders: Map<number, db.Folder>): boolean {
  const c = colorOf(g);
  if (f.color && c !== f.color) return false;
  if (f.sites.length && !f.sites.includes(siteOf(g, folders))) return false;
  if (f.speeds.length && !f.speeds.includes(g.speed || "?")) return false;
  if (f.results?.length) {
    if (!c || g.result === "*" || !g.result) return false;
    const out = g.result === "1/2-1/2" ? "draw" : (g.result === "1-0") === (c === "white") ? "win" : "loss";
    if (!f.results.includes(out)) return false;
  }
  if (f.from && (!g.date || g.date < f.from)) return false;
  if (f.to && (!g.date || g.date > f.to)) return false;
  if (f.rated) {
    const r = rated(g);
    if (r === undefined || (f.rated === "yes") !== r) return false;
  }
  if (f.minOpp != null || f.maxOpp != null) {
    const elo = parseInt(c === "white" ? g.blackElo : c === "black" ? g.whiteElo : "", 10);
    if (isNaN(elo)) return false;
    if (f.minOpp != null && elo < f.minOpp) return false;
    if (f.maxOpp != null && elo > f.maxOpp) return false;
  }
  return true;
}

/** Chave da posição: peças, vez e roque (sem en passant e sem contadores). */
export const posKey = (pos: Position) => makeFen(pos.toSetup()).split(" ").slice(0, 3).join(" ");
export const fenKey = (fen: string) => fen.split(" ").slice(0, 3).join(" ");

interface Indexed {
  keys: string[];
  ucis: string[];
  sans: string[];
}

const MAX_PLY = 60;
const cache = new Map<number, { upd: number; ix: Indexed }>();

function indexGame(g: db.Game): Indexed {
  const hit = cache.get(g.id!);
  if (hit && hit.upd === g.updatedAt) return hit.ix;
  const ix: Indexed = { keys: [], ucis: [], sans: [] };
  try {
    const game = parsePgn(g.pgn)[0];
    const pos = startingPosition(game.headers).unwrap();
    ix.keys.push(posKey(pos));
    let node = game.moves;
    while (node.children.length && ix.ucis.length < MAX_PLY) {
      const child = node.children[0];
      const move = parseSan(pos, child.data.san);
      if (!move) break;
      ix.ucis.push(makeUci(move));
      ix.sans.push(child.data.san);
      pos.play(move);
      ix.keys.push(posKey(pos));
      node = child;
    }
  } catch { /* PGN que não dá para ler */ }
  cache.set(g.id!, { upd: g.updatedAt, ix });
  return ix;
}

export interface TreeMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  total: number;
  /** pontuação do dono das partidas (0–1), quando a cor é conhecida */
  score: number | null;
  lastDate: string;
}

export class OpeningTree {
  private moves = new Map<string, Map<string, TreeMove & { pts: number; known: number }>>();
  private gamesAt = new Map<string, number[]>();
  readonly count: number;

  constructor(games: db.Game[]) {
    this.count = games.length;
    for (const g of games) {
      const ix = indexGame(g);
      const c = colorOf(g);
      const res = g.result;
      const seen = new Set<string>();
      for (let i = 0; i < ix.keys.length; i++) {
        const k = ix.keys[i];
        if (seen.has(k)) continue; // a mesma posição duas vezes na partida conta uma vez
        seen.add(k);
        let list = this.gamesAt.get(k);
        if (!list) this.gamesAt.set(k, (list = []));
        list.push(g.id!);
        if (i >= ix.ucis.length) continue;
        let byMove = this.moves.get(k);
        if (!byMove) this.moves.set(k, (byMove = new Map()));
        let m = byMove.get(ix.ucis[i]);
        if (!m) byMove.set(ix.ucis[i], (m = { uci: ix.ucis[i], san: ix.sans[i], white: 0, draws: 0, black: 0, total: 0, score: null, lastDate: "", pts: 0, known: 0 }));
        m.total++;
        if (res === "1-0") m.white++;
        else if (res === "0-1") m.black++;
        else if (res === "1/2-1/2") m.draws++;
        if (c && res !== "*") {
          m.known++;
          m.pts += res === "1/2-1/2" ? 0.5 : (res === "1-0") === (c === "white") ? 1 : 0;
        }
        if (g.date > m.lastDate) m.lastDate = g.date;
      }
    }
  }

  movesAt(fen: string): TreeMove[] {
    const list = [...(this.moves.get(fenKey(fen))?.values() ?? [])];
    return list.map((m) => ({ ...m, score: m.known ? m.pts / m.known : null })).sort((a, b) => b.total - a.total);
  }

  gameIdsAt(fen: string): number[] {
    return this.gamesAt.get(fenKey(fen)) ?? [];
  }
}

/** Partidas da árvore de uma pasta: num jogador, só as das fontes (sem a Prep e cópias). */
export async function treeGames(folderId: number | null): Promise<{ games: db.Game[]; folders: Map<number, db.Folder> }> {
  const all = await db.allFolders();
  const folders = new Map(all.map((f) => [f.id!, f]));
  const root = folderId === null ? undefined : folders.get(folderId);
  let ids: Set<number> | null = root ? db.descendantIds(root.id!, all) : null;
  if (root?.kind === "player") ids = new Set([...ids!].filter((id) => folders.get(id)?.kind === "source"));
  const games = ids ? (await Promise.all([...ids].map((id) => db.gamesIn(id)))).flat() : await db.allGames();
  return { games, folders };
}

// ------------------------------------------------------------- em segundo plano
import { useEffect, useRef, useState } from "react";
import { parseFen } from "chessops/fen";
import { Chess } from "chessops/chess";
import { makeSan } from "chessops/san";
import type { NormalMove, Role } from "chessops/types";

const ROLES: (Role | undefined)[] = [undefined, "knight", "bishop", "rook", "queen", "king"];

/** Conversa com o worker da árvore (tree.worker.ts). */
class TreeWorker {
  private w = new Worker(new URL("./tree.worker.ts", import.meta.url), { type: "module" });
  private seq = 0;
  private waiting = new Map<number, { res: (v: any) => void; rej: (e: Error) => void; progress?: (d: number, t: number) => void }>();

  constructor() {
    this.w.onmessage = (ev) => {
      const m = ev.data;
      const p = this.waiting.get(m.reqId);
      if (!p) return;
      if (m.type === "progress") return p.progress?.(m.done, m.total);
      this.waiting.delete(m.reqId);
      if (m.type === "error") p.rej(new Error(m.error));
      else p.res(m);
    };
  }

  private call(msg: object, progress?: (d: number, t: number) => void): Promise<any> {
    const reqId = ++this.seq;
    return new Promise((res, rej) => {
      this.waiting.set(reqId, { res, rej, progress });
      this.w.postMessage({ ...msg, reqId });
    });
  }

  load(games: db.Game[], progress?: (d: number, t: number) => void) {
    return this.call({ type: "load", games: games.map((g) => ({ id: g.id!, upd: g.updatedAt })) }, progress);
  }

  build(games: db.Game[]) {
    const r = (x: string) => (x === "1-0" ? 1 : x === "1/2-1/2" ? 2 : x === "0-1" ? 3 : 0);
    return this.call({
      type: "build",
      items: games.map((g) => {
        const c = colorOf(g);
        return { id: g.id!, c: c === "white" ? 1 : c === "black" ? 2 : 0, r: r(g.result), d: g.date };
      }),
    });
  }

  async query(fen: string): Promise<{ moves: TreeMove[]; ids: number[] }> {
    const m = await this.call({ type: "query", fen });
    const setup = parseFen(fen);
    const pos = setup.isOk ? Chess.fromSetup(setup.value) : null;
    const moves: TreeMove[] = [];
    for (const s of m.moves) {
      const mv: NormalMove = { from: s.move & 63, to: (s.move >> 6) & 63, promotion: ROLES[(s.move >> 12) & 7] };
      if (!mv.promotion) delete mv.promotion;
      const san = pos?.isOk ? makeSan(pos.value, mv) : "?";
      moves.push({ uci: makeUci(mv), san, white: s.white, draws: s.draws, black: s.black, total: s.total, score: s.known ? s.pts / s.known : null, lastDate: s.lastDate });
    }
    return { moves, ids: m.ids };
  }

  dispose() {
    this.w.terminate();
  }
}

export interface TreeState {
  /** pronto para consultar (a versão muda a cada árvore nova) */
  version: number;
  building: boolean;
  /** lendo partidas pela primeira vez: quantas de quantas */
  progress: { done: number; total: number } | null;
  query: (fen: string) => Promise<{ moves: TreeMove[]; ids: number[] }>;
}

/** Árvore das [games] (todas da pasta) filtradas por [selected], montada em segundo plano. */
export function useOpeningTree(all: db.Game[], selected: db.Game[]): TreeState {
  const worker = useRef<TreeWorker | null>(null);
  const [version, setVersion] = useState(0);
  const [building, setBuilding] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  worker.current ??= new TreeWorker();
  useEffect(() => () => worker.current?.dispose(), []);
  useEffect(() => {
    let alive = true;
    setBuilding(true);
    (async () => {
      await worker.current!.load(all, (done, total) => alive && setProgress({ done, total }));
      if (!alive) return;
      setProgress(null);
      await worker.current!.build(selected);
      if (!alive) return;
      setBuilding(false);
      setVersion((v) => v + 1);
    })().catch(() => alive && setBuilding(false));
    return () => {
      alive = false;
    };
  }, [all, selected]);
  return { version, building, progress, query: (fen) => worker.current!.query(fen) };
}

/** Lances e partidas da posição [fen] (refaz quando a árvore ou a posição muda). */
export function useTreeAt(tree: TreeState, fen: string) {
  const [data, setData] = useState<{ moves: TreeMove[]; ids: number[] }>({ moves: [], ids: [] });
  useEffect(() => {
    if (!tree.version) return;
    let alive = true;
    tree.query(fen).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [tree.version, fen]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}
