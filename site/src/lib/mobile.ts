// Celular: telas estreitas usam o layout de celular (barra de baixo, gavetas, listas).
import { useEffect, useState } from "react";

export const MOBILE_QUERY = "(max-width: 720px)";

export function useIsMobile(): boolean {
  const [m, set] = useState(() => matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const q = matchMedia(MOBILE_QUERY);
    const l = () => set(q.matches);
    q.addEventListener("change", l);
    return () => q.removeEventListener("change", l);
  }, []);
  return m;
}
