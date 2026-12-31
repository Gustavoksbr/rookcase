// Backup na nuvem (o mesmo do app Android): login com Google no Supabase e um arquivo por
// conta, backups/<id da conta>/rookcase.pgn, que só a própria conta lê.
import { createClient, type User } from "@supabase/supabase-js";
import * as db from "./db";
import { exportPgn, importPgnText } from "./pgn";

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

export async function upload(user: User): Promise<number> {
  const games = await db.allGames();
  const text = await exportPgn(games, true);
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(`${user.id}/${FILE}`, new Blob([text], { type: "application/x-chess-pgn" }), { upsert: true });
  if (error) throw error;
  return games.length;
}

export async function restore(user: User) {
  const { data, error } = await supabase.storage.from(BUCKET).download(`${user.id}/${FILE}`);
  if (error) throw error;
  return importPgnText(await data.text(), null);
}
