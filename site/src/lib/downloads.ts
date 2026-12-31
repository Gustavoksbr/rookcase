// Downloads de jogadores em segundo plano (como o serviço do app): rodam enquanto a pessoa
// usa o resto do site. Um aviso pequeno no canto mostra o andamento e tem o Parar.
import { useEffect, useState } from "react";
import * as db from "./db";
import { downloadSource, sourcesOf } from "./player";

export interface Job {
  playerId: number;
  name: string;
  /** andamento de cada fonte (id da pasta-fonte → mensagem) */
  msgs: Record<number, string>;
  added: number;
  errors: string[];
  running: boolean;
  stopped: boolean;
  finishedAt?: number;
  /** muda a cada lote salvo (as telas recarregam a árvore) */
  tick: number;
  ctl: AbortController;
}

const jobs = new Map<number, Job>();
const listeners = new Set<() => void>();
let pending = false;

function emit(now = false) {
  if (now) {
    pending = false;
    listeners.forEach((l) => l());
    return;
  }
  if (pending) return;
  pending = true;
  setTimeout(() => emit(true), 400);
}

export const runningCount = () => [...jobs.values()].filter((j) => j.running).length;

/** Começa a baixar as contas do jogador (todas ao mesmo tempo: são sites diferentes). */
export async function startDownload(playerId: number) {
  if (jobs.get(playerId)?.running) return;
  const player = await db.getFolder(playerId);
  const sources = await sourcesOf(playerId);
  if (!player || !sources.length) return;
  const job: Job = { playerId, name: player.name, msgs: {}, added: 0, errors: [], running: true, stopped: false, tick: 0, ctl: new AbortController() };
  jobs.set(playerId, job);
  emit(true);
  await Promise.all(
    sources.map(async (s) => {
      let last = 0;
      try {
        job.msgs[s.id!] = "começando…";
        last = await downloadSource(s, (msg) => {
          job.msgs[s.id!] = msg;
          job.tick++;
          emit();
        }, job.ctl.signal);
        job.added += last;
        delete job.msgs[s.id!];
      } catch (e) {
        delete job.msgs[s.id!];
        if ((e as Error).name !== "AbortError") job.errors.push(`${s.name}: ${(e as Error).message}`);
      }
      job.tick++;
      emit();
    }),
  );
  // o total certo é o que entrou no banco (os lotes já salvos contam mesmo se parou)
  job.running = false;
  job.finishedAt = Date.now();
  job.tick++;
  emit(true);
  setTimeout(() => {
    if (jobs.get(playerId) === job && !job.running) {
      jobs.delete(playerId);
      emit(true);
    }
  }, 12000);
}

export function stopDownload(playerId: number) {
  const j = jobs.get(playerId);
  if (!j?.running) return;
  j.stopped = true;
  j.ctl.abort();
  emit(true);
}

export function dismiss(playerId: number) {
  const j = jobs.get(playerId);
  if (j && !j.running) {
    jobs.delete(playerId);
    emit(true);
  }
}

export function useDownloads(): Job[] {
  const [, set] = useState(0);
  useEffect(() => {
    const l = () => set((x) => x + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return [...jobs.values()];
}

export function useDownload(playerId: number): Job | undefined {
  return useDownloads().find((j) => j.playerId === playerId);
}

// fechar a aba para os downloads: avisa antes
window.addEventListener("beforeunload", (e) => {
  if (runningCount()) {
    e.preventDefault();
    e.returnValue = "";
  }
});
