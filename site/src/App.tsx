import { useEffect, useState } from "react";
import { navigate, useRoute } from "./router";
import { UiHost } from "./components/ui";
import Icon from "./components/Icon";
import LibraryPage from "./pages/LibraryPage";
import AnalysisPage from "./pages/AnalysisPage";
import CloudPage from "./pages/CloudPage";
import TreePage from "./pages/TreePage";
import SettingsPage from "./pages/SettingsPage";
import { finishLogin } from "./lib/lichess";
import DownloadDock from "./components/DownloadDock";
import SyncBadge from "./components/SyncBadge";

/** Volta do login do Lichess (/lichess?code=…). */
function LichessCallback() {
  const [err, setErr] = useState("");
  useEffect(() => {
    finishLogin()
      .then((to) => navigate(to))
      .catch((e) => setErr(e.message));
  }, []);
  return <div className="center">{err ? <p className="err-text">{err}</p> : <p className="muted">Entrando com o Lichess…</p>}</div>;
}

export default function App() {
  const path = useRoute();
  const tree = path.match(/^\/(?:analise\/arvore|arvore|jogador)\/(\d+)/);
  const m = tree ? null : path.match(/^\/analise(?:\/(\d+))?/);
  const page = m || tree ? "analise" : path.startsWith("/nuvem") ? "nuvem" : path.startsWith("/ajustes") || path.startsWith("/configuracoes") ? "ajustes" : path.startsWith("/lichess") ? "lichess" : "biblioteca";
  const link = (to: string, label: string, active: boolean, icon?: string) => (
    <a href={to} className={active ? "active" : ""} onClick={(e) => { e.preventDefault(); navigate(to); }}>
      {icon && <Icon name={icon} size={16} className="nav-icon" />} <span className="nav-label">{label}</span>
    </a>
  );
  return (
    <UiHost>
      <header className="topbar">
        <a className="brand" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>
          <img src="/logo.png" alt="" />
          <span>Rookcase</span>
        </a>
        <nav>
          {link("/", "Biblioteca", page === "biblioteca", "menu_book")}
          {link("/analise", "Análise", page === "analise", "grid_on")}
          {link("/nuvem", "Nuvem", page === "nuvem", "cloud")}
          {link("/configuracoes", "Configurações", page === "ajustes", "settings")}
        </nav>
        <SyncBadge />
        <a className="gh-link" href="https://github.com/Gustavoksbr/rookcase" target="_blank" rel="noreferrer" title="Código-fonte no GitHub" aria-label="GitHub">
          <svg viewBox="0 0 16 16" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
        </a>
      </header>
      <main className="page">
        {page === "biblioteca" && <LibraryPage />}
        {tree && <TreePage key={tree[1]} folderId={Number(tree[1])} />}
        {page === "analise" && !tree && <AnalysisPage key={m?.[1] ?? "nova" + location.search} gameId={m?.[1] ? Number(m[1]) : undefined} />}
        {page === "nuvem" && <CloudPage />}
        {page === "ajustes" && <SettingsPage />}
        {page === "lichess" && <LichessCallback />}
      </main>
      <DownloadDock />
    </UiHost>
  );
}
