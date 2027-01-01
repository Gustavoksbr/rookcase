# Rookcase — notas para quem mexe no código (pessoas ou IAs)

## Combinados com o dono do projeto
- Conversa em **português do Brasil**.
- Quando ele pede opinião ("opine antes", "pense antes"), **opinar e esperar o sim** antes de implementar.
- Juntar as mudanças num envio só, em vez de vários pushes pequenos.
- **Nunca** colocar dados pessoais dele no app (exemplos e textos de ajuda usam nomes genéricos ou de jogadores famosos).
- O app não coleta dados: nada de Firebase, Crashlytics ou métricas.
- Atualizações saem só no GitHub ("Rookcase Dev"); a Play Store só recebe versão quando ele pedir.

## Builds e CI (`.github/workflows/android.yml`)
- Não há `android/` no repositório: o CI roda `flutter create` e depois `tool/patch_android.py` (assinatura, permissões, intent do login do Lichess, ícones, `MainActivity.kt` de `tool/android_src/`).
- Flutter com **versão fixa** no CI (`flutter-version`); dependências travadas no `pubspec.lock`.
- O job `build` publica a release (`v0.3.0-build.N`) com:
  - `rookcase.apk`: `STORE=github`, `applicationId com.rookcase.dev`, nome "Rookcase Dev" (tem "Verificar atualização");
  - `rookcase-play.aab`: `STORE=play`, `com.rookcase` (sem verificar atualização).
- Depois de publicar: `flutter analyze` (só **erros** reprovam) e `flutter test`.
- Commit com `[prints]` roda o job `ui-test` (emulador, prints na branch `telas`); `[so-pular]` roda só o teste de pular torneio; `[video]` grava o vídeo da Play Store (branch `video`). Também roda toda noite (06:17 UTC).
- Não dá para rodar Flutter no ambiente das IAs: o CI é o compilador. Depois de cada push, conferir até o passo "Publicar release".
- Chave de assinatura só nos secrets (`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, alias `rookcase`).

## Site (https://rookcase.vercel.app, pasta `site/`)
- Projeto próprio para o PC, separado do app: TypeScript + React + Vite, `@lichess-org/chessground` (o tabuleiro do Lichess), `chessops` (regras e PGN), Stockfish 19 lite (npm `stockfish`, WebAssembly), partidas no IndexedDB. Ver `site/README.md`.
- Biblioteca em duas partes: **Neste navegador** (IndexedDB, a raiz de sempre) e **Nuvem** (uma pasta `kind: 'cloud'` por conta, guardada também no IndexedDB). A Nuvem sincroniza sozinha com as tabelas `folders` e `games` do Supabase (projeto `rookcase`, ref `bikmzriutcqogeblowyg`, RLS por `user_id`, limite por conta na função `check_quota`, migração `supabase/migrations/20270101210000_cloud_library.sql`): `site/src/lib/sync.ts` (fila `outbox` no IndexedDB, envio em lotes, descida pelo `updated_at`, `deleted` em vez de apagar).
- O backup .pgn (`BookcaseFolder`, `BookcaseUid` para não duplicar) continua igual ao do app, e `backups/<conta>/rookcase.pgn` ainda é como o app troca partidas com a Nuvem (página Nuvem do site).
- Na Vercel (projeto `rookcase`, raiz `site/`): só compila quando `site/` muda. O CI do Android ignora `site/**` (mexer só no site não gera versão do app).
- `site/api/proxy.js`: Vercel Function que repassa só chess-results, fide.com e as coleções do Chess.com (o navegador não lê esses sites direto). `site/api/fide/[...route].js` + `site/server/fide-worker.js`: a busca FIDE do FIDE Tree (torneios, fichas e partidas do chess-results e transmissões do Lichess).
- Dá para testar de verdade aqui: `npm run build` e `npx vite preview`, com o Chrome headless (Playwright).
- O Flutter na web foi aposentado: o código condicional em `lib/platform/` ficou, mas não há mais build web do app. `supabase/functions/proxy` é a reserva do intermediário.

## Convenções do código
- Pacote Dart: `chess_bookcase`.
- Textos: `tr('texto em português')`; a tradução fica em `lib/i18n_en.dart` (`kEn`), com `{}` no lugar das partes variáveis. **Toda string nova precisa da tradução**, e não pode haver chave duplicada (conferir com um script antes do push).
- Telas de edição (configurar pasta, informações da partida) salvam sozinhas enquanto o usuário edita (`lib/widgets/auto_save.dart`); ações em massa (ex.: "Sobrescrever todas as partidas") pedem confirmação.
- Downloads de jogadores rodam num serviço em primeiro plano (`flutter_foreground_task`), em outro isolate: o que a tela muda enquanto o download roda precisa ficar num lugar que o download só lê (ex.: `skipped` na fonte FIDE).
- chess-results: alguns Androids recusam o certificado de `chess-results.com`; o `WebSession` passa para `s1.chess-results.com` sozinho.

## Tamanhos de tela testados
- Emulador Pixel 6 (tela grande) e o mesmo com `wm size 720x1280` e `wm density 320` (tela pequena) no `ui-test`.
- Prints da loja: 1080×1920 (9:16) em `docs/store/`.
