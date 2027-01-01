// Abas da Análise (vários tabuleiros, como no app): partidas abertas e, como abas especiais,
// as árvores de jogadores e pastas.
import { useEffect, useState } from "react";
import * as db from "../lib/db";
import { closeBoard, openBoards, tabUrl } from "../lib/recent";
import { navigate } from "../router";
import Icon from "./Icon";

export default function BoardTabs({ current }: { current: string }) {
  const [tabs, setTabs] = useState<string[]>(openBoards());
  const [names, setNames] = useState<Record<string, { label: string; kind: string }>>({});
  useEffect(() => setTabs(openBoards()), [current]);
  useEffect(() => {
    Promise.all(
      tabs.map(async (k) => {
        if (k.startsWith("t")) {
          const f = await db.getFolder(Number(k.slice(1)));
          return [k, f ? { label: f.name, kind: f.kind === "player" ? "player" : "tree" } : { label: "", kind: "gone" }] as const;
        }
        const g = await db.getGame(Number(k));
        return [k, g ? { label: `${g.white || "Brancas"} × ${g.black || "Pretas"}`, kind: "game" } : { label: "", kind: "gone" }] as const;
      }),
    ).then((list) => {
      // partidas e pastas apagadas saem das abas
      const gone = list.filter(([k, n]) => n.kind === "gone" && k !== current).map(([k]) => k);
      if (gone.length) {
        let rest = tabs;
        for (const k of gone) rest = closeBoard(k);
        setTabs(rest);
      }
      setNames(Object.fromEntries(list));
    });
  }, [tabs.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tabs.length) return <div className="board-tabs" />;
  // árvores primeiro (abas especiais), depois as partidas
  const ordered = [...tabs.filter((t) => t.startsWith("t")), ...tabs.filter((t) => !t.startsWith("t"))];
  const close = (k: string) => {
    const rest = closeBoard(k);
    setTabs(rest);
    if (k === current) navigate(rest.length ? tabUrl(rest[rest.length - 1]) : "/analise");
  };
  return (
    <div className="board-tabs">
      {ordered.map((k) => {
        const n = names[k];
        return (
          <div key={k} className={"board-tab" + (k === current ? " on" : "") + (n && n.kind !== "game" ? " special" : "")} onClick={() => navigate(tabUrl(k))}>
            {n?.kind === "player" && <Icon name="track_changes" size={15} color="var(--red-soft)" />}
            {n?.kind === "tree" && <Icon name="account_tree" size={15} color="var(--accent)" />}
            <span>{n?.label ?? "…"}</span>
            <button title="Fechar" onClick={(e) => { e.stopPropagation(); close(k); }}>✕</button>
          </div>
        );
      })}
    </div>
  );
}
