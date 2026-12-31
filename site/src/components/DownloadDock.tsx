// O aviso de downloads no canto da tela: o site continua livre enquanto baixa.
import { dismiss, stopDownload, useDownloads } from "../lib/downloads";
import { navigate, useRoute } from "../router";
import Icon from "./Icon";

export default function DownloadDock() {
  const path = useRoute();
  // na página do próprio jogador o andamento já aparece no painel
  const jobs = useDownloads().filter((j) => path !== `/analise/arvore/${j.playerId}`);
  if (!jobs.length) return null;
  return (
    <div className="dock">
      {jobs.map((j) => (
        <div key={j.playerId} className={"dock-item" + (j.running ? "" : " done")}>
          {j.running ? <div className="spinner small" /> : <Icon name={j.errors.length ? "info" : "check_box"} color={j.errors.length ? "#e0a040" : "var(--ok)"} />}
          <div className="dock-text" onClick={() => navigate(`/analise/arvore/${j.playerId}`)} title="Abrir o jogador">
            <b>{j.name}</b>
            {j.running ? (
              Object.values(j.msgs).map((m, i) => <small key={i} className="muted">{m}</small>)
            ) : (
              <small className="muted">
                {j.stopped ? "Parado. " : "Pronto. "}
                {j.added} partida(s) nova(s){j.errors.length ? ` · ${j.errors.join("; ")}` : ""}
              </small>
            )}
          </div>
          {j.running ? (
            <button className="btn small" onClick={() => stopDownload(j.playerId)}>Parar</button>
          ) : (
            <button className="icon-btn" title="Fechar" onClick={() => dismiss(j.playerId)}>✕</button>
          )}
        </div>
      ))}
    </div>
  );
}
