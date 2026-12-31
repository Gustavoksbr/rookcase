# Rookcase web (site/)

O Rookcase feito para o navegador do PC: biblioteca de partidas em pastas e tabuleiro de
análise no estilo do Lichess. É um projeto à parte do app Flutter (pasta raiz do
repositório), com o mesmo formato de backup: o .pgn com o cabeçalho `BookcaseFolder`
e a mesma nuvem (Supabase, `backups/<conta>/rookcase.pgn`).

- **Tecnologia:** TypeScript, React e Vite; tabuleiro `@lichess-org/chessground`, regras e PGN
  `chessops`, motor Stockfish 19 lite (WebAssembly, npm `stockfish`), partidas no IndexedDB.
- **Rodar:** `npm install` e `npm run dev`. Build: `npm run build` (gera `dist/`).
- **Publicação:** projeto próprio na Vercel com a pasta `site/` como raiz; só compila quando
  algo em `site/` muda. Mexer só aqui não gera versão nova do app Android (o CI ignora `site/**`).
- `api/proxy.js`: o intermediário do chess-results/FIDE (cópia do da raiz), para quando os
  downloads de jogadores chegarem aqui.
