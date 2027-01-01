// Informações da partida (como no app): jogadores, resultado, ritmo, evento, data, abertura,
// etiquetas e notas. Tudo opcional; salva sozinho enquanto edita.
import { useEffect, useRef, useState } from "react";
import { ActionBar, Modal, type MenuItem } from "./ui";
import * as db from "../lib/db";
import { headersOf, speedFor, SUBJECT_HEADER, withHeaders } from "../lib/pgn";

const FIELDS = ["White", "WhiteElo", "Black", "BlackElo", "Result", "Termination", "Event", "Site", "Date", "Round", "ECO", "Opening", "BookcaseTags", "BookcaseNotes", SUBJECT_HEADER, "BookcaseSide"];

export default function GameInfo({ game, onClose, onSaved, actions }: { game: db.Game; onClose: () => void; onSaved: (g: db.Game) => void; actions?: MenuItem[] }) {
  const [h, setH] = useState<Record<string, string>>(() => {
    const m = headersOf(game);
    const o: Record<string, string> = {};
    for (const k of FIELDS) o[k] = m.get(k) ?? "";
    for (const k of ["White", "Black", "Event", "Site", "Round"]) if (o[k] === "?") o[k] = "";
    o.Date = o.Date === "????.??.??" ? "" : o.Date;
    const tc = (m.get("TimeControl") ?? "").match(/^(\d+)\+(\d+)$/);
    o.base = tc ? String(Number(tc[1]) / 60) : "";
    o.inc = tc ? tc[2] : "";
    return o;
  });
  const [saved, setSaved] = useState(true);
  const first = useRef(true);
  const rec = useRef(game);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaved(false);
    const t = setTimeout(async () => {
      const ch: Record<string, string> = {};
      for (const k of FIELDS) ch[k] = h[k] ?? "";
      ch.TimeControl = h.base ? `${Math.round(Number(h.base) * 60)}+${Number(h.inc || 0)}` : "";
      const next = withHeaders(rec.current, ch);
      await db.putGame(next);
      rec.current = next;
      onSaved(next);
      setSaved(true);
    }, 400);
    return () => clearTimeout(t);
  }, [h]);

  const f = (k: string, label: string, opts: { placeholder?: string; width?: number; type?: string } = {}) => (
    <label className="field" style={opts.width ? { width: opts.width } : { flex: 1 }}>
      <span className="field-label">{label}</span>
      <input type={opts.type ?? "text"} value={h[k] ?? ""} placeholder={opts.placeholder} onChange={(e) => setH((x) => ({ ...x, [k]: e.target.value }))} />
    </label>
  );
  const speed = h.base ? speedFor(Number(h.base) * 60, Number(h.inc || 0)) : "";
  const side = h.BookcaseSide || h[SUBJECT_HEADER];

  return (
    <Modal wide title="Informações da partida" onClose={onClose} footer={<><span className="muted small">{saved ? "Salvo" : "Salvando…"} · Tudo é opcional; os campos vazios ficam de fora do PGN.</span><span className="spacer" /><button className="btn btn-primary" onClick={onClose}>Fechar</button></>}>
      <h4>Jogadores</h4>
      <div className="row">{f("White", "Brancas")}{f("WhiteElo", "Rating", { width: 100 })}</div>
      <div className="row">{f("Black", "Pretas")}{f("BlackElo", "Rating", { width: 100 })}</div>
      <div className="row">
        <span className="field-label">Eu joguei de</span>
        {[["white", "Brancas"], ["black", "Pretas"], ["", "Não joguei"]].map(([v, l]) => (
          <button key={v} className={"chip" + (side === v ? " on" : "")} onClick={() => setH((x) => ({ ...x, BookcaseSide: v, [SUBJECT_HEADER]: x[SUBJECT_HEADER] ? v : "" }))}>{l}</button>
        ))}
      </div>
      <div className="row">
        <label className="field" style={{ width: 160 }}>
          <span className="field-label">Resultado</span>
          <select value={h.Result || "*"} onChange={(e) => setH((x) => ({ ...x, Result: e.target.value }))}>
            <option value="*">Em andamento / ?</option>
            <option value="1-0">1-0 (brancas)</option>
            <option value="0-1">0-1 (pretas)</option>
            <option value="1/2-1/2">½-½ (empate)</option>
          </select>
        </label>
        {f("Termination", "Motivo", { placeholder: "Ex.: xeque-mate, abandono, tempo" })}
      </div>
      <h4>Ritmo de jogo</h4>
      <div className="row">
        {f("base", "Tempo inicial (min)", { width: 150, type: "number" })}
        {f("inc", "Incremento (s)", { width: 150, type: "number" })}
        <span className="muted">{speed}</span>
      </div>
      <h4>Evento</h4>
      <div className="row">{f("Event", "Evento")}{f("Site", "Local")}</div>
      <div className="row">{f("Date", "Data", { placeholder: "AAAA.MM.DD", width: 160 })}{f("Round", "Rodada", { width: 110 })}</div>
      <h4>Abertura e etiquetas</h4>
      <div className="row">{f("ECO", "ECO", { width: 90 })}{f("Opening", "Abertura")}</div>
      <div className="row">{f("BookcaseTags", "Etiquetas", { placeholder: "separadas por vírgula, ex.: preparação, final" })}</div>
      <label className="field">
        <span className="field-label">Notas</span>
        <textarea rows={3} value={h.BookcaseNotes ?? ""} onChange={(e) => setH((x) => ({ ...x, BookcaseNotes: e.target.value }))} />
      </label>
      {actions && actions.length > 0 && (
        <>
          <h4>Ações</h4>
          <ActionBar items={actions} />
        </>
      )}
    </Modal>
  );
}
