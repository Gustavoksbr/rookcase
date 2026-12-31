// "Continuar de onde parou" e os tabuleiros abertos (abas no topo da análise).

const LAST = "rookcase.last";
const BOARDS = "rookcase.boards";

export interface Last {
  id: number;
  /** caminho do lance (índices dos filhos), para voltar no mesmo lance */
  path: number[];
  at: number;
}

function read<T>(k: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* sem armazenamento */ }
}

export const lastOpened = () => read<Last | null>(LAST, null);
export const lastPathFor = (id: number) => (lastOpened()?.id === id ? lastOpened()!.path : null);
export const setLastOpened = (id: number, path: number[]) => write(LAST, { id, path, at: Date.now() });

/** Abas abertas na Análise: "12" = partida 12; "t5" = árvore da pasta (ou jogador) 5. */
export const openBoards = () => read<(string | number)[]>(BOARDS, []).map(String);
export function addBoard(key: string | number) {
  const k = String(key);
  const list = openBoards();
  if (list.includes(k)) return;
  list.push(k);
  // as árvores ficam; das partidas, só as 8 mais recentes
  const trees = list.filter((x) => x.startsWith("t"));
  const games = list.filter((x) => !x.startsWith("t")).slice(-8);
  write(BOARDS, list.filter((x) => trees.includes(x) || games.includes(x)));
}
export function closeBoard(key: string | number): string[] {
  const list = openBoards().filter((x) => x !== String(key));
  write(BOARDS, list);
  return list;
}
export const tabUrl = (key: string) => (key.startsWith("t") ? `/analise/arvore/${key.slice(1)}` : `/analise/${key}`);
