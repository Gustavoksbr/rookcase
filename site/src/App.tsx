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
  const m = path.match(/^\/analise(?:\/(\d+))?/);
  const tree = path.match(/^\/(arvore|jogador)\/(\d+)/);
  const page = m ? "analise" : tree ? "biblioteca" : path.startsWith("/nuvem") ? "nuvem" : path.startsWith("/ajustes") ? "ajustes" : path.startsWith("/lichess") ? "lichess" : "biblioteca";
  const link = (to: string, label: string, active: boolean, icon?: string) => (
    <a href={to} className={active ? "active" : ""} onClick={(e) => { e.preventDefault(); navigate(to); }}>
      {icon && <Icon name={icon} size={16} />} {label}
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
          {link("/", "Biblioteca", page === "biblioteca")}
          {link("/analise", "Análise", page === "analise")}
          {link("/nuvem", "Nuvem", page === "nuvem")}
          {link("/ajustes", "Ajustes", page === "ajustes")}
        </nav>
      </header>
      <main className="page">
        {page === "biblioteca" && !tree && <LibraryPage />}
        {tree && <TreePage key={path} folderId={Number(tree[2])} player={tree[1] === "jogador"} />}
        {page === "analise" && <AnalysisPage key={m?.[1] ?? "nova" + location.search} gameId={m?.[1] ? Number(m[1]) : undefined} />}
        {page === "nuvem" && <CloudPage />}
        {page === "ajustes" && <SettingsPage />}
        {page === "lichess" && <LichessCallback />}
      </main>
      <DownloadDock />
    </UiHost>
  );
}
