// Árvore de aberturas de uma pasta e página do jogador (como no app): tabuleiro à esquerda;
// à direita as contas e o Atualizar (no jogador), as vistas Brancas/Pretas, os filtros e as
// abas Árvore, Partidas e Torneios (FIDE).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chessops/chess";
import { parseUci, makeUci } from "chessops/util";
import { makeSanAndPlay } from "chessops/san";
import { makeFen } from "chessops/fen";
import Board from "../components/Board";
import Icon, { SiteLogo } from "../components/Icon";
import { Modal, useUi } from "../components/ui";
import { DownloadFilterFields } from "../components/PlayerWizard";
import FolderConfig from "../components/FolderConfig";
import * as db from "../lib/db";
import { SPEEDS } from "../lib/pgn";
import {
  addSource, setDownloadFilter, setTourSkipped, siteLabel, sourceMeta, sourcesOf, tourToSubfolder,
  verifyAccount, type DownloadFilter, type Site, type Tour,
} from "../lib/player";
import { emptyFilter, filterIsEmpty, filterSummary, matches, treeGames, useOpeningTree, useTreeAt, type ViewFilter } from "../lib/tree";
import { navigate } from "../router";
import AnalysisShell from "../components/AnalysisShell";
import BoardResize from "../components/BoardResize";
import { boardStyle, useBoardSize } from "../lib/boardSize";
import { useActions } from "../components/useActions";
import { addBoard } from "../lib/recent";
import { Engine, formatEval, type EngineLine } from "../lib/engine";
import { getSettings, useSettings } from "../lib/settings";
import { Explorer, Tablebase } from "./AnalysisPage";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { startDownload, stopDownload, useDownload } from "../lib/downloads";

type Tab = "arvore" | "partidas" | "torneios" | "mestres" | "lichess" | "tablebase";

export default function TreePage({ folderId }: { folderId: number }) {
  const ui = useUi();
  const [folder, setFolder] = useState<db.Folder | null>(null);
  const [sources, setSources] = useState<db.Folder[]>([]);
  const [all, setAll] = useState<db.Game[]>([]);
  const [folders, setFolders] = useState<Map<number, db.Folder>>(new Map());
  const [filter, setFilter] = useState<ViewFilter>(emptyFilter());
  const [line, setLine] = useState<string[]>([]);
  const [ply, setPly] = useState(0);
  const [tab, setTab] = useState<Tab>("arvore");
  const [showFilter, setShowFilter] = useState(false);
  const [manage, setManage] = useState<db.Folder | "new" | null>(null);
  const [config, setConfig] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [settings] = useSettings();
  const boardSize = useBoardSize();
  const [engineOn, setEngineOn] = useState(() => getSettings().engineOnOpen || localStorage.getItem("engineOn") === "1");
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [depth, setDepth] = useState(0);
  const engine = useRef<Engine | null>(null);
  const [flipped, setFlipped] = useState(false);
  const treeActions = useActions(() => reload(), "analysis");
  useEffect(() => addBoard(`t${folderId}`), [folderId]);

  const reload = useCallback(async () => {
    const f = await db.getFolder(folderId);
    if (!f) {
      ui.toast("Pasta não encontrada.");
      return navigate("/");
    }
    setFolder(f);
    setFilter((cur) => (loaded ? cur : { ...emptyFilter(), ...(f.meta?.view ?? {}) }));
    setSources(f.kind === "player" ? await sourcesOf(f.id!) : []);
    const t = await treeGames(f.id!);
    setAll(t.games);
    setFolders(t.folders);
    setLoaded(true);
  }, [folderId, loaded]);

  useEffect(() => {
    reload();
  }, [folderId]); // eslint-disable-line react-hooks/exhaustive-deps

  // guarda o filtro na pasta
  useEffect(() => {
    if (!loaded || !folder) return;
    const t = setTimeout(async () => {
      const f = await db.getFolder(folder.id!);
      if (f) await db.updateFolder({ ...f, meta: { ...(f.meta ?? {}), view: filter } });
    }, 300);
    return () => clearTimeout(t);
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  // o download roda em segundo plano; a árvore se atualiza enquanto as partidas chegam
  const job = useDownload(folderId);
  const update = async () => {
    const list = await sourcesOf(folderId);
    if (!list.length) return ui.toast("Ponha uma conta primeiro (Lichess, Chess.com ou FIDE).");
    startDownload(folderId);
  };
  useEffect(() => {
    if (!job || !loaded) return;
    const t = setTimeout(reload, job.running ? 2500 : 0);
    return () => clearTimeout(t);
  }, [job?.tick, job?.running]); // eslint-disable-line react-hooks/exhaustive-deps

  // começa a baixar quando o jogador acabou de ser criado
  useEffect(() => {
    if (loaded && folder?.kind === "player" && new URLSearchParams(location.search).get("baixar")) {
      history.replaceState(null, "", location.pathname);
      update();
    }
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const games = useMemo(() => all.filter((g) => matches(g, filter, folders)), [all, filter, folders]);
  const tree = useOpeningTree(all, games);

  // posição atual
  const { pos, sans, lastUci } = useMemo(() => {
    const p = Chess.default();
    const s: string[] = [];
    for (const u of line.slice(0, ply)) {
      const m = parseUci(u);
      if (!m || !p.isLegal(m)) break;
      s.push(makeSanAndPlay(p, m));
    }
    return { pos: p, sans: s, lastUci: line[ply - 1] };
  }, [line, ply]);
  const fen = makeFen(pos.toSetup());
  const { moves, ids: here } = useTreeAt(tree, fen);

  const play = (uci: string) => {
    const next = [...line.slice(0, ply), uci];
    if (line[ply] === uci) setPly(ply + 1);
    else {
      setLine(next);
      setPly(next.length);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
      if (e.key === "ArrowLeft") setPly((p) => Math.max(0, p - 1));
      else if (e.key === "ArrowRight") setPly((p) => Math.min(line.length, p + 1));
      else if (e.key === "ArrowUp" || e.key === "Home") setPly(0);
      else if (e.key === "ArrowDown" || e.key === "End") setPly(line.length);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [line]);

  // motor (o mesmo da Análise)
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
  }, [engineOn, pos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => engine.current?.dispose(), []);
  const toggleEngine = () =>
    setEngineOn((on) => {
      localStorage.setItem("engineOn", on ? "0" : "1");
      return !on;
    });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
      if (e.key === "e" || e.key === "E") toggleEngine();
      else if (e.key === "f" || e.key === "F") setFlipped((x) => !x);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const shapes = useMemo<DrawShape[]>(() => {
    if (!engineOn || !settings.arrow) return [];
    return lines
      .filter((l) => l?.pv?.length)
      .slice(0, 3)
      .map((l, i) => ({ orig: l.pv[0].slice(0, 2) as Key, dest: l.pv[0].slice(2, 4) as Key, brush: i === 0 ? "paleBlue" : "paleGrey", modifiers: { lineWidth: i === 0 ? 10 : 6 } }));
  }, [lines, engineOn, settings.arrow]);

  if (!folder) return <div className="center muted">Carregando…</div>;
  const player = folder.kind === "player";
  const pieces = pos.board.occupied.size();
  const base = filter.color === "black" ? "black" : "white";
  const orientation = flipped ? (base === "white" ? "black" : "white") : base;
  const fide = sources.find((s) => sourceMeta(s).site === "fide");
  const total = moves.reduce((s, m) => s + m.total, 0);
  const setColor = (c: string) => setFilter((f) => ({ ...f, color: c }));

  return (
    <AnalysisShell tab={`t${folderId}`}>
    <div className={"analysis tree-page" + (boardSize ? " sized" : "")} style={boardStyle(boardSize)}>
      <section className="board-col">
        <div className="player">
          <a onClick={() => navigate("/")}>Biblioteca</a>
          {db.folderPath(folder.id!, [...folders.values()]).map((f) => (
            <span key={f.id}>&nbsp;/&nbsp;{f.id === folder.id ? <b>{f.name}</b> : f.name}</span>
          ))}
        </div>
        <div className="board-box">
          <Board pos={pos} lastMove={lastUci} orientation={orientation} shapes={shapes} onMove={(m) => play(makeUci(m))} />
          <BoardResize />
        </div>
        <div className="line-path">
          <button className="link" onClick={() => setPly(0)}>início</button>
          {sans.map((s, i) => (
            <span key={i} className={"mv" + (i === ply - 1 ? " cur" : "")} onClick={() => setPly(i + 1)}>
              {i % 2 === 0 ? `${i / 2 + 1}.` : ""}{s}
            </span>
          ))}
        </div>
      </section>

      <section className="side">
        <div className="side-head">
          <div className="title">
            {player && <Icon name="track_changes" color="var(--red-soft)" />} <b>{folder.name}</b>
            <span className="muted small"> · {all.length} partida(s){!filterIsEmpty(filter) || filter.color ? ` · ${games.length} no filtro` : ""}</span>
          </div>
          <div className="head-actions">
            {player && (job?.running ? (
              <button className="btn" onClick={() => stopDownload(folderId)}><span className="spinner small inline" /> Parar</button>
            ) : (
              <button className="btn btn-primary" onClick={update}><Icon name="sync" /> Atualizar</button>
            ))}
            <button className="btn" title="Configurar pasta" onClick={() => setConfig(true)}><Icon name="tune" /></button>
          </div>
        </div>

        {job?.running && (
          <div className="dl-strip">
            {Object.values(job.msgs).map((m, i) => <small key={i}>{m}</small>)}
            <small className="muted">Pode usar o site enquanto baixa; a árvore se atualiza sozinha.</small>
          </div>
        )}
        {player && (
          <div className="sources">
            {sources.map((s) => {
              const m = sourceMeta(s);
              return (
                <button key={s.id} className="source-chip" title={m.lastError ? `Erro: ${m.lastError}` : m.lastRun ? `Atualizado em ${new Date(m.lastRun).toLocaleString("pt-BR")}` : "Ainda não baixado"} onClick={() => setManage(s)}>
                  <SiteLogo site={m.site} size={16} />
                  <span>{m.site === "fide" ? m.name ?? m.user : m.user}</span>
                  <span className="muted small">{all.filter((g) => g.folderId === s.id).length}</span>
                  {m.lastError && <span className="err-dot" />}
                </button>
              );
            })}
            <button className="source-chip add" onClick={() => setManage("new")}><Icon name="add" size={16} /> Conta</button>
          </div>
        )}

        <div className="view-bar">
          <div className="seg">
            {[["", "Todas"], ["white", "Brancas"], ["black", "Pretas"]].map(([c, l]) => (
              <button key={c} className={filter.color === c ? "on" : ""} onClick={() => setColor(c)}>
                {c && <span className={"dot " + c} />} {l}
              </button>
            ))}
          </div>
          <button className={"btn small" + (filterIsEmpty(filter) ? "" : " active-filter")} onClick={() => setShowFilter((v) => !v)}>
            <Icon name="filter_alt" /> {filterSummary(filter)}
          </button>
        </div>
        {showFilter && <FilterPanel value={filter} onChange={setFilter} sites={player ? sources.map((s) => sourceMeta(s).site) : []} />}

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
            {lines.map((l, i) => l ? (
              <div key={i} className="pv" onClick={() => play(l.pv[0])}>
                <span className="pv-eval">{formatEval(l)}</span>
                <span className="pv-moves">{l.san}</span>
              </div>
            ) : null)}
          </div>
        )}

        <div className="tabs">
          <button className={"special" + (tab === "arvore" ? " active" : "")} onClick={() => setTab("arvore")}>Árvore</button>
          <button className={tab === "partidas" ? "active" : ""} onClick={() => setTab("partidas")} title={`${here.length} partida(s) nesta posição`}>Partidas <small className="tab-count">{here.length > 999 ? `${Math.round(here.length / 1000)}k` : here.length}</small></button>
          {fide && <button className={tab === "torneios" ? "active" : ""} onClick={() => setTab("torneios")}>Torneios</button>}
          <button className={tab === "mestres" ? "active" : ""} onClick={() => setTab("mestres")}>Mestres</button>
          <button className={tab === "lichess" ? "active" : ""} onClick={() => setTab("lichess")}>Lichess</button>
          {settings.tablebase && pieces <= 7 && <button className={tab === "tablebase" ? "active" : ""} onClick={() => setTab("tablebase")}>Tablebase</button>}
        </div>

        <div className="tab-body">
          {tab === "arvore" && (
            <div className="explorer">
              <table>
                <thead>
                  <tr><th>Lance</th><th>Partidas</th><th>Brancas / Empate / Pretas</th><th title="Pontuação de quem é estudado">%</th></tr>
                </thead>
                <tbody>
                  {moves.map((m) => {
                    const pct = (x: number) => (m.total ? (100 * x) / m.total : 0);
                    return (
                      <tr key={m.uci} onClick={() => play(m.uci)}>
                        <td className="san">{m.san}</td>
                        <td className="num">{total ? Math.round((100 * m.total) / total) : 0}% · {m.total}</td>
                        <td>
                          <div className="wdl">
                            <span className="w" style={{ width: pct(m.white) + "%" }}>{pct(m.white) >= 14 ? Math.round(pct(m.white)) + "%" : ""}</span>
                            <span className="d" style={{ width: pct(m.draws) + "%" }}>{pct(m.draws) >= 14 ? Math.round(pct(m.draws)) + "%" : ""}</span>
                            <span className="b" style={{ width: pct(m.black) + "%" }}>{pct(m.black) >= 14 ? Math.round(pct(m.black)) + "%" : ""}</span>
                          </div>
                        </td>
                        <td className="num">{m.score === null ? "" : Math.round(m.score * 100)}</td>
                      </tr>
                    );
                  })}
                  {(tree.building || tree.progress) && !moves.length && all.length > 0 && (
                    <tr><td colSpan={4} className="muted">
                      <span className="spinner small inline" /> {tree.progress ? `Lendo as partidas pela primeira vez: ${tree.progress.done.toLocaleString("pt-BR")} de ${tree.progress.total.toLocaleString("pt-BR")}…` : "Montando a árvore…"}
                    </td></tr>
                  )}
                  {!moves.length && !tree.building && (
                    <tr><td colSpan={4} className="muted">
                      {!all.length ? (player ? (job?.running ? "Baixando… as partidas aparecem aqui conforme chegam." : "Sem partidas ainda: toque em Atualizar.") : "Esta pasta não tem partidas.")
                        : filter.color && !player && !games.length ? "Para separar Brancas e Pretas, ponha os seus nomes em Configurações (ou marque \"Eu joguei de\" nas informações da partida)."
                        : "Nenhuma partida chega aqui com este filtro."}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {tab === "partidas" && <GamesHere ids={here} games={games} />}
          {tab === "torneios" && fide && <Tours source={fide} playerId={folder.id!} games={all} onChange={reload} />}
          {(tab === "mestres" || tab === "lichess") && <Explorer db={tab === "mestres" ? "masters" : "lichess"} fen={fen} onPlay={play} />}
          {tab === "tablebase" && <Tablebase fen={fen} onPlay={play} />}
        </div>

        <div className="controls">
          <button title="Início" onClick={() => setPly(0)}>⏮</button>
          <button title="Anterior" onClick={() => setPly((p) => Math.max(0, p - 1))}>◀</button>
          <button title="Próximo" onClick={() => setPly((p) => Math.min(line.length, p + 1))} disabled={ply >= line.length}>▶</button>
          <button title="Fim" onClick={() => setPly(line.length)}>⏭</button>
          <span className="spacer" />
          <button title="Virar o tabuleiro" onClick={() => setFlipped((x) => !x)}>⇅</button>
          <button title="Abrir esta posição num tabuleiro livre" onClick={() => navigate(`/analise?fen=${encodeURIComponent(fen)}`)}><Icon name="open_in_new" /></button>
        </div>
      </section>

      {manage && (
        <SourceModal playerId={folder.id!} source={manage === "new" ? null : manage} onClose={() => setManage(null)} onChanged={() => { setManage(null); reload(); }} />
      )}
      {config && <FolderConfig folder={folder} actions={treeActions.folderItems(folder, { inConfig: true, onDeleted: () => navigate("/") })} onClose={() => { setConfig(false); reload(); }} />}
    </div>
    {treeActions.element}
    </AnalysisShell>
  );
}

function FilterPanel({ value, onChange, sites }: { value: ViewFilter; onChange: (f: ViewFilter) => void; sites: string[] }) {
  const tog = (k: "speeds" | "sites", v: string) => onChange({ ...value, [k]: value[k].includes(v) ? value[k].filter((x) => x !== v) : [...value[k], v] });
  const num = (s: string) => (s.trim() ? Number(s) : undefined);
  return (
    <div className="filter-panel">
      {sites.length > 1 && (
        <div className="row">
          <span className="field-label">De onde</span>
          {[...new Set(sites)].map((s) => (
            <button key={s} className={"chip" + (value.sites.includes(s) ? " on" : "")} onClick={() => tog("sites", s)}><SiteLogo site={s} size={14} /> {siteLabel(s)}</button>
          ))}
        </div>
      )}
      <div className="row">
        <span className="field-label">Ritmo</span>
        {[...SPEEDS, "?"].map((s) => (
          <button key={s} className={"chip" + (value.speeds.includes(s) ? " on" : "")} onClick={() => tog("speeds", s)}>{s === "?" ? "Desconhecido" : s}</button>
        ))}
      </div>
      <div className="row">
        <span className="field-label">Resultado</span>
        {[["win", "Vitória"], ["draw", "Empate"], ["loss", "Derrota"]].map(([v, l]) => (
          <button key={v} className={"chip" + (value.results?.includes(v) ? " on" : "")} onClick={() => {
            const cur = value.results ?? [];
            onChange({ ...value, results: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
          }}>{l}</button>
        ))}
        <small className="muted">de quem é estudado (nas suas pastas, pelos seus nomes)</small>
      </div>
      <div className="row">
        <span className="field-label">Período</span>
        <input type="date" value={value.from.replace(/\./g, "-")} onChange={(e) => onChange({ ...value, from: e.target.value.replace(/-/g, ".") })} />
        <span className="muted">a</span>
        <input type="date" value={value.to.replace(/\./g, "-")} onChange={(e) => onChange({ ...value, to: e.target.value.replace(/-/g, ".") })} />
      </div>
      <div className="row">
        <span className="field-label">Rating do adversário</span>
        <input type="number" placeholder="mín." value={value.minOpp ?? ""} onChange={(e) => onChange({ ...value, minOpp: num(e.target.value) })} style={{ width: 90 }} />
        <span className="muted">a</span>
        <input type="number" placeholder="máx." value={value.maxOpp ?? ""} onChange={(e) => onChange({ ...value, maxOpp: num(e.target.value) })} style={{ width: 90 }} />
        <select value={value.rated} onChange={(e) => onChange({ ...value, rated: e.target.value })}>
          <option value="">Valendo rating ou não</option>
          <option value="yes">Só valendo rating</option>
          <option value="no">Só sem rating</option>
        </select>
      </div>
      <div className="row">
        <span className="spacer" />
        <button className="link" onClick={() => onChange({ ...emptyFilter(), color: value.color })}>Limpar filtros</button>
      </div>
    </div>
  );
}

function GamesHere({ ids, games }: { ids: number[]; games: db.Game[] }) {
  const set = new Set(ids);
  const list = games.filter((g) => set.has(g.id!)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 300);
  if (!list.length) return <div className="muted pad">Nenhuma partida nesta posição.</div>;
  return (
    <table className="games compact">
      <tbody>
        {list.map((g) => (
          <tr key={g.id} onClick={() => navigate(`/analise/${g.id}`)}>
            <td className={g.subject === "white" ? "strong" : ""}>{g.white}{g.whiteElo && <span className="muted"> {g.whiteElo}</span>}</td>
            <td className={g.subject === "black" ? "strong" : ""}>{g.black}{g.blackElo && <span className="muted"> {g.blackElo}</span>}</td>
            <td className="res">{g.result.replaceAll("1/2", "½")}</td>
            <td className="muted nowrap">{g.date.replace(/\.\?\?/g, "")}</td>
            <td className="muted">{g.speed}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const STATUS: Record<string, string> = {
  ok: "com partidas",
  none: "sem partidas publicadas",
  unknown: "a conferir",
  junk: "ignorado",
  online: "online (pulado)",
  error: "erro",
};

function Tours({ source, playerId, games, onChange }: { source: db.Folder; playerId: number; games: db.Game[]; onChange: () => void }) {
  const ui = useUi();
  const m = sourceMeta(source);
  const skipped = new Set(m.skipped ?? []);
  const count = (k: string) => games.filter((g) => g.folderId === source.id && g.tour === k).length;
  const list = Object.values(m.tours ?? {}).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  if (!list.length) return <div className="muted pad">Nenhum torneio encontrado ainda. Toque em Atualizar.</div>;
  return (
    <div className="tours">
      {list.map((t: Tour) => {
        const isSkipped = skipped.has(t.key);
        const n = count(t.key);
        return (
          <div key={t.key} className={"tour" + (isSkipped ? " skipped" : "")}>
            <SiteLogo site={t.src === "lichess" ? "lichess" : "chess-results"} size={18} />
            <div className="tour-info">
              <a href={t.url} target="_blank" rel="noreferrer">{t.name}</a>
              <small className="muted">
                {t.date ? t.date.split("-").reverse().join("/") : "sem data"} · {isSkipped ? "pulado" : n ? `${n} partida(s)` : STATUS[t.status] ?? t.status}
                {t.speed && t.speed !== "-" ? ` · ${t.speed}` : ""}{t.via === "nome" ? " · achado pelo nome" : ""}{t.junk ? ` · ${t.junk}` : ""}{t.error ? ` · ${t.error}` : ""}
              </small>
            </div>
            {n > 0 && !isSkipped && (
              <button className="btn small" title="Copia as partidas para Torneios/<nome>" onClick={async () => {
                try {
                  await tourToSubfolder(playerId, source.id!, t);
                  ui.toast(`Subpasta "${t.name}" criada em Torneios.`);
                } catch (e) {
                  ui.toast((e as Error).message);
                }
              }}>Criar subpasta</button>
            )}
            <button className="btn small" onClick={async () => {
              if (!isSkipped && n && !(await ui.confirm("Pular torneio", `Tirar as ${n} partida(s) de "${t.name}" e não baixar mais este torneio?`, "Pular"))) return;
              await setTourSkipped(source.id!, t.key, !isSkipped);
              onChange();
            }}>{isSkipped ? "Voltar a baixar" : "Pular"}</button>
          </div>
        );
      })}
    </div>
  );
}

function SourceModal({ playerId, source, onClose, onChanged }: { playerId: number; source: db.Folder | null; onClose: () => void; onChanged: () => void }) {
  const ui = useUi();
  const m = source ? sourceMeta(source) : null;
  const [site, setSite] = useState<Site>(m?.site ?? "lichess");
  const [user, setUser] = useState("");
  const [dl, setDl] = useState<DownloadFilter>(m?.dl ?? { speeds: [], from: "" });
  const [check, setCheck] = useState("");
  return (
    <Modal
      title={source ? source.name : "Nova conta"}
      onClose={onClose}
      footer={
        <>
          {source && (
            <button className="btn btn-danger-outline" onClick={async () => {
              const n = (await db.gamesIn(source.id!)).length;
              if (!(await ui.confirm("Tirar conta", `Tirar "${source.name}" e as ${n} partida(s) baixadas dela?`, "Tirar", true))) return;
              await db.deleteFolder(source.id!);
              onChanged();
            }}>Tirar conta</button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={async () => {
            if (source) {
              await setDownloadFilter(source.id!, dl);
              ui.toast("Filtro salvo. Toque em Atualizar para baixar com ele.");
              return onChanged();
            }
            const u = user.trim();
            if (!u) return;
            try {
              if (site === "fide") {
                const p = await (await fetch(`https://lichess.org/api/fide/player/${u.replace(/\D/g, "")}`)).json();
                if (!p?.id) throw new Error("ID FIDE não encontrado.");
                await addSource(playerId, "fide", String(p.id), dl, p.name);
              } else {
                await verifyAccount(site, u);
                await addSource(playerId, site, u, dl);
              }
              onChanged();
            } catch (e) {
              setCheck((e as Error).message);
            }
          }}>{source ? "Salvar" : "Pôr conta"}</button>
        </>
      }
    >
      {!source && (
        <>
          <div className="row">
            {(["lichess", "chesscom", "fide"] as Site[]).map((s) => (
              <button key={s} className={"chip" + (site === s ? " on" : "")} onClick={() => setSite(s)}><SiteLogo site={s} size={16} /> {siteLabel(s)}</button>
            ))}
          </div>
          <label className="field">
            <span className="field-label">{site === "fide" ? "ID FIDE" : "Usuário"}</span>
            <input autoFocus value={user} onChange={(e) => setUser(e.target.value)} />
            {check && <small className="err-text">{check}</small>}
          </label>
        </>
      )}
      {source && m && (
        <p className="muted small">
          {m.lastRun ? `Atualizado em ${new Date(m.lastRun).toLocaleString("pt-BR")}.` : "Ainda não baixado."} {m.lastError ? `Último erro: ${m.lastError}` : ""}
        </p>
      )}
      <DownloadFilterFields site={source ? m!.site : site} value={dl} onChange={setDl} />
    </Modal>
  );
}
