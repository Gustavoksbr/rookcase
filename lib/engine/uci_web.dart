import 'dart:js_interop';

import 'package:web/web.dart' as web;

/// Stockfish 19 lite (WebAssembly, um núcleo) num Web Worker: fala UCI por postMessage.
class UciProcess {
  UciProcess._(this._w);
  final web.Worker _w;

  set stdin(String cmd) => _w.postMessage(cmd.toJS);

  Future<void> dispose() async => _w.terminate();

  static Future<UciProcess> start({required bool full, required void Function(String) onStdout}) async {
    final w = web.Worker('stockfish/stockfish-19-lite-single.js'.toJS);
    w.onmessage = ((web.MessageEvent e) {
      final d = e.data;
      if (d.isA<JSString>()) {
        for (final line in (d as JSString).toDart.split('\n')) {
          if (line.isNotEmpty) onStdout(line);
        }
      }
    }).toJS;
    w.postMessage('uci'.toJS);
    return UciProcess._(w);
  }
}

/// Na web não há a rede neural completa (70 MB): sempre a versão lite.
const kNnueSupported = false;
final nnueUrl = Uri.parse('https://lichess.org');

Future<bool> nnueExists() async => false;
Future<void> nnueDelete() async {}
Future<void> nnueDownload(void Function(double) onProgress) async =>
    throw Exception('A rede neural completa não está disponível na versão web.');
