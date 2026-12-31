// Vercel Function do Rookcase web: o navegador não pode ler o chess-results, a FIDE nem as
// coleções da biblioteca do Chess.com (sem CORS). Repassa o pedido só para esses sites e devolve a resposta, com status,
// redirecionamento e cookies em cabeçalhos x-* (o navegador seguiria o redirecionamento
// sozinho e não deixa ler Set-Cookie). Mesmo protocolo de supabase/functions/proxy.
const HOSTS = /^((s\d+\.)?chess-results\.com|(www\.|ratings\.)?fide\.com|www\.chess\.com)$/i;
// no Chess.com, só as coleções da biblioteca
const CHESSCOM_PATHS = /^\/(callback\/library\/collections\/|library\/collections\/|c\/)/;
const UA =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";

async function handle(req) {
  let target;
  try {
    target = new URL(new URL(req.url).searchParams.get("url") ?? "");
  } catch {
    return new Response("url inválida", { status: 400 });
  }
  if (!/^https?:$/.test(target.protocol) || !HOSTS.test(target.hostname)) {
    return new Response("site não permitido", { status: 403 });
  }
  if (/chess\.com$/i.test(target.hostname) && !CHESSCOM_PATHS.test(target.pathname)) {
    return new Response("endereço não permitido", { status: 403 });
  }

  // cabeçalhos originais do app (Cookie, User-Agent, Referer... que o navegador não deixa mandar)
  const h = new Headers();
  try {
    const orig = JSON.parse(req.headers.get("x-headers") ?? "{}");
    for (const [k, v] of Object.entries(orig)) {
      if (!/^(host|content-length|connection|accept-encoding)$/i.test(k)) h.set(k, String(v));
    }
  } catch { /* sem cabeçalhos extras */ }
  if (!h.has("user-agent")) h.set("user-agent", UA);
  const ct = req.headers.get("content-type");
  if (ct) h.set("content-type", ct);

  const method = (req.headers.get("x-method") ?? req.method).toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : new Uint8Array(await req.arrayBuffer());
  const go = (u) => fetch(u, { method, headers: h, body, redirect: "manual", signal: AbortSignal.timeout(50000) });

  let r;
  try {
    r = await go(target);
  } catch (e) {
    // o certificado de chess-results.com às vezes é recusado; s1 é o mesmo site
    if (!/^chess-results\.com$/i.test(target.hostname)) return new Response(`falha: ${e}`, { status: 502 });
    target = new URL(target);
    target.hostname = "s1.chess-results.com";
    try {
      r = await go(target);
    } catch (e2) {
      return new Response(`falha: ${e2}`, { status: 502 });
    }
  }

  const out = new Headers({ "cache-control": "no-store" });
  out.set("x-status", String(r.status));
  out.set("x-final-url", target.toString());
  const loc = r.headers.get("location");
  if (loc) out.set("x-location", loc);
  const cookies = r.headers.getSetCookie?.() ?? [];
  if (cookies.length) out.set("x-set-cookie", cookies.join(", "));
  const rct = r.headers.get("content-type");
  if (rct) out.set("content-type", rct);
  return new Response(await r.arrayBuffer(), { status: 200, headers: out });
}

export const GET = handle;
export const POST = handle;
