// Stockfish 19 lite (WebAssembly, um núcleo) num Web Worker, falando UCI.
import type { Position } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSanVariation } from "chessops/san";
import { parseUci } from "chessops/util";

export interface EngineLine {
  multipv: number;
  depth: number;
  /** centipeões do ponto de vista das brancas */
  cp?: number;
  /** mate em N (positivo = brancas dão mate) */
  mate?: number;
  pv: string[];
  san: string;
}

export class Engine {
  private w: Worker | null = null;
  private ready = false;
  private queue: string[] = [];
  private fen = "";
  private turnWhite = true;
  private pos: Position | null = null;
  lines: EngineLine[] = [];
  depth = 0;
  onUpdate: (lines: EngineLine[], depth: number) => void = () => {};
  multipv = 3;
  /** profundidade máxima (0 = sem limite) */
  depthLimit = 0;

  private send(cmd: string) {
    if (!this.w) return;
    if (this.ready) this.w.postMessage(cmd);
    else this.queue.push(cmd);
  }

  private boot() {
    if (this.w) return;
    this.w = new Worker("/stockfish/stockfish-19-lite-single.js");
    this.w.onmessage = (e: MessageEvent) => {
      const text = String(e.data);
      for (const line of text.split("\n")) this.onLine(line.trim());
    };
    this.w.postMessage("uci");
  }

  private onLine(line: string) {
    if (line === "uciok") {
      this.w!.postMessage(`setoption name MultiPV value ${this.multipv}`);
      this.w!.postMessage("isready");
      return;
    }
    if (line === "readyok" && !this.ready) {
      this.ready = true;
      for (const c of this.queue) this.w!.postMessage(c);
      this.queue = [];
      return;
    }
    if (!line.startsWith("info ") || !line.includes(" pv ")) return;
    const t = line.split(" ");
    const get = (k: string) => {
      const i = t.indexOf(k);
      return i >= 0 ? t[i + 1] : undefined;
    };
    if (get("currmove")) return;
    const fenAtStart = this.fen;
    const depth = Number(get("depth") ?? 0);
    const multipv = Number(get("multipv") ?? 1);
    const sIdx = t.indexOf("score");
    const kind = t[sIdx + 1];
    const val = Number(t[sIdx + 2]);
    const pv = t.slice(t.indexOf("pv") + 1);
    const sign = this.turnWhite ? 1 : -1;
    let san = "";
    if (this.pos) {
      const moves = pv.map((u) => parseUci(u)).filter((m) => m !== undefined);
      san = makeSanVariation(this.pos, moves.slice(0, 12));
    }
    if (fenAtStart !== this.fen) return;
    const l: EngineLine = { multipv, depth, pv, san, ...(kind === "mate" ? { mate: val * sign } : { cp: val * sign }) };
    this.lines[multipv - 1] = l;
    this.lines = this.lines.slice(0, this.multipv);
    if (multipv === 1) this.depth = depth;
    this.onUpdate([...this.lines], this.depth);
  }

  analyse(pos: Position) {
    this.boot();
    const fen = makeFen(pos.toSetup());
    if (fen === this.fen) return;
    this.fen = fen;
    this.pos = pos.clone();
    this.turnWhite = pos.turn === "white";
    this.lines = [];
    this.depth = 0;
    this.onUpdate([], 0);
    if (pos.isEnd()) return;
    this.send("stop");
    this.send(`position fen ${fen}`);
    this.send(`go depth ${this.depthLimit || 99}`);
  }

  setMultiPv(n: number) {
    this.multipv = n;
    this.send("stop");
    this.send(`setoption name MultiPV value ${n}`);
    const p = this.pos;
    this.fen = "";
    if (p) this.analyse(p);
  }

  stop() {
    this.send("stop");
    this.fen = "";
  }

  dispose() {
    this.w?.terminate();
    this.w = null;
    this.ready = false;
    this.queue = [];
    this.fen = "";
  }
}

export function formatEval(l?: EngineLine): string {
  if (!l) return "…";
  if (l.mate !== undefined) return `#${l.mate}`;
  const v = (l.cp ?? 0) / 100;
  return (v > 0 ? "+" : "") + v.toFixed(1);
}
