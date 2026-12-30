// Banco SQLite: no celular, o sqflite normal; na web, SQLite em WebAssembly salvo no
// próprio navegador (IndexedDB).
export 'db_factory_io.dart' if (dart.library.js_interop) 'db_factory_web.dart';
