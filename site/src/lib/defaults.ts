// Padrões da pasta (como no app): evento, local e ritmo que as partidas da pasta e das
// subpastas recebem. Partida nova já sai com eles; "Completar" e "Sobrescrever" aplicam
// nas que já estão lá.
import * as db from "./db";
import { headersOf, speedFor, withHeaders } from "./pgn";

export interface FolderDefaults {
  event: string;
  site: string;
  /** minutos */
  base: string;
  /** segundos */
  inc: string;
  useEvent: boolean;
  useSite: boolean;
  useTime: boolean;
  notes: string;
}

export const defaultsOf = (f: db.Folder | undefined): FolderDefaults => ({
  event: "",
  site: "",
  base: "",
  inc: "",
  useEvent: true,
  useSite: true,
  useTime: true,
  notes: "",
  ...(f?.meta?.defaults ?? {}),
});

export const timeLabel = (d: FolderDefaults) =>
  d.base ? `${d.base} min${d.inc && d.inc !== "0" ? ` + ${d.inc} s` : ""} · ${speedFor(Number(d.base) * 60, Number(d.inc || 0))}` : "";

/** Cabeçalhos que os padrões dão (só os marcados e preenchidos). */
function headersFrom(d: FolderDefaults): Record<string, string> {
  const h: Record<string, string> = {};
  if (d.useEvent && d.event.trim()) h.Event = d.event.trim();
  if (d.useSite && d.site.trim()) h.Site = d.site.trim();
  if (d.useTime && d.base) h.TimeControl = `${Number(d.base) * 60}+${Number(d.inc || 0)}`;
  return h;
}

/** Padrões que valem para uma pasta: os dela e, nos campos vazios, os das pastas acima. */
export async function effectiveDefaults(folderId: number | null): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (folderId === null) return out;
  const path = db.folderPath(folderId, await db.allFolders());
  for (const f of path.reverse()) {
    for (const [k, v] of Object.entries(headersFrom(defaultsOf(f)))) out[k] ??= v;
  }
  return out;
}

const emptyValue = (v: string | undefined) => !v || v === "?" || v === "????.??.??" || v === "-";

/** Aplica nos jogos da pasta (e subpastas). [overwrite] troca mesmo os já preenchidos. */
export async function applyToGames(folderId: number, overwrite: boolean): Promise<number> {
  const all = await db.allFolders();
  const own = headersFrom(defaultsOf(all.find((f) => f.id === folderId)));
  let changed = 0;
  for (const id of db.descendantIds(folderId, all)) {
    const defs = overwrite ? own : await effectiveDefaults(id);
    if (!Object.keys(defs).length) continue;
    const batch: db.Game[] = [];
    for (const g of await db.gamesIn(id)) {
      const h = headersOf(g);
      const ch: Record<string, string> = {};
      for (const [k, v] of Object.entries(defs)) if ((overwrite || emptyValue(h.get(k))) && h.get(k) !== v) ch[k] = v;
      if (Object.keys(ch).length) batch.push(withHeaders(g, ch));
    }
    await db.putGames(batch);
    changed += batch.length;
  }
  return changed;
}

/** Só os cabeçalhos de [d] que estão marcados (para "Sobrescrever todas"). */
export const markedHeaders = headersFrom;
