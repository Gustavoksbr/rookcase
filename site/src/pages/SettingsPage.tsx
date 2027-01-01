// Configurações (parecidas com os do app): análise, tabuleiro, biblioteca, conta do Lichess,
// nuvem, backup e sobre.
import { useRef, useState, type ReactNode } from "react";
import Icon, { SiteLogo } from "../components/Icon";
import { useUi } from "../components/ui";
import * as db from "../lib/db";
import * as lichess from "../lib/lichess";
import { download, exportPgn, importPgnText } from "../lib/pgn";
import { BOARD_THEMES, boardBackground, PIECE_SETS, useSettings } from "../lib/settings";
import { navigate } from "../router";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-section">
      <h2>{title}</h2>
      <div className="card set-card">{children}</div>
    </section>
  );
}

function Item({ icon, title, subtitle, children, onClick, href }: { icon?: ReactNode; title: string; subtitle?: ReactNode; children?: ReactNode; onClick?: () => void; href?: string }) {
  if (href) {
    return (
      <a className="set-item clickable set-link" href={href} target="_blank" rel="noreferrer">
        {icon && <span className="set-icon">{icon}</span>}
        <div className="set-text">
          <div>{title}</div>
          {subtitle && <small className="muted">{subtitle}</small>}
        </div>
        {children}
      </a>
    );
  }
  return (
    <div className={"set-item" + (onClick ? " clickable" : "")} onClick={onClick}>
      {icon && <span className="set-icon">{icon}</span>}
      <div className="set-text">
        <div>{title}</div>
        {subtitle && <small className="muted">{subtitle}</small>}
      </div>
      {children}
    </div>
  );
}

function Switch({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="switch" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span />
    </label>
  );
}

export default function SettingsPage() {
  const ui = useUi();
  const [s, set] = useSettings();
  const [acc, setAcc] = useState(lichess.account());
  const [names, setNames] = useState(s.myNames);
  const file = useRef<HTMLInputElement>(null);

  return (
    <div className="narrow settings">
      <h1>Configurações</h1>

      <Section title="Análise">
        <Item icon={<Icon name="bar_chart" />} title="Linhas do motor" subtitle="Quantas jogadas o Stockfish mostra ao mesmo tempo">
          <select value={s.multiPv} onChange={(e) => set({ multiPv: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Item>
        <Item title="Profundidade máxima" subtitle="Sem limite, o motor continua pensando enquanto a posição está aberta">
          <select value={s.depth} onChange={(e) => set({ depth: Number(e.target.value) })}>
            <option value={0}>Sem limite</option>
            {[18, 22, 26, 30, 35].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Item>
        <Item title="Ligar o motor ao abrir uma partida"><Switch on={s.engineOnOpen} set={(v) => set({ engineOnOpen: v })} /></Item>
        <Item title="Setas do motor no tabuleiro"><Switch on={s.arrow} set={(v) => set({ arrow: v })} /></Item>
        <Item title="Tablebase" subtitle="Com 7 peças ou menos, mostra o resultado exato de cada lance (tablebase do Lichess)">
          <Switch on={s.tablebase} set={(v) => set({ tablebase: v })} />
        </Item>
      </Section>

      <Section title="Tabuleiro">
        <div className="set-sub">Peças</div>
        <div className="piece-grid">
          {PIECE_SETS.map((p) => (
            <button key={p} className={"piece-opt" + (s.pieces === p ? " on" : "")} title={p} onClick={() => set({ pieces: p })} style={{ backgroundImage: boardBackground(s.board) }}>
              <img src={`/piece/${p}/wN.svg`} alt="" />
              <img src={`/piece/${p}/bQ.svg`} alt="" />
            </button>
          ))}
        </div>
        <div className="set-sub">Cores do tabuleiro</div>
        <div className="board-grid">
          {Object.keys(BOARD_THEMES).map((b) => (
            <button key={b} className={"board-opt" + (s.board === b ? " on" : "")} onClick={() => set({ board: b })}>
              <span style={{ backgroundImage: boardBackground(b) }} />
              <small>{b}</small>
            </button>
          ))}
        </div>
        <Item title="Mostrar coordenadas"><Switch on={s.coords} set={(v) => set({ coords: v })} /></Item>
      </Section>

      <Section title="Atalhos do teclado">
        <div className="shortcuts">
          {[
            ["← →", "Lance anterior / próximo"],
            ["↑ ou Home", "Início da partida"],
            ["↓ ou End", "Fim da linha"],
            ["E", "Liga e desliga o motor"],
            ["F", "Vira o tabuleiro"],
            ["Esc", "Fecha a janela aberta"],
            ["Clique direito", "Menu da pasta, da partida ou do lance (o mesmo do botão ⋯)"],
          ].map(([k, v]) => (
            <div key={k} className="shortcut"><kbd>{k}</kbd><span>{v}</span></div>
          ))}
        </div>
      </Section>

      <Section title="Biblioteca">
        <Item icon={<Icon name="person" />} title="Seus nomes nas partidas" subtitle="A árvore e os filtros Brancas/Pretas usam para saber de que cor você jogou. Ex.: Ana Souza, anasouza">
          <input className="set-input" value={names} placeholder="separados por vírgula" onChange={(e) => setNames(e.target.value)} onBlur={() => set({ myNames: names })} />
        </Item>
      </Section>

      <Section title="Conta do Lichess">
        {acc ? (
          <Item icon={<SiteLogo site="lichess" />} title={`Conectado: ${acc.user}`} subtitle="Para enviar partidas e pastas para estudos do Lichess e importar os seus estudos privados">
            <button className="btn" onClick={async () => { await lichess.logout(); setAcc(null); ui.toast("Você saiu da conta do Lichess."); }}>Sair</button>
          </Item>
        ) : (
          <Item icon={<SiteLogo site="lichess" />} title="Entrar com o Lichess" subtitle="Para enviar partidas e pastas para estudos do Lichess e importar os seus estudos privados" onClick={() => lichess.login("/configuracoes")}>
            <button className="btn btn-primary">Entrar</button>
          </Item>
        )}
      </Section>

      <Section title="Nuvem (opcional)">
        <Item icon={<Icon name="cloud" />} title="Backup na sua conta Google" subtitle="O mesmo do app Android: passe as partidas do celular para o PC e vice-versa" onClick={() => navigate("/nuvem")}>
          <span className="muted">›</span>
        </Item>
      </Section>

      <Section title="Backup">
        <Item icon={<Icon name="download" />} title="Baixar backup (.pgn)" subtitle="Um arquivo com todas as partidas e as pastas (abre no app Android também)" onClick={async () => {
          const games = await db.allGames();
          if (!games.length) return ui.toast("A biblioteca está vazia.");
          download(await exportPgn(games, true), `rookcase-backup-${new Date().toISOString().slice(0, 10)}.pgn`);
        }} />
        <Item icon={<Icon name="upload" />} title="Importar backup ou arquivo .pgn" subtitle="Recria as pastas de um backup do Rookcase; as partidas que já estão aqui ficam como estão" onClick={() => file.current?.click()} />
        <input ref={file} type="file" accept=".pgn,.txt" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const r = await importPgnText(await f.text(), null);
          ui.toast(`${r.added} partida(s) importada(s)${r.skipped ? ` · ${r.skipped} já existiam` : ""}.`);
        }} />
      </Section>

      <Section title="Sobre">
        <Item icon={<Icon name="open_in_new" />} title="Código-fonte (GitHub)" subtitle="Software livre: veja, sugira ou contribua" href="https://github.com/Gustavoksbr/rookcase" />
        <Item icon={<Icon name="info" />} title="Rookcase para Android" subtitle="O app, com as mesmas pastas e o mesmo backup" href="https://github.com/Gustavoksbr/rookcase/releases/latest" />
        <Item title="Este site não coleta dados" subtitle="As partidas ficam no navegador. Nada de métricas ou rastreamento. Peças e tabuleiros do Lichess (lichess-org/lila); motor Stockfish 19." />
      </Section>
    </div>
  );
}
