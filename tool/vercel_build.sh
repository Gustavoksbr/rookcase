#!/usr/bin/env bash
# Build da versão web na Vercel (chamado pelo vercel.json). Baixa o Flutter na mesma versão
# do CI, gera o site em build/web e junta o SQLite (WebAssembly) e o Stockfish web.
set -euo pipefail
FLUTTER_VERSION=3.50.3
if [ ! -x "$HOME/flutter/bin/flutter" ]; then
  git clone -q --depth 1 -b "$FLUTTER_VERSION" https://github.com/flutter/flutter.git "$HOME/flutter"
fi
export PATH="$HOME/flutter/bin:$PATH"
flutter config --no-analytics >/dev/null
flutter --version
# web/ não fica no repositório (como android/): o Flutter gera e o patch ajusta nome e ícones
flutter create --platforms=web --project-name chess_bookcase . >/dev/null
python3 tool/patch_web.py
flutter pub get
python3 tool/patch_dart2js.py
# SQLite em WebAssembly + service worker do sqflite (vão para web/)
dart run sqflite_common_ffi_web:setup --force
# Stockfish 19 lite (um núcleo, 1,8 MB), em web/stockfish/
mkdir -p web/stockfish
npm pack stockfish@19.0.2 --silent >/dev/null
tar xzf stockfish-19.0.2.tgz package/bin/stockfish-19-lite-single.js package/bin/stockfish-19-lite-single.wasm
cp package/bin/stockfish-19-lite-single.* web/stockfish/
rm -rf package stockfish-19.0.2.tgz
# dartchess usa inteiros de 64 bits: só compila em WebAssembly (navegadores de 2024 em diante)
flutter build web --release --wasm --dart-define=STORE=web --no-web-resources-cdn
