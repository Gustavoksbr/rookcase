// Vercel Function: a busca de torneios e partidas FIDE (chess-results e transmissões do
// Lichess), a mesma do FIDE Tree (server/fide-worker.js). O navegador chama
// /api/fide/tournaments, /api/fide/card, /api/fide/game, /api/fide/games, /api/fide/tinfo,
// /api/fide/lichess/tours e /api/fide/lichess/tourgames.
import worker from "../../server/fide-worker.js";

const env = { LICHESS_MAX_GAMES: 150 };

async function handle(request) {
  const url = new URL(request.url);
  url.pathname = url.pathname.replace("/api/fide/", "/api/");
  const res = await worker.fetch(new Request(url, request), env, null);
  if (res.status !== 200) return res;
  // as respostas mudam pouco: cache de 6 h na CDN da Vercel
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "public, max-age=0, s-maxage=21600, stale-while-revalidate=86400");
  return new Response(res.body, { status: 200, headers });
}

export const GET = handle;
export const OPTIONS = handle;
