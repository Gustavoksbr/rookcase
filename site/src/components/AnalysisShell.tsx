// A moldura da Análise no site: a lateral de pastas e partidas (com a partida aberta marcada)
// à esquerda e as abas de tabuleiros em cima.
import { useState, type ReactNode } from "react";
import FolderSidebar from "./FolderSidebar";
import BoardTabs from "./BoardTabs";
import { openInLibrary, useActions } from "./useActions";
import { navigate } from "../router";

export default function AnalysisShell({ tab, gameId, refresh, children }: { tab: string; gameId?: number; refresh?: unknown; children: ReactNode }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem("sidebarHidden") === "1");
  const [version, setVersion] = useState(0);
  const actions = useActions(() => setVersion((v) => v + 1), "analysis");
  const toggle = () =>
    setHidden((h) => {
      localStorage.setItem("sidebarHidden", h ? "0" : "1");
      return !h;
    });
  return (
    <div className={"analysis-shell" + (hidden ? " no-sidebar" : "")}>
      {!hidden && (
        <FolderSidebar
          showGames
          clickToggles
          currentGame={gameId}
          version={`${version}:${String(refresh ?? "")}`}
          onFolder={(f) => f.kind === "player" && navigate(`/analise/arvore/${f.id}`)}
          onGame={(g) => g.id !== gameId && navigate(`/analise/${g.id}`)}
          onRoot={() => openInLibrary(null)}
          folderItems={(f) => actions.folderItems(f)}
          gameItems={(g) => actions.gameItems(g, { open: g.id !== gameId })}
        />
      )}
      <div className="analysis-wrap">
        <div className="tabs-row">
          <button className="icon-btn side-toggle" title={hidden ? "Mostrar as pastas" : "Esconder as pastas"} onClick={toggle}>{hidden ? "☰" : "⟨"}</button>
          <BoardTabs current={tab} />
        </div>
        {children}
      </div>
      {actions.element}
    </div>
  );
}
