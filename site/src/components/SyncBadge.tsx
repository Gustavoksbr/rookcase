// Aviso pequeno no topo: estado da Nuvem (salvo, salvando, sem conexão, cheia…).
import { useSync } from "../lib/sync";
import { navigate } from "../router";
import Icon from "./Icon";

export default function SyncBadge() {
  const s = useSync();
  if (s.status === "off") return null;
  const map = {
    loading: ["cloud_sync", "Carregando…"],
    saving: ["cloud_sync", s.pending ? `Salvando (${s.pending})…` : "Salvando…"],
    idle: ["cloud_done", "Salvo"],
    offline: ["cloud_off", "Sem conexão"],
    full: ["error", "Nuvem cheia"],
    login: ["login", "Entre de novo"],
    error: ["error", "Erro ao salvar"],
  } as const;
  const [icon, text] = map[s.status as keyof typeof map] ?? ["cloud", ""];
  return (
    <button className={"sync-badge " + s.status} title={s.error ?? "Nuvem"} onClick={() => navigate("/nuvem")}>
      <Icon name={icon} size={16} /> {text}
    </button>
  );
}
