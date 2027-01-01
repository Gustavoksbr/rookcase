// A lateral de pastas (Biblioteca e Análise). Na Análise mostra também as partidas, marca a
// partida aberta e abre o caminho até ela. Cada linha tem o ⋯ (o mesmo do clique direito).
import { useEffect, useMemo, useRef, useState } from "react";
import * as db from "../lib/db";
import { sourceMeta } from "../lib/player";
import { MoreButton, useUi, type MenuItem } from "./ui";
import Icon, { SiteLogo } from "./Icon";
import { useSync } from "../lib/sync";
import { navigate } from "../router";

const GAMES_SHOWN = 150;

// o último estado fica guardado: trocar de partida ou de página não apaga a lateral
const cache: { folders: db.Folder[]; counts: Map<number | null, number>; games: Map<number | null, db.Game[]> } = {
  folders: [],
  counts: new Map(),
  games: new Map(),
};

export function FolderIcon({ f, size = 15 }: { f: db.Folder; size?: number }) {
  if (f.kind === "player") return <Icon name="track_changes" size={size} color="var(--red-soft)" />;
  if (f.kind === "source") return <SiteLogo site={sourceMeta(f).site} size={size} />;
  return <Icon name="folder" size={size} color="var(--muted)" />;
}

function loadOpen(): Set<number> {
  try {
    return new Set(JSON.parse(localStorage.getItem("openFolders") ?? "[]"));
  } catch {
    return new Set();
  }
}

export default function FolderSidebar({
  currentFolder,
  currentGame,
  showGames,
  version,
  onFolder,
  onGame,
  folderItems,
  gameItems,
  onRoot,
  rootItems,
  clickToggles,
}: {
  /** pasta marcada (na Biblioteca) */
  currentFolder?: number | null;
  /** partida marcada (na Análise) */
  currentGame?: number;
  showGames?: boolean;
  /** muda quando algo muda no banco */
  version?: unknown;
  /** clicar na pasta abre e fecha (na Análise) */
  clickToggles?: boolean;
  onFolder: (f: db.Folder) => void;
  onGame?: (g: db.Game) => void;
  onRoot?: () => void;
  folderItems: (f: db.Folder) => MenuItem[];
  gameItems?: (g: db.Game) => MenuItem[];
  rootItems?: () => MenuItem[];
}) {
  const ui = useUi();
  const sync = useSync();
  const [folders, setFolders] = useState<db.Folder[]>(cache.folders);
  const [counts, setCounts] = useState<Map<number | null, number>>(cache.counts);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Set<number>>(loadOpen);
  const [games, setGames] = useState<Map<number | null, db.Game[]>>(cache.games);
  const [gameFolder, setGameFolder] = useState<number | null | undefined>(undefined);
  const active = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([db.allFolders(), db.countsByFolder()]).then(([f, c]) => {
      cache.folders = f;
      cache.counts = c;
      setFolders(f);
      setCounts(c);
      setLoading(false);
    });
  }, [version, sync.version, sync.rootId]);
  useEffect(() => localStorage.setItem("openFolders", JSON.stringify([...open])), [open]);

  const byId = useMemo(() => new Map(folders.map((f) => [f.id!, f])), [folders]);
  const kids = useMemo(() => {
    const m = new Map<number | null, db.Folder[]>();
    for (const f of folders) {
      const list = m.get(f.parentId) ?? [];
      list.push(f);
      m.set(f.parentId, list);
    }
    for (const list of m.values()) list.sort((a, b) => (a.kind === "source" ? 1 : 0) - (b.kind === "source" ? 1 : 0) || a.name.localeCompare(b.name));
    return m;
  }, [folders]);
  const deep = useMemo(() => {
    const memo = new Map<number | null, number>();
    const f = (id: number | null): number => {
      if (memo.has(id)) return memo.get(id)!;
      const n = (counts.get(id) ?? 0) + (kids.get(id) ?? []).reduce((s, x) => s + f(x.id!), 0);
      memo.set(id, n);
      return n;
    };
    return f;
  }, [counts, kids]);

  // a partida aberta: abre o caminho até a pasta dela
  useEffect(() => {
    if (currentGame === undefined) return setGameFolder(undefined);
    db.getGame(currentGame).then((g) => {
      if (!g) return;
      setGameFolder(g.folderId);
      if (g.folderId === null) return;
      db.allFolders().then((all) => {
        const path = db.folderPath(g.folderId, all);
        setOpen((s) => {
          const n = new Set(s);
          path.forEach((p) => n.add(p.id!));
          return n;
        });
      });
    });
  }, [currentGame, version]);

  // partidas das pastas abertas (só na Análise)
  useEffect(() => {
    if (!showGames) return;
    let alive = true;
    const ids: (number | null)[] = [null, ...open];
    Promise.all(ids.map(async (id) => [id, (await db.gamesIn(id)).sort((a, b) => b.date.localeCompare(a.date))] as const)).then((list) => {
      if (!alive) return;
      cache.games = new Map(list);
      setGames(cache.games);
    });
    return () => {
      alive = false;
    };
  }, [showGames, [...open].join(","), version, sync.version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [currentGame, currentFolder, games]);

  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const gameRows = (folderId: number | null, depth: number) => {
    if (!showGames) return null;
    let list = games.get(folderId) ?? [];
    // a partida aberta aparece mesmo se estiver além das primeiras
    const extra = list.length > GAMES_SHOWN ? list.length - GAMES_SHOWN : 0;
    if (extra) {
      const cur = list.find((g) => g.id === currentGame);
      list = list.slice(0, GAMES_SHOWN);
      if (cur && !list.includes(cur)) list = [cur, ...list];
    }
    return (
      <>
        {list.map((g) => {
          const on = g.id === currentGame;
          return (
            <div
              key={`g${g.id}`}
              ref={on ? active : undefined}
              className={"tree-row game-row" + (on ? " active" : "")}
              style={{ paddingLeft: 24 + depth * 16 }}
              onClick={() => onGame?.(g)}
              onContextMenu={(e) => gameItems && ui.menu(e, gameItems(g))}
              title={[g.event, g.date.replace(/\.\?\?/g, "")].filter(Boolean).join(" · ")}
            >
              <Icon name="grid_on" size={13} color={on ? "var(--accent)" : "var(--muted)"} />
              <span className="name">{g.white || "?"} × {g.black || "?"}</span>
              <span className="count">{g.result === "1/2-1/2" ? "½" : g.result === "*" ? "" : g.result}</span>
              {gameItems && <MoreButton items={() => gameItems(g)} />}
            </div>
          );
        })}
        {extra > 0 && (
          <div className="tree-row more-games muted small" style={{ paddingLeft: 24 + depth * 16 }} onClick={() => {
            const f = folderId === null ? undefined : byId.get(folderId);
            if (f) folderItems(f).find((i) => i.label === "Abrir na Biblioteca")?.onClick();
          }}>
            + {extra} partida(s): ver na Biblioteca
          </div>
        )}
      </>
    );
  };

  const rows = (parent: number | null, depth: number): React.ReactNode =>
    (kids.get(parent) ?? []).filter((f) => f.kind !== "cloud").map((f) => {
      const hasKids = (kids.get(f.id!) ?? []).length > 0 || (showGames && (counts.get(f.id!) ?? 0) > 0);
      const isOpen = open.has(f.id!);
      const on = currentFolder === f.id || (currentGame === undefined ? false : false);
      const holdsGame = showGames && gameFolder === f.id && !isOpen;
      return (
        <div key={f.id}>
          <div
            ref={on || holdsGame ? active : undefined}
            className={"tree-row" + (on ? " active" : "") + (holdsGame ? " holds" : "") + (f.kind === "player" ? " is-player" : f.kind === "source" ? " is-source" : "")}
            style={{ paddingLeft: 8 + depth * 16 }}
            onClick={() => {
              if (clickToggles && f.kind !== "player") toggle(f.id!);
              else onFolder(f);
            }}
            onContextMenu={(e) => ui.menu(e, folderItems(f))}
          >
            <span className={"caret" + (hasKids ? "" : " none")} onClick={(e) => { e.stopPropagation(); toggle(f.id!); }}>
              {hasKids ? (isOpen ? "▾" : "▸") : ""}
            </span>
            <FolderIcon f={f} />
            <span className="name">{f.name}</span>
            <span className="count">{deep(f.id!) || ""}</span>
            <MoreButton items={() => folderItems(f)} />
          </div>
          {isOpen && (
            <>
              {rows(f.id!, depth + 1)}
              {gameRows(f.id!, depth + 1)}
            </>
          )}
        </div>
      );
    });

  const cloudRoot = sync.rootId === null ? undefined : byId.get(sync.rootId);
  const clouds = (kids.get(null) ?? []).filter((f) => f.kind === "cloud");
  const localTotal = deep(null) - clouds.reduce((n, f) => n + deep(f.id!), 0);
  const cloudOpen = cloudRoot ? open.has(cloudRoot.id!) : false;
  const syncIcon = { off: "cloud_off", loading: "cloud_sync", saving: "cloud_sync", idle: "cloud_done", offline: "cloud_off", full: "error", login: "login", error: "error" }[sync.status];
  return (
    <aside className="folders">
      <div className={"tree-row root" + (currentFolder === null ? " active" : "")} onClick={onRoot}
        onContextMenu={(e) => rootItems && ui.menu(e, rootItems())} title="Neste navegador: só aqui, sem conta">
        <Icon name="computer" size={16} />
        <span className="name">Neste navegador</span>
        {loading && <span className="spinner small inline" title="Carregando as pastas deste navegador" />}
        <span className="count">{localTotal || ""}</span>
        {rootItems && <MoreButton items={rootItems} />}
      </div>
      {rows(null, 0)}
      {gameRows(null, 0)}

      <div className="space-sep" />
      {cloudRoot ? (
        <>
          <div
            ref={currentFolder === cloudRoot.id ? active : undefined}
            className={"tree-row root cloud-root" + (currentFolder === cloudRoot.id ? " active" : "")}
            onClick={() => (clickToggles ? toggle(cloudRoot.id!) : onFolder(cloudRoot))}
            onContextMenu={(e) => ui.menu(e, folderItems(cloudRoot))}
            title={sync.error ?? `Nuvem da conta ${sync.user?.email ?? ""}`}
          >
            <span className="caret" onClick={(e) => { e.stopPropagation(); toggle(cloudRoot.id!); }}>{cloudOpen ? "▾" : "▸"}</span>
            <Icon name={syncIcon} size={16} color={sync.status === "full" || sync.status === "error" ? "#e0a040" : "var(--accent)"} />
            <span className="name">Nuvem</span>
            {(sync.status === "loading" || sync.status === "saving") && <span className="spinner small inline" title={sync.status === "loading" ? "Carregando a Nuvem" : `Enviando ${sync.pending} mudança(s)`} />}
            <span className="count">{deep(cloudRoot.id!) || ""}</span>
            <MoreButton items={() => folderItems(cloudRoot)} />
          </div>
          {cloudOpen && (
            <>
              {rows(cloudRoot.id!, 1)}
              {gameRows(cloudRoot.id!, 1)}
            </>
          )}
        </>
      ) : (
        <div className="tree-row root cloud-root off" onClick={() => navigate("/nuvem")} title="Entre com a conta Google para ter a pasta Nuvem (igual em todos os aparelhos)">
          <span className="caret none" />
          <Icon name={sync.status === "loading" ? "cloud_sync" : "cloud_off"} size={16} color="var(--muted)" />
          <span className="name">Nuvem</span>
          {sync.status === "loading" ? <span className="spinner small inline" /> : <span className="count">entrar</span>}
        </div>
      )}
    </aside>
  );
}
