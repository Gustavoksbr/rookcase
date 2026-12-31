// Acesso à rede: sites com CORS direto; os outros (coleções do Chess.com, chess-results)
// pelo intermediário do próprio site (/api/proxy e /api/fide/*).

export class NetError extends Error {}

export async function getText(url: string, accept?: string, signal?: AbortSignal): Promise<string> {
  let r: Response;
  try {
    r = await fetch(url, { headers: accept ? { Accept: accept } : {}, signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new NetError(`Sem conexão com ${new URL(url).host}.`);
  }
  if (r.status === 404) throw new NetError("Não encontrado (404). Confira o link ou o usuário.");
  if (r.status === 401 || r.status === 403) throw new NetError(`Acesso negado por ${new URL(url).host}. Precisa estar público ou compartilhado por link.`);
  if (r.status === 429) throw new NetError(`${new URL(url).host} pediu para esperar um pouco (muitas requisições).`);
  if (!r.ok) throw new NetError(`Erro ${r.status} ao acessar ${new URL(url).host}.`);
  return r.text();
}

export async function getJson<T = any>(url: string, signal?: AbortSignal): Promise<T> {
  return JSON.parse(await getText(url, "application/json", signal));
}

/** GET pelo intermediário, seguindo os redirecionamentos. */
export async function proxyGet(url: string, signal?: AbortSignal): Promise<string> {
  let cur = url;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(`/api/proxy?url=${encodeURIComponent(cur)}`, { method: "POST", headers: { "x-method": "GET" }, signal });
    if (!r.ok) throw new NetError(`O intermediário recusou (${r.status}).`);
    const status = Number(r.headers.get("x-status") ?? 200);
    const loc = r.headers.get("x-location");
    if (status >= 300 && status < 400 && loc) {
      cur = new URL(loc, cur).toString();
      continue;
    }
    if (status === 404) throw new NetError("Não encontrado (404). Confira o link.");
    if (status >= 400) throw new NetError(`Erro ${status} ao acessar ${new URL(cur).host}.`);
    return r.text();
  }
  throw new NetError("Redirecionamentos demais.");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Rotas da busca FIDE (chess-results e transmissões do Lichess). */
export async function fideApi<T = any>(path: string, params: Record<string, string | string[] | undefined>, signal?: AbortSignal): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) v.filter(Boolean).forEach((x) => q.append(k, x));
    else if (v) q.set(k, v);
  }
  for (let attempt = 0; ; attempt++) {
    let r: Response;
    try {
      r = await fetch(`/api/fide/${path}?${q}`, { signal });
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      if (attempt < 1) {
        await sleep(2000);
        continue;
      }
      throw new NetError("Sem conexão com o intermediário da busca FIDE.");
    }
    let data: any;
    try {
      data = await r.json();
    } catch {
      throw new NetError(`A busca FIDE respondeu algo inesperado (HTTP ${r.status}).`);
    }
    if ((r.status >= 500 || r.status === 429) && attempt < 1) {
      await sleep(3000);
      continue;
    }
    if (!r.ok || data.error) throw new NetError(data.error || `HTTP ${r.status}`);
    return data as T;
  }
}

export interface FidePlayer {
  id: number;
  name: string;
  title?: string;
  federation?: string;
  year?: number;
  standard?: number;
  rapid?: number;
  blitz?: number;
}

/** Lista FIDE pela API do Lichess (tem CORS). */
export const searchFide = (q: string, signal?: AbortSignal) =>
  getJson<FidePlayer[]>(`https://lichess.org/api/fide/player?q=${encodeURIComponent(q)}`, signal);
export const fidePlayer = (id: string | number) => getJson<FidePlayer>(`https://lichess.org/api/fide/player/${id}`);
