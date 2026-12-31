// O "+" da biblioteca (como no app): primeiro Pasta ou Partida, depois as opções de cada.
import { useState } from "react";
import { Modal } from "./ui";
import Icon, { SiteDuo } from "./Icon";

export type AddAction =
  | "folder"
  | "player"
  | "online-folder"
  | "file-folder"
  | "board"
  | "paste"
  | "file"
  | "online"
  | "fen";

interface Option {
  action: AddAction;
  icon: string | "duo";
  title: string;
  subtitle: string;
  color?: string;
}

const FOLDER: Option[] = [
  { action: "folder", icon: "create_new_folder", title: "Nova pasta", subtitle: "Vazia, para organizar partidas e subpastas" },
  { action: "player", icon: "track_changes", title: "Partidas de um jogador", subtitle: "Baixa as partidas dele do Lichess, do Chess.com e da FIDE e monta a árvore", color: "var(--red-soft)" },
  { action: "online-folder", icon: "duo", title: "Importar estudo ou coleção", subtitle: "Estudo do Lichess ou coleção do Chess.com, numa pasta nova" },
  { action: "file-folder", icon: "file_open", title: "Importar arquivo .pgn", subtitle: "Cria uma pasta com o nome do arquivo e põe as partidas nela" },
];

const GAME: Option[] = [
  { action: "board", icon: "grid_on", title: "Nova partida no tabuleiro", subtitle: "Digite os lances jogando no tabuleiro" },
  { action: "paste", icon: "content_paste", title: "Colar PGN", subtitle: "Uma ou várias partidas copiadas de um site ou mensagem" },
  { action: "file", icon: "file_open", title: "Importar arquivo .pgn", subtitle: "As partidas do arquivo entram nesta pasta" },
  { action: "online", icon: "duo", title: "Importar do Lichess ou Chess.com", subtitle: "Partida, estudo, coleção ou últimas partidas de um usuário" },
  { action: "fen", icon: "my_location", title: "A partir de uma posição", subtitle: "Cole um FEN" },
];

export default function AddModal({ where, onClose, onPick }: { where: string; onClose: () => void; onPick: (a: AddAction) => void }) {
  const [kind, setKind] = useState<"folder" | "game" | null>(null);
  const list = kind === "folder" ? FOLDER : GAME;
  return (
    <Modal
      title={kind === null ? <>Adicionar em <span className="accent-text">{where}</span></> : kind === "folder" ? "Pasta" : "Partida"}
      onClose={onClose}
      onBack={kind ? () => setKind(null) : undefined}
    >
      {kind === null ? (
        <div className="big-choices">
          <button className="big-choice" onClick={() => setKind("folder")} autoFocus>
            <Icon name="create_new_folder" size={40} />
            <span>Pasta</span>
            <small className="muted">Nova pasta, partidas de um jogador, estudo ou arquivo</small>
          </button>
          <button className="big-choice" onClick={() => setKind("game")}>
            <Icon name="grid_on" size={40} />
            <span>Partida</span>
            <small className="muted">No tabuleiro, PGN, arquivo, Lichess, Chess.com ou FEN</small>
          </button>
        </div>
      ) : (
        <div className="option-list">
          {list.map((o) => (
            <button key={o.action} className="option" onClick={() => onPick(o.action)}>
              <span className="option-icon" style={{ color: o.color ?? "var(--accent)" }}>
                {o.icon === "duo" ? <SiteDuo /> : <Icon name={o.icon} size={26} />}
              </span>
              <span className="option-text">
                <b>{o.title}</b>
                <small className="muted">{o.subtitle}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
