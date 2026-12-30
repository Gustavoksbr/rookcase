// Intermediário da versão web do Rookcase: o navegador não pode ler o chess-results
// nem a FIDE (sem CORS). Repassa o pedido só para esses sites e devolve a resposta,
// com status, redirecionamento e cookies em cabeçalhos x-* (o navegador não deixa ler os
// originais nem seguiria o redirecionamento do jeito que o app precisa).
const HOSTS = /^((s\d+\.)?chess-results\.com|(www\.|ratings\.)?fide\.com)$/i;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-headers, x-method",
  "Access-Control-Expose-Headers": "x-status, x-location, x-set-cookie, x-final-url, content-type",
  "Access-Control-Max-Age": "86400",
};

const UA =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  let target: URL;
  try {
    target = new URL(new URL(req.url).searchParams.get("url") ?? "");
  } catch {
    return new Response("url inválida", { status: 400, headers: CORS });
  }
  if (!/^https?:$/.test(target.protocol) || !HOSTS.test(target.hostname)) {
    return new Response("site não permitido", { status: 403, headers: CORS });
  }

  // cabeçalhos originais do app (Cookie, User-Agent, Referer... que o navegador não deixa mandar)
  const h = new Headers();
  try {
    const orig = JSON.parse(req.headers.get("x-headers") ?? "{}") as Record<string, string>;
    for (const [k, v] of Object.entries(orig)) {
      if (!/^(host|content-length|connection|accept-encoding)$/i.test(k)) h.set(k, String(v));
    }
  } catch { /* sem cabeçalhos extras */ }
  if (!h.has("user-agent")) h.set("user-agent", UA);
  const ct = req.headers.get("content-type");
  if (ct) h.set("content-type", ct);

  const method = (req.headers.get("x-method") ?? req.method).toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : new Uint8Array(await req.arrayBuffer());

  const go = (u: URL) => fetch(u, { method, headers: h, body, redirect: "manual" });
  let r: Response;
  try {
    r = await go(target);
  } catch (e) {
    // o certificado de chess-results.com às vezes é recusado; s1 é o mesmo site
    if (/^chess-results\.com$/i.test(target.hostname)) {
      target = new URL(target);
      target.hostname = "s1.chess-results.com";
      try {
        r = await go(target);
      } catch (e2) {
        return new Response(`falha: ${e2}`, { status: 502, headers: CORS });
      }
    } else {
      return new Response(`falha: ${e}`, { status: 502, headers: CORS });
    }
  }

  const out = new Headers(CORS);
  out.set("x-status", String(r.status));
  out.set("x-final-url", target.toString());
  const loc = r.headers.get("location");
  if (loc) out.set("x-location", loc);
  const cookies = r.headers.getSetCookie?.() ?? [];
  if (cookies.length) out.set("x-set-cookie", cookies.join(", "));
  const rct = r.headers.get("content-type");
  if (rct) out.set("content-type", rct);
  return new Response(await r.arrayBuffer(), { status: 200, headers: out });
});
