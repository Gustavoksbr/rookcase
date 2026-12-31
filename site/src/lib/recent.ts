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

export const openBoards = () => read<number[]>(BOARDS, []);
export function addBoard(id: number) {
  const list = openBoards().filter((x) => x !== id);
  list.push(id);
  write(BOARDS, list.slice(-8));
}
export function closeBoard(id: number): number[] {
  const list = openBoards().filter((x) => x !== id);
  write(BOARDS, list);
  return list;
}
