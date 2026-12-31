// Nomes de jogadores: comparar "Carlsen, Magnus" com "Magnus Carlsen", "GM M. Carlsen"…
// (a mesma lógica do FIDE Tree e do app).

export function normName(s: string | undefined): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(gm|im|fm|cm|wgm|wim|wfm|wcm|dr|prof)\b\.?/g, " ")
    .replace(/[^a-z\s,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function split(n: string): [string[], string[]] {
  const [last = "", rest = ""] = n.includes(",") ? n.split(",") : [n.split(" ").slice(-1)[0], n.split(" ").slice(0, -1).join(" ")];
  return [last.trim().split(" ").filter(Boolean), rest.trim().split(" ").filter(Boolean)];
}

/** Semelhança entre um nome do PGN e os nomes conhecidos do jogador (10 = igual). */
export function nameScore(pgnName: string, aliases: string[]): number {
  const n = normName(pgnName);
  if (!n) return 0;
  const [lastT, restT] = split(n);
  let best = 0;
  for (const a of aliases) {
    const an = normName(a);
    if (!an) continue;
    if (an.replace(/[,\s]/g, "") === n.replace(/[,\s]/g, "")) return 10;
    const [alT, arT] = split(an);
    const all = new Set([...alT, ...arT]);
    let s = 0;
    if (lastT.length && lastT.every((t) => all.has(t))) s += 4;
    else if (lastT.some((t) => t.length > 2 && all.has(t))) s += 2;
    for (const t of restT) {
      if (all.has(t)) s += 1.5;
      else if (t.length <= 2 && [...all].some((x) => x[0] === t[0])) s += 0.5;
    }
    best = Math.max(best, s);
  }
  return best;
}

export function personSim(a: string, b: string): number {
  const toks = (s: string) => normName(s).replace(/,/g, " ").split(" ").filter((x) => x.length > 1 && !/^(nm|cnm|mn|mf)$/.test(x));
  const A = new Set(toks(a));
  const B = toks(b);
  if (!A.size || !B.length) return 0;
  let hit = 0;
  for (const t of B) if (A.has(t)) hit++;
  return hit / Math.max(A.size, B.length);
}

export function surname(n: string): string {
  const x = normName(n);
  return (x.includes(",") ? x.split(",")[0] : x.split(" ").slice(-1)[0] || "").trim();
}

/** Sobrenome e primeiro nome ("Carlsen, Magnus" ou "Magnus Carlsen"). */
export function nameParts(src: string): { last: string; first: string; full: string } {
  src = (src || "").trim();
  if (!src) return { last: "", first: "", full: "" };
  if (src.includes(",")) {
    const [last, first = ""] = src.split(",").map((s) => s.trim());
    return { last, first: first.split(/\s+/)[0] || "", full: `${first} ${last}`.trim() };
  }
  const parts = src.split(/\s+/);
  return { last: parts[parts.length - 1], first: parts.length > 1 ? parts[0] : "", full: src };
}

export const sameUser = (a: string | undefined, b: string | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
