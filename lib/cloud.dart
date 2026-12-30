import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'db/library_db.dart';
import 'library_actions.dart' show gamesPgnText, importPgnText;
import 'lichess_export.dart' show kAppId;
import 'platform/web_config.dart';
import 'updater.dart' show kStore;

/// Backup na nuvem (opcional), no Supabase: login com Google e um arquivo .pgn por conta
/// (backups/<id da conta>/rookcase.pgn), que só a própria conta lê. Sem login, nada sai do
/// aparelho. A versão da Play Store ainda não tem (a declaração de dados diz que o app não
/// coleta nada).
class Cloud {
  Cloud._();
  static final instance = Cloud._();

  static const _bucket = 'backups';
  static const _file = 'rookcase.pgn';

  bool get available => kStore != 'play';
  bool _ready = false;

  Future<void> init() async {
    if (!available) return;
    try {
      await Supabase.initialize(
        url: kSupabaseUrl,
        anonKey: kSupabasePublishable,
        // no celular a volta do login é tratada pelo app (onGenerateRoute); na web, pela página
        authOptions: const FlutterAuthClientOptions(detectSessionInUri: kIsWeb),
      );
      _ready = true;
    } catch (_) {
      _ready = false;
    }
  }

  SupabaseClient? get _c => _ready ? Supabase.instance.client : null;

  User? get user => _c?.auth.currentUser;

  Stream<AuthState> get changes => _c?.auth.onAuthStateChange ?? const Stream.empty();

  /// Abre o login do Google (no celular, no navegador; na web, na própria página).
  Future<void> signIn() async {
    final c = _c;
    if (c == null) throw Exception('nuvem indisponível');
    await c.auth.signInWithOAuth(
      OAuthProvider.google,
      redirectTo: kIsWeb ? Uri.base.origin : '$kAppId://login-callback',
    );
  }

  /// Volta do login no celular: com.rookcase(.dev)://login-callback?code=…
  bool handleCallback(String route) {
    final c = _c;
    if (c == null || !route.startsWith('/?') || !route.contains('code=')) return false;
    c.auth.getSessionFromUrl(Uri.parse('$kAppId://login-callback$route')).then((_) {}, onError: (_) {});
    return true;
  }

  Future<void> signOut() async => _c?.auth.signOut();

  String get _path => '${user!.id}/$_file';

  /// Quando foi o último backup na nuvem (null = nenhum).
  Future<DateTime?> lastBackup() async {
    final c = _c;
    if (c == null || user == null) return null;
    final list = await c.storage.from(_bucket).list(path: user!.id);
    final f = list.where((o) => o.name == _file).firstOrNull;
    final t = f?.updatedAt ?? f?.createdAt;
    return t == null ? null : DateTime.tryParse(t)?.toLocal();
  }

  /// Envia a biblioteca inteira (com as pastas). Devolve quantas partidas.
  Future<int> upload() async {
    final c = _c!;
    final games = await LibraryDb.instance.allGames();
    final text = await gamesPgnText(games, keepFolders: true);
    await c.storage.from(_bucket).uploadBinary(
          _path,
          Uint8List.fromList(utf8.encode(text)),
          fileOptions: const FileOptions(upsert: true, contentType: 'application/x-chess-pgn'),
        );
    return games.length;
  }

  /// Baixa o backup e importa (partidas que já existem ficam como estão).
  Future<int> restore() async {
    final c = _c!;
    final bytes = await c.storage.from(_bucket).download(_path);
    final ids = await importPgnText(utf8.decode(bytes, allowMalformed: true), null);
    return ids.length;
  }
}
