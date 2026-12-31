// Biblioteca: pastas à esquerda (árvore), partidas da pasta escolhida à direita.
// Clique direito numa pasta ou partida abre o menu dela.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "../components/ui";
import * as db from "../lib/db";
import { download, exportPgn, gamesDeep, importPgnText, recordFromPgn } from "../lib/pgn";
import { parsePgn } from "chessops/pgn";
import { navigate } from "../router";

export default function LibraryPage() {
  const ui = useUi();
  const [folders, setFolders] = useState<db.Folder[]>([]);
  const [counts, setCounts] = useState<Map<number | null, number>>(new Map());
  const [current, setCurrent] = useState<number | null>(() => {
    const v = localStorage.getItem("folder");
    return v && v !== "null" ? Number(v) : null;
  });
  const [games, setGames] = useState<db.Game[]>([]);
  const [open, setOpen] = useState<Set<number>>(() => new Set(JSON.parse(localStorage.getItem("openFolders") ?? "[]")));
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: keyof db.Game; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const file = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const [f, c, g] = await Promise.all([db.allFolders(), db.countsByFolder(), db.gamesIn(current)]);
    setFolders(f);
    setCounts(c);
    setGames(g);
  }, [current]);

  useEffect(() => {
    localStorage.setItem("folder", String(current));
    reload();
  }, [current, reload]);
  useEffect(() => localStorage.setItem("openFolders", JSON.stringify([...open])), [open]);

  const children = (id: number | null) => folders.filter((f) => f.parentId === id).sort((a, b) => a.name.localeCompare(b.name));
  const deepCount = (id: number | null): number => (counts.get(id) ?? 0) + children(id).reduce((s, f) => s + deepCount(f.id!), 0);
  const path = db.folderPath(current, folders);
  const subfolders = children(current);

  const shown = useMemo(() => {
    const n = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const term = n(q.trim());
    const list = term
      ? games.filter((g) => n(`${g.white} ${g.black} ${g.event} ${g.opening} ${g.eco} ${g.date}`).includes(term))
      : games;
    return [...list].sort((a, b) => String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? "")) * sort.dir);
  }, [games, q, sort]);

  // ações de pasta
  const newFolder = async (parent: number | null) => {
    const name = await ui.askText(parent === null ? "Nova pasta" : "Nova subpasta", "", "Criar");
    if (!name) return;
    await db.addFolder(parent, name.trim());
    if (parent !== null) setOpen((s) => new Set(s).add(parent));
    reload();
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
  const folderMenu = (e: React.MouseEvent, f: db.Folder) =>
    ui.menu(e, [
      { label: "Nova subpasta", onClick: () => newFolder(f.id!) },
      { label: "Renomear", onClick: () => renameFolder(f) },
      { label: "Exportar PGN (com subpastas)", onClick: () => exportFolder(f.id!, f.name) },
      { label: "Excluir pasta", danger: true, onClick: () => deleteFolder(f) },
    ]);

  // ações de partida
  const newGame = async () => {
    const g = parsePgn("*")[0];
    const id = await db.putGame(recordFromPgn(g, current));
    navigate(`/analise/${id}`);
  };
  const moveGame = async (g: db.Game) => {
    const options = [{ value: "root", label: "Biblioteca (sem pasta)" }].concat(
      folders
        .map((f) => ({ value: String(f.id), label: db.folderPath(f.id!, folders).map((x) => x.name).join(" / ") }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    );
    const v = await ui.choose("Mover para qual pasta?", options);
    if (!v) return;
    await db.putGame({ ...g, folderId: v === "root" ? null : Number(v) });
    reload();
  };
  const gameMenu = (e: React.MouseEvent, g: db.Game) =>
    ui.menu(e, [
      { label: "Abrir", onClick: () => navigate(`/analise/${g.id}`) },
      { label: "Mover para…", onClick: () => moveGame(g) },
      { label: "Baixar PGN", onClick: async () => download(await exportPgn([g], false), `${g.white || "Brancas"} x ${g.black || "Pretas"}.pgn`) },
      {
        label: "Excluir partida",
        danger: true,
        onClick: async () => {
          if (!(await ui.confirm("Excluir partida", `Excluir ${g.white || "Brancas"} × ${g.black || "Pretas"}?`, "Excluir", true))) return;
          await db.deleteGames([g.id!]);
          reload();
        },
      },
    ]);

  const importFile = async (f: File) => {
    const r = await importPgnText(await f.text(), current);
    ui.toast(`${r.added} partida(s) importada(s)${r.skipped ? ` · ${r.skipped} já existiam` : ""}.`);
    reload();
  };
  const importPaste = async () => {
    const t = await ui.askText("Colar PGN (uma ou várias partidas)", "", "Importar", true);
    if (!t) return;
    const r = await importPgnText(t, current);
    ui.toast(`${r.added} partida(s) importada(s)${r.skipped ? ` · ${r.skipped} já existiam` : ""}.`);
    reload();
  };

  const tree = (parent: number | null, depth: number): React.ReactNode =>
    children(parent).map((f) => {
      const kids = children(f.id!).length > 0;
      const isOpen = open.has(f.id!);
      return (
        <div key={f.id}>
          <div
            className={"tree-row" + (current === f.id ? " active" : "")}
            style={{ paddingLeft: 8 + depth * 16 }}
            onClick={() => setCurrent(f.id!)}
            onContextMenu={(e) => folderMenu(e, f)}
          >
            <span
              className={"caret" + (kids ? "" : " none")}
              onClick={(e) => {
                e.stopPropagation();
                setOpen((s) => {
                  const n = new Set(s);
                  if (n.has(f.id!)) n.delete(f.id!);
                  else n.add(f.id!);
                  return n;
                });
              }}
            >
              {kids ? (isOpen ? "▾" : "▸") : ""}
            </span>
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

  return (
    <div className="library">
      <aside className="folders">
        <div
          className={"tree-row root" + (current === null ? " active" : "")}
          onClick={() => setCurrent(null)}
          onContextMenu={(e) => ui.menu(e, [
            { label: "Nova pasta", onClick: () => newFolder(null) },
            { label: "Exportar tudo (backup .pgn)", onClick: () => exportFolder(null, "rookcase-backup") },
          ])}
        >
          <span className="name">Biblioteca</span>
          <span className="count">{[...counts.values()].reduce((a, b) => a + b, 0) || ""}</span>
        </div>
        {tree(null, 0)}
        <button className="link add-folder" onClick={() => newFolder(null)}>+ Nova pasta</button>
      </aside>

      <section className="content">
        <div className="crumbs">
          <a onClick={() => setCurrent(null)}>Biblioteca</a>
          {path.map((f) => (
            <span key={f.id}> / <a onClick={() => setCurrent(f.id!)}>{f.name}</a></span>
          ))}
        </div>
        <div className="toolbar">
          <input className="search" placeholder="Buscar nesta pasta: jogador, evento, abertura…" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="spacer" />
          <button className="btn btn-primary" onClick={newGame}>Nova partida</button>
          <button className="btn" onClick={() => newFolder(current)}>{current === null ? "Nova pasta" : "Nova subpasta"}</button>
          <button className="btn" onClick={() => file.current?.click()}>Importar arquivo .pgn</button>
          <button className="btn" onClick={importPaste}>Colar PGN</button>
          <button className="btn" onClick={() => exportFolder(current, path.at(-1)?.name ?? "rookcase-backup")}>Exportar</button>
          <input ref={file} type="file" accept=".pgn,.txt" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importFile(f);
            e.target.value = "";
          }} />
        </div>

        {subfolders.length > 0 && (
          <div className="subfolders">
            {subfolders.map((f) => (
              <div key={f.id} className="folder-card" onClick={() => {
                setCurrent(f.id!);
                if (current !== null) setOpen((s) => new Set(s).add(current));
              }} onContextMenu={(e) => folderMenu(e, f)}>
                <span className="icon">📁</span>
                <span className="name">{f.name}</span>
                <span className="muted small">{deepCount(f.id!)} partida(s)</span>
              </div>
            ))}
          </div>
        )}

        {shown.length ? (
          <table className="games">
            <thead>
              <tr>
                {th("white", "Brancas")}
                {th("black", "Pretas")}
                {th("result", "Resultado")}
                {th("event", "Evento")}
                {th("date", "Data")}
                {th("opening", "Abertura")}
              </tr>
            </thead>
            <tbody>
              {shown.map((g) => (
                <tr key={g.id} onClick={() => navigate(`/analise/${g.id}`)} onContextMenu={(e) => gameMenu(e, g)}>
                  <td>{g.white || "?"}{g.whiteElo && <span className="muted"> {g.whiteElo}</span>}</td>
                  <td>{g.black || "?"}{g.blackElo && <span className="muted"> {g.blackElo}</span>}</td>
                  <td className="res">{g.result.replaceAll("1/2", "½")}</td>
                  <td>{g.event}</td>
                  <td className="nowrap">{g.date.replace(/\.\?\?/g, "")}</td>
                  <td className="muted">{[g.eco, g.opening].filter(Boolean).join(" ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            {games.length ? (
              <p className="muted">Nenhuma partida com "{q}".</p>
            ) : (
              <>
                <p>{current === null && !folders.length ? "Sua biblioteca está vazia." : "Nenhuma partida nesta pasta."}</p>
                <p className="muted">Importe um arquivo .pgn (o backup do app Android também serve), cole um PGN ou crie uma partida. Para trazer o backup da nuvem, vá em Nuvem.</p>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
