// Conta na nuvem (Supabase, login com Google). A pasta Nuvem sincroniza pelas tabelas (ver
// sync.ts); o arquivo backups/<id da conta>/rookcase.pgn continua para trocar com o app Android.
import { createClient, type User } from "@supabase/supabase-js";
import { exportPgn, gamesDeep, importPgnText } from "./pgn";

const URL_ = "https://bikmzriutcqogeblowyg.supabase.co";
const KEY = "sb_publishable_72H3xQ83cSc0UZaz9QL69g_6d68e91D";
const BUCKET = "backups";
const FILE = "rookcase.pgn";

export const supabase = createClient(URL_, KEY, { auth: { flowType: "pkce", detectSessionInUrl: true } });

export async function currentUser(): Promise<User | null> {
  return (await supabase.auth.getUser()).data.user ?? null;
}

export async function signIn() {
  await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/nuvem` } });
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function lastBackup(user: User): Promise<Date | null> {
  const { data, error } = await supabase.storage.from(BUCKET).list(user.id);
  if (error) throw error;
  const f = data?.find((o) => o.name === FILE);
  const t = f?.updated_at ?? f?.created_at;
  return t ? new Date(t) : null;
}

/** Envia as partidas (da pasta Nuvem) como o arquivo rookcase.pgn que o app Android lê. */
export async function upload(user: User, rootId: number): Promise<number> {
  const games = await gamesDeep(rootId);
  const text = await exportPgn(games, true, rootId);
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(`${user.id}/${FILE}`, new Blob([text], { type: "application/x-chess-pgn" }), { upsert: true });
  if (error) throw error;
  return games.length;
}

/** Traz o rookcase.pgn (o backup do app) para dentro da pasta [folderId]. */
export async function restore(user: User, folderId: number | null) {
  const { data, error } = await supabase.storage.from(BUCKET).download(`${user.id}/${FILE}`);
  if (error) throw error;
  return importPgnText(await data.text(), folderId);
}
