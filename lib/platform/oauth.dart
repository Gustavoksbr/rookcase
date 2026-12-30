// Login do Lichess: no celular volta para o app pelo esquema com.rookcase://; na web, uma
// janela abre o Lichess e a página oauth.html devolve o endereço por postMessage.
export 'oauth_io.dart' if (dart.library.js_interop) 'oauth_web.dart';
