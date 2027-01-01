import { spaceFolderIds, spaceOf } from "./spaces";
// PGN: leitura, escrita e o formato de backup do Rookcase (o mesmo do app Android):
// cada partida leva o cabeçalho BookcaseFolder "Pasta/Subpasta" e o app recria as pastas.
import { makePgn, parsePgn, type Game as PgnGame, type PgnNodeData } from "chessops/pgn";
import * as db from "./db";

export const FOLDER_HEADER = "BookcaseFolder";

const clean = (s: string | undefined) => {
  const v = (s ?? "").trim();
  return v === "?" || v === "????.??.??" ? "" : v;
};

/** Registro da biblioteca a partir de uma partida PGN já lida. */
export function recordFromPgn(g: PgnGame<PgnNodeData>, folderId: number | null): db.Game {
  const h = g.headers;
  const copy = { ...g, headers: new Map(h) };
  copy.headers.delete(FOLDER_HEADER);
  let uid = clean(h.get("BookcaseUid"));
  if (!uid) {
    uid = crypto.randomUUID();
    copy.headers.set("BookcaseUid", uid);
  }
  return {
    folderId,
    pgn: makePgn(copy),
    white: clean(h.get("White")),
    black: clean(h.get("Black")),
    result: h.get("Result") ?? "*",
    date: clean(h.get("Date")),
    event: clean(h.get("Event")),
    opening: clean(h.get("Opening")),
    eco: clean(h.get("ECO")),
    whiteElo: clean(h.get("WhiteElo")),
    blackElo: clean(h.get("BlackElo")),
    uid,
    updatedAt: Date.now(),
    speed: speedOf(h),
    subject: clean(h.get(SUBJECT_HEADER)),
    round: clean(h.get("Round")),
    site: clean(h.get("Site")),
  };
}

/** Cabeçalho com a cor que o jogador estudado jogou (o mesmo do app). */
export const SUBJECT_HEADER = "BookcaseSubject";

export const SPEEDS = ["Clássico", "Rápido", "Blitz", "Bullet", "Correspondência"];

/** Ritmo como o Lichess estima: tempo base + 40 × incremento (as mesmas regras do app). */
export function speedFor(base: number, inc: number): string {
  const est = base + 40 * inc;
  if (est < 180) return "Bullet";
  if (est < 480) return "Blitz";
  if (est < 1500) return "Rápido";
  return "Clássico";
}

export function speedOf(h: Map<string, string>): string {
  const own = clean(h.get("BookcaseSpeed"));
  if (own) return own;
  const tc = clean(h.get("TimeControl"));
  let m = tc.match(/^(\d+)\s*\+\s*(\d+)$/);
  if (m) return speedFor(Number(m[1]) * (tc.includes(" ") ? 60 : 1), Number(m[2]));
  if (/^\d+$/.test(tc)) return speedFor(Number(tc), 0);
  m = tc.split(":")[0].trim().match(/^(\d+)\/(\d+)(?:\+(\d+))?$/);
  if (m && Number(m[2]) < 86400) return speedFor(Number(m[2]), Number(m[3] ?? 0));
  if (tc === "-" || tc.includes("/")) return "Correspondência";
  return "";
}

/** Separa um texto com várias partidas PGN (sem ler os lances). */
export function splitPgn(text: string): string[] {
  const t = text.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  const out: string[] = [];
  let cur: string[] = [];
  let moves = false;
  for (const line of t.split("\n")) {
    const header = /^\s*\[\w+\s+".*"\]\s*$/.test(line);
    if (header && moves) {
      out.push(cur.join("\n").trim());
      cur = [];
      moves = false;
    }
    if (!header && line.trim()) moves = true;
    cur.push(line);
  }
  if (cur.join("").trim()) out.push(cur.join("\n").trim());
  return out.filter(Boolean);
}

/** Cabeçalhos de uma partida PGN (texto), sem ler os lances. */
export function pgnHeaders(text: string): Record<string, string> {
  const h: Record<string, string> = {};
  for (const m of text.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) h[m[1]] = m[2].replace(/\\(.)/g, "$1");
  return h;
}

/** Põe (ou troca) um cabeçalho no texto PGN. */
export function setHeader(text: string, name: string, value: string): string {
  const line = `[${name} "${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
  const re = new RegExp(`^\\s*\\[${name}\\s+"[^"]*"\\]\\s*$`, "m");
  return re.test(text) ? text.replace(re, line) : `${line}\n${text}`;
}

/** Importa um texto PGN (uma ou várias partidas) para a pasta, recriando as subpastas do
 *  backup. Partidas que já existem (mesmo BookcaseUid) ficam como estão. */
export async function importPgnText(text: string, folderId: number | null): Promise<{ added: number; skipped: number }> {
  const games = parsePgn(text);
  const folders = await db.allFolders();
  // repetida = mesmo BookcaseUid no mesmo espaço (Local ou Nuvem)
  const space = spaceFolderIds(spaceOf(folderId, folders), folders);
  let added = 0;
  let skipped = 0;
  for (const g of games) {
    if (!g.moves.children.length && !g.headers.get("FEN") && !g.headers.get("White")) continue;
    const uid = clean(g.headers.get("BookcaseUid"));
    if (uid && (await db.uidExistsIn(uid, space))) {
      skipped++;
      continue;
    }
    const sub = clean(g.headers.get(FOLDER_HEADER));
    const target = sub ? await db.ensurePath(folderId, sub, folders) : folderId;
    if (typeof target === "number") space.add(target);
    await db.putGame(recordFromPgn(g, target));
    added++;
  }
  return { added, skipped };
}

/** PGN de várias partidas; com [withFolders], cada uma leva a pasta (relativa a [base]). */
export async function exportPgn(games: db.Game[], withFolders: boolean, base: number | null = null): Promise<string> {
  const folders = withFolders ? await db.allFolders() : [];
  const parts: string[] = [];
  for (const rec of games) {
    const g = parsePgn(rec.pgn)[0];
    if (!g) continue;
    if (withFolders) {
      const path = db.folderPath(rec.folderId, folders);
      const idx = base === null ? -1 : path.findIndex((f) => f.id === base);
      const names = path.slice(idx + 1).map((f) => f.name);
      if (names.length) g.headers.set(FOLDER_HEADER, names.join("/"));
    }
    parts.push(makePgn(g).trim());
  }
  return parts.join("\n\n") + "\n";
}

/** Todas as partidas de uma pasta, incluindo as subpastas. */
export async function gamesDeep(folderId: number | null): Promise<db.Game[]> {
  const folders = await db.allFolders();
  if (folderId === null) {
    // a raiz é a Local (neste navegador): sem as pastas da Nuvem
    const local = spaceFolderIds(null, folders);
    return (await db.allGames()).filter((g) => local.has(g.folderId));
  }
  const ids = new Set<number>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId !== null && ids.has(f.parentId) && !ids.has(f.id!)) {
        ids.add(f.id!);
        grew = true;
      }
    }
  }
  const out: db.Game[] = [];
  for (const id of ids) out.push(...(await db.gamesIn(id)));
  return out;
}

export function download(text: string, fileName: string) {
  const blob = new Blob([text], { type: "application/x-chess-pgn" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName.replace(/[^\w\- .]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Troca cabeçalhos da partida (vazio = tira) e atualiza os campos da lista. */
export function withHeaders(rec: db.Game, changes: Record<string, string>): db.Game {
  const g = parsePgn(rec.pgn)[0];
  if (!g) return rec;
  for (const [k, v] of Object.entries(changes)) {
    if (v.trim()) g.headers.set(k, v.trim());
    else if (["Event", "Site", "Date", "Round", "White", "Black", "Result"].includes(k)) g.headers.set(k, k === "Result" ? "*" : k === "Date" ? "????.??.??" : "?");
    else g.headers.delete(k);
  }
  const fresh = recordFromPgn(g, rec.folderId);
  return { ...rec, ...fresh, id: rec.id, uid: rec.uid || fresh.uid, key: rec.key, tour: rec.tour };
}

/** Cabeçalhos da partida (lidos do PGN guardado). */
export function headersOf(rec: db.Game): Map<string, string> {
  return parsePgn(rec.pgn)[0]?.headers ?? new Map();
}
