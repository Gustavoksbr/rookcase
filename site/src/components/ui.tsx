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
}

const Ctx = createContext<Ui | null>(null);
export const useUi = () => useContext(Ctx)!;

export function UiHost({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);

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
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
    }, []),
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
        <div className="ctx-menu" style={{ left: Math.min(menu.x, innerWidth - 220), top: Math.min(menu.y, innerHeight - 40 * menu.items.length - 10) }}>
          {menu.items.map((it) => (
            <button key={it.label} className={it.danger ? "danger" : ""} onClick={() => { setMenu(null); it.onClick(); }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
      {dialog && <DialogView d={dialog} close={() => setDialog(null)} />}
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
