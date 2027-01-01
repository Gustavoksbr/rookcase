// Nuvem: a conta Google, o estado da sincronização da pasta Nuvem e o backup .pgn do app.
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { useUi } from "../components/ui";
import Icon from "../components/Icon";
import * as cloud from "../lib/cloud";
import { forgetLocalCopy, retry, useSync } from "../lib/sync";
import { openInLibrary } from "../components/useActions";

const STATUS: Record<string, string> = {
  loading: "Carregando a Nuvem…",
  saving: "Salvando…",
  idle: "Tudo salvo na Nuvem.",
  offline: "Sem conexão. As mudanças ficam guardadas aqui e sobem quando a conexão voltar.",
  full: "A Nuvem está cheia. As mudanças ficam guardadas aqui e sobem quando houver espaço.",
  login: "A sessão expirou: entre de novo para continuar salvando.",
  error: "A Nuvem recusou a última mudança.",
};

export default function CloudPage() {
  const ui = useUi();
  const sync = useSync();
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
        A biblioteca tem duas partes: <b>Neste navegador</b> (só aqui, sem conta) e <b>Nuvem</b> (na sua conta, igual em
        todos os aparelhos). Na Nuvem tudo salva sozinho: cada mudança sobe alguns segundos depois. Para passar uma pasta ou
        partida de uma parte para a outra, use "Mover para…" ou "Copiar para…" no menu ⋯.
      </p>
      {user === undefined ? (
        <p className="muted"><span className="spinner small inline" /> Carregando…</p>
      ) : user === null ? (
        <button className="google-btn" onClick={() => cloud.signIn()}>
          <img src="/google.svg" alt="" width={20} height={20} />
          <span>Entrar com Google</span>
        </button>
      ) : (
        <>
          <div className="card">
            <p>Conectado: <b>{user.email}</b></p>
            <p className={"sync-line " + sync.status}>
              {(sync.status === "loading" || sync.status === "saving") && <span className="spinner small inline" />}
              {STATUS[sync.status] ?? ""}
              {sync.pending > 0 && sync.status !== "idle" ? ` ${sync.pending} mudança(s) na fila.` : ""}
              {sync.error && sync.status === "error" ? ` (${sync.error})` : ""}
            </p>
            {sync.lastSync && <p className="muted small">Última sincronização: {fmt(new Date(sync.lastSync))}</p>}
            <div className="row">
              <button className="btn btn-primary" onClick={() => openInLibrary(sync.rootId)}><Icon name="cloud" /> Abrir a Nuvem</button>
              {(sync.status === "full" || sync.status === "error" || sync.status === "offline") && <button className="btn" onClick={retry}>Tentar de novo</button>}
              <span className="spacer" />
              <button className="btn" disabled={busy} onClick={() => run(async () => { await cloud.signOut(); return "Você saiu. A Nuvem volta quando você entrar de novo."; })}>Sair</button>
              <button className="btn btn-danger-outline" disabled={busy} onClick={async () => {
                if (!(await ui.confirm("Sair e apagar a cópia", "Apagar deste navegador a cópia da Nuvem e sair? Nada sai da sua conta: ela volta quando você entrar de novo. Mudanças que ainda não subiram se perdem.", "Sair e apagar", true))) return;
                run(async () => {
                  await forgetLocalCopy();
                  await cloud.signOut();
                  return "Cópia apagada deste navegador.";
                });
              }}>Sair e apagar a cópia deste navegador</button>
            </div>
          </div>

          <h2>Backup do app Android</h2>
          <p className="muted">
            O app ainda usa um arquivo de backup na conta (rookcase.pgn). Enquanto ele não sincroniza sozinho, use estes
            botões para passar partidas entre o app e a Nuvem.
          </p>
          <div className="card">
            <p className="muted">{last ? `Último arquivo do app na conta: ${fmt(last)}` : "Nenhum arquivo do app na conta ainda."}</p>
            <div className="row">
              <button className="btn" disabled={busy || sync.rootId === null} onClick={() => run(async () => `${await cloud.upload(user, sync.rootId!)} partida(s) da Nuvem enviadas para o app.`)}>
                Enviar a Nuvem para o app
              </button>
              <button className="btn" disabled={busy || !last || sync.rootId === null} onClick={async () => {
                if (!(await ui.confirm("Trazer do app", `Trazer para a Nuvem o backup do app de ${last ? fmt(last) : ""}? As partidas que já estão na Nuvem ficam como estão.`, "Trazer"))) return;
                run(async () => {
                  const r = await cloud.restore(user, sync.rootId);
                  return `${r.added} partida(s) trazidas para a Nuvem${r.skipped ? ` · ${r.skipped} já estavam lá` : ""}.`;
                });
              }}>
                Trazer o backup do app para a Nuvem
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
