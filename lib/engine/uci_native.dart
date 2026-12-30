import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:multistockfish/multistockfish.dart';
import 'package:path_provider/path_provider.dart';

/// Um motor rodando: recebe comandos UCI e devolve as linhas pelo onStdout.
class UciProcess {
  UciProcess._(this._sf);
  final Stockfish _sf;

  set stdin(String cmd) => _sf.stdin = cmd;
  Future<void> dispose() => _sf.dispose();

  /// A versão completa usa a rede neural baixada à parte; a lite já vem embutida.
  static Future<UciProcess> start({required bool full, required void Function(String) onStdout}) async {
    if (full) {
      final file = await nnueFile();
      if (!await file.exists()) {
        throw Exception('Baixe a rede neural completa em Ajustes › Motor, ou use a versão lite.');
      }
      return UciProcess._(await Stockfish.create(
        flavor: StockfishFlavor.latestNoNNUE,
        nnuePath: file.path,
        onStdout: onStdout,
      ));
    }
    return UciProcess._(await Stockfish.create(flavor: StockfishFlavor.light, onStdout: onStdout));
  }
}

/// A rede neural completa existe neste aparelho (na web, não).
const kNnueSupported = true;
final nnueUrl = Uri.parse('https://lichess1.org/assets/lifat/nnue/${Stockfish.latestNNUE}');

Future<File> nnueFile() async {
  final dir = await getApplicationSupportDirectory();
  return File('${dir.path}/${Stockfish.latestNNUE}');
}

Future<bool> nnueExists() async => (await nnueFile()).exists();

Future<void> nnueDelete() async {
  final f = await nnueFile();
  if (await f.exists()) await f.delete();
}

/// Baixa a rede neural, avisando o progresso (0–1).
Future<void> nnueDownload(void Function(double) onProgress) async {
  final target = await nnueFile();
  final tmp = File('${target.path}.part');
  final client = http.Client();
  try {
    final res = await client.send(http.Request('GET', nnueUrl));
    if (res.statusCode != 200) throw Exception('HTTP ${res.statusCode}');
    final total = res.contentLength ?? 73087040;
    var received = 0;
    final sink = tmp.openWrite();
    await for (final chunk in res.stream) {
      sink.add(chunk);
      received += chunk.length;
      onProgress(received / total);
    }
    await sink.close();
    await tmp.rename(target.path);
  } catch (_) {
    if (await tmp.exists()) await tmp.delete();
    rethrow;
  } finally {
    client.close();
  }
}
