// A alça no canto do tabuleiro: arrastar muda o tamanho; dois cliques voltam ao automático.
import { useRef } from "react";
import { setBoardSize } from "../lib/boardSize";

export default function BoardResize() {
  const start = useRef<{ x: number; y: number; w: number } | null>(null);
  return (
    <div
      className="board-resize"
      title="Arraste para mudar o tamanho do tabuleiro (dois cliques: tamanho automático)"
      onPointerDown={(e) => {
        const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
        start.current = { x: e.clientX, y: e.clientY, w: box.width };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const d = Math.abs(e.clientX - s.x) > Math.abs(e.clientY - s.y) ? e.clientX - s.x : e.clientY - s.y;
        setBoardSize(s.w + d);
      }}
      onPointerUp={(e) => {
        start.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onDoubleClick={() => setBoardSize(null)}
    />
  );
}
