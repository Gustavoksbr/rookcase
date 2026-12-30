// Processo UCI do Stockfish: no celular, o plugin multistockfish (nativo); na web, o
// Stockfish 19 lite em WebAssembly num Web Worker (web/stockfish/).
export 'uci_native.dart' if (dart.library.js_interop) 'uci_web.dart';
