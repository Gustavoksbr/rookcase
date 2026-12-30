import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'db/library_db.dart';
import 'library_actions.dart' show gamesPgnText;
import 'package:flutter/foundation.dart' show kIsWeb;

/// Backup automático: uma vez por semana, um .pgn com toda a biblioteca (com as pastas)
/// em Download/Rookcase. Fica fora do app, então sobrevive a desinstalar. Guarda os 4 últimos.
class AutoBackup {
  AutoBackup._();
  static const _ch = MethodChannel('rookcase/downloads');
  static const folder = 'Rookcase';
  static const prefix = 'rookcase-auto-';
  static const keep = 4;
  static const _every = Duration(days: 7);

  static Future<bool> enabled() async => (await SharedPreferences.getInstance()).getBool('auto_backup') ?? true;

  static Future<void> setEnabled(bool v) async => (await SharedPreferences.getInstance()).setBool('auto_backup', v);

  /// Quando foi o último (0 = nunca).
  static Future<int> last() async => (await SharedPreferences.getInstance()).getInt('auto_backup_last') ?? 0;

  /// Faz o backup se estiver ligado e já passou uma semana.
  static Future<void> maybeRun() async {
    try {
      if (kIsWeb || !Platform.isAndroid || !await enabled()) return;
      final now = DateTime.now().millisecondsSinceEpoch;
      if (now - await last() < _every.inMilliseconds) return;
      await runNow();
    } catch (_) {
      // sem backup desta vez; tenta de novo na próxima abertura
    }
  }

  /// Grava agora. Devolve onde ficou (null se não deu: Android antigo ou biblioteca vazia).
  static Future<String?> runNow() async {
    final games = await LibraryDb.instance.allGames();
    if (games.isEmpty) return null;
    final text = await gamesPgnText(games, keepFolders: true);
    final d = DateTime.now();
    String two(int n) => n.toString().padLeft(2, '0');
    final where = await _ch.invokeMethod<String>('save', {
      'name': '$prefix${d.year}-${two(d.month)}-${two(d.day)}.pgn',
      'bytes': Uint8List.fromList(utf8.encode(text)),
      'folder': folder,
    });
    if (where == null) return null;
    await _ch.invokeMethod('prune', {'folder': folder, 'prefix': prefix, 'keep': keep});
    await (await SharedPreferences.getInstance()).setInt('auto_backup_last', d.millisecondsSinceEpoch);
    return where;
  }
}
