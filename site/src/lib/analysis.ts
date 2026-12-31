// Árvore de lances de uma partida (com variantes e comentários) sobre o modelo PGN do
// chessops. Um "caminho" é a lista de índices de filhos a partir da raiz.
import { Chess, type Position } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { ChildNode, defaultHeaders, makePgn, parsePgn, startingPosition, type Game, type Node, type PgnNodeData } from "chessops/pgn";
import { makeSan, parseSan } from "chessops/san";
import type { NormalMove } from "chessops/types";
import { makeSquare, parseUci } from "chessops/util";

export type Path = number[];

export interface Step {
  node: ChildNode<PgnNodeData>;
  path: Path;
  /** posição depois do lance */
  pos: Position;
  ply: number;
  uci: string;
}

export class Analysis {
  game: Game<PgnNodeData>;

  constructor(game?: Game<PgnNodeData>) {
    this.game = game ?? { headers: defaultHeaders(), moves: new ChildNode<PgnNodeData>({ san: "" }) };
  }

  static fromPgn(text: string): Analysis {
    const g = parsePgn(text)[0];
    return new Analysis(g);
  }

  start(): Position {
    return startingPosition(this.game.headers).unwrap((p) => p, () => Chess.default());
  }

  startPly(): number {
    const p = this.start();
    return (p.fullmoves - 1) * 2 + (p.turn === "white" ? 0 : 1);
  }

  /** Os lances do caminho, com a posição depois de cada um. Para no primeiro ilegal. */
  steps(path: Path): Step[] {
    const out: Step[] = [];
    const pos = this.start();
    let ply = this.startPly();
    let node: Node<PgnNodeData> = this.game.moves;
    const cur: Path = [];
    for (const i of path) {
      const child = node.children[i] as ChildNode<PgnNodeData> | undefined;
      if (!child) break;
      const move = parseSan(pos, child.data.san);
      if (!move) break;
      const uci = "from" in move ? makeSquare(move.from) + makeSquare(move.to) + (move.promotion ? move.promotion[0] : "") : "";
      pos.play(move);
      ply++;
      cur.push(i);
      out.push({ node: child, path: [...cur], pos: pos.clone(), ply, uci });
      node = child;
    }
    return out;
  }

  nodeAt(path: Path): Node<PgnNodeData> {
    let node: Node<PgnNodeData> = this.game.moves;
    for (const i of path) {
      const c = node.children[i];
      if (!c) break;
      node = c;
    }
    return node;
  }

  positionAt(path: Path): Position {
    const s = this.steps(path);
    return s.length ? s[s.length - 1].pos : this.start();
  }

  fenAt(path: Path): string {
    return makeFen(this.positionAt(path).toSetup());
  }

  /** Joga o lance em [path]: se já existe esse filho, vai até ele; senão cria uma variante
   *  (ou continua a linha). Devolve o novo caminho. */
  play(path: Path, move: NormalMove): Path | null {
    const pos = this.positionAt(path);
    if (!pos.isLegal(move)) return null;
    const san = makeSan(pos, move);
    const node = this.nodeAt(path);
    const idx = node.children.findIndex((c) => c.data.san === san);
    if (idx >= 0) return [...path, idx];
    node.children.push(new ChildNode<PgnNodeData>({ san }));
    return [...path, node.children.length - 1];
  }

  playUci(path: Path, uci: string): Path | null {
    const m = parseUci(uci);
    return m && "from" in m ? this.play(path, m) : null;
  }

  /** Linha principal a partir de [path] (seguindo sempre o primeiro filho). */
  mainlineFrom(path: Path): Path {
    const p = [...path];
    let node = this.nodeAt(p);
    while (node.children.length) {
      p.push(0);
      node = node.children[0];
    }
    return p;
  }

  deleteAt(path: Path): Path {
    if (!path.length) return path;
    const parent = this.nodeAt(path.slice(0, -1));
    parent.children.splice(path[path.length - 1], 1);
    return path.slice(0, -1);
  }

  /** Sobe a variante um degrau (vira a principal se já for a segunda). */
  promote(path: Path): Path {
    for (let k = path.length - 1; k >= 0; k--) {
      if (path[k] > 0) {
        const parent = this.nodeAt(path.slice(0, k));
        const [n] = parent.children.splice(path[k], 1);
        parent.children.splice(path[k] - 1, 0, n);
        const out = [...path];
        out[k] = path[k] - 1;
        return out;
      }
    }
    return path;
  }

  setComment(path: Path, text: string) {
    const node = this.nodeAt(path) as ChildNode<PgnNodeData>;
    if (!path.length) {
      this.game.comments = text ? [text] : [];
      return;
    }
    node.data.comments = text ? [text] : [];
  }

  comment(path: Path): string {
    if (!path.length) return (this.game.comments ?? []).join(" ");
    return ((this.nodeAt(path) as ChildNode<PgnNodeData>).data.comments ?? []).join(" ");
  }

  pgn(): string {
    return makePgn(this.game);
  }
}

export const samePath = (a: Path, b: Path) => a.length === b.length && a.every((x, i) => x === b[i]);
export const isPrefix = (a: Path, b: Path) => a.length <= b.length && a.every((x, i) => x === b[i]);
