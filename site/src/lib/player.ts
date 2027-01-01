// Partidas de um jogador (como no app): uma pasta "jogador" com uma pasta-fonte para cada
// conta (Lichess, Chess.com, FIDE). Atualizar baixa só o que falta e a árvore junta tudo.
import { parsePgn } from "chessops/pgn";
import * as db from "./db";
import { pgnHeaders, recordFromPgn, setHeader, speedOf, splitPgn, SUBJECT_HEADER } from "./pgn";
import { fideApi, fidePlayer, getJson, NetError, type FidePlayer } from "./net";
import { nameParts, nameScore, normName, personSim, sameUser, surname } from "./names";

export type Site = "lichess" | "chesscom" | "fide";

export const siteLabel = (s: string) => ({ lichess: "Lichess", chesscom: "Chess.com", fide: "FIDE", otb: "FIDE" })[s] ?? s;

/** Filtro de download de uma fonte (o que não passa nem é baixado). */
export interface DownloadFilter {
  speeds: string[];
  /** AAAA.MM.DD; vazio = desde sempre */
  from: string;
}

export interface Tour {
  key: string;
  src: "cr" | "lichess";
  name: string;
  date: string;
  url: string;
  tnr?: string;
  snr?: string | null;
  tourId?: string;
  tourSlug?: string;
  roundSlug?: string;
  roundId?: string;
  status: "unknown" | "ok" | "none" | "junk" | "online" | "error";
  junk?: string;
  error?: string;
  count: number;
  verified?: number;
  via?: string;
  /** Clássico, Rápido, Blitz ('-' = não se sabe) */
  speed?: string;
}

export interface SourceMeta {
  site: Site;
  /** usuário do site ou ID FIDE */
  user: string;
  /** nome na lista FIDE */
  name?: string;
  dl: DownloadFilter;
  cursor?: Record<string, any>;
  tours?: Record<string, Tour>;
  skipped?: string[];
  aliases?: string[];
  lastRun?: number;
  lastError?: string;
}

export const sourceMeta = (f: db.Folder) => (f.meta ?? {}) as SourceMeta;
export const isPlayer = (f: db.Folder | undefined) => f?.kind === "player";

const sourceName = (site: Site, user: string) => (site === "fide" ? `FIDE (${user})` : `${siteLabel(site)} (${user})`);

/** Confere a conta e devolve um resumo (país, ratings, número de partidas). */
export async function verifyAccount(site: "lichess" | "chesscom", user: string): Promise<string> {
  user = user.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(user)) throw new NetError("Usuário inválido.");
  if (site === "lichess") {
    const j = await getJson(`https://lichess.org/api/user/${user}`).catch((e) => {
      throw new NetError(/404/.test(String(e)) ? "Essa conta não existe no Lichess." : String(e.message ?? e));
    });
    if (j.disabled) throw new NetError("Essa conta do Lichess está desativada.");
    const parts: string[] = [];
    for (const k of ["blitz", "rapid", "classical"]) if (j.perfs?.[k]?.games) parts.push(`${k} ${j.perfs[k].rating}`);
    if (j.count?.all != null) parts.push(`${j.count.all} partidas`);
    return parts.join(" · ");
  }
  const u = user.toLowerCase();
  await getJson(`https://api.chess.com/pub/player/${u}`).catch((e) => {
    throw new NetError(/404|410/.test(String(e)) ? "Essa conta não existe no Chess.com." : String(e.message ?? e));
  });
  const parts: string[] = [];
  try {
    const st = await getJson(`https://api.chess.com/pub/player/${u}/stats`);
    for (const k of ["blitz", "rapid", "daily"]) if (st[`chess_${k}`]?.last) parts.push(`${k} ${st[`chess_${k}`].last.rating}`);
  } catch { /* sem estatísticas */ }
  return parts.join(" · ");
}

/** Cria a pasta do jogador, as fontes e a subpasta Prep. Devolve o id da pasta. */
export async function createPlayer(
  parentId: number | null,
  name: string,
  accounts: { lichess?: string; chesscom?: string; fide?: FidePlayer },
  dls: Partial<Record<Site, DownloadFilter>>,
): Promise<number> {
  const none: DownloadFilter = { speeds: [], from: "" };
  const id = await db.addFolder(parentId, name);
  const f = (await db.getFolder(id))!;
  await db.updateFolder({ ...f, kind: "player", meta: { fideId: accounts.fide?.id ?? null } });
  if (accounts.lichess) await addSource(id, "lichess", accounts.lichess.trim(), dls.lichess ?? none);
  if (accounts.chesscom) await addSource(id, "chesscom", accounts.chesscom.trim(), dls.chesscom ?? none);
  if (accounts.fide) await addSource(id, "fide", String(accounts.fide.id), dls.fide ?? none, accounts.fide.name);
  await db.addFolder(id, "Prep");
  return id;
}

export async function addSource(playerId: number, site: Site, user: string, dl: DownloadFilter, fideName?: string): Promise<number> {
  const id = await db.addFolder(playerId, sourceName(site, user));
  const f = (await db.getFolder(id))!;
  const meta: SourceMeta = { site, user, dl, ...(fideName ? { name: fideName, aliases: [fideName] } : {}) };
  await db.updateFolder({ ...f, kind: "source", meta });
  return id;
}

export async function sourcesOf(playerId: number): Promise<db.Folder[]> {
  return (await db.allFolders()).filter((f) => f.parentId === playerId && f.kind === "source");
}

async function patchMeta(id: number, fn: (m: SourceMeta) => void) {
  const f = await db.getFolder(id);
  if (!f) return;
  const m = { ...(f.meta ?? {}) } as SourceMeta;
  fn(m);
  await db.updateFolder({ ...f, meta: m });
}

/** Troca o filtro de download; as partidas que já estão aqui ficam (o filtro de ver escolhe). */
export async function setDownloadFilter(sourceId: number, dl: DownloadFilter) {
  await patchMeta(sourceId, (m) => {
    const changed = JSON.stringify(m.dl) !== JSON.stringify(dl);
    m.dl = dl;
    if (changed) m.cursor = undefined;
  });
}

// ------------------------------------------------------------------- download

export type Tick = (msg: string) => void;

interface Pending {
  text: string;
  side: string;
  key: string;
  tour?: string;
  speed?: string;
}

/** Grava as partidas novas (as que já estão na fonte, pela chave, ficam de fora). */
async function save(source: db.Folder, items: Pending[], known: Set<string>): Promise<number> {
  const recs: db.Game[] = [];
  for (const it of items) {
    if (!it.key || known.has(it.key)) continue;
    let text = it.side ? setHeader(it.text, SUBJECT_HEADER, it.side) : it.text;
    if (it.speed && !/\[TimeControl\s+"\d/.test(text)) text = setHeader(text, "BookcaseSpeed", it.speed);
    const g = parsePgn(text)[0];
    if (!g || !g.moves.children.length) continue;
    known.add(it.key);
    recs.push({ ...recordFromPgn(g, source.id!), key: it.key, tour: it.tour });
  }
  await db.putGames(recs);
  return recs.length;
}

/** Chaves das partidas que a fonte já tem (as que vieram de backup não têm a chave: calcula). */
async function knownKeys(sourceId: number, site?: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (const g of await db.gamesIn(sourceId)) {
    const k = g.key || (site ? keyFromPgn(site, g.pgn) : "");
    if (k) out.add(k);
  }
  return out;
}

function keyFromPgn(site: string, pgn: string): string {
  const h = pgnHeaders(pgn);
  if (site === "lichess") {
    const id = h.GameId || h.Site?.match(/lichess\.org\/(\w{8})/)?.[1];
    return id ? `li:${id}` : "";
  }
  if (site === "chesscom") return h.Link ? `cc:${h.Link}` : "";
  return fideKey(h, sanTokens(pgn));
}

const fideKey = (h: Record<string, string>, moves: string[]) =>
  `fide:${moves.length >= 16 ? "" : (h.Date ?? "").slice(0, 4)}|${surname(h.White ?? "")}~${surname(h.Black ?? "")}|${moves.slice(0, 30).join("")}`;

const SOURCE_NAME = /^(Lichess|Chess\.com|FIDE) \((.+)\)$/;

/**
 * O backup .pgn guarda só os nomes das pastas: um jogador restaurado vira pasta comum.
 * Reconhece as pastas "Lichess (usuário)", "Chess.com (usuário)" e "FIDE (ID)" (os nomes
 * do app e do site) e volta a marcar a pasta de cima como jogador. Devolve se mudou algo.
 */
export async function repairPlayers(): Promise<boolean> {
  const all = await db.allFolders();
  let changed = false;
  for (const f of all) {
    if (f.kind || f.parentId === null) continue;
    const m = f.name.match(SOURCE_NAME);
    const parent = all.find((p) => p.id === f.parentId);
    if (!m || !parent || parent.kind === "source") continue;
    const site: Site = m[1] === "Lichess" ? "lichess" : m[1] === "FIDE" ? "fide" : "chesscom";
    if (site === "fide" && !/^\d{4,12}$/.test(m[2])) continue;
    const meta: SourceMeta = { site, user: m[2], dl: { speeds: [], from: "" } };
    await db.updateFolder({ ...f, kind: "source", meta });
    if (parent.kind !== "player") {
      parent.kind = "player";
      await db.updateFolder({ ...parent, kind: "player", meta: { ...(parent.meta ?? {}), ...(site === "fide" ? { fideId: Number(m[2]) } : {}) } });
    }
    changed = true;
  }
  return changed;
}

const oddVariant = (h: Record<string, string>) =>
  (h.Variant && !/^(standard|chess)$/i.test(h.Variant)) || h.SetUp === "1" || !!h.FEN;

/** Baixa o que falta de uma fonte. Devolve quantas partidas novas entraram. */
export async function downloadSource(source: db.Folder, tick: Tick, signal: AbortSignal): Promise<number> {
  const m = sourceMeta(source);
  let added = 0;
  try {
    if (m.site === "lichess") added = await lichess(source, tick, signal);
    else if (m.site === "chesscom") added = await chesscom(source, tick, signal);
    else added = await fide(source, tick, signal);
    await patchMeta(source.id!, (x) => {
      x.lastRun = Date.now();
      x.lastError = undefined;
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    await patchMeta(source.id!, (x) => (x.lastError = String((e as Error).message ?? e)));
    throw e;
  }
  return added;
}

const PERF: Record<string, string> = {
  Bullet: "bullet,ultraBullet",
  Blitz: "blitz",
  Rápido: "rapid",
  Clássico: "classical",
  Correspondência: "correspondence",
};

const pgnDateMs = (d: string, end = false) => {
  const m = d.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  if (!m) return undefined;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) + (end ? 86400000 : 0);
};

/** Lichess: partidas em stream (da mais nova para a mais antiga), já filtradas pelo servidor. */
async function lichess(source: db.Folder, tick: Tick, signal: AbortSignal): Promise<number> {
  const m = sourceMeta(source);
  const user = m.user;
  const known = await knownKeys(source.id!, m.site);
  const sig = JSON.stringify(m.dl);
  const cursor: Record<string, any> = m.cursor?.sig === sig ? { ...m.cursor } : { sig };
  const base: Record<string, string> = { clocks: "true", evals: "false", opening: "true" };
  if (m.dl.speeds.length) base.perfType = m.dl.speeds.map((s) => PERF[s]).filter(Boolean).join(",");
  const since = pgnDateMs(m.dl.from);
  let added = 0;

  const run = async (params: Record<string, string>, label: string, onTime: (t: number) => void) => {
    tick(`Lichess (${user}): ${label}…`);
    const q = new URLSearchParams({ ...base, ...params });
    const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${q}`, {
      headers: { Accept: "application/x-chess-pgn" },
      signal,
    });
    if (r.status === 404) throw new NetError("usuário não encontrado no Lichess");
    if (r.status === 429) throw new NetError("o Lichess pediu para esperar um pouco (muitas requisições)");
    if (!r.ok || !r.body) throw new NetError(`o Lichess respondeu ${r.status}`);
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    let batch: string[] = [];
    const flush = async () => {
      const items: Pending[] = [];
      for (const text of batch) {
        const h = pgnHeaders(text);
        if (oddVariant(h)) continue;
        const id = (h.GameId || h.Site?.match(/lichess\.org\/(\w{8})/)?.[1]) ?? "";
        const t = pgnDateMs(h.UTCDate ?? "") ?? 0;
        if (t) onTime(t + timeMs(h.UTCTime));
        items.push({ text, side: sameUser(h.White, user) ? "white" : sameUser(h.Black, user) ? "black" : "", key: `li:${id}` });
      }
      batch = [];
      added += await save(source, items, known);
      tick(`Lichess (${user}): ${added} nova(s)…`);
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value.replace(/\r\n/g, "\n");
      const parts = buf.split(/\n\s*\n(?=\[Event )/);
      buf = parts.pop() ?? "";
      batch.push(...parts.map((s) => s.trim()).filter(Boolean));
      if (batch.length >= 100) await flush();
    }
    batch.push(...splitPgn(buf));
    await flush();
  };

  const saveCursor = () => patchMeta(source.id!, (x) => (x.cursor = cursor));
  // 1) as novas desde o último download
  if (cursor.newest) {
    let top = cursor.newest as number;
    await run({ since: String(Math.max(since ?? 0, top + 1)) }, "partidas novas", (t) => (top = Math.max(top, t)));
    cursor.newest = top;
    await saveCursor();
  }
  // 2) o histórico (ou o que faltou de um download interrompido)
  if (!cursor.complete) {
    const params: Record<string, string> = {};
    if (since) params.since = String(since);
    if (cursor.oldest) params.until = String(cursor.oldest - 1);
    try {
      await run(params, cursor.oldest ? "continuando" : "histórico", (t) => {
        cursor.newest = Math.max(cursor.newest ?? 0, t);
        cursor.oldest = Math.min(cursor.oldest ?? Infinity, t);
      });
      cursor.complete = true;
    } finally {
      await saveCursor();
    }
  }
  return added;
}

const timeMs = (t: string | undefined) => {
  const m = (t ?? "").match(/^(\d{2}):(\d{2}):(\d{2})/);
  return m ? ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 : 0;
};

/** Chess.com: arquivo mês a mês (os meses completos não são baixados de novo). */
async function chesscom(source: db.Folder, tick: Tick, signal: AbortSignal): Promise<number> {
  const m = sourceMeta(source);
  const u = m.user.toLowerCase();
  const known = await knownKeys(source.id!, m.site);
  const sig = JSON.stringify(m.dl);
  const cursor: Record<string, any> = m.cursor?.sig === sig ? { ...m.cursor } : { sig };
  const done = new Set<string>(cursor.done ?? []);
  let uuid: string | undefined;
  try {
    uuid = (await getJson(`https://api.chess.com/pub/player/${u}`, signal)).uuid;
  } catch { /* segue pelo nome */ }
  const list = await getJson<{ archives: string[] }>(`https://api.chess.com/pub/player/${u}/games/archives`, signal);
  const month = (url: string) => url.split("/").slice(-2).join(".");
  const archives = list.archives ?? [];
  const latest = archives.length ? month(archives.at(-1)!) : "";
  const fromM = m.dl.from.slice(0, 7);
  const wanted = archives.filter((a) => {
    const mo = month(a);
    if (done.has(mo) && mo !== latest) return false;
    return !fromM || mo >= fromM;
  });
  let added = 0;
  let i = 0;
  for (const url of wanted.reverse()) {
    i++;
    tick(`Chess.com (${m.user}): mês ${month(url).replace(".", "/")} (${i} de ${wanted.length})…`);
    const data = await getJson<{ games: any[] }>(url, signal);
    const items: Pending[] = [];
    for (const g of data.games ?? []) {
      if (g.rules !== "chess" || typeof g.pgn !== "string") continue;
      const side = ["white", "black"].find((c) => sameUser(g[c]?.username, u) || (uuid && g[c]?.uuid === uuid)) ?? "";
      let text: string = g.pgn;
      if (typeof g.rated === "boolean") text = setHeader(text, "Rated", String(g.rated));
      const h = pgnHeaders(text);
      if (oddVariant(h)) continue;
      if (m.dl.from && (h.Date ?? "") < m.dl.from) continue;
      if (m.dl.speeds.length) {
        if (!m.dl.speeds.includes(speedOf(new Map(Object.entries(h))))) continue;
      }
      items.push({ text, side, key: `cc:${g.url ?? g.uuid}` });
    }
    added += await save(source, items, known);
    done.add(month(url));
    cursor.done = [...done].sort();
    await patchMeta(source.id!, (x) => (x.cursor = cursor));
  }
  return added;
}

// ----------------------------------------------------------------------- FIDE

const ONLINE_RE = /titled[- ]tuesday|online|esports|e-sports|chess[- .]?com|speed[- ]?chess|bullet|freestyle|chess[- ]?960|fischer[- ]random|bughouse|global[- ]chess[- ]league|champions[- ]chess[- ]tour|training[- ]match|\bcct\b|division[- ]\d|airthings|chessable[- ]masters|chesskid[- ]cup|meltwater|julius[- ]baer|aimchess|opera[- ]euro|magnus[- ]carlsen[- ]invitational|play-?in/i;
const ONLINE_SITE_RE = /chess\.com|lichess\.org|chess24|internet|online|^-$/i;
const JUNK_RE = /\b(test\w*|prueba\w*|teste\w*|seminar\w*|semin[aá]rio|demo|curso|course|exemplo|example|ejemplo|probe|workshop|ensayo|examen|exame|exam|practica|pr[aá]ctica|simulacro|ejercicio|exercise)\b|_test|test_/i;

function junkReason(name: string, date: string): string | undefined {
  if (JUNK_RE.test(name)) return "nome de torneio de teste";
  const y = parseInt(date.slice(0, 4), 10);
  if (y && y < 1990) return "data impossível";
  if (date && date > new Date().toISOString().slice(0, 10)) return "ainda não aconteceu";
  return undefined;
}

const kindSpeed = (k: string | null | undefined) => (k === "standard" ? "Clássico" : k === "rapid" ? "Rápido" : k === "blitz" ? "Blitz" : undefined);
const nameSpeed = (s: string) => (/blitz|rel[aâ]mpago|lampo|blic/i.test(s) ? "Blitz" : /rapid|r[aá]pid|schnell|activo|semirr[aá]pid/i.test(s) ? "Rápido" : undefined);

/** Os lances (SAN) da linha principal, sem ler a partida inteira. */
function sanTokens(text: string): string[] {
  let mt = text.replace(/^\s*\[.*\]\s*$/gm, "").replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ");
  let prev = "";
  while (prev !== mt) {
    prev = mt;
    mt = mt.replace(/\([^()]*\)/g, " ");
  }
  return mt
    .replace(/\$\d+/g, " ")
    .replace(/\d+\.(\.\.)?/g, " ")
    .split(/\s+/)
    .filter((t) => /^([NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](=[NBRQ])?|O-O(-O)?)[+#]?[!?]*$/.test(t));
}

const tourUrl = (t: Tour) =>
  t.src === "lichess" ? t.url : `https://chess-results.com/tnr${t.tnr}.aspx?lan=1${t.snr ? `&art=9&snr=${t.snr}` : ""}`;

/** Presencial: torneios no chess-results e nas transmissões do Lichess (como o FIDE Tree). */
async function fide(source: db.Folder, tick: Tick, signal: AbortSignal): Promise<number> {
  const m0 = sourceMeta(source);
  const fideId = m0.user;
  // jogador recuperado de um backup: o nome vem da lista FIDE
  if (!m0.name) {
    try {
      const p = await fidePlayer(fideId);
      if (p?.name) {
        m0.name = p.name;
        await patchMeta(source.id!, (x) => {
          x.name = p.name;
          x.aliases = [...new Set([...(x.aliases ?? []), p.name])];
        });
      }
    } catch { /* segue com o nome da pasta */ }
  }
  const tours: Record<string, Tour> = { ...(m0.tours ?? {}) };
  const skipped = new Set(m0.skipped ?? []);
  const aliases = new Set<string>(m0.aliases ?? []);
  if (m0.name) aliases.add(m0.name);
  const known = await knownKeys(source.id!, "fide");
  const now = Date.now();
  let added = 0;
  // o filtro de download também vale aqui: período e ritmos
  const fromIso = m0.dl?.from ? m0.dl.from.replace(/\./g, "-") : "";
  const speedOk = (sp: string | undefined) => !m0.dl?.speeds?.length || !sp || sp === "-" || m0.dl.speeds.includes(sp);

  const persist = () =>
    patchMeta(source.id!, (x) => {
      x.tours = tours;
      x.aliases = [...aliases];
    });
  const skippedNow = async (key: string) => {
    const f = await db.getFolder(source.id!);
    return (f?.meta?.skipped ?? []).includes(key);
  };

  const colorOf = (h: Record<string, string>) => {
    const wid = h.WhiteFideId || h.WhiteFIDEId || "";
    const bid = h.BlackFideId || h.BlackFIDEId || "";
    if (wid === fideId) return "white";
    if (bid === fideId) return "black";
    const al = [...aliases];
    const sw = nameScore(h.White ?? "", al);
    const sb = nameScore(h.Black ?? "", al);
    if (sw === sb || Math.max(sw, sb) < 2) return "";
    return sw > sb ? "white" : "black";
  };

  const matchTour = (event: string, date: string): Tour | undefined => {
    const toks = (s: string) => new Set(normName(s).replace(/,/g, " ").split(" ").filter((x) => x.length > 1));
    const ev = toks(event);
    if (!ev.size) return undefined;
    let best: Tour | undefined;
    let bestScore = 0;
    for (const t of Object.values(tours)) {
      if (t.src !== "cr") continue;
      const tn = toks(t.name);
      if (!tn.size) continue;
      let inter = 0;
      for (const x of ev) if (tn.has(x)) inter++;
      let score = inter / new Set([...ev, ...tn]).size;
      if (normName(t.name) === normName(event)) score += 1;
      const d = date.replace(/\./g, "-");
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && t.date) {
        const dd = Math.abs(+new Date(d) - +new Date(t.date)) / 864e5;
        if (dd < 20) score += 0.3;
        else if (dd > 400) score -= 0.4;
      }
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return bestScore >= 0.45 ? best : undefined;
  };

  /** Guarda as partidas dele que ainda não tem. Devolve quantas eram dele. */
  const take = async (pgn: string, tour?: Tour, dropOnline = false): Promise<number> => {
    const items: Pending[] = [];
    let his = 0;
    for (const text of splitPgn(pgn)) {
      const h = pgnHeaders(text);
      if (oddVariant(h)) continue;
      if (dropOnline && (ONLINE_SITE_RE.test(h.Site ?? "") || /^CCT_/i.test(h.Event ?? ""))) continue;
      const side = colorOf(h);
      if (!side) continue;
      const moves = sanTokens(text);
      if (moves.length < 2) continue;
      const t = tour ?? matchTour(h.Event ?? "", h.Date ?? "");
      if (t && skipped.has(t.key)) continue;
      if (m0.dl?.from && /^\d{4}\.\d{2}\.\d{2}$/.test(h.Date ?? "") && h.Date! < m0.dl.from) continue;
      his++;
      // a mesma partida pode vir do chess-results e do Lichess: sobrenomes + 30 lances
      const key = fideKey(h, moves);
      if (t) t.count = (t.count ?? 0) + (known.has(key) ? 0 : 1);
      const speed = (t?.speed && t.speed !== "-" ? t.speed : undefined) ?? nameSpeed(`${h.Event ?? ""} ${t?.name ?? ""}`);
      if (!speedOk(speed ?? speedOf(new Map(Object.entries(h))))) continue;
      items.push({ text, side, key, tour: t?.key, speed });
    }
    added += await save(source, items, known);
    tick(`FIDE: ${added} partida(s) nova(s)…`);
    return his;
  };

  const { last, first, full } = nameParts(m0.name ?? [...aliases][0] ?? "");

  // 1) torneios no chess-results (pelo ID FIDE e pelo nome)
  tick("FIDE: procurando torneios no chess-results…");
  const addCr = (t: any, via: string) => {
    const key = `cr:${t.tnr}`;
    const old = tours[key];
    const jr = junkReason(t.name ?? "", t.date ?? "");
    tours[key] = {
      ...(old ?? { count: 0, status: "unknown" }),
      key,
      src: "cr",
      tnr: t.tnr,
      snr: t.snr ?? old?.snr ?? null,
      name: old?.name || t.name || `Torneio ${t.tnr}`,
      date: t.date ?? old?.date ?? "",
      url: "",
      via: old?.via ?? via,
      ...(jr ? { status: "junk", junk: jr } : {}),
    } as Tour;
    tours[key].url = tourUrl(tours[key]);
  };
  try {
    const r = await fideApi<{ tournaments: any[] }>("tournaments", { fideId }, signal);
    for (const t of r.tournaments ?? []) {
      addCr(t, "fide");
      if (t.playerName) aliases.add(t.playerName);
    }
    if (last) {
      tick(`FIDE: procurando "${full || last}" no chess-results (torneios sem ID FIDE)…`);
      try {
        const byName = await fideApi<{ tournaments: any[] }>("tournaments", { last }, signal);
        for (const t of byName.tournaments ?? []) {
          if (tours[`cr:${t.tnr}`]) continue;
          if ((t.ids ?? []).some((x: string) => x.length >= 7 && x !== fideId)) continue; // outra pessoa
          if (nameScore(t.playerName ?? "", [...aliases]) < 5.5) continue;
          addCr(t, "nome");
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
      }
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    tick(`chess-results indisponível agora (${(e as Error).message}). Seguindo com o Lichess.`);
  }
  await persist();

  // 2) transmissões do Lichess
  try {
    tick("FIDE: procurando transmissões no Lichess…");
    const slug = (m0.name ?? "").replace(/,/g, " ").trim().replace(/\s+/g, "_");
    const queries = [last, first && last ? `${first} ${last}` : ""].filter((x) => x && x.length >= 3);
    const lt = await fideApi<{ method: string; tours: any[] }>("lichess/tours", { fideId, slug, q: queries }, signal);
    for (const x of lt.tours ?? []) {
      const key = `li:${x.tourSlug}`;
      if (tours[key]) continue;
      const d = x.dates?.length ? new Date(x.dates[x.dates.length - 1]).toISOString().slice(0, 10) : "";
      tours[key] = {
        key,
        src: "lichess",
        name: x.label || x.name || x.tourSlug,
        date: d,
        url: x.url || `https://lichess.org/broadcast/${x.tourSlug}/${x.roundSlug ?? "-"}/${x.roundId ?? ""}`,
        tourId: x.tourId,
        tourSlug: x.tourSlug,
        roundSlug: x.roundSlug,
        roundId: x.roundId,
        status: x.online ? "online" : "unknown",
        count: 0,
        via: lt.method === "search" ? "busca" : "fide",
        speed: kindSpeed(x.fideTC),
      };
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    tick(`Lichess indisponível agora (${(e as Error).message}).`);
  }
  await persist();

  // 3) banco de partidas do chess-results: tudo que estiver ligado ao ID FIDE
  try {
    tick("FIDE: baixando do chess-results as partidas ligadas ao ID FIDE…");
    const g = await fideApi<{ pgn: string }>("games", { fideId }, signal);
    if (g.pgn) await take(g.pgn);
    await persist();
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
  }

  // 4) confere torneio a torneio (os vistos há mais de 30 dias não mudam mais)
  const pending = Object.values(tours)
    .filter((t) => t.status !== "junk" && t.status !== "online" && !skipped.has(t.key))
    .filter((t) => !fromIso || !t.date || t.date >= fromIso)
    .filter((t) => speedOk(t.speed))
    .filter((t) => !t.verified || now - t.verified < 30 * 864e5 || t.status === "error")
    .filter((t) => !(t.verified && t.status === "ok" && now - t.verified < 864e5))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  let i = 0;
  for (const t of pending) {
    i++;
    if (await skippedNow(t.key)) continue;
    tick(`FIDE: conferindo ${t.name} (${i} de ${pending.length})…`);
    try {
      if (t.src === "lichess") {
        const r = await fideApi<any>("lichess/tourgames", { tourId: t.tourId, tourSlug: t.tourSlug, roundSlug: t.roundSlug, roundId: t.roundId, fideId }, signal);
        if (r.notPlaying) {
          delete tours[t.key]; // candidato da busca em que ele não jogou
          continue;
        }
        const meta = r.tour ?? {};
        t.name = meta.name || t.name;
        if (meta.url) t.url = meta.url;
        if (meta.dates?.length) t.date = new Date(meta.dates[meta.dates.length - 1]).toISOString().slice(0, 10);
        t.speed = kindSpeed(meta.fideTC) ?? nameSpeed(meta.tc ?? "") ?? t.speed;
        if (meta.online) {
          t.status = "online";
        } else {
          t.count = 0;
          const n = await take(r.pgn ?? "", t, true);
          t.status = n > 0 ? "ok" : "none";
          t.count = Math.max(t.count, n);
        }
      } else {
        if (!t.speed) {
          try {
            const info = await fideApi<any>("tinfo", { tnr: t.tnr }, signal);
            t.speed = kindSpeed(info.kind) ?? nameSpeed(`${info.timeControl ?? ""} ${t.name}`) ?? "-";
          } catch (e) {
            if ((e as Error).name === "AbortError") throw e;
          }
        }
        let n = 0;
        let card: any = null;
        try {
          card = await fideApi<any>("card", t.snr ? { tnr: t.tnr, snr: t.snr } : { tnr: t.tnr, name: full || last }, signal);
        } catch (e) {
          if ((e as Error).name === "AbortError") throw e;
        }
        if (card?.rounds?.length) {
          t.snr = card.snr || t.snr;
          for (const r of card.rounds) {
            if (!r.pgnId || !r.opp || r.forfeit) continue;
            const p = await fideApi<any>("game", { id: r.pgnId }, signal);
            if (!p.moves) continue;
            n += await take(buildPgnFromPage(t, r, p, m0.name || full || "?"), t);
          }
        }
        const hasLinks = !!card?.rounds?.some((r: any) => r.pgnId);
        if (!hasLinks && n === 0) {
          let r = await fideApi<any>("games", { tnr: t.tnr, fideId }, signal);
          n += await take(r.pgn ?? "", t);
          if (!r.count && last) {
            r = await fideApi<any>("games", { tnr: t.tnr, last, first }, signal);
            n += await take(r.pgn ?? "", t);
          }
        }
        t.count = Math.max(t.count, n);
        t.status = t.count > 0 ? "ok" : "none";
      }
      t.verified = Date.now();
      t.error = undefined;
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        await persist();
        throw e;
      }
      t.status = "error";
      t.error = (e as Error).message;
    }
    if (i % 3 === 0 || t.status === "ok") await persist();
  }
  await persist();
  return added;
}

function buildPgnFromPage(t: Tour, r: any, p: any, me: string): string {
  let white = p.white;
  let black = p.black;
  if (!white || !black) {
    const mine = r.color || "w";
    white = mine === "w" ? me : r.opp;
    black = mine === "w" ? r.opp : me;
  }
  const color = r.color || (personSim(r.opp, white) > personSim(r.opp, black) ? "b" : "w");
  const official = (score: number) => (score === 0.5 ? "1/2-1/2" : (score === 1) === (color === "w") ? "1-0" : "0-1");
  const result = r.res != null ? official(r.res) : p.result || "*";
  const date = p.date || (t.date ? t.date.replace(/-/g, ".") : "????.??.??");
  const tags: [string, string][] = [
    ["Event", t.name || `tnr${t.tnr}`],
    ["Site", `chess-results.com tnr${t.tnr}`],
    ["Date", date],
    ["Round", r.board ? `${r.rd}.${r.board}` : String(r.rd)],
    ["White", white],
    ["Black", black],
    ["Result", result],
  ];
  if (p.whiteElo) tags.push(["WhiteElo", String(p.whiteElo)]);
  if (p.blackElo) tags.push(["BlackElo", String(p.blackElo)]);
  return tags.map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join("\n") + `\n\n${p.moves} ${result}\n`;
}

/** Pula (ou volta a baixar) um torneio. Pular apaga as partidas dele desta fonte. */
export async function setTourSkipped(sourceId: number, key: string, skip: boolean) {
  await patchMeta(sourceId, (m) => {
    const s = new Set(m.skipped ?? []);
    if (skip) s.add(key);
    else s.delete(key);
    m.skipped = [...s];
    if (!skip && m.tours?.[key]) m.tours[key] = { ...m.tours[key], verified: undefined, status: "unknown", count: 0 };
  });
  if (skip) {
    const ids = (await db.gamesIn(sourceId)).filter((g) => g.tour === key).map((g) => g.id!);
    await db.deleteGames(ids);
  }
}

/** Copia as partidas do torneio para uma subpasta "Torneios/<nome>" do jogador. */
export async function tourToSubfolder(playerId: number, sourceId: number, t: Tour): Promise<number> {
  let games = (await db.gamesIn(sourceId)).filter((g) => g.tour === t.key);
  if (!games.length) {
    const n = normName(t.name);
    games = (await db.gamesIn(sourceId)).filter((g) => normName(g.event) === n);
  }
  if (!games.length) throw new NetError("Nenhuma partida deste torneio ainda.");
  const folders = await db.allFolders();
  const parent = await db.ensurePath(playerId, "Torneios", folders);
  const id = await db.addFolder(parent, t.name);
  await db.putGames(
    games.map(({ id: _id, ...g }) => {
      const uid = crypto.randomUUID();
      return { ...g, folderId: id, uid, key: undefined, tour: undefined, rid: undefined, pgn: setHeader(g.pgn, "BookcaseUid", uid) };
    }),
  );
  return id;
}

