// Tabuleiro do Lichess (chessground) num componente React.
import { useEffect, useRef } from "react";
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Config } from "@lichess-org/chessground/config";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import type { Position } from "chessops/chess";
import { chessgroundDests } from "chessops/compat";
import { makeFen } from "chessops/fen";
import type { NormalMove, Role } from "chessops/types";
import { parseSquare } from "chessops/util";
import "@lichess-org/chessground/assets/chessground.base.css";
import "@lichess-org/chessground/assets/chessground.brown.css";
import "@lichess-org/chessground/assets/chessground.cburnett.css";

interface Props {
  pos: Position;
  lastMove?: string;
  orientation: "white" | "black";
  shapes?: DrawShape[];
  onMove: (m: NormalMove) => void;
}

export default function Board({ pos, lastMove, orientation, shapes, onMove }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => {
    api.current = Chessground(el.current!, {
      animation: { duration: 180 },
      highlight: { lastMove: true, check: true },
      movable: { free: false, showDests: true },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: { enabled: true },
      events: {
        move: (orig: Key, dest: Key) => {
          const p = posRef.current;
          const from = parseSquare(orig)!;
          const to = parseSquare(dest)!;
          const piece = p.board.get(from);
          let promotion: Role | undefined;
          if (piece?.role === "pawn" && (dest[1] === "8" || dest[1] === "1")) promotion = "queen";
          onMoveRef.current({ from, to, promotion });
        },
      },
    });
    // o tabuleiro muda de tamanho (alça do canto, janela): redesenha
    const ro = new ResizeObserver(() => api.current?.redrawAll());
    ro.observe(el.current!);
    return () => {
      ro.disconnect();
      api.current?.destroy();
    };
  }, []);

  useEffect(() => {
    const cfg: Config = {
      fen: makeFen(pos.toSetup()),
      orientation,
      turnColor: pos.turn,
      check: pos.isCheck() ? pos.turn : false,
      lastMove: lastMove && lastMove.length >= 4 ? [lastMove.slice(0, 2) as Key, lastMove.slice(2, 4) as Key] : undefined,
      movable: { color: pos.isEnd() ? undefined : pos.turn, dests: chessgroundDests(pos) },
      drawable: { autoShapes: shapes ?? [] },
    };
    api.current?.set(cfg);
  }, [pos, lastMove, orientation, shapes]);

  return <div ref={el} className="cg-wrap-host" />;
}
