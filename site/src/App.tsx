import { navigate, useRoute } from "./router";
import { UiHost } from "./components/ui";
import LibraryPage from "./pages/LibraryPage";
import AnalysisPage from "./pages/AnalysisPage";
import CloudPage from "./pages/CloudPage";

export default function App() {
  const path = useRoute();
  const m = path.match(/^\/analise(?:\/(\d+))?/);
  const page = m ? "analise" : path.startsWith("/nuvem") ? "nuvem" : "biblioteca";
  const link = (to: string, label: string, active: boolean) => (
    <a href={to} className={active ? "active" : ""} onClick={(e) => { e.preventDefault(); navigate(to); }}>
      {label}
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
        </nav>
        <span className="spacer" />
        <a className="muted small" href="https://github.com/Gustavoksbr/rookcase" target="_blank" rel="noreferrer">
          App Android
        </a>
      </header>
      <main className="page">
        {page === "biblioteca" && <LibraryPage />}
        {page === "analise" && <AnalysisPage key={m?.[1] ?? "nova"} gameId={m?.[1] ? Number(m[1]) : undefined} />}
        {page === "nuvem" && <CloudPage />}
      </main>
    </UiHost>
  );
}
