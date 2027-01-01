// Nuvem (opcional): o mesmo backup do app Android, na conta Google da pessoa.
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { useUi } from "../components/ui";
import * as cloud from "../lib/cloud";

export default function CloudPage() {
  const ui = useUi();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [last, setLast] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    cloud.currentUser().then(setUser);
    const { data } = cloud.supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (user) cloud.lastBackup(user).then(setLast).catch(() => setLast(null));
  }, [user]);

  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    try {
      ui.toast(await job());
    } catch (e) {
      ui.toast(`Não deu certo: ${(e as Error).message ?? e}`);
    }
    setBusy(false);
    if (user) cloud.lastBackup(user).then(setLast).catch(() => {});
  };

  const fmt = (d: Date) => d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="narrow">
      <h1>Nuvem</h1>
      <p className="muted">
        Opcional. Guarda um backup da biblioteca na sua conta e restaura em outro aparelho: é o mesmo backup do app Android
        (Configurações › Nuvem), então dá para passar as partidas do celular para o PC e vice-versa. Sem entrar, tudo fica só neste
        navegador.
      </p>
      {user === undefined ? (
        <p className="muted">Carregando…</p>
      ) : user === null ? (
        <button className="google-btn" onClick={() => cloud.signIn()}>
          <img src="/google.svg" alt="" width={20} height={20} />
          <span>Entrar com Google</span>
        </button>
      ) : (
        <div className="card">
          <p>Conectado: <b>{user.email}</b></p>
          <p className="muted">{last ? `Último backup na nuvem: ${fmt(last)}` : "Nenhum backup na nuvem ainda."}</p>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => `${await cloud.upload(user)} partida(s) enviadas para a nuvem.`)}>
              Enviar backup para a nuvem
            </button>
            <button className="btn" disabled={busy || !last} onClick={async () => {
              if (!(await ui.confirm("Restaurar da nuvem", `Importar o backup de ${last ? fmt(last) : ""}? As partidas que já estão aqui ficam como estão.`, "Restaurar"))) return;
              run(async () => {
                const r = await cloud.restore(user);
                return `${r.added} partida(s) importadas${r.skipped ? ` · ${r.skipped} já existiam` : ""}, com as pastas.`;
              });
            }}>
              Restaurar da nuvem
            </button>
            <span className="spacer" />
            <button className="btn" disabled={busy} onClick={() => run(async () => { await cloud.signOut(); return "Você saiu. A biblioteca deste navegador continua aqui."; })}>
              Sair
            </button>
          </div>
        </div>
      )}
      <h2>Sobre este site</h2>
      <p className="muted">
        As partidas ficam salvas no próprio navegador. Limpar os dados do navegador apaga a biblioteca: exporte um backup
        (Configurações › Backup) ou use a nuvem de vez em quando.
      </p>
      <p className="muted small">
        Atalhos no tabuleiro: ← → lances · ↑ ↓ início e fim · F vira o tabuleiro · E liga o motor · clique direito num lance
        para comentar, promover ou apagar.
      </p>
    </div>
  );
}
