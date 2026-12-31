// "Enviar para estudo do Lichess" (como no app): estudo novo (um por subpasta, se quiser)
// ou um estudo seu que já existe. O Lichess aceita 64 capítulos por estudo.
import { useEffect, useState } from "react";
import { Modal, useUi } from "./ui";
import * as lichess from "../lib/lichess";

export interface StudyGroup {
  name: string;
  pgns: string[];
}

export default function StudyExport({ name, groups, onClose }: { name: string; groups: StudyGroup[]; onClose: () => void }) {
  const ui = useUi();
  const acc = lichess.account();
  const total = groups.reduce((s, g) => s + g.pgns.length, 0);
  const [title, setTitle] = useState(name);
  const [visibility, setVisibility] = useState("unlisted");
  const [perFolder, setPerFolder] = useState(groups.length > 1);
  const [target, setTarget] = useState<string>("new");
  const [studies, setStudies] = useState<{ id: string; name: string }[]>([]);
  const [links, setLinks] = useState<string[] | null>(null);
  useEffect(() => {
    if (acc) lichess.myStudies().then(setStudies).catch(() => {});
  }, []);

  if (!acc) {
    return (
      <Modal title="Enviar para estudo do Lichess" onClose={onClose}>
        <p>Para criar estudos, entre com a sua conta do Lichess. O site só pede permissão para ler e escrever estudos.</p>
        <button className="btn btn-primary" onClick={() => lichess.login()}>Entrar com o Lichess</button>
      </Modal>
    );
  }
  if (links) {
    return (
      <Modal title="Estudo no Lichess" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>OK</button>}>
        <p>Pronto. {links.length > 1 ? "Os estudos:" : "O estudo:"}</p>
        {links.map((l) => (
          <p key={l}><a href={l} target="_blank" rel="noreferrer">{l}</a></p>
        ))}
      </Modal>
    );
  }
  const send = async () => {
    const sets = target !== "new" ? groups : perFolder ? groups.map((g) => ({ ...g, name: g.name === name ? title : `${title} · ${g.name}` })) : [{ name: title, pgns: groups.flatMap((g) => g.pgns) }];
    const r = await ui.task(`Enviando ${total} partida(s) para o Lichess…`, (tick) => lichess.exportStudies(sets, visibility, target === "new" ? null : target, tick));
    if (!r) return;
    if (r.sent < total) ui.toast(`${r.sent} de ${total} partidas entraram (estudo cheio ou limite do Lichess).`);
    setLinks(r.links);
  };
  return (
    <Modal
      title="Enviar para estudo do Lichess"
      onClose={onClose}
      footer={
        <>
          <span className="muted small">Conta: {acc.user}</span>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={!total || (target === "new" && !title.trim())} onClick={send}>Enviar {total} partida(s)</button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">Para onde</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="new">Novo estudo</option>
          {studies.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      {target === "new" && (
        <>
          <label className="field">
            <span className="field-label">Nome do estudo</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Visibilidade</span>
            <select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
              <option value="public">Público</option>
              <option value="unlisted">Não listado (só quem tem o link)</option>
              <option value="private">Privado</option>
            </select>
          </label>
          {groups.length > 1 && (
            <label className="check">
              <input type="checkbox" checked={perFolder} onChange={(e) => setPerFolder(e.target.checked)} />
              Um estudo por subpasta ({groups.length} estudos)
            </label>
          )}
          {total > 64 && <p className="muted small">Mais de 64 partidas num estudo: ele é dividido em partes (1), (2)…</p>}
        </>
      )}
    </Modal>
  );
}
