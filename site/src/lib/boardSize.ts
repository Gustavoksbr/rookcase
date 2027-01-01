// Tamanho do tabuleiro escolhido arrastando o canto (como no app). Vale para a Análise e a
// árvore; fica guardado no navegador. null = automático.
import { useEffect, useState } from "react";

const KEY = "rookcase.boardSize";
let size: number | null = (() => {
  const v = Number(localStorage.getItem(KEY));
  return v > 0 ? v : null;
})();
const listeners = new Set<(v: number | null) => void>();

export function setBoardSize(v: number | null) {
  size = v === null ? null : Math.round(Math.max(200, Math.min(v, 2000)));
  if (size === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, String(size));
  listeners.forEach((l) => l(size));
}

export function useBoardSize(): number | null {
  const [v, set] = useState(size);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return v;
}

/** Estilo da área da análise: o tamanho escolhido entra no lugar do automático. */
export const boardStyle = (v: number | null) => (v ? ({ "--board-user": `${v}px` } as React.CSSProperties) : undefined);
