// Copia o Stockfish 19 lite (WebAssembly, um núcleo) do pacote npm para public/stockfish.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bin = join(dirname(require.resolve("stockfish/package.json")), "bin");
mkdirSync("public/stockfish", { recursive: true });
for (const f of ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm"]) {
  copyFileSync(join(bin, f), join("public/stockfish", f));
}
console.log("stockfish copiado para public/stockfish");
