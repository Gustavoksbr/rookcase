# Rookcase — the chess bookcase

Sua estante de xadrez para Android: partidas, aberturas e o que cada jogador joga, organizados em pastas e disponíveis offline. Em português e inglês.

*Your chess bookcase for Android: games, openings and what each player plays, organized in folders and available offline. In English and Portuguese.*

<p align="center">
  <img src="docs/store/print1.png" width="30%" alt="Biblioteca em pastas">
  <img src="docs/store/print2.png" width="30%" alt="Árvore de aberturas de um jogador">
  <img src="docs/store/print3.png" width="30%" alt="Análise com o Stockfish">
</p>

## Principais recursos

- **Biblioteca em pastas**: partidas de torneios, aberturas e estudos. Importa PGN (colado ou arquivo), estudos do Lichess e coleções do Chess.com.
- **Partidas de um jogador** (um adversário, alguém para estudar ou você mesmo): digite o usuário do Chess.com ou do Lichess, ou o jogador FIDE. O app baixa as partidas dele em segundo plano, inclusive as presenciais (transmissões do Lichess e chess-results), e monta a árvore do que ele joga, com filtros por cor, ritmo, período e rating.
- **Analise e estude**: Stockfish 19 no próprio celular, explorador de aberturas (mestres, Lichess, tablebase), variantes, comentários e anotações no estilo do Lichess.
- **Modo Editar** salva tudo automaticamente; **modo Analisar** é rascunho até você salvar.
- **Exportar**: PGN (partida, pasta ou biblioteca inteira), backup que recria as pastas (também automático, toda semana) e envio para estudos do Lichess.
- Gratuito, sem anúncios, código aberto. Seus dados ficam no seu celular ([política de privacidade](https://gustavoksbr.github.io/rookcase/privacy.html)).

## Usar no navegador (PC ou qualquer aparelho)

**[rookcase.vercel.app](https://rookcase.vercel.app)**: a mesma biblioteca, o tabuleiro, a árvore, o Stockfish e os downloads de jogadores (Lichess, Chess.com e FIDE), sem instalar nada. As partidas ficam salvas no próprio navegador; use **Ajustes › Backup** para baixar uma cópia de vez em quando, porque limpar os dados do navegador apaga a biblioteca.

- Precisa de navegador recente (Chrome/Edge 119+, Firefox 120+, Safari 18.2+): o app roda em WebAssembly.
- Na web o motor é o Stockfish 19 lite (um núcleo) e os downloads só rodam com a aba aberta.
- No PC, setas ← → andam pelos lances, ↑ ↓ vão ao início e ao fim, F vira o tabuleiro e o clique direito abre o menu de uma pasta ou partida.

## Instalar no celular

**Google Play**: [Rookcase](https://play.google.com/store/apps/details?id=com.rookcase). Por enquanto em teste fechado; o link só abre para quem está na lista de testadores.

**GitHub (Rookcase Dev)**: as versões novas saem aqui primeiro. O app se chama "Rookcase Dev" e instala ao lado do da Play Store, com dados separados (para passar as partidas de um para o outro, use o backup .pgn). Baixe o `rookcase.apk` da [última release](../../releases/latest) e abra no Android (permita "instalar apps desconhecidos" se o celular pedir). Novas versões instalam por cima, sem perder os dados. Também dá para acompanhar as versões pelo [Obtainium](https://github.com/ImranR98/Obtainium) com o endereço deste repositório.

## Como é feito

App Flutter usando as bibliotecas de código aberto do Lichess:
[chessground](https://github.com/lichess-org/flutter-chessground) (tabuleiro),
[dartchess](https://github.com/lichess-org/dartchess) (regras e PGN),
[multistockfish](https://github.com/lichess-org/dart-multistockfish) (Stockfish) e a
[base de aberturas](https://github.com/lichess-org/chess-openings). Os dados ficam em SQLite no celular.

O APK é gerado pelo GitHub Actions (`.github/workflows/android.yml`) a cada push na `main`. O projeto Android é criado no CI com `flutter create` e ajustado por `tool/patch_android.py`.

Para rodar localmente: `flutter create --platforms=android --org com.gustavoksbr --project-name chess_bookcase . && python3 tool/patch_android.py && flutter run`.

## Licença

GPL-3.0 (mesma licença do chessground, dartchess e Stockfish).
