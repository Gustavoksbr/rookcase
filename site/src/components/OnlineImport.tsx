// Importar do Lichess ou do Chess.com: estudo, partida, coleção ou as últimas de um usuário.
import { useEffect, useState } from "react";
import { Modal } from "./ui";
import { SiteLogo } from "./Icon";
import * as lichess from "../lib/lichess";

export default function OnlineImport({ newFolder, onClose, onImport }: {
  newFolder: boolean;
  onClose: () => void;
  onImport: (o: lichess.Online, folderName: string | null) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [site, setSite] = useState<"lichess" | "chesscom">("lichess");
  const [max, setMax] = useState(20);
  const [studies, setStudies] = useState<{ id: string; name: string }[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const acc = lichess.account();
  useEffect(() => {
    if (acc) lichess.myStudies().then(setStudies).catch(() => {});
  }, []);
  const isUser = !!text.trim() && !text.includes("/") && !text.includes(".");
  const go = async (input = text) => {
    setBusy(true);
    setErr("");
    try {
      const o = await lichess.fetchOnline(input, site, max);
      await onImport(o, newFolder ? o.title : null);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      wide
      title={newFolder ? "Importar estudo ou coleção" : "Importar do Lichess ou Chess.com"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={!text.trim() || busy} onClick={() => go()}>{busy ? "Importando…" : "Importar"}</button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">Link ou usuário</span>
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim() && go()}
          placeholder="lichess.org/study/…, chess.com/library/collections/…, lichess.org/abcd1234 ou um usuário" />
      </label>
      {isUser && (
        <div className="row">
          <span className="muted">Últimas</span>
          <input type="number" min={1} max={300} value={max} onChange={(e) => setMax(Number(e.target.value) || 20)} style={{ width: 80 }} />
          <span className="muted">partidas de</span>
          <button className={"chip" + (site === "lichess" ? " on" : "")} onClick={() => setSite("lichess")}><SiteLogo site="lichess" size={16} /> Lichess</button>
          <button className={"chip" + (site === "chesscom" ? " on" : "")} onClick={() => setSite("chesscom")}><SiteLogo site="chesscom" size={16} /> Chess.com</button>
        </div>
      )}
      {err && <p className="err-text">{err}</p>}
      <div className="hint-list muted small">
        <p><SiteLogo site="lichess" size={14} /> Estudo inteiro ou um capítulo; estudos privados precisam da conta do Lichess (Configurações).</p>
        <p><SiteLogo site="chesscom" size={14} /> Coleção da biblioteca (Game Collections), compartilhada por link.</p>
      </div>
      {studies.length > 0 && (
        <>
          <h4>Seus estudos no Lichess ({acc?.user})</h4>
          <div className="choose-list short">
            {studies.map((s) => (
              <button key={s.id} disabled={busy} onClick={() => go(`https://lichess.org/study/${s.id}`)}>{s.name}</button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
