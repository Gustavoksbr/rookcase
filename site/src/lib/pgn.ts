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
  };
}

/** Importa um texto PGN (uma ou várias partidas) para a pasta, recriando as subpastas do
 *  backup. Partidas que já existem (mesmo BookcaseUid) ficam como estão. */
export async function importPgnText(text: string, folderId: number | null): Promise<{ added: number; skipped: number }> {
  const games = parsePgn(text);
  const folders = await db.allFolders();
  let added = 0;
  let skipped = 0;
  for (const g of games) {
    if (!g.moves.children.length && !g.headers.get("FEN") && !g.headers.get("White")) continue;
    const uid = clean(g.headers.get("BookcaseUid"));
    if (uid && (await db.uidExists(uid))) {
      skipped++;
      continue;
    }
    const sub = clean(g.headers.get(FOLDER_HEADER));
    const target = sub ? await db.ensurePath(folderId, sub, folders) : folderId;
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
  if (folderId === null) return db.allGames();
  const folders = await db.allFolders();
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
