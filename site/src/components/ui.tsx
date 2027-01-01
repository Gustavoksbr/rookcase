// Peças de interface: diálogos (texto, confirmação, escolha de pasta), menu de contexto
// e avisos. Um único "host" no topo do app mostra o que estiver aberto.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Dialog =
  | { kind: "text"; title: string; value: string; ok: string; multiline?: boolean; resolve: (v: string | null) => void }
  | { kind: "confirm"; title: string; message: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: "choose"; title: string; options: { value: string; label: string }[]; resolve: (v: string | null) => void };

export interface MenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
}

interface Ui {
  askText: (title: string, value?: string, ok?: string, multiline?: boolean) => Promise<string | null>;
  confirm: (title: string, message: string, ok?: string, danger?: boolean) => Promise<boolean>;
  choose: (title: string, options: { value: string; label: string }[]) => Promise<string | null>;
  menu: (e: React.MouseEvent, items: MenuItem[]) => void;
  toast: (msg: string) => void;
  /** Mostra um aviso de "trabalhando…" enquanto [job] roda (com botão Parar). */
  task: <T>(title: string, job: (tick: (msg: string) => void, signal: AbortSignal) => Promise<T>) => Promise<T | undefined>;
}

const Ctx = createContext<Ui | null>(null);
export const useUi = () => useContext(Ctx)!;

export function UiHost({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [busy, setBusy] = useState<{ title: string; msg: string; stop: () => void } | null>(null);

  const ui: Ui = {
    askText: (title, value = "", ok = "OK", multiline = false) =>
      new Promise((resolve) => setDialog({ kind: "text", title, value, ok, multiline, resolve })),
    confirm: (title, message, ok = "Confirmar", danger = false) =>
      new Promise((resolve) => setDialog({ kind: "confirm", title, message, ok, danger, resolve })),
    choose: (title, options) => new Promise((resolve) => setDialog({ kind: "choose", title, options, resolve })),
    menu: (e, items) => {
      e.preventDefault();
      e.stopPropagation();
      setMenu({ x: e.clientX, y: e.clientY, items });
    },
    toast: useCallback((msg: string) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, msg }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
    }, []),
    task: async (title, job) => {
      const ctl = new AbortController();
      setBusy({ title, msg: "", stop: () => ctl.abort() });
      try {
        return await job((msg) => setBusy((b) => (b ? { ...b, msg } : b)), ctl.signal);
      } catch (e) {
        if ((e as Error).name === "AbortError") ui.toast("Parado. O que já foi baixado ficou salvo.");
        else ui.toast(`Não deu certo: ${(e as Error).message ?? e}`);
        return undefined;
      } finally {
        setBusy(null);
      }
    },
  };

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);

  return (
    <Ctx.Provider value={ui}>
      {children}
      {menu && (
        <div className="ctx-menu" style={(() => {
          const rowH = innerWidth <= 720 ? 48 : 36;
          const top = Math.max(8, Math.min(menu.y, innerHeight - rowH * menu.items.length - 16));
          return { left: Math.max(8, Math.min(menu.x, innerWidth - 220)), top, maxHeight: innerHeight - top - 8, overflowY: "auto" as const };
        })()}>
          {menu.items.map((it) => (
            <button key={it.label} className={it.danger ? "danger" : ""} onClick={() => { setMenu(null); it.onClick(); }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
      {dialog && <DialogView d={dialog} close={() => setDialog(null)} />}
      {busy && (
        <div className="modal-bg busy-bg">
          <div className="modal busy">
            <div className="spinner" />
            <div>
              <b>{busy.title}</b>
              <p className="muted small">{busy.msg || "…"}</p>
            </div>
            <button className="btn" onClick={busy.stop}>Parar</button>
          </div>
        </div>
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast">{t.msg}</div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

function DialogView({ d, close }: { d: Dialog; close: () => void }) {
  const [value, setValue] = useState(d.kind === "text" ? d.value : "");
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select?.();
  }, []);
  const cancel = () => {
    if (d.kind === "confirm") d.resolve(false);
    else d.resolve(null);
    close();
  };
  const ok = () => {
    if (d.kind === "text") d.resolve(value.trim() ? value : null);
    if (d.kind === "confirm") d.resolve(true);
    close();
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div className="modal" onKeyDown={(e) => {
        if (e.key === "Escape") cancel();
        if (e.key === "Enter" && !(d.kind === "text" && d.multiline)) ok();
      }}>
        <h3>{d.title}</h3>
        {d.kind === "text" &&
          (d.multiline ? (
            <textarea ref={input} value={value} rows={12} onChange={(e) => setValue(e.target.value)} />
          ) : (
            <input ref={input} value={value} onChange={(e) => setValue(e.target.value)} />
          ))}
        {d.kind === "confirm" && <p>{d.message}</p>}
        {d.kind === "choose" && (
          <div className="choose-list">
            {d.options.map((o) => (
              <button key={o.value} onClick={() => { d.resolve(o.value); close(); }}>{o.label}</button>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={cancel}>Cancelar</button>
          {d.kind !== "choose" && (
            <button className={"btn " + (d.kind === "confirm" && d.danger ? "btn-danger" : "btn-primary")} onClick={ok}>
              {d.ok}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Janela no centro da tela para telas maiores (assistentes, configurações). */
export function Modal({ title, onClose, children, wide, footer, onBack }: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
  onBack?: () => void;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal" + (wide ? " wide" : "")} role="dialog">
        <div className="modal-head">
          {onBack && (
            <button className="icon-btn" title="Voltar" onClick={onBack}>←</button>
          )}
          <h3>{title}</h3>
          <button className="icon-btn" title="Fechar" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-actions">{footer}</div>}
      </div>
    </div>
  );
}

/** Linha de botões com as ações (dentro das janelas): o mesmo que o clique direito. */
export function ActionBar({ items }: { items: MenuItem[] }) {
  return (
    <div className="action-bar">
      {items.map((it) => (
        <button key={it.label} className={it.danger ? "btn small btn-danger-outline" : "btn small"} onClick={it.onClick}>{it.label}</button>
      ))}
    </div>
  );
}

/** Botão ⋯ que abre o mesmo menu do clique direito. */
export function MoreButton({ items, title = "Mais opções" }: { items: () => MenuItem[]; title?: string }) {
  const ui = useUi();
  return (
    <button className="more-btn" title={title} aria-label={title} onClick={(e) => { e.stopPropagation(); e.preventDefault(); ui.menu(e, items()); }} onContextMenu={(e) => e.stopPropagation()}>⋯</button>
  );
}
