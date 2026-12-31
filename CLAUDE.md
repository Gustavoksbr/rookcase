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

## Versão web (https://rookcase.vercel.app)
- A Vercel compila a cada push na `main` (`vercel.json` → `tool/vercel_build.sh`): baixa o Flutter da mesma versão, gera `web/` (`flutter create` + `tool/patch_web.py`), junta o SQLite em WebAssembly e o Stockfish 19 lite (npm `stockfish`) e roda `flutter build web --wasm`.
- O dartchess usa inteiros de 64 bits: o app roda em WebAssembly. O `tool/patch_dart2js.py` reescreve os literais grandes só para o dart2js (reserva em JS) compilar.
- O que é diferente na web fica em `lib/platform/` (exports condicionais) e `lib/engine/uci_*.dart`: HTTP pelo intermediário, banco no navegador, login do Lichess por janela (`oauth.html`), Stockfish num Web Worker.
- Intermediário: `api/proxy.js` (Vercel Function, mesmo endereço do site) repassa só chess-results e fide.com. Os dados da FIDE vêm da API do Lichess (tem CORS).
- Supabase (projeto `rookcase`, ref `bikmzriutcqogeblowyg`): tem a mesma função em `supabase/functions/proxy` (reserva) e vai guardar o backup/sincronização na nuvem.

## Site novo (`site/`, em construção)
- Projeto próprio para o PC: TypeScript + React + Vite, `@lichess-org/chessground`, `chessops`, Stockfish 19 lite (npm), IndexedDB. Ver `site/README.md`.
- Mesmo formato de backup do app (PGN com `BookcaseFolder`, `BookcaseUid` para não duplicar) e a mesma nuvem.
- O CI do Android ignora `site/**` (não gera versão do app). Na Vercel é outro projeto (`rookcase-site`), com raiz `site/`, que só compila quando `site/` muda; quando cobrir o básico, assume o endereço `rookcase.vercel.app` no lugar do Flutter web.
- Dá para testar de verdade aqui: `npm run build` e `npx vite preview`, com o Chrome headless (Playwright).

## Convenções do código
- Pacote Dart: `chess_bookcase`.
- Textos: `tr('texto em português')`; a tradução fica em `lib/i18n_en.dart` (`kEn`), com `{}` no lugar das partes variáveis. **Toda string nova precisa da tradução**, e não pode haver chave duplicada (conferir com um script antes do push).
- Telas de edição (configurar pasta, informações da partida) salvam sozinhas enquanto o usuário edita (`lib/widgets/auto_save.dart`); ações em massa (ex.: "Sobrescrever todas as partidas") pedem confirmação.
- Downloads de jogadores rodam num serviço em primeiro plano (`flutter_foreground_task`), em outro isolate: o que a tela muda enquanto o download roda precisa ficar num lugar que o download só lê (ex.: `skipped` na fonte FIDE).
- chess-results: alguns Androids recusam o certificado de `chess-results.com`; o `WebSession` passa para `s1.chess-results.com` sozinho.

## Tamanhos de tela testados
- Emulador Pixel 6 (tela grande) e o mesmo com `wm size 720x1280` e `wm density 320` (tela pequena) no `ui-test`.
- Prints da loja: 1080×1920 (9:16) em `docs/store/`.
