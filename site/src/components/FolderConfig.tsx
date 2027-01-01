// Configurar pasta (como no app): nome, notas e os padrões das partidas. Salva sozinho;
// "Sobrescrever todas as partidas" pede confirmação.
import { useEffect, useRef, useState } from "react";
import { ActionBar, Modal, useUi, type MenuItem } from "./ui";
import * as db from "../lib/db";
import { applyToGames, defaultsOf, markedHeaders, timeLabel, type FolderDefaults } from "../lib/defaults";

export default function FolderConfig({ folder, onClose, actions }: { folder: db.Folder; onClose: () => void; actions?: MenuItem[] }) {
  const ui = useUi();
  const [name, setName] = useState(folder.name);
  const [d, setD] = useState<FolderDefaults>(defaultsOf(folder));
  const [saved, setSaved] = useState(true);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaved(false);
    const t = setTimeout(async () => {
      const f = (await db.getFolder(folder.id!)) ?? folder;
      await db.updateFolder({ ...f, name: name.trim() || f.name, meta: { ...(f.meta ?? {}), defaults: d } });
      setSaved(true);
    }, 400);
    return () => clearTimeout(t);
  }, [name, d]);

  const set = (p: Partial<FolderDefaults>) => setD((x) => ({ ...x, ...p }));
  const row = (flag: "useEvent" | "useSite", key: "event" | "site", label: string, hint: string) => (
    <div className="default-row">
      <input type="checkbox" checked={d[flag]} onChange={(e) => set({ [flag]: e.target.checked } as Partial<FolderDefaults>)} />
      <label className="field grow">
        <span className="field-label">{label}</span>
        <input value={d[key]} placeholder={hint} onChange={(e) => set({ [key]: e.target.value } as Partial<FolderDefaults>)} />
      </label>
    </div>
  );

  return (
    <Modal wide title="Configurar pasta" onClose={onClose} footer={<><span className="muted small">{saved ? "Salvo" : "Salvando…"}</span><span className="spacer" /><button className="btn btn-primary" onClick={onClose}>Fechar</button></>}>
      <label className="field">
        <span className="field-label">Nome</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Notas</span>
        <textarea rows={3} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      <h4>Padrões das partidas</h4>
      <p className="muted small">As partidas novas desta pasta (e das subpastas) já saem com os itens marcados.</p>
      {row("useEvent", "event", "Evento", "Ex.: Torneio de Candidatos 2024")}
      {row("useSite", "site", "Local", "Ex.: Toronto, Canadá")}
      <div className="default-row">
        <input type="checkbox" checked={d.useTime} onChange={(e) => set({ useTime: e.target.checked })} />
        <label className="field">
          <span className="field-label">Tempo (min)</span>
          <input type="number" min={0} value={d.base} onChange={(e) => set({ base: e.target.value })} style={{ width: 110 }} />
        </label>
        <label className="field">
          <span className="field-label">Incremento (s)</span>
          <input type="number" min={0} value={d.inc} onChange={(e) => set({ inc: e.target.value })} style={{ width: 110 }} />
        </label>
        <span className="muted">{timeLabel(d)}</span>
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" onClick={async () => {
          const n = await applyToGames(folder.id!, false);
          ui.toast(`${n} partida(s) completada(s) com os padrões.`);
        }}>Completar as partidas que já estão aqui</button>
        <button className="btn btn-danger-outline" onClick={async () => {
          const h = markedHeaders(d);
          if (!Object.keys(h).length) return ui.toast("Marque e preencha pelo menos um item (evento, local ou ritmo).");
          const all = await db.allFolders();
          let n = 0;
          for (const id of db.descendantIds(folder.id!, all)) n += (await db.gamesIn(id)).length;
          const what = [h.Event && "evento", h.Site && "local", h.TimeControl && "ritmo"].filter(Boolean).join(", ");
          if (!(await ui.confirm(`Sobrescrever ${n} partida(s)?`, `O ${what} de todas as partidas desta pasta e das subpastas passa a ser o daqui, mesmo nas que já tinham outro.`, "Sobrescrever", true))) return;
          ui.toast(`${await applyToGames(folder.id!, true)} partida(s) alterada(s).`);
        }}>Sobrescrever todas as partidas</button>
      </div>
      {actions && actions.length > 0 && (
        <>
          <h4>Ações</h4>
          <ActionBar items={actions} />
        </>
      )}
      <p className="muted small">Completar só preenche campos vazios. Sobrescrever troca os itens marcados em todas as partidas, mesmo os já preenchidos.</p>
    </Modal>
  );
}
