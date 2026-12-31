// Explorador de aberturas do Lichess (mestres e partidas do Lichess).
export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

export interface ExplorerData {
  white: number;
  draws: number;
  black: number;
  moves: ExplorerMove[];
  opening?: { eco: string; name: string } | null;
}

export type ExplorerDb = "masters" | "lichess";

const cache = new Map<string, ExplorerData>();

export async function fetchExplorer(db: ExplorerDb, fen: string, signal?: AbortSignal): Promise<ExplorerData> {
  const url =
    db === "masters"
      ? `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&moves=15&topGames=0`
      : `https://explorer.lichess.ovh/lichess?variant=standard&fen=${encodeURIComponent(fen)}&moves=15&topGames=0&recentGames=0&speeds=blitz,rapid,classical&ratings=1800,2000,2200,2500`;
  const hit = cache.get(url);
  if (hit) return hit;
  const r = await fetch(url, { signal });
  if (r.status === 429) throw new Error("O Lichess pediu para esperar um pouco (muitas consultas).");
  if (r.status === 401) throw new Error("O explorador do Lichess pediu login para esta base.");
  if (!r.ok) throw new Error(`Explorador indisponível (HTTP ${r.status}).`);
  const d = (await r.json()) as ExplorerData;
  cache.set(url, d);
  return d;
}
