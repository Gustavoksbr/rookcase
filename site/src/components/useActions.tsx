// As ações de pasta e de partida num lugar só: o clique direito, o botão ⋯, a lateral e as
// janelas (Configurar pasta, Informações da partida) usam as mesmas listas.
import { useState } from "react";
import { useUi, type MenuItem } from "./ui";
import StudyExport, { type StudyGroup } from "./StudyExport";
import FolderConfig from "./FolderConfig";
import GameInfo from "./GameInfo";
import * as db from "../lib/db";
import * as lichess from "../lib/lichess";
import { download, exportPgn, gamesDeep, setHeader } from "../lib/pgn";
import { navigate } from "../router";
import { spaceFolderIds, spaceOf } from "../lib/spaces";
import { syncState } from "../lib/sync";

/** Grupos para "enviar para estudo": a pasta e cada subpasta com partidas. */
export async function studyGroups(folderId: number | null, name: string): Promise<StudyGroup[]> {
  const all = await db.allFolders();
  const ids = folderId === null ? [...spaceFolderIds(null, all)] : [...db.descendantIds(folderId, all)];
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

/** Abre a Biblioteca já na pasta. */
export function openInLibrary(folderId: number | null) {
  localStorage.setItem("folder", String(folderId));
  navigate("/");
}

type Modal =
  | null
  | { kind: "study"; name: string; groups: StudyGroup[] }
  | { kind: "config"; folder: db.Folder }
  | { kind: "info"; game: db.Game };

export function useActions(onChanged: () => void, where: "library" | "analysis" = "library") {
  const ui = useUi();
  const [modal, setModal] = useState<Modal>(null);

  const chooseFolder = async (title: string, exclude?: Set<number>): Promise<number | null | undefined> => {
    const folders = await db.allFolders();
    const cloud = syncState().rootId;
    const map = new Map(folders.map((f) => [f.id!, f]));
    // só a Local e a Nuvem da conta que está entrada
    const visible = folders.filter((f) => {
      const sp = spaceOf(f.id!, map);
      return sp === null || sp === cloud;
    });
    const label = (f: db.Folder) => {
      const path = db.folderPath(f.id!, folders);
      return path[0]?.kind === "cloud" ? ["☁ Nuvem", ...path.slice(1).map((x) => x.name)].join(" / ") : ["Neste navegador", ...path.map((x) => x.name)].join(" / ");
    };
    const options = [{ value: "root", label: "Neste navegador (sem pasta)" }].concat(
      visible
        .filter((f) => f.kind !== "source" && !exclude?.has(f.id!))
        .map((f) => ({ value: String(f.id), label: f.kind === "cloud" ? "☁ Nuvem (sem pasta)" : label(f) }))
        .sort((a, b) => (a.label.startsWith("☁") ? 1 : 0) - (b.label.startsWith("☁") ? 1 : 0) || a.label.localeCompare(b.label)),
    );
    const v = await ui.choose(title, options);
    return v === null ? undefined : v === "root" ? null : Number(v);
  };

  const moveGames = async (list: db.Game[], copy: boolean): Promise<boolean> => {
    const to = await chooseFolder(copy ? `Copiar ${list.length} partida(s) para qual pasta?` : `Mover ${list.length} partida(s) para qual pasta?`);
    if (to === undefined) return false;
    if (copy) {
      await db.putGames(list.map(({ id: _id, ...g }) => {
        const uid = crypto.randomUUID();
        return { ...g, folderId: to, uid, key: undefined, tour: undefined, rid: undefined, pgn: setHeader(g.pgn, "BookcaseUid", uid) };
      }));
    } else {
      await db.putGames(list.map((g) => ({ ...g, folderId: to })));
    }
    ui.toast(`${list.length} partida(s) ${copy ? "copiada(s)" : "movida(s)"}.`);
    onChanged();
    return true;
  };

  const deleteGames = async (list: db.Game[]): Promise<boolean> => {
    if (!(await ui.confirm("Excluir partidas", list.length === 1 ? "Excluir esta partida? Não dá para desfazer." : `Excluir ${list.length} partidas? Não dá para desfazer.`, "Excluir", true))) return false;
    await db.deleteGames(list.map((g) => g.id!));
    onChanged();
    return true;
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

  const newFolder = async (parent: number | null): Promise<number | undefined> => {
    const name = await ui.askText(parent === null ? "Nova pasta" : "Nova subpasta", "", "Criar");
    if (!name?.trim()) return;
    const id = await db.addFolder(parent, name.trim());
    onChanged();
    return id;
  };

  /** Ações de uma pasta. [inConfig]: dentro da janela Configurar pasta. */
  const folderItems = (f: db.Folder, opts: { inConfig?: boolean; onDeleted?: () => void } = {}): MenuItem[] =>
    f.kind === "cloud"
      ? [
          { label: "Nova pasta na Nuvem", onClick: () => newFolder(f.id!) },
          ...(where !== "library" ? [{ label: "Abrir na Biblioteca", onClick: () => openInLibrary(f.id!) }] : []),
          { label: "Exportar PGN da Nuvem", onClick: () => exportFolder(f.id!, "rookcase-nuvem") },
          { label: "Enviar para estudo do Lichess", onClick: () => toStudy(f.id!, "Nuvem") },
          { label: "Conta e sincronização", onClick: () => navigate("/nuvem") },
        ]
      : [
    ...(f.kind !== "source"
      ? [{ label: f.kind === "player" ? "Abrir o jogador (árvore)" : "Árvore de aberturas", onClick: () => { setModal(null); navigate(`/analise/arvore/${f.id}`); } }]
      : []),
    ...(where !== "library" || f.kind === "player" ? [{ label: "Abrir na Biblioteca", onClick: () => { setModal(null); openInLibrary(f.id!); } }] : []),
    ...(opts.inConfig ? [] : [{ label: "Configurar pasta", onClick: () => setModal({ kind: "config", folder: f }) }]),
    ...(f.kind === "source" ? [] : [{ label: "Nova subpasta", onClick: () => newFolder(f.id!) }]),
    {
      label: "Renomear",
      onClick: async () => {
        const name = await ui.askText("Renomear pasta", f.name, "Salvar");
        if (!name?.trim()) return;
        const cur = (await db.getFolder(f.id!)) ?? f;
        await db.updateFolder({ ...cur, name: name.trim() });
        onChanged();
      },
    },
    ...(f.kind === "source"
      ? []
      : [{
          label: "Mover pasta para…",
          onClick: async () => {
            const all = await db.allFolders();
            const to = await chooseFolder(`Mover "${f.name}" para qual pasta?`, db.descendantIds(f.id!, all));
            if (to === undefined) return;
            const cur = (await db.getFolder(f.id!)) ?? f;
            await db.updateFolder({ ...cur, parentId: to });
            ui.toast("Pasta movida.");
            onChanged();
          },
        }]),
    { label: "Exportar PGN (com subpastas)", onClick: () => exportFolder(f.id!, f.name) },
    { label: "Enviar para estudo do Lichess", onClick: () => toStudy(f.id!, f.name) },
    {
      label: "Excluir pasta",
      danger: true,
      onClick: async () => {
        const all = await db.allFolders();
        let n = 0;
        for (const id of db.descendantIds(f.id!, all)) n += (await db.gamesIn(id)).length;
        if (!(await ui.confirm("Excluir pasta", `Excluir "${f.name}", as subpastas e ${n} partida(s)? Não dá para desfazer.`, "Excluir", true))) return;
        await db.deleteFolder(f.id!);
        setModal(null);
        opts.onDeleted?.();
        onChanged();
      },
    },
  ];

  /** Ações de uma partida. [inInfo]: dentro da janela Informações da partida. */
  const gameItems = (g: db.Game, opts: { inInfo?: boolean; open?: boolean; onDeleted?: () => void } = {}): MenuItem[] => [
    ...(opts.open === false ? [] : [{ label: "Abrir", onClick: () => { setModal(null); navigate(`/analise/${g.id}`); } }]),
    ...(opts.inInfo ? [] : [{ label: "Informações da partida", onClick: () => setModal({ kind: "info", game: g }) }]),
    ...(where !== "library" ? [{ label: "Abrir a pasta na Biblioteca", onClick: () => { setModal(null); openInLibrary(g.folderId); } }] : []),
    { label: "Mover para…", onClick: () => moveGames([g], false) },
    { label: "Copiar para…", onClick: () => moveGames([g], true) },
    { label: "Baixar PGN", onClick: async () => download(await exportPgn([g], false), `${g.white || "Brancas"} x ${g.black || "Pretas"}.pgn`) },
    { label: "Enviar para estudo do Lichess", onClick: () => setModal({ kind: "study", name: `${g.white} × ${g.black}`, groups: [{ name: `${g.white} × ${g.black}`, pgns: [g.pgn.trim()] }] }) },
    {
      label: "Abrir no Lichess",
      onClick: async () => {
        const w = window.open("about:blank", "_blank");
        try {
          const url = await lichess.importGame(g.pgn);
          if (w) w.location.href = url;
          else window.open(url, "_blank");
        } catch (e) {
          w?.close();
          ui.toast(`Lichess: ${(e as Error).message}`);
        }
      },
    },
    {
      label: "Excluir partida",
      danger: true,
      onClick: async () => {
        if (await deleteGames([g])) {
          setModal(null);
          opts.onDeleted?.();
        }
      },
    },
  ];

  const element = (
    <>
      {modal?.kind === "study" && <StudyExport name={modal.name} groups={modal.groups} onClose={() => setModal(null)} />}
      {modal?.kind === "config" && (
        <FolderConfig folder={modal.folder} actions={folderItems(modal.folder, { inConfig: true })} onClose={() => { setModal(null); onChanged(); }} />
      )}
      {modal?.kind === "info" && (
        <GameInfo game={modal.game} actions={gameItems(modal.game, { inInfo: true })} onClose={() => { setModal(null); onChanged(); }} onSaved={() => {}} />
      )}
    </>
  );

  return { folderItems, gameItems, moveGames, deleteGames, exportFolder, toStudy, newFolder, chooseFolder, openConfig: (f: db.Folder) => setModal({ kind: "config", folder: f }), element };
}

