// Criar um jogador (como no app): nome, contas no Lichess, no Chess.com e na FIDE e o
// filtro de download. Depois de criar, abre a página dele e começa a baixar.
import { useEffect, useRef, useState } from "react";
import { Modal } from "./ui";
import { SiteLogo } from "./Icon";
import { createPlayer, verifyAccount, type DownloadFilter } from "../lib/player";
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

export function DownloadFilterFields({ value, onChange }: { value: DownloadFilter; onChange: (v: DownloadFilter) => void }) {
  const toggle = (s: string) => onChange({ ...value, speeds: value.speeds.includes(s) ? value.speeds.filter((x) => x !== s) : [...value.speeds, s] });
  return (
    <>
      <div className="field">
        <span className="field-label">Ritmos para baixar</span>
        <div className="chips">
          {SPEEDS.map((s) => (
            <button key={s} className={"chip" + (value.speeds.includes(s) ? " on" : "")} onClick={() => toggle(s)}>{s}</button>
          ))}
        </div>
        <small className="muted">{value.speeds.length ? "Só esses ritmos são baixados." : "Nenhum marcado: baixa todos."}</small>
      </div>
      <label className="field">
        <span className="field-label">Desde</span>
        <input type="date" value={value.from.replace(/\./g, "-")} onChange={(e) => onChange({ ...value, from: e.target.value.replace(/-/g, ".") })} />
        <small className="muted">Vazio: todas as partidas. Nas contas com muitas partidas, um período menor baixa bem mais rápido.</small>
      </label>
    </>
  );
}

export default function PlayerWizard({ parentId, onClose, onCreated }: { parentId: number | null; onClose: () => void; onCreated: (id: number) => void }) {
  const [name, setName] = useState("");
  const [lichess, setLichess] = useState("");
  const [chesscom, setChesscom] = useState("");
  const [fide, setFide] = useState<FidePlayer | null>(null);
  const [dl, setDl] = useState<DownloadFilter>({ speeds: [], from: "" });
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
            const id = await createPlayer(parentId, shownName, { lichess: lichess.trim() || undefined, chesscom: chesscom.trim() || undefined, fide: fide ?? undefined }, dl);
            onCreated(id);
          }}>
            Criar e baixar
          </button>
        </>
      }
    >
      <p className="muted small">Ponha pelo menos uma conta. A árvore junta as partidas de todas, e o botão Atualizar baixa só as novas.</p>
      <label className="field">
        <span className="field-label">Nome</span>
        <input value={name} placeholder={shownName || "Ex.: Magnus Carlsen"} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <div className="grid2">
        <AccountField site="lichess" value={lichess} onChange={setLichess} />
        <AccountField site="chesscom" value={chesscom} onChange={setChesscom} />
      </div>
      <FideField value={fide} onChange={setFide} />
      <DownloadFilterFields value={dl} onChange={setDl} />
    </Modal>
  );
}
