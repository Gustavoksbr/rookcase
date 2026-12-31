// Biblioteca: pastas à esquerda (árvore), partidas da pasta escolhida à direita. O "+"
// abre a janela de adicionar (como no app). Clique direito numa pasta ou partida abre o menu.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../components/ui";
import Icon, { SiteLogo } from "../components/Icon";
import AddModal, { type AddAction } from "../components/AddModal";
import PlayerWizard from "../components/PlayerWizard";
import OnlineImport from "../components/OnlineImport";
import StudyExport, { type StudyGroup } from "../components/StudyExport";
import FolderConfig from "../components/FolderConfig";
import * as db from "../lib/db";
import { download, exportPgn, gamesDeep, importPgnText, recordFromPgn, setHeader } from "../lib/pgn";
import { effectiveDefaults } from "../lib/defaults";
import { sourceMeta } from "../lib/player";
import { lastOpened } from "../lib/recent";
import { startDownload, useDownloads } from "../lib/downloads";
import { parsePgn } from "chessops/pgn";
import { navigate } from "../router";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Cria uma partida nova (com os padrões da pasta) e devolve o id. */
export async function newGame(folderId: number | null, fen = ""): Promise<number> {
  let text = "*";
  for (const [k, v] of Object.entries(await effectiveDefaults(folderId))) text = setHeader(text, k, v);
  if (fen) text = setHeader(setHeader(text, "SetUp", "1"), "FEN", fen);
  return db.putGame(recordFromPgn(parsePgn(text)[0], folderId));
}

/** Grupos para "enviar para estudo": a pasta e cada subpasta com partidas. */
export async function studyGroups(folderId: number | null, name: string): Promise<StudyGroup[]> {
  const all = await db.allFolders();
  const ids = folderId === null ? [null, ...all.map((f) => f.id!)] : [...db.descendantIds(folderId, all)];
  const groups: StudyGroup[] = [];
  for (const id of ids) {
    const games = await db.gamesIn(id);
    if (!games.length) continue;
    const path = db.folderPath(id, all);
    const idx = folderId === null ? -1 : path.findIndex((f) => f.id === folderId);
    const rel = path.slice(idx + 1).map((f) => f.name).join(" · ");
    groups.push({ name: rel || name, pgns: games.map((g) => g.pgn.trim()) });
  }
  return groups;
}

export default function LibraryPage() {
  const ui = useUi();
  const [folders, setFolders] = useState<db.Folder[]>([]);
  const [counts, setCounts] = useState<Map<number | null, number>>(new Map());
  const [current, setCurrentRaw] = useState<number | null>(() => {
    const v = localStorage.getItem("folder");
    return v && v !== "null" ? Number(v) : null;
  });
  const [games, setGames] = useState<db.Game[]>([]);
  const [open, setOpen] = useState<Set<number>>(() => new Set(JSON.parse(localStorage.getItem("openFolders") ?? "[]")));
  const [q, setQ] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const [found, setFound] = useState<db.Game[] | null>(null);
  const [sort, setSort] = useState<{ key: keyof db.Game; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [modal, setModal] = useState<null | { kind: "add" } | { kind: "player" } | { kind: "online"; newFolder: boolean } | { kind: "study"; name: string; groups: StudyGroup[] } | { kind: "config"; folder: db.Folder }>(null);
  const [cont, setCont] = useState<db.Game | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const downloads = useDownloads();
  const fileMode = useRef<"here" | "folder">("here");

  const setCurrent = (id: number | null) => {
    setCurrentRaw(id);
    setSelected(new Set());
  };

  const reload = useCallback(async () => {
    const [f, c, g] = await Promise.all([db.allFolders(), db.countsByFolder(), db.gamesIn(current)]);
    setFolders(f);
    setCounts(c);
    setGames(g);
    const last = lastOpened();
    setCont(last ? ((await db.getGame(last.id)) ?? null) : null);
  }, [current]);

  useEffect(() => {
    localStorage.setItem("folder", String(current));
    reload();
  }, [current, reload]);
  useEffect(() => localStorage.setItem("openFolders", JSON.stringify([...open])), [open]);
  // contagens atualizadas enquanto um jogador baixa em segundo plano
  const dlTick = downloads.reduce((s, j) => s + j.tick + (j.running ? 0 : 100000), 0);
  useEffect(() => {
    if (!dlTick) return;
    const t = setTimeout(reload, 2000);
    return () => clearTimeout(t);
  }, [dlTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // busca em toda a biblioteca
  useEffect(() => {
    if (!everywhere || !q.trim()) return setFound(null);
    let alive = true;
    const t = setTimeout(async () => {
      const term = norm(q.trim());
      const all = await db.allGames();
      if (alive) setFound(all.filter((g) => norm(`${g.white} ${g.black} ${g.event} ${g.opening} ${g.eco} ${g.date}`).includes(term)).slice(0, 500));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, everywhere]);

  const byId = useMemo(() => new Map(folders.map((f) => [f.id!, f])), [folders]);
  const children = (id: number | null) => folders.filter((f) => f.parentId === id).sort((a, b) => (a.kind === "source" ? 1 : 0) - (b.kind === "source" ? 1 : 0) || a.name.localeCompare(b.name));
  const deepCount = (id: number | null): number => (counts.get(id) ?? 0) + children(id).reduce((s, f) => s + deepCount(f.id!), 0);
  const path = db.folderPath(current, folders);
  const here = current === null ? undefined : byId.get(current);
  const subfolders = children(current);

  const shown = useMemo(() => {
    let list = found ?? games;
    if (!found && q.trim()) {
      const term = norm(q.trim());
      list = list.filter((g) => norm(`${g.white} ${g.black} ${g.event} ${g.opening} ${g.eco} ${g.date}`).includes(term));
    }
    return [...list].sort((a, b) => String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? "")) * sort.dir);
  }, [games, found, q, sort]);

  const openFolder = (f: db.Folder) => {
    if (f.kind === "player") return navigate(`/analise/arvore/${f.id}`);
    setCurrent(f.id!);
    if (f.parentId !== null) setOpen((s) => new Set(s).add(f.parentId!));
  };

  // ------------------------------------------------------------- pastas
  const newFolder = async (parent: number | null) => {
    const name = await ui.askText(parent === null ? "Nova pasta" : "Nova subpasta", "", "Criar");
    if (!name) return;
    const id = await db.addFolder(parent, name.trim());
    if (parent !== null) setOpen((s) => new Set(s).add(parent));
    setCurrent(id);
  };
  const renameFolder = async (f: db.Folder) => {
    const name = await ui.askText("Renomear pasta", f.name, "Salvar");
    if (!name) return;
    await db.updateFolder({ ...f, name: name.trim() });
    reload();
  };
  const deleteFolder = async (f: db.Folder) => {
    const n = deepCount(f.id!);
    if (!(await ui.confirm("Excluir pasta", `Excluir "${f.name}", as subpastas e ${n} partida(s)? Não dá para desfazer.`, "Excluir", true))) return;
    await db.deleteFolder(f.id!);
    if (current !== null && (current === f.id || db.folderPath(current, folders).some((x) => x.id === f.id))) setCurrent(f.parentId);
    reload();
  };
  const exportFolder = async (id: number | null, name: string) => {
    const list = await gamesDeep(id);
    if (!list.length) return ui.toast("Nenhuma partida para exportar.");
    download(await exportPgn(list, true, id), `${name || "rookcase"}.pgn`);
  };
  const toStudy = async (id: number | null, name: string) => {
    const groups = await studyGroups(id, name);
    if (!groups.length) return ui.toast("Nenhuma partida para enviar.");
    setModal({ kind: "study", name, groups });
  };
  const folderMenu = (e: React.MouseEvent, f: db.Folder) =>
    ui.menu(e, [
      ...(f.kind === "player" ? [{ label: "Abrir o jogador", onClick: () => navigate(`/analise/arvore/${f.id}`) }] : [{ label: "Árvore de aberturas", onClick: () => navigate(`/analise/arvore/${f.id}`) }]),
      { label: "Configurar pasta", onClick: () => setModal({ kind: "config", folder: f }) },
      { label: "Nova subpasta", onClick: () => newFolder(f.id!) },
      { label: "Renomear", onClick: () => renameFolder(f) },
      { label: "Exportar PGN (com subpastas)", onClick: () => exportFolder(f.id!, f.name) },
      { label: "Enviar para estudo do Lichess", onClick: () => toStudy(f.id!, f.name) },
      { label: "Excluir pasta", danger: true, onClick: () => deleteFolder(f) },
    ]);

  // ------------------------------------------------------------ partidas
  const chooseFolder = async (title: string) => {
    const options = [{ value: "root", label: "Biblioteca (sem pasta)" }].concat(
      folders
        .filter((f) => f.kind !== "source")
        .map((f) => ({ value: String(f.id), label: db.folderPath(f.id!, folders).map((x) => x.name).join(" / ") }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    );
    const v = await ui.choose(title, options);
    return v === null ? undefined : v === "root" ? null : Number(v);
  };
  const moveGames = async (list: db.Game[], copy: boolean) => {
    const to = await chooseFolder(copy ? `Copiar ${list.length} partida(s) para qual pasta?` : `Mover ${list.length} partida(s) para qual pasta?`);
    if (to === undefined) return;
    if (copy) {
      await db.putGames(list.map(({ id: _id, ...g }) => {
        const uid = crypto.randomUUID();
        return { ...g, folderId: to, uid, key: undefined, tour: undefined, pgn: setHeader(g.pgn, "BookcaseUid", uid) };
      }));
    } else {
      await db.putGames(list.map((g) => ({ ...g, folderId: to })));
    }
    ui.toast(`${list.length} partida(s) ${copy ? "copiada(s)" : "movida(s)"}.`);
    setSelected(new Set());
    reload();
  };
  const deleteMany = async (list: db.Game[]) => {
    if (!(await ui.confirm("Excluir partidas", `Excluir ${list.length} partida(s)? Não dá para desfazer.`, "Excluir", true))) return;
    await db.deleteGames(list.map((g) => g.id!));
    setSelected(new Set());
    reload();
  };
  const gameMenu = (e: React.MouseEvent, g: db.Game) =>
    ui.menu(e, [
      { label: "Abrir", onClick: () => navigate(`/analise/${g.id}`) },
      { label: "Mover para…", onClick: () => moveGames([g], false) },
      { label: "Copiar para…", onClick: () => moveGames([g], true) },
      { label: "Baixar PGN", onClick: async () => download(await exportPgn([g], false), `${g.white || "Brancas"} x ${g.black || "Pretas"}.pgn`) },
      { label: "Excluir partida", danger: true, onClick: () => deleteMany([g]) },
    ]);

  const importText = async (text: string, folderId: number | null) => {
    const r = await importPgnText(text, folderId);
    ui.toast(r.added ? `${r.added} partida(s) importada(s)${r.skipped ? ` · ${r.skipped} já existiam` : ""}.` : r.skipped ? "Essas partidas já estavam salvas aqui." : "Nenhuma partida reconhecida nesse PGN.");
    reload();
    return r;
  };
  const importFile = async (f: File) => {
    const text = await f.text();
    if (fileMode.current === "folder") {
      const name = await ui.askText("Nome da pasta", f.name.replace(/\.pgn$/i, "").replace(/_/g, " ").trim(), "Importar");
      if (!name) return;
      const id = await db.addFolder(current, name.trim());
      await importText(text, id);
      setCurrent(id);
    } else {
      await importText(text, current);
    }
  };

  const pick = async (a: AddAction) => {
    setModal(null);
    switch (a) {
      case "folder":
        return newFolder(current);
      case "player":
        return setModal({ kind: "player" });
      case "online-folder":
        return setModal({ kind: "online", newFolder: true });
      case "online":
        return setModal({ kind: "online", newFolder: false });
      case "file-folder":
      case "file":
        fileMode.current = a === "file" ? "here" : "folder";
        return file.current?.click();
      case "board":
        return navigate(`/analise/${await newGame(current)}?editar=1`);
      case "paste": {
        let clip = "";
        try {
          clip = await navigator.clipboard.readText();
        } catch { /* sem permissão */ }
        const t = await ui.askText("Colar PGN (uma ou várias partidas)", clip.includes("1.") ? clip : "", "Importar", true);
        if (!t) return;
        const before = new Set(games.map((g) => g.id));
        const r = await importText(t, current);
        if (r.added === 1) {
          const g = (await db.gamesIn(current)).find((x) => !before.has(x.id));
          if (g) navigate(`/analise/${g.id}?editar=1`);
        }
        return;
      }
      case "fen": {
        const fen = await ui.askText("FEN da posição", "", "Criar partida");
        if (!fen) return;
        return navigate(`/analise/${await newGame(current, fen.trim())}?editar=1`);
      }
    }
  };

  // ---------------------------------------------------------------- vista
  const folderIcon = (f: db.Folder, size = 16) =>
    f.kind === "player" ? <Icon name="track_changes" size={size} color="var(--red-soft)" /> : f.kind === "source" ? <SiteLogo site={sourceMeta(f).site} size={size} /> : <Icon name="folder" size={size} color="var(--muted)" />;

  const tree = (parent: number | null, depth: number): React.ReactNode =>
    children(parent).map((f) => {
      const kids = children(f.id!).length > 0;
      const isOpen = open.has(f.id!);
      return (
        <div key={f.id}>
          <div
            className={"tree-row" + (current === f.id ? " active" : "")}
            style={{ paddingLeft: 8 + depth * 16 }}
            onClick={() => (f.kind === "player" ? navigate(`/analise/arvore/${f.id}`) : setCurrent(f.id!))}
            onContextMenu={(e) => folderMenu(e, f)}
          >
            <span className={"caret" + (kids ? "" : " none")} onClick={(e) => {
              e.stopPropagation();
              setOpen((s) => {
                const n = new Set(s);
                if (n.has(f.id!)) n.delete(f.id!);
                else n.add(f.id!);
                return n;
              });
            }}>
              {kids ? (isOpen ? "▾" : "▸") : ""}
            </span>
            {folderIcon(f, 15)}
            <span className="name">{f.name}</span>
            <span className="count">{deepCount(f.id!) || ""}</span>
          </div>
          {kids && isOpen && tree(f.id!, depth + 1)}
        </div>
      );
    });

  const th = (key: keyof db.Game, label: string) => (
    <th onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))}>
      {label} {sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : ""}
    </th>
  );
  const selList = shown.filter((g) => selected.has(g.id!));
  const allOn = shown.length > 0 && shown.every((g) => selected.has(g.id!));

  return (
    <div className="library">
      <aside className="folders">
        <div className={"tree-row root" + (current === null ? " active" : "")} onClick={() => setCurrent(null)}
          onContextMenu={(e) => ui.menu(e, [
            { label: "Nova pasta", onClick: () => newFolder(null) },
            { label: "Exportar tudo (backup .pgn)", onClick: () => exportFolder(null, "rookcase-backup") },
          ])}>
          <Icon name="menu_book" size={16} />
          <span className="name">Biblioteca</span>
          <span className="count">{[...counts.values()].reduce((a, b) => a + b, 0) || ""}</span>
        </div>
        {tree(null, 0)}
      </aside>

      <section className="content">
        <div className="crumbs">
          <a onClick={() => setCurrent(null)}>Biblioteca</a>
          {path.map((f) => (
            <span key={f.id}> / <a onClick={() => openFolder(f)}>{f.name}</a></span>
          ))}
        </div>
        <div className="toolbar">
          <button className="btn btn-primary add-btn" title="Adicionar pasta ou partida" onClick={() => setModal({ kind: "add" })}>
            <Icon name="add" size={20} /> Adicionar
          </button>
          <div className="search-box">
            <Icon name="search" size={18} />
            <input className="search" placeholder={everywhere ? "Buscar em toda a biblioteca…" : "Buscar nesta pasta: jogador, evento, abertura…"} value={q} onChange={(e) => setQ(e.target.value)} />
            <button className={"chip small" + (everywhere ? " on" : "")} title="Buscar em todas as pastas" onClick={() => setEverywhere((v) => !v)}>Toda a biblioteca</button>
          </div>
          <span className="spacer" />
          {here && here.kind !== "source" && (
            <>
              <button className="btn" onClick={() => navigate(`/analise/arvore/${here.id}`)}><Icon name="account_tree" /> Árvore</button>
              <button className="btn" onClick={() => setModal({ kind: "config", folder: here })}><Icon name="tune" /> Configurar</button>
            </>
          )}
          <button className="btn" onClick={() => ui.menu({ preventDefault() {}, stopPropagation() {}, clientX: innerWidth - 260, clientY: 150 } as React.MouseEvent, [
            { label: "Exportar PGN (com subpastas)", onClick: () => exportFolder(current, path.at(-1)?.name ?? "rookcase-backup") },
            { label: "Enviar para estudo do Lichess", onClick: () => toStudy(current, path.at(-1)?.name ?? "Rookcase") },
          ])}><Icon name="upload" /> Exportar</button>
        </div>

        {current === null && !q && cont && (
          <div className="continue-card" onClick={() => navigate(`/analise/${cont.id}`)}>
            <Icon name="history" size={22} />
            <div>
              <small className="muted">Continuar de onde parou</small>
              <div>{cont.white || "Brancas"} × {cont.black || "Pretas"} <span className="muted">{[cont.event, cont.date.replace(/\.\?\?/g, "")].filter(Boolean).join(" · ")}</span></div>
            </div>
          </div>
        )}

        {!found && subfolders.length > 0 && (
          <div className="subfolders">
            {subfolders.map((f) => (
              <div key={f.id} className={"folder-card" + (f.kind === "player" ? " player-card" : "")} onClick={() => openFolder(f)} onContextMenu={(e) => folderMenu(e, f)}>
                <div className="fc-title">
                  {folderIcon(f, 20)}
                  <span className="fc-name">{f.name}</span>
                </div>
                <div className="fc-sub">
                  {f.kind === "player" && children(f.id!).filter((s) => s.kind === "source").map((s) => <SiteLogo key={s.id} site={sourceMeta(s).site} size={15} />)}
                  <span className="muted small">
                    {deepCount(f.id!)} partida(s){downloads.some((j) => j.playerId === f.id && j.running) ? " · baixando…" : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {selList.length > 0 && (
          <div className="select-bar">
            <b>{selList.length} selecionada(s)</b>
            <button className="btn" onClick={() => moveGames(selList, false)}><Icon name="drive_file_move" /> Mover</button>
            <button className="btn" onClick={() => moveGames(selList, true)}><Icon name="content_copy" /> Copiar</button>
            <button className="btn" onClick={async () => download(await exportPgn(selList, false), "partidas.pgn")}><Icon name="download" /> Baixar PGN</button>
            <button className="btn" onClick={() => setModal({ kind: "study", name: path.at(-1)?.name ?? "Rookcase", groups: [{ name: path.at(-1)?.name ?? "Rookcase", pgns: selList.map((g) => g.pgn.trim()) }] })}>
              <SiteLogo site="lichess" size={16} /> Estudo
            </button>
            <button className="btn btn-danger-outline" onClick={() => deleteMany(selList)}><Icon name="delete" /> Excluir</button>
            <span className="spacer" />
            <button className="link" onClick={() => setSelected(new Set())}>Limpar</button>
          </div>
        )}

        {shown.length ? (
          <table className="games">
            <thead>
              <tr>
                <th className="sel" onClick={() => setSelected(allOn ? new Set() : new Set(shown.map((g) => g.id!)))}>
                  <input type="checkbox" readOnly checked={allOn} />
                </th>
                {th("white", "Brancas")}
                {th("black", "Pretas")}
                {th("result", "Resultado")}
                {th("event", "Evento")}
                {th("date", "Data")}
                {th("opening", "Abertura")}
                {found && <th>Pasta</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((g) => (
                <tr key={g.id} className={selected.has(g.id!) ? "on" : ""} onClick={() => navigate(`/analise/${g.id}`)} onContextMenu={(e) => gameMenu(e, g)}>
                  <td className="sel" onClick={(e) => {
                    e.stopPropagation();
                    setSelected((s) => {
                      const n = new Set(s);
                      if (n.has(g.id!)) n.delete(g.id!);
                      else n.add(g.id!);
                      return n;
                    });
                  }}>
                    <input type="checkbox" readOnly checked={selected.has(g.id!)} />
                  </td>
                  <td>{g.white || "?"}{g.whiteElo && <span className="muted"> {g.whiteElo}</span>}</td>
                  <td>{g.black || "?"}{g.blackElo && <span className="muted"> {g.blackElo}</span>}</td>
                  <td className="res">{g.result.replaceAll("1/2", "½")}</td>
                  <td>{g.event}</td>
                  <td className="nowrap">{g.date.replace(/\.\?\?/g, "")}</td>
                  <td className="muted">{[g.eco, g.opening].filter(Boolean).join(" ")}</td>
                  {found && <td className="muted small">{db.folderPath(g.folderId, folders).map((f) => f.name).join(" / ") || "Biblioteca"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            {q ? (
              <p className="muted">Nenhuma partida com "{q}"{everywhere ? " na biblioteca" : " nesta pasta"}.</p>
            ) : (
              <>
                <p>{current === null && !folders.length ? "Sua biblioteca está vazia." : "Nenhuma partida nesta pasta."}</p>
                <p className="muted">Use o <b>Adicionar</b> para criar uma partida ou pasta, baixar as partidas de um jogador ou importar um PGN (o backup do app Android também serve). Para trazer o backup da nuvem, vá em Nuvem.</p>
              </>
            )}
          </div>
        )}
      </section>

      <input ref={file} type="file" accept=".pgn,.txt" hidden onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) importFile(f);
        e.target.value = "";
      }} />

      {modal?.kind === "add" && <AddModal where={path.at(-1)?.name ?? "Biblioteca"} onClose={() => setModal(null)} onPick={pick} />}
      {modal?.kind === "player" && (
        <PlayerWizard parentId={here?.kind === "source" ? null : current} onClose={() => setModal(null)} onCreated={(id) => {
          setModal(null);
          startDownload(id);
          navigate(`/analise/arvore/${id}`);
        }} />
      )}
      {modal?.kind === "online" && (
        <OnlineImport newFolder={modal.newFolder} onClose={() => setModal(null)} onImport={async (o, folderName) => {
          let target = current;
          if (folderName) target = await db.addFolder(current, folderName);
          await importText(o.pgn, target);
          setModal(null);
          if (folderName) setCurrent(target);
        }} />
      )}
      {modal?.kind === "study" && <StudyExport name={modal.name} groups={modal.groups} onClose={() => setModal(null)} />}
      {modal?.kind === "config" && <FolderConfig folder={modal.folder} onClose={() => { setModal(null); reload(); }} />}
    </div>
  );
}
