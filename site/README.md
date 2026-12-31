# Rookcase web (site/)

O Rookcase feito para o navegador do PC: biblioteca de partidas em pastas, partidas de um
jogador (Lichess, Chess.com e FIDE) com a árvore de aberturas e tabuleiro de análise no estilo
do Lichess. É um projeto à parte do app Flutter (pasta raiz do repositório), com o mesmo
formato de backup: o .pgn com o cabeçalho `BookcaseFolder` e a mesma nuvem (Supabase,
`backups/<conta>/rookcase.pgn`).

- **Tecnologia:** TypeScript, React e Vite; tabuleiro `@lichess-org/chessground`, regras e PGN
  `chessops`, motor Stockfish 19 lite (WebAssembly, npm `stockfish`), partidas no IndexedDB.
  Peças e tabuleiros do Lichess (`public/piece`, `public/board`, de lichess-org/lila); ícones
  do Material (`@material-design-icons/svg`).
- **Rodar:** `npm install` e `npm run dev`. Build: `npm run build` (gera `dist/`).
- **Publicação:** https://rookcase.vercel.app (projeto `rookcase` na Vercel, raiz `site/`); só
  compila quando algo em `site/` muda. Mexer só aqui não gera versão nova do app Android (o CI
  ignora `site/**`).

## Funções na Vercel (`api/`)

- `api/proxy.js`: repassa só chess-results, fide.com e as coleções da biblioteca do Chess.com
  (o navegador não lê esses sites direto).
- `api/fide/[...route].js`: a busca FIDE do FIDE Tree (`server/fide-worker.js`, copiado de
  github.com/Gustavoksbr/fide-tree): torneios do jogador no chess-results (pelo ID FIDE e pelo
  nome), ficha, partidas, ritmo do torneio e as transmissões do Lichess. Rotas:
  `/api/fide/tournaments`, `card`, `game`, `games`, `tinfo`, `lichess/tours`, `lichess/tourgames`.

## Onde fica cada coisa (`src/`)

- `pages/`: Biblioteca (com o "+"), Análise (abas Lances/Pasta/Mestres/Lichess/Tablebase e
  vários tabuleiros), Árvore e Jogador (`TreePage`), Nuvem e Ajustes.
- `lib/player.ts`: jogadores e downloads (Lichess em stream, Chess.com mês a mês, FIDE).
- `lib/tree.ts`: árvore de aberturas e filtros de ver; `lib/lichess.ts`: login OAuth (PKCE),
  estudos e importação de links; `lib/defaults.ts`: padrões da pasta.
- Testar de verdade: `npm run build` e servir `dist/` com as funções de `api/` (ou
  `npx vite preview` sem elas), com o Chrome headless (Playwright).
