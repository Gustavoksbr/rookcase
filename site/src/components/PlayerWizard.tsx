// Criar um jogador (como no app): nome, contas no Lichess, no Chess.com e na FIDE e o
// filtro de download. Depois de criar, abre a página dele e começa a baixar.
import { useEffect, useRef, useState } from "react";
import { Modal } from "./ui";
import Icon, { SiteLogo } from "./Icon";
import { createPlayer, verifyAccount, type DownloadFilter, type Site } from "../lib/player";
import { searchFide, type FidePlayer } from "../lib/net";
import { SPEEDS } from "../lib/pgn";

function AccountField({ site, value, onChange }: { site: "lichess" | "chesscom"; value: string; onChange: (v: string) => void }) {
  const [info, setInfo] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    setInfo(null);
    const v = value.trim();
    if (v.length < 2) return;
    const t = setTimeout(() => {
      verifyAccount(site, v)
        .then((text) => setInfo({ ok: true, text: text || "conta encontrada" }))
        .catch((e) => setInfo({ ok: false, text: e.message }));
    }, 600);
    return () => clearTimeout(t);
  }, [site, value]);
  return (
    <label className="field">
      <span className="field-label"><SiteLogo site={site} size={18} /> {site === "lichess" ? "Lichess" : "Chess.com"}</span>
      <input value={value} placeholder="usuário (opcional)" onChange={(e) => onChange(e.target.value)} />
      {info && <small className={info.ok ? "ok-text" : "err-text"}>{info.text}</small>}
    </label>
  );
}

function FideField({ value, onChange }: { value: FidePlayer | null; onChange: (p: FidePlayer | null) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<FidePlayer[]>([]);
  const [msg, setMsg] = useState("");
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => {
    if (value) return;
    const v = q.trim();
    setList([]);
    setMsg("");
    if (v.length < 3) return;
    const t = setTimeout(async () => {
      ctl.current?.abort();
      ctl.current = new AbortController();
      try {
        const r = /^\d{4,12}$/.test(v)
          ? [await (await fetch(`https://lichess.org/api/fide/player/${v}`)).json()].filter((p) => p?.id)
          : await searchFide(v, ctl.current.signal);
        setList(r.slice(0, 8));
        if (!r.length) setMsg("Ninguém com esse nome na lista FIDE.");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setMsg("Não consegui buscar na lista FIDE agora.");
      }
    }, 400);
    return () => clearTimeout(t);
  }, [q, value]);
  return (
    <div className="field">
      <span className="field-label"><SiteLogo site="fide" size={18} /> FIDE (partidas de torneios presenciais)</span>
      {value ? (
        <div className="picked">
          <span>
            {value.title && <b className="title-badge">{value.title}</b>} {value.name} <span className="muted">· {value.federation} · ID {value.id}{value.standard ? ` · clássico ${value.standard}` : ""}</span>
          </span>
          <button className="link" onClick={() => onChange(null)}>trocar</button>
        </div>
      ) : (
        <>
          <input value={q} placeholder="nome ou ID FIDE (opcional)" onChange={(e) => setQ(e.target.value)} />
          {list.length > 0 && (
            <div className="suggest">
              {list.map((p) => (
                <button key={p.id} onClick={() => onChange(p)}>
                  {p.title && <b className="title-badge">{p.title}</b>} {p.name}
                  <span className="muted"> · {p.federation} · {p.year ?? ""} · {p.standard ?? "–"}</span>
                </button>
              ))}
            </div>
          )}
          {msg && <small className="muted">{msg}</small>}
        </>
      )}
    </div>
  );
}

/** Ritmos que cada site tem (FIDE: só clássico, rápido e blitz). */
export const speedsFor = (site: Site) => (site === "fide" ? ["Clássico", "Rápido", "Blitz"] : SPEEDS);

export function DownloadFilterFields({ value, onChange, site = "lichess", compact }: { value: DownloadFilter; onChange: (v: DownloadFilter) => void; site?: Site; compact?: boolean }) {
  const toggle = (s: string) => onChange({ ...value, speeds: value.speeds.includes(s) ? value.speeds.filter((x) => x !== s) : [...value.speeds, s] });
  return (
    <div className={compact ? "dl-filter compact" : "dl-filter"}>
      <div className="field">
        <span className="field-label">Ritmos para baixar</span>
        <div className="chips">
          {speedsFor(site).map((s) => (
            <button key={s} className={"chip" + (value.speeds.includes(s) ? " on" : "")} onClick={() => toggle(s)}>{s}</button>
          ))}
        </div>
        {!compact && <small className="muted">{value.speeds.length ? "Só esses ritmos são baixados." : "Nenhum marcado: baixa todos."}</small>}
      </div>
      <label className="field">
        <span className="field-label">Desde</span>
        <input type="date" value={value.from.replace(/\./g, "-")} onChange={(e) => onChange({ ...value, from: e.target.value.replace(/-/g, ".") })} />
        {!compact && <small className="muted">Vazio: todas as partidas. Nas contas com muitas partidas, um período menor baixa bem mais rápido.</small>}
      </label>
    </div>
  );
}

const summary = (d: DownloadFilter) =>
  `${d.speeds.length ? d.speeds.join(", ") : "todos os ritmos"} · ${d.from ? `desde ${d.from.split(".").reverse().join("/")}` : "desde sempre"}`;

/** O filtro de download de uma conta, recolhido num resumo que abre ao clicar. */
function AccountFilter({ site, value, onChange }: { site: Site; value: DownloadFilter; onChange: (v: DownloadFilter) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="acc-filter">
      <button className="link small" onClick={() => setOpen((o) => !o)}>
        <Icon name="filter_alt" size={14} /> Baixar: {summary(value)} {open ? "▴" : "▾"}
      </button>
      {open && <DownloadFilterFields site={site} value={value} onChange={onChange} compact />}
    </div>
  );
}

export default function PlayerWizard({ parentId, onClose, onCreated }: { parentId: number | null; onClose: () => void; onCreated: (id: number) => void }) {
  const [name, setName] = useState("");
  const [lichess, setLichess] = useState("");
  const [chesscom, setChesscom] = useState("");
  const [fide, setFide] = useState<FidePlayer | null>(null);
  const empty = (): DownloadFilter => ({ speeds: [], from: "" });
  const [dls, setDls] = useState<Record<Site, DownloadFilter>>({ lichess: empty(), chesscom: empty(), fide: empty() });
  const setDl = (site: Site) => (v: DownloadFilter) => setDls((d) => ({ ...d, [site]: v }));
  const [busy, setBusy] = useState(false);
  const shownName = name.trim() || fide?.name || lichess.trim() || chesscom.trim();
  const ok = !!shownName && (lichess.trim() || chesscom.trim() || fide);
  return (
    <Modal
      wide
      title={<><span style={{ color: "var(--red-soft)" }}>◎</span> Partidas de um jogador</>}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={!ok || busy} onClick={async () => {
            setBusy(true);
            const id = await createPlayer(parentId, shownName, { lichess: lichess.trim() || undefined, chesscom: chesscom.trim() || undefined, fide: fide ?? undefined }, dls);
            onCreated(id);
          }}>
            Criar e baixar
          </button>
        </>
      }
    >
      <p className="muted small">Ponha pelo menos uma conta. Cada conta tem o seu filtro de download. A árvore junta as partidas de todas, e o Atualizar baixa só as novas, em segundo plano.</p>
      <label className="field">
        <span className="field-label">Nome</span>
        <input value={name} placeholder={shownName || "Ex.: Magnus Carlsen"} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <div className="acc-block">
        <AccountField site="lichess" value={lichess} onChange={setLichess} />
        {lichess.trim() && <AccountFilter site="lichess" value={dls.lichess} onChange={setDl("lichess")} />}
      </div>
      <div className="acc-block">
        <AccountField site="chesscom" value={chesscom} onChange={setChesscom} />
        {chesscom.trim() && <AccountFilter site="chesscom" value={dls.chesscom} onChange={setDl("chesscom")} />}
      </div>
      <div className="acc-block">
        <FideField value={fide} onChange={setFide} />
        {fide && <AccountFilter site="fide" value={dls.fide} onChange={setDl("fide")} />}
      </div>
    </Modal>
  );
}
