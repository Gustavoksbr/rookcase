// A moldura da Análise no site: a lateral de pastas e partidas (com a partida aberta marcada)
// à esquerda e as abas de tabuleiros em cima.
import { useState, type ReactNode } from "react";
import FolderSidebar from "./FolderSidebar";
import BoardTabs from "./BoardTabs";
import { openInLibrary, useActions } from "./useActions";
import { navigate } from "../router";
import { useIsMobile } from "../lib/mobile";

export default function AnalysisShell({ tab, gameId, refresh, children }: { tab: string; gameId?: number; refresh?: unknown; children: ReactNode }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem("sidebarHidden") === "1");
  const [version, setVersion] = useState(0);
  const actions = useActions(() => setVersion((v) => v + 1), "analysis");
  const mobile = useIsMobile();
  const [drawer, setDrawer] = useState(false);
  const showSidebar = mobile ? drawer : !hidden;
  const toggle = () =>
    mobile ? setDrawer((d) => !d) : setHidden((h) => {
      localStorage.setItem("sidebarHidden", h ? "0" : "1");
      return !h;
    });
  return (
    <div className={"analysis-shell" + (hidden || mobile ? " no-sidebar" : "") + (mobile && drawer ? " drawer-open" : "")}>
      {mobile && drawer && <div className="drawer-bg" onClick={() => setDrawer(false)} />}
      {showSidebar && (
        <FolderSidebar
          showGames
          clickToggles
          currentGame={gameId}
          version={`${version}:${String(refresh ?? "")}`}
          onFolder={(f) => {
            if (f.kind !== "player") return;
            setDrawer(false);
            navigate(`/analise/arvore/${f.id}`);
          }}
          onGame={(g) => {
            setDrawer(false);
            if (g.id !== gameId) navigate(`/analise/${g.id}`);
          }}
          onRoot={() => openInLibrary(null)}
          folderItems={(f) => actions.folderItems(f)}
          gameItems={(g) => actions.gameItems(g, { open: g.id !== gameId })}
        />
      )}
      <div className="analysis-wrap">
        <div className="tabs-row">
          <button className="icon-btn side-toggle" title={showSidebar ? "Esconder as pastas" : "Mostrar as pastas"} onClick={toggle}>{showSidebar && !mobile ? "⟨" : "☰"}</button>
          <BoardTabs current={tab} />
        </div>
        {children}
      </div>
      {actions.element}
    </div>
  );
}
