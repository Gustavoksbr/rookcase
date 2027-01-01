// Tabuleiro de análise, no formato do Lichess: tabuleiro à esquerda; à direita o motor,
// os lances (com variantes e comentários) ou o explorador, e os controles.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import type { ChildNode, PgnNodeData } from "chessops/pgn";
import { parsePgn } from "chessops/pgn";
import { parseFen } from "chessops/fen";
import Board from "../components/Board";
import { useUi } from "../components/ui";
import { Analysis, isPrefix, samePath, type Path } from "../lib/analysis";
import * as db from "../lib/db";
import { Engine, formatEval, type EngineLine } from "../lib/engine";
import { fetchExplorer, type ExplorerData, type ExplorerDb } from "../lib/explorer";
import { download, exportPgn, recordFromPgn } from "../lib/pgn";
import { getSettings, useSettings } from "../lib/settings";
import { addBoard, lastPathFor, setLastOpened } from "../lib/recent";
import AnalysisShell from "../components/AnalysisShell";
import BoardResize from "../components/BoardResize";
import { boardStyle, useBoardSize } from "../lib/boardSize";
import { useActions } from "../components/useActions";
import { useSync } from "../lib/sync";
import { treeGames, useOpeningTree, useTreeAt } from "../lib/tree";
import * as lichess from "../lib/lichess";
import GameInfo from "../components/GameInfo";
import StudyExport from "../components/StudyExport";
import Icon from "../components/Icon";
import { navigate } from "../router";

type Tab = "lances" | "pasta" | "mestres" | "lichess" | "tablebase";

export default function AnalysisPage({ gameId }: { gameId?: number }) {
  const ui = useUi();
  const an = useRef(new Analysis());
  const [ver, setVer] = useState(0);
  const bump = () => setVer((v) => v + 1);
  const [path, setPath] = useState<Path>([]);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [record, setRecord] = useState<db.Game | null>(null);
  const [loaded, setLoaded] = useState(gameId === undefined);
  const [settings] = useSettings();
  const boardSize = useBoardSize();
  const [engineOn, setEngineOn] = useState(() => getSettings().engineOnOpen || localStorage.getItem("engineOn") === "1");
  const [modal, setModal] = useState<null | "info" | "study">(null);
  const gameActions = useActions(() => {}, "analysis");
  // a partida mudou em outro aparelho (desceu da Nuvem): recarrega se não há nada por salvar aqui
  const sync = useSync();
  useEffect(() => {
    if (!sync.version || gameId === undefined) return;
    db.getGame(gameId).then((g) => {
      if (!g || !record || g.pgn === record.pgn || dirty.current || draftDirty) return;
      if (g.pgn === an.current.pgn()) return;
      an.current = Analysis.fromPgn(g.pgn);
      snapshot.current = g.pgn;
      setRecord(g);
      setPath((p) => {
        try {
          an.current.positionAt(p);
          return p;
        } catch {
          return [];
        }
      });
      bump();
    });
  }, [sync.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [depth, setDepth] = useState(0);
  const [tab, setTab] = useState<Tab>("lances");
  const [saved, setSaved] = useState<"" | "salvando" | "salvo">("");
  const engine = useRef<Engine | null>(null);
  // modos (como no app): Editar salva sozinho na partida; Analisar é um rascunho
  const [mode, setModeState] = useState<"edit" | "analysis">("analysis");
  const [readOnly, setReadOnly] = useState(false);
  const snapshot = useRef("");
  const [draftDirty, setDraftDirty] = useState(false);

  // abre a partida da biblioteca
  useEffect(() => {
    if (gameId === undefined) return;
    db.getGame(gameId).then(async (g) => {
      if (!g) {
        ui.toast("Partida não encontrada.");
        navigate("/analise");
        return;
      }
      an.current = Analysis.fromPgn(g.pgn);
      setRecord(g);
      const folder = g.folderId === null ? undefined : await db.getFolder(g.folderId);
      const ro = folder?.kind === "source";
      setReadOnly(ro);
      snapshot.current = g.pgn;
      const draft = loadDraft(gameId);
      const wantEdit = new URLSearchParams(location.search).get("editar") === "1" || modeOf(gameId) === "edit";
      if (draft && draft.base === g.pgn) {
        an.current = Analysis.fromPgn(draft.pgn);
        setModeState("analysis");
        setDraftDirty(true);
      } else {
        if (draft) clearDraft(gameId);
        setModeState(wantEdit && !ro ? "edit" : "analysis");
        if (wantEdit && !ro) rememberMode(gameId, "edit");
        if (location.search.includes("editar")) history.replaceState(null, "", location.pathname);
        setDraftDirty(false);
      }
      // continua no lance em que parou (se ele ainda existe)
      const back = lastPathFor(gameId) ?? [];
      let ok = true;
      try {
        an.current.positionAt(back);
      } catch {
        ok = false;
      }
      setPath(ok ? back : []);
      setLoaded(true);
      addBoard(gameId);
      bump();
    });
  }, [gameId]); // eslint-disable-line react-hooks/exhaustive-deps

  // posição vinda da árvore (/analise?fen=…)
  useEffect(() => {
    if (gameId !== undefined) return;
    const fen = new URLSearchParams(location.search).get("fen");
    if (fen && parseFen(fen).isOk) {
      an.current = Analysis.fromPgn(`[FEN "${fen}"]\n[SetUp "1"]\n\n*`);
      setPath([]);
      bump();
    }
  }, [gameId]);

  useEffect(() => {
    if (record?.id) setLastOpened(record.id, path);
  }, [record?.id, path]);

  const steps = useMemo(() => an.current.steps(path), [path, ver]);
  const pos = useMemo(() => an.current.positionAt(path), [path, ver]);
  const last = steps[steps.length - 1];
  const node = an.current.nodeAt(path);

  // motor
  useEffect(() => {
    if (!engineOn) {
      engine.current?.dispose();
      engine.current = null;
      setLines([]);
      return;
    }
    if (!engine.current) {
      engine.current = new Engine();
      engine.current.multipv = settings.multiPv;
      engine.current.depthLimit = settings.depth;
      engine.current.onUpdate = (l, d) => {
        setLines(l);
        setDepth(d);
      };
    }
    engine.current.analyse(pos);
  }, [engineOn, pos]);
  useEffect(() => () => engine.current?.dispose(), []);
  useEffect(() => {
    if (!engine.current) return;
    engine.current.depthLimit = settings.depth;
    if (engine.current.multipv !== settings.multiPv) engine.current.setMultiPv(settings.multiPv);
  }, [settings.multiPv, settings.depth]);

  // salva sozinho a partida da biblioteca (meio segundo depois da última mudança)
  const dirty = useRef(false);
  useEffect(() => {
    if (!record || !dirty.current || mode !== "edit") return;
    setSaved("salvando");
    const t = setTimeout(async () => {
      const game = parsePgn(an.current.pgn())[0];
      const next = { ...record, ...recordFromPgn(game, record.folderId), id: record.id, uid: record.uid };
      await db.putGame(next);
      dirty.current = false;
      snapshot.current = next.pgn;
      setSaved("salvo");
    }, 500);
    return () => clearTimeout(t);
  }, [ver, record, mode]);

  const changed = () => {
    if (record && mode === "analysis") {
      setDraftDirty(true);
      saveDraft(record.id!, snapshot.current, an.current.pgn());
    } else {
      dirty.current = true;
    }
    bump();
  };

  // rascunho guardado no navegador: volta se fechar a aba e abrir de novo
  useEffect(() => {
    if (record && mode === "analysis" && draftDirty) saveDraft(record.id!, snapshot.current, an.current.pgn());
  }, [ver]); // eslint-disable-line react-hooks/exhaustive-deps

  const discardDraft = () => {
    if (!record) return;
    an.current = Analysis.fromPgn(snapshot.current);
    clearDraft(record.id!);
    setDraftDirty(false);
    setPath((p) => {
      try {
        an.current.positionAt(p);
        return p;
      } catch {
        return [];
      }
    });
    bump();
  };

  const saveDraftToGame = async () => {
    if (!record) return;
    const game = parsePgn(an.current.pgn())[0];
    const next = { ...record, ...recordFromPgn(game, record.folderId), id: record.id, uid: record.uid };
    await db.putGame(next);
    snapshot.current = next.pgn;
    setRecord(next);
    clearDraft(record.id!);
    setDraftDirty(false);
    ui.toast("Análise salva na partida.");
  };

  const setMode = async (m: "edit" | "analysis") => {
    if (!record || m === mode) return;
    if (m === "edit" && readOnly) {
      return ui.toast("Partida baixada do site: fica como foi jogada. Para estudar linhas, use Analisar ou copie a partida para outra pasta.");
    }
    if (m === "edit" && draftDirty) {
      const choice = await ui.choose("Você fez alterações no modo Analisar. O que fazer com elas?", [
        { value: "save", label: "Salvar na partida" },
        { value: "discard", label: "Descartar" },
      ]);
      if (!choice) return;
      if (choice === "save") await saveDraftToGame();
      else discardDraft();
    }
    rememberMode(record.id!, m);
    setModeState(m);
  };

  const go = useCallback((p: Path) => setPath(p), []);
  const prev = () => setPath((p) => p.slice(0, -1));
  const next = () => setPath((p) => (an.current.nodeAt(p).children.length ? [...p, 0] : p));
  const first = () => setPath([]);
  const lastP = () => setPath((p) => an.current.mainlineFrom(p));

  const onMove = (m: { from: number; to: number; promotion?: "queen" | "rook" | "bishop" | "knight" | "pawn" | "king" }) => {
    const before = an.current.nodeAt(path).children.length;
    const p = an.current.play(path, m as never);
    if (!p) return;
    if (an.current.nodeAt(path).children.length !== before) changed();
    else bump();
    setPath(p);
  };

  // teclado: ← → ↑ ↓ (Home/End), F vira, E liga o motor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowUp" || e.key === "Home") first();
      else if (e.key === "ArrowDown" || e.key === "End") lastP();
      else if (e.key === "f") setOrientation((o) => (o === "white" ? "black" : "white"));
      else if (e.key === "e") toggleEngine();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toggleEngine = () =>
    setEngineOn((on) => {
      localStorage.setItem("engineOn", on ? "0" : "1");
      return !on;
    });

  // setas do motor no tabuleiro
  const shapes = useMemo<DrawShape[]>(() => {
    if (!engineOn || !settings.arrow) return [];
    return lines
      .filter((l) => l?.pv?.length)
      .slice(0, 3)
      .map((l, i) => ({
        orig: l.pv[0].slice(0, 2) as Key,
        dest: l.pv[0].slice(2, 4) as Key,
        brush: i === 0 ? "paleBlue" : "paleGrey",
        modifiers: { lineWidth: i === 0 ? 10 : 6 },
      }));
  }, [lines, engineOn, settings.arrow]);

  const importText = async () => {
    const t = await ui.askText("Colar PGN ou FEN", "", "Abrir", true);
    if (!t) return;
    const text = t.trim();
    if (!text.includes("[") && parseFen(text).isOk) {
      an.current = Analysis.fromPgn(`[FEN "${text}"]\n[SetUp "1"]\n\n*`);
    } else {
      const g = parsePgn(text)[0];
      if (!g) return ui.toast("Não reconheci esse PGN.");
      an.current = Analysis.fromPgn(text);
    }
    setRecord(null);
    setPath([]);
    bump();
    if (gameId !== undefined) navigate("/analise");
  };

  const saveToLibrary = async () => {
    const folders = await db.allFolders();
    const options = [{ value: "root", label: "Biblioteca (sem pasta)" }].concat(
      folders
        .map((f) => ({ value: String(f.id), label: db.folderPath(f.id!, folders).map((x) => x.name).join(" / ") }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    );
    const v = await ui.choose("Salvar em qual pasta?", options);
    if (!v) return;
    const game = parsePgn(an.current.pgn())[0];
    const rec = recordFromPgn(game, v === "root" ? null : Number(v));
    const id = await db.putGame(rec);
    ui.toast("Partida salva na biblioteca.");
    navigate(`/analise/${id}`);
  };

  const editHeader = async (key: string, label: string) => {
    const v = await ui.askText(label, an.current.game.headers.get(key) ?? "", "Salvar");
    if (v === null) return;
    an.current.game.headers.set(key, v);
    changed();
  };

  const editComment = async () => {
    const v = await ui.askText("Comentário", an.current.comment(path), "Salvar", true);
    if (v === null) return;
    an.current.setComment(path, v.trim());
    changed();
  };

  const moveMenu = (e: React.MouseEvent, p: Path) =>
    ui.menu(e, [
      { label: "Comentar", onClick: () => { setPath(p); setTimeout(editComment); } },
      { label: "Promover variante", onClick: () => { setPath(an.current.promote(p)); changed(); } },
      { label: "Apagar daqui em diante", danger: true, onClick: () => { setPath(an.current.deleteAt(p)); changed(); } },
    ]);

  if (!loaded) return <div className="center muted">Carregando…</div>;

  const h = an.current.game.headers;
  const white = h.get("White") && h.get("White") !== "?" ? h.get("White")! : "Brancas";
  const black = h.get("Black") && h.get("Black") !== "?" ? h.get("Black")! : "Pretas";
  const top = orientation === "white" ? { name: black, elo: h.get("BlackElo") } : { name: white, elo: h.get("WhiteElo") };
  const bottom = orientation === "white" ? { name: white, elo: h.get("WhiteElo") } : { name: black, elo: h.get("BlackElo") };

  const pieces = pos.board.occupied.size();
  const tabs: Tab[] = ["lances", ...(record ? (["pasta"] as Tab[]) : []), "mestres", "lichess", ...(settings.tablebase && pieces <= 7 ? (["tablebase"] as Tab[]) : [])];
  const tabLabel = { lances: "Lances", pasta: "Pasta", mestres: "Mestres", lichess: "Lichess", tablebase: "Tablebase" };
  const playUci = (uci: string) => {
    const p = an.current.playUci(path, uci);
    if (p) {
      changed();
      setPath(p);
    }
  };

  return (
    <AnalysisShell tab={record?.id ? String(record.id) : ""} gameId={record?.id} refresh={record?.updatedAt}>
    <div className={"analysis" + (boardSize ? " sized" : "")} style={boardStyle(boardSize)}>
      <section className="board-col">
        <PlayerBar {...top} />
        <div className="board-box">
          <Board pos={pos} lastMove={last?.uci} orientation={orientation} shapes={shapes} onMove={onMove} />
          <BoardResize />
        </div>
        <PlayerBar {...bottom} />
      </section>

      <section className="side">
        <div className="side-head">
          <div className="title">
            {record ? (
              <>
                <b>{white} × {black}</b>
                <span className="muted small"> {h.get("Result") ?? "*"}</span>
              </>
            ) : (
              <b>Análise livre</b>
            )}
          </div>
          <div className="head-actions">
            {!record && <button className="btn btn-primary" onClick={saveToLibrary}>Salvar na biblioteca</button>}
            <button className="btn" onClick={importText}>Colar PGN/FEN</button>
          </div>
        </div>

        {record && (
          <div className={"mode-strip" + (mode === "analysis" && draftDirty ? " draft" : "")}>
            <div className="seg mode-seg">
              <button className={mode === "edit" ? "on edit" : ""} onClick={() => setMode("edit")} title="As mudanças entram na partida salva">
                <Icon name={readOnly ? "lock" : "edit"} size={15} /> Editar
              </button>
              <button className={mode === "analysis" ? "on draft-mode" : ""} onClick={() => setMode("analysis")} title="Rascunho: não altera a partida">
                <Icon name="search" size={15} /> Analisar
              </button>
            </div>
            <span className="spacer" />
            {mode === "edit" ? (
              <span className="mode-note ok">{saved === "salvando" ? "Salvando…" : "✓ Salvo"}</span>
            ) : draftDirty ? (
              <>
                <button className="btn small" onClick={discardDraft}>Descartar</button>
                {!readOnly && <button className="btn small btn-analysis" onClick={saveDraftToGame}>Salvar na partida</button>}
              </>
            ) : (
              <span className="mode-note analysis">{readOnly ? "Partida baixada · só leitura" : "Rascunho: não altera a partida"}</span>
            )}
          </div>
        )}
        <div className={"engine" + (engineOn ? " on" : "")}>
          <label className="switch" title="Motor">
            <input type="checkbox" checked={engineOn} onChange={toggleEngine} />
            <span />
          </label>
          {engineOn ? (
            <>
              <span className="eval">{formatEval(lines[0])}</span>
              <span className="muted small">Stockfish 19 lite · profundidade {depth}</span>
            </>
          ) : (
            <span className="muted small">Motor desligado</span>
          )}
        </div>
        {engineOn && (
          <div className="pvs">
            {lines.map((l, i) =>
              l ? (
                <div key={i} className="pv" onClick={() => {
                  const p = an.current.playUci(path, l.pv[0]);
                  if (p) { changed(); setPath(p); }
                }}>
                  <span className="pv-eval">{formatEval(l)}</span>
                  <span className="pv-moves">{l.san}</span>
                </div>
              ) : null,
            )}
          </div>
        )}

        <div className="tabs">
          {tabs.map((t) => (
            <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{tabLabel[t]}</button>
          ))}
        </div>

        <div className="tab-body">
          {tab === "lances" || !tabs.includes(tab) ? (
            <Moves an={an.current} path={path} onGo={go} onMenu={moveMenu} ver={ver} />
          ) : tab === "pasta" && record ? (
            <FolderTree folderId={record.folderId} fen={an.current.fenAt(path)} onPlay={playUci} />
          ) : tab === "tablebase" ? (
            <Tablebase fen={an.current.fenAt(path)} onPlay={playUci} />
          ) : (
            <Explorer db={tab === "mestres" ? "masters" : "lichess"} fen={an.current.fenAt(path)} onPlay={playUci} />
          )}
        </div>

        {tab === "lances" && (
          <div className="comment-row">
            {an.current.comment(path) ? (
              <p className="comment" onClick={editComment}>{an.current.comment(path)}</p>
            ) : (
              <button className="link" onClick={editComment}>+ comentário neste lance</button>
            )}
          </div>
        )}

        <div className="controls">
          <button title="Início" onClick={first}>⏮</button>
          <button title="Anterior" onClick={prev}>◀</button>
          <button title="Próximo" onClick={next} disabled={!node.children.length}>▶</button>
          <button title="Fim" onClick={lastP}>⏭</button>
          <span className="spacer" />
          <button title="Virar o tabuleiro" onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}>⇅</button>
          {record && <button title="Informações da partida" onClick={() => setModal("info")}><Icon name="info" /></button>}
          <button title="Mais" onClick={(e) =>
            ui.menu(e, [
              ...(record ? [{ label: "Informações da partida…", onClick: () => setModal("info") }] : [
                { label: "Brancas…", onClick: () => editHeader("White", "Brancas") },
                { label: "Pretas…", onClick: () => editHeader("Black", "Pretas") },
                { label: "Resultado…", onClick: () => editHeader("Result", "Resultado (1-0, 0-1, 1/2-1/2, *)") },
              ]),
              { label: "Copiar PGN", onClick: () => { navigator.clipboard.writeText(an.current.pgn()); ui.toast("PGN copiado."); } },
              { label: "Copiar FEN", onClick: () => { navigator.clipboard.writeText(an.current.fenAt(path)); ui.toast("FEN copiado."); } },
              { label: "Baixar PGN", onClick: async () => download(record ? await exportPgn([record], false) : an.current.pgn(), `${white} x ${black}.pgn`) },
              { label: "Abrir no Lichess", onClick: async () => {
                const w = window.open("about:blank", "_blank");
                try {
                  const url = await lichess.importGame(an.current.pgn());
                  if (w) w.location.href = url;
                  else window.open(url, "_blank");
                } catch (e) {
                  w?.close();
                  ui.toast(`Lichess: ${(e as Error).message}`);
                }
              } },
              { label: "Enviar para estudo do Lichess", onClick: () => setModal("study") },
              { label: "Novo tabuleiro vazio", onClick: () => navigate("/analise") },
            ])
          }>⋯</button>
        </div>
      </section>
    </div>
      {modal === "info" && record && (
        <GameInfo game={record} actions={gameActions.gameItems(record, { inInfo: true, open: false, onDeleted: () => navigate("/") })} onClose={() => setModal(null)} onSaved={(g) => {
          setRecord(g);
          const fresh = parsePgn(g.pgn)[0];
          if (fresh) an.current.game.headers = fresh.headers;
          bump();
        }} />
      )}
      {modal === "study" && (
        <StudyExport name={`${white} × ${black}`} groups={[{ name: `${white} × ${black}`, pgns: [an.current.pgn()] }]} onClose={() => setModal(null)} />
      )}
      {gameActions.element}
    </AnalysisShell>
  );
}

/** Árvore da pasta da partida: os lances das outras partidas da mesma pasta nesta posição. */
function FolderTree({ folderId, fen, onPlay }: { folderId: number | null; fen: string; onPlay: (uci: string) => void }) {
  const [games, setGames] = useState<db.Game[]>([]);
  useEffect(() => {
    treeGames(folderId).then((t) => setGames(t.games));
  }, [folderId]);
  const tree = useOpeningTree(games, games);
  const { moves } = useTreeAt(tree, fen);
  const total = moves.reduce((s, m) => s + m.total, 0);
  if (tree.building && !tree.version) {
    return <div className="muted pad"><span className="spinner small inline" /> {tree.progress ? `Lendo as partidas: ${tree.progress.done} de ${tree.progress.total}…` : "Montando a árvore da pasta…"}</div>;
  }
  return (
    <div className="explorer">
      <div className="opening muted small">{games.length} partida(s) na pasta{folderId === null ? " Biblioteca" : ""}</div>
      <table>
        <tbody>
          {moves.map((m) => (
            <tr key={m.uci} onClick={() => onPlay(m.uci)}>
              <td className="san">{m.san}</td>
              <td className="num">{total ? Math.round((100 * m.total) / total) : 0}% · {m.total}</td>
              <td><Wdl w={m.white} d={m.draws} b={m.black} /></td>
            </tr>
          ))}
          {!moves.length && <tr><td colSpan={3} className="muted">Nenhuma outra partida da pasta chega aqui.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function Wdl({ w, d, b }: { w: number; d: number; b: number }) {
  const n = w + d + b;
  const pct = (x: number) => (n ? (100 * x) / n : 0);
  return (
    <div className="wdl">
      <span className="w" style={{ width: pct(w) + "%" }}>{pct(w) >= 14 ? Math.round(pct(w)) + "%" : ""}</span>
      <span className="d" style={{ width: pct(d) + "%" }}>{pct(d) >= 14 ? Math.round(pct(d)) + "%" : ""}</span>
      <span className="b" style={{ width: pct(b) + "%" }}>{pct(b) >= 14 ? Math.round(pct(b)) + "%" : ""}</span>
    </div>
  );
}

/** Tablebase do Lichess (até 7 peças): o resultado exato de cada lance. */
export function Tablebase({ fen, onPlay }: { fen: string; onPlay: (uci: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const ac = new AbortController();
    setData(null);
    setError("");
    fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`a tablebase respondeu ${r.status}`))))
      .then(setData)
      .catch((e) => !ac.signal.aborted && setError(String(e.message ?? e)));
    return () => ac.abort();
  }, [fen]);
  if (error) return <div className="muted pad">{error}</div>;
  if (!data) return <div className="muted pad">Carregando…</div>;
  // a categoria do lance é do ponto de vista de quem joga depois dele
  const forMover: Record<string, [string, string]> = {
    loss: ["Ganha", "win"],
    "blessed-loss": ["Ganha, mas empata pela regra dos 50 lances", "draw"],
    "maybe-loss": ["Provavelmente ganha", "win"],
    draw: ["Empata", "draw"],
    "cursed-win": ["Perde, mas empata pela regra dos 50 lances", "draw"],
    "maybe-win": ["Provavelmente perde", "loss"],
    win: ["Perde", "loss"],
    unknown: ["?", ""],
  };
  const now: Record<string, string> = { win: "Ganha", loss: "Perde", draw: "Empate", "cursed-win": "Ganha (mas a regra dos 50 lances empata)", "blessed-loss": "Perde (mas a regra dos 50 lances empata)" };
  return (
    <div className="explorer tablebase">
      <div className="opening">Quem joga: <b>{now[data.category] ?? data.category}</b>{data.dtm != null ? ` · mate em ${Math.abs(data.dtm)}` : ""}</div>
      <table>
        <tbody>
          {(data.moves ?? []).map((m: any) => {
            const [label, cls] = forMover[m.category] ?? [m.category, ""];
            return (
              <tr key={m.uci} onClick={() => onPlay(m.uci)}>
                <td className="san">{m.san}</td>
                <td className={"tb-" + cls}>{label}</td>
                <td className="num">{m.dtm != null ? `DTM ${Math.abs(m.dtm)}` : m.dtz != null ? `DTZ ${Math.abs(m.dtz)}` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PlayerBar({ name, elo }: { name: string; elo?: string }) {
  return (
    <div className="player">
      <span>{name}</span>
      {elo && elo !== "?" && <span className="muted"> ({elo})</span>}
    </div>
  );
}

/** Lista de lances no estilo do Lichess: linha principal em colunas, variantes recuadas. */
function Moves({ an, path, onGo, onMenu, ver }: {
  an: Analysis;
  path: Path;
  onGo: (p: Path) => void;
  onMenu: (e: React.MouseEvent, p: Path) => void;
  ver: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector(".mv.cur")?.scrollIntoView({ block: "nearest" });
  }, [path, ver]);
  const startPly = an.startPly();

  const mv = (n: ChildNode<PgnNodeData>, p: Path, ply: number, showNum: boolean) => (
    <Fragment key={p.join(".")}>
      {showNum && <span className="num">{Math.floor((ply - 1) / 2) + 1}.{ply % 2 === 0 ? ".." : ""}</span>}
      <span
        className={"mv" + (samePath(p, path) ? " cur" : isPrefix(p, path) ? " on-path" : "")}
        onClick={() => onGo(p)}
        onContextMenu={(e) => onMenu(e, p)}
      >
        {n.data.san}
      </span>
      {n.data.comments?.length ? <span className="cmt">{n.data.comments.join(" ")}</span> : null}
    </Fragment>
  );

  // variante: tudo em linha, com sub-variantes entre parênteses
  const inline = (n: ChildNode<PgnNodeData>, p: Path, ply: number, forceNum: boolean): React.ReactNode[] => {
    const out: React.ReactNode[] = [mv(n, p, ply, forceNum || ply % 2 === 1)];
    let cur = n;
    let cp = p;
    let cply = ply;
    let needNum = false;
    while (cur.children.length) {
      const [main, ...alts] = cur.children as ChildNode<PgnNodeData>[];
      const mp = [...cp, 0];
      out.push(mv(main, mp, cply + 1, needNum || (cply + 1) % 2 === 1));
      needNum = false;
      for (let i = 0; i < alts.length; i++) {
        out.push(
          <span key={`v${mp.join(".")}-${i}`} className="paren">
            ({inline(alts[i], [...cp, i + 1], cply + 1, true)})
          </span>,
        );
        needNum = true;
      }
      cur = main;
      cp = mp;
      cply++;
    }
    return out;
  };

  // linha principal: um lance por célula (brancas | pretas), variantes em bloco abaixo
  const rows: React.ReactNode[] = [];
  let parent = an.game.moves;
  let pp: Path = [];
  let ply = startPly;
  if (an.game.comments?.length) rows.push(<div key="c0" className="cmt-block">{an.game.comments.join(" ")}</div>);
  if (ply % 2 === 1 && parent.children.length) {
    rows.push(<span key="n0" className="idx">{Math.floor(ply / 2) + 1}</span>, <span key="e0" className="cell empty">…</span>);
  }
  while (parent.children.length) {
    const [main, ...alts] = parent.children as ChildNode<PgnNodeData>[];
    const p = [...pp, 0];
    const white = ply % 2 === 0;
    if (white) rows.push(<span key={`i${ply}`} className="idx">{ply / 2 + 1}</span>);
    rows.push(
      <span
        key={p.join(".")}
        className={"cell mv" + (samePath(p, path) ? " cur" : isPrefix(p, path) ? " on-path" : "")}
        onClick={() => onGo(p)}
        onContextMenu={(e) => onMenu(e, p)}
      >
        {main.data.san}
      </span>,
    );
    const hasExtra = alts.length > 0 || (main.data.comments?.length ?? 0) > 0;
    if (hasExtra) {
      if (white) rows.push(<span key={`f${ply}`} className="cell empty">…</span>);
      rows.push(
        <div key={`x${ply}`} className="extra">
          {main.data.comments?.length ? <div className="cmt-block">{main.data.comments.join(" ")}</div> : null}
          {alts.map((a, i) => (
            <div key={i} className="variation">{inline(a, [...pp, i + 1], ply + 1, true)}</div>
          ))}
        </div>,
      );
      if (white && main.children.length) rows.push(<span key={`n${ply}`} className="idx">{ply / 2 + 1}</span>, <span key={`e${ply}`} className="cell empty">…</span>);
    }
    parent = main;
    pp = p;
    ply++;
  }
  if (!an.game.moves.children.length) {
    return <div className="moves empty-moves muted">Faça um lance no tabuleiro, ou cole um PGN.</div>;
  }
  return (
    <div className="moves" ref={box}>
      <div className="grid">{rows}</div>
      {(an.game.headers.get("Result") ?? "*") !== "*" && <div className="result">{an.game.headers.get("Result")}</div>}
    </div>
  );
}

export function Explorer({ db: which, fen, onPlay }: { db: ExplorerDb; fen: string; onPlay: (uci: string) => void }) {
  const [data, setData] = useState<ExplorerData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const ac = new AbortController();
    setError("");
    const t = setTimeout(() => {
      fetchExplorer(which, fen, ac.signal)
        .then(setData)
        .catch((e) => !ac.signal.aborted && setError(String(e.message ?? e)));
    }, 200);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [which, fen]);
  if (error) return <div className="muted pad">{error}</div>;
  if (!data) return <div className="muted pad">Carregando…</div>;
  const total = data.white + data.draws + data.black;
  return (
    <div className="explorer">
      {data.opening && <div className="opening">{data.opening.eco} {data.opening.name}</div>}
      <table>
        <thead>
          <tr><th>Lance</th><th>Partidas</th><th>Brancas / Empate / Pretas</th></tr>
        </thead>
        <tbody>
          {data.moves.map((m) => {
            const n = m.white + m.draws + m.black;
            const pct = (x: number) => (n ? (100 * x) / n : 0);
            return (
              <tr key={m.uci} onClick={() => onPlay(m.uci)}>
                <td className="san">{m.san}</td>
                <td className="num">{total ? Math.round((100 * n) / total) : 0}% · {n.toLocaleString("pt-BR")}</td>
                <td>
                  <div className="wdl">
                    <span className="w" style={{ width: pct(m.white) + "%" }}>{pct(m.white) >= 12 ? Math.round(pct(m.white)) + "%" : ""}</span>
                    <span className="d" style={{ width: pct(m.draws) + "%" }}>{pct(m.draws) >= 12 ? Math.round(pct(m.draws)) + "%" : ""}</span>
                    <span className="b" style={{ width: pct(m.black) + "%" }}>{pct(m.black) >= 12 ? Math.round(pct(m.black)) + "%" : ""}</span>
                  </div>
                </td>
              </tr>
            );
          })}
          {!data.moves.length && <tr><td colSpan={3} className="muted">Nenhuma partida nesta posição.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// rascunhos do modo Analisar e o último modo de cada partida (no navegador)
const DRAFT = (id: number) => `rookcase.draft.${id}`;
function loadDraft(id: number): { base: string; pgn: string } | null {
  try {
    return JSON.parse(localStorage.getItem(DRAFT(id)) ?? "null");
  } catch {
    return null;
  }
}
function saveDraft(id: number, base: string, pgn: string) {
  try {
    localStorage.setItem(DRAFT(id), JSON.stringify({ base, pgn }));
  } catch { /* sem armazenamento */ }
}
function clearDraft(id: number) {
  localStorage.removeItem(DRAFT(id));
}
function modeOf(id: number): string | undefined {
  try {
    return JSON.parse(localStorage.getItem("rookcase.modes") ?? "{}")[id];
  } catch {
    return undefined;
  }
}
function rememberMode(id: number, m: string) {
  try {
    const all = JSON.parse(localStorage.getItem("rookcase.modes") ?? "{}");
    all[id] = m;
    localStorage.setItem("rookcase.modes", JSON.stringify(all));
  } catch { /* sem armazenamento */ }
}
