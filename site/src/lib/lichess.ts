// Conta do Lichess (login OAuth com PKCE, como no app) e estudos: exportar uma pasta (um
// estudo por subpasta), importar estudos e abrir uma partida na análise do Lichess.
import { getText, NetError, proxyGet } from "./net";
import { splitPgn } from "./pgn";

const HOST = "https://lichess.org";
const CLIENT_ID = "rookcase";
const KEY = "rookcase.lichess";
const redirect = () => `${location.origin}/lichess`;

interface Account {
  token: string;
  user: string;
}

export function account(): Account | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

function b64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function random(n: number) {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

/** Vai para a página de login do Lichess; volta em /lichess. */
export async function login(returnTo = location.pathname) {
  const verifier = random(48);
  const state = random(18);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  sessionStorage.setItem("lichess.oauth", JSON.stringify({ verifier, state, returnTo }));
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: redirect(),
    code_challenge_method: "S256",
    code_challenge: challenge,
    scope: "study:read study:write",
    state,
  });
  location.href = `${HOST}/oauth?${q}`;
}

/** Termina o login (na volta do Lichess). Devolve para onde voltar. */
export async function finishLogin(): Promise<string> {
  const p = new URLSearchParams(location.search);
  const saved = JSON.parse(sessionStorage.getItem("lichess.oauth") ?? "null");
  sessionStorage.removeItem("lichess.oauth");
  if (!saved || p.get("state") !== saved.state) throw new NetError("A resposta do login não confere. Tente de novo.");
  const code = p.get("code");
  if (!code) throw new NetError(p.get("error_description") ?? "Login cancelado.");
  const r = await fetch(`${HOST}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: saved.verifier, redirect_uri: redirect(), client_id: CLIENT_ID }),
  });
  if (!r.ok) throw new NetError(`O Lichess recusou o login (${r.status}).`);
  const token = (await r.json()).access_token as string;
  const acc = await fetch(`${HOST}/api/account`, { headers: { Authorization: `Bearer ${token}` } });
  if (!acc.ok) throw new NetError(`O Lichess não aceitou a permissão (${acc.status}).`);
  localStorage.setItem(KEY, JSON.stringify({ token, user: (await acc.json()).username }));
  return saved.returnTo || "/";
}

export async function logout() {
  const a = account();
  localStorage.removeItem(KEY);
  if (a) await fetch(`${HOST}/api/token`, { method: "DELETE", headers: { Authorization: `Bearer ${a.token}` } }).catch(() => {});
}

async function send(method: string, path: string, body?: Record<string, string>): Promise<Response> {
  const a = account();
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${HOST}${path}`, {
      method,
      headers: { ...(a ? { Authorization: `Bearer ${a.token}` } : {}), ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: body ? new URLSearchParams(body) : undefined,
    });
    if (r.status === 429 && i < 2) {
      await new Promise((res) => setTimeout(res, 61000));
      continue;
    }
    if (r.status === 401 && a) localStorage.removeItem(KEY);
    return r;
  }
  throw new NetError("Lichess: muitas requisições.");
}

async function err(r: Response) {
  try {
    const j = await r.json();
    if (j?.error) return String(typeof j.error === "string" ? j.error : JSON.stringify(j.error));
  } catch { /* sem corpo */ }
  return r.status === 401 ? "a conexão com o Lichess expirou; entre de novo" : `o Lichess respondeu ${r.status}`;
}

/** Estudos da conta (os privados também). */
export async function myStudies(): Promise<{ id: string; name: string }[]> {
  const a = account();
  if (!a) return [];
  const r = await send("GET", `/api/study/by/${a.user}`);
  if (!r.ok) throw new NetError(await err(r));
  return (await r.text())
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
    .map((j) => ({ id: j.id, name: j.name }));
}

async function createStudy(name: string, visibility: string): Promise<{ id: string; empty?: string }> {
  const r = await send("POST", "/api/study", {
    name: name.slice(0, 100),
    visibility,
    computer: "everyone",
    explorer: "everyone",
    cloneable: "everyone",
    shareable: "everyone",
    chat: "member",
  });
  if (!r.ok) throw new NetError(await err(r));
  const id = (await r.json()).id as string;
  const pgn = await send("GET", `/api/study/${id}.pgn`);
  const empty = pgn.ok ? (await pgn.text()).match(/\[ChapterURL "[^"]*\/([A-Za-z0-9]{8})"\]/)?.[1] : undefined;
  return { id, empty };
}

/** Importa as partidas como capítulos (até 64 por estudo). Devolve quantas entraram. */
async function importChapters(studyId: string, pgns: string[], progress?: (n: number) => void): Promise<number> {
  let done = 0;
  for (let i = 0; i < pgns.length; i += 8) {
    const batch = pgns.slice(i, i + 8);
    const r = await send("POST", `/api/study/${studyId}/import-pgn`, { pgn: batch.join("\n\n\n") });
    if (!r.ok) {
      if (done === 0) throw new NetError(await err(r));
      break;
    }
    const j = await r.json().catch(() => ({}));
    done += Array.isArray(j.chapters) ? j.chapters.length : batch.length;
    progress?.(done);
    if (j.error) break; // estudo cheio
  }
  return done;
}

/** Envia grupos de partidas: um estudo por grupo (dividido em partes de 64). Devolve os links. */
export async function exportStudies(
  groups: { name: string; pgns: string[] }[],
  visibility: string,
  existing: string | null,
  tick: (msg: string) => void,
): Promise<{ sent: number; links: string[] }> {
  let sent = 0;
  const links: string[] = [];
  if (existing) {
    const all = groups.flatMap((g) => g.pgns);
    sent = await importChapters(existing, all, (n) => tick(`${n} de ${all.length} enviadas…`));
    return { sent, links: [`${HOST}/study/${existing}`] };
  }
  for (const g of groups) {
    const parts = Math.ceil(g.pgns.length / 64);
    for (let p = 0; p < parts; p++) {
      const chunk = g.pgns.slice(p * 64, (p + 1) * 64);
      const name = parts > 1 ? `${g.name} (${p + 1})` : g.name;
      tick(`Criando o estudo "${name}"…`);
      const { id, empty } = await createStudy(name, visibility);
      const n = await importChapters(id, chunk, (k) => tick(`"${name}": ${k} de ${chunk.length}…`));
      if (n > 0 && empty) await send("DELETE", `/api/study/${id}/${empty}`).catch(() => {});
      sent += n;
      links.push(`${HOST}/study/${id}`);
    }
  }
  return { sent, links };
}

/** Abre a partida na análise do Lichess (importada como partida pública). */
export async function importGame(pgn: string): Promise<string> {
  const r = await send("POST", "/api/import", { pgn });
  if (!r.ok) throw new NetError(await err(r));
  const j = await r.json();
  return j.url ?? `${HOST}/${j.id}`;
}

export interface Online {
  title: string;
  pgn: string;
  count: number;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/** Estudo/capítulo ou partida do Lichess, coleção do Chess.com, ou as últimas de um usuário. */
export async function fetchOnline(input: string, userSite: "lichess" | "chesscom" = "lichess", max = 20): Promise<Online> {
  const text = input.trim();
  if (!text) throw new NetError("Cole um link ou digite um usuário.");
  let url: URL | null = null;
  if (text.includes(".") || text.includes("/")) {
    try {
      url = new URL(text.startsWith("http") ? text : `https://${text}`);
    } catch { /* não é link */ }
  }
  if (!url) {
    const user = text.replace(/^@/, "");
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(user)) throw new NetError("Não reconheci esse link ou usuário.");
    return userSite === "lichess" ? lichessUser(user, max) : chesscomUser(user, max);
  }
  const host = url.hostname.toLowerCase();
  const seg = url.pathname.split("/").filter(Boolean);
  if (host.endsWith("lichess.org")) {
    if (seg[0] === "study" && seg[1]) {
      const a = account();
      const path = seg[2] ? `/api/study/${seg[1]}/${seg[2]}.pgn` : `/api/study/${seg[1]}.pgn`;
      const r = await fetch(`${HOST}${path}?comments=true&variations=true&clocks=false`, {
        headers: a ? { Authorization: `Bearer ${a.token}` } : {},
      });
      if (r.status === 404 || r.status === 403) throw new NetError("Estudo não encontrado. Se for privado, entre com a conta do Lichess em Ajustes.");
      if (!r.ok) throw new NetError(`O Lichess respondeu ${r.status}.`);
      const pgn = await r.text();
      const games = splitPgn(pgn);
      if (!games.length) throw new NetError("Esse estudo está vazio.");
      return { title: pgn.match(/\[StudyName "([^"]*)"\]/)?.[1] ?? "Estudo do Lichess", pgn: games.join("\n\n"), count: games.length };
    }
    if (seg[0] === "@" && seg[1]) return lichessUser(seg[1], max);
    if (seg[0] && /^[A-Za-z0-9]{8,12}$/.test(seg[0])) {
      const pgn = await getText(`${HOST}/game/export/${seg[0].slice(0, 8)}?clocks=false&evals=false`, "application/x-chess-pgn");
      return { title: "Lichess", pgn, count: 1 };
    }
    throw new NetError("Link do Lichess não reconhecido. Use um estudo, uma partida ou um perfil.");
  }
  if (host.endsWith("chess.com")) {
    if (seg[0] === "member" && seg[1]) return chesscomUser(seg[1], max);
    if (seg.includes("collection") || seg.includes("collections") || seg[0] === "c") return chesscomCollection(url);
    throw new NetError("Link do Chess.com não reconhecido. Use o link de uma coleção da biblioteca (Game Collections).");
  }
  throw new NetError("Só links do Lichess e do Chess.com.");
}

async function lichessUser(user: string, max: number): Promise<Online> {
  const pgn = await getText(`${HOST}/api/games/user/${user}?max=${max}&clocks=false&evals=false&opening=true`, "application/x-chess-pgn");
  const games = splitPgn(pgn);
  if (!games.length) throw new NetError(`O usuário ${user} não tem partidas no Lichess.`);
  return { title: `Lichess · ${user}`, pgn: games.reverse().join("\n\n"), count: games.length };
}

async function chesscomUser(user: string, max: number): Promise<Online> {
  const u = user.toLowerCase();
  const list = JSON.parse(await getText(`https://api.chess.com/pub/player/${u}/games/archives`, "application/json"));
  const archives: string[] = list.archives ?? [];
  if (!archives.length) throw new NetError(`O usuário ${user} não tem partidas no Chess.com.`);
  let games: string[] = [];
  for (const a of [...archives].reverse()) {
    games = [...splitPgn(await getText(`${a}/pgn`)), ...games];
    if (games.length >= max) break;
  }
  games = games.slice(-max);
  return { title: `Chess.com · ${user}`, pgn: games.join("\n\n"), count: games.length };
}

async function chesscomCollection(url: URL): Promise<Online> {
  let id = url.pathname.match(UUID)?.[0];
  if (!id) {
    const html = (await proxyGet(url.toString())).replace(/\\u([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    id = html.match(/libraryCollection[^{]*\{"id":"([0-9a-f-]{36})"/)?.[1];
    if (!id) throw new NetError("Não encontrei a coleção nessa página. Ela está compartilhada por link?");
  }
  const pgns: string[] = [];
  let title = "Coleção do Chess.com";
  for (let page = 1, total = 1; page <= total && page <= 50; page++) {
    const j = JSON.parse(await proxyGet(`https://www.chess.com/callback/library/collections/${id}/items?page=${page}&itemsPerPage=100&gameSort=1`));
    if (typeof j.details?.name === "string") title = j.details.name;
    total = Number(j.meta?.totalPages ?? 1);
    for (const item of j.data ?? []) {
      const d = item.typeSpecificData ?? {};
      const pgn: string | undefined = d.pgn ?? d.shareData?.pgn;
      if (pgn?.trim()) pgns.push(item.id ? `[BookcaseSourceId "chesscom-lib:${item.id}"]\n${pgn.trim()}` : pgn.trim());
    }
  }
  if (!pgns.length) throw new NetError(`A coleção "${title}" não tem partidas que eu consiga ler.`);
  return { title, pgn: pgns.reverse().join("\n\n"), count: pgns.length };
}
