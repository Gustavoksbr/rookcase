// Ajustes do site (no navegador), parecidos com os do app: tabuleiro, peças, motor e nomes.
import { useEffect, useState } from "react";

export interface Settings {
  pieces: string;
  board: string;
  coords: boolean;
  multiPv: number;
  /** profundidade máxima do motor (0 = sem limite) */
  depth: number;
  engineOnOpen: boolean;
  arrow: boolean;
  /** seus nomes nas partidas, separados por vírgula */
  myNames: string;
  /** mostrar a aba Tablebase quando sobrarem 7 peças ou menos */
  tablebase: boolean;
  v?: number;
}

const DEFAULTS: Settings = {
  pieces: "cburnett",
  board: "Marrom",
  coords: true,
  multiPv: 3,
  depth: 22,
  engineOnOpen: false,
  arrow: true,
  myNames: "",
  tablebase: true,
};

export const PIECE_SETS = ["cburnett", "merida", "alpha", "california", "cardinal", "chessnut", "companion", "fantasy", "maestro", "spatial", "staunty", "tatiana"];

/** Cores do tabuleiro (as mesmas opções do app). */
export const BOARD_THEMES: Record<string, { light?: string; dark?: string; image?: string }> = {
  Marrom: { light: "#f0d9b5", dark: "#b58863" },
  Azul: { light: "#dee3e6", dark: "#8ca2ad" },
  Verde: { light: "#ffffdd", dark: "#86a666" },
  Madeira: { image: "/board/wood4.jpg" },
  Bordo: { image: "/board/maple.jpg" },
  Cinza: { light: "#c4c4c4", dark: "#888888" },
  Roxo: { light: "#9f90b0", dark: "#7d4a8d" },
  Oliva: { light: "#b8b19f", dark: "#6d6655" },
  Mármore: { image: "/board/marble.jpg" },
};

const KEY = "rookcase.settings";
let current: Settings = load();
const listeners = new Set<(s: Settings) => void>();

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    // antes o padrão era "sem limite": quem nunca mexeu passa para o padrão novo (22)
    if (!saved.v) {
      if (saved.depth === 0) delete saved.depth;
      saved.v = 2;
    }
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export const getSettings = () => current;

export function setSettings(p: Partial<Settings>) {
  current = { ...current, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch { /* navegador sem armazenamento */ }
  applyBoardStyle();
  listeners.forEach((l) => l(current));
}

export function useSettings(): [Settings, (p: Partial<Settings>) => void] {
  const [s, set] = useState(current);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return [s, setSettings];
}

export function myNames(): string[] {
  return current.myNames.split(",").map((s) => s.trim()).filter(Boolean);
}

/** Desenho do tabuleiro em SVG (casas claras e escuras). */
export function boardSvg(light: string, dark: string): string {
  let d = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2 === 0) d += `M${x} ${y}h1v1h-1z`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${dark}"/><path fill="${light}" d="${d}"/></svg>`;
  return `url("data:image/svg+xml;base64,${btoa(svg)}")`;
}

export function boardBackground(name: string): string {
  const t = BOARD_THEMES[name] ?? BOARD_THEMES.Marrom;
  return t.image ? `url("${t.image}")` : boardSvg(t.light!, t.dark!);
}

/** Aplica as peças e as cores escolhidas em todos os tabuleiros (chessground). */
export function applyBoardStyle() {
  let el = document.getElementById("board-style") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "board-style";
    document.head.appendChild(el);
  }
  const set = PIECE_SETS.includes(current.pieces) ? current.pieces : "cburnett";
  const roles = { pawn: "P", knight: "N", bishop: "B", rook: "R", queen: "Q", king: "K" };
  let css = `.cg-wrap cg-board { background-image: ${boardBackground(current.board)} !important; background-size: cover; }\n`;
  for (const [role, l] of Object.entries(roles)) {
    for (const [color, c] of [["white", "w"], ["black", "b"]]) {
      css += `.cg-wrap piece.${role}.${color} { background-image: url("/piece/${set}/${c}${l}.svg"); }\n`;
    }
  }
  if (!current.coords) css += ".cg-wrap coords { display: none; }\n";
  el.textContent = css;
}
