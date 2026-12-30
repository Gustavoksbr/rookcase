// Cliente HTTP do app: no celular é o padrão; na web, os sites sem CORS passam pelo
// intermediário (ver web_config.dart).
export 'app_http_io.dart' if (dart.library.js_interop) 'app_http_web.dart';
