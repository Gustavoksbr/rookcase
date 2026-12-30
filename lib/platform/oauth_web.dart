import 'dart:js_interop';

import 'package:web/web.dart' as web;

String oauthRedirect(String native) => '${Uri.base.origin}/oauth.html';

bool _listening = false;

/// A janela do login (oauth.html) manda o endereço completo com o código.
void listenOAuth(bool Function(String url) handle) {
  if (_listening) return;
  _listening = true;
  web.window.addEventListener(
      'message',
      ((web.MessageEvent e) {
        if (e.origin != Uri.base.origin) return;
        final d = e.data;
        if (d != null && d.isA<JSString>()) handle((d as JSString).toDart);
      }).toJS);
}

Future<bool> openOAuth(Uri url) async =>
    web.window.open(url.toString(), 'lichess_login', 'width=520,height=720') != null;
