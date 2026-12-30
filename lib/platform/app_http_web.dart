import 'dart:convert';

import 'package:http/browser_client.dart';
import 'package:http/http.dart' as http;

import 'web_config.dart';

/// Roda o app com um cliente HTTP que manda chess-results e FIDE pelo intermediário.
/// Todo `http.Client()` e `http.get(...)` dentro da zona usa este cliente.
R withAppHttp<R>(R Function() body) => http.runWithClient(body, () => _ProxyClient(BrowserClient()));

class _ProxyClient extends http.BaseClient {
  _ProxyClient(this._inner);
  final http.Client _inner;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    if (!kProxiedHosts.hasMatch(request.url.host)) return _inner.send(request);
    final body = await request.finalize().toBytes();
    final req = http.Request('POST', Uri.base.resolve(kProxyPath).replace(queryParameters: {'url': '${request.url}'}))
      ..headers.addAll({
        'x-method': request.method,
        // Cookie, User-Agent, Referer...: o navegador não deixa mandar, o intermediário manda
        'x-headers': jsonEncode({
          for (final e in request.headers.entries)
            if (e.key.toLowerCase() != 'content-type') e.key: e.value
        }),
        if (request.headers['content-type'] != null) 'content-type': request.headers['content-type']!,
        if (request.headers['Content-Type'] != null) 'content-type': request.headers['Content-Type']!,
      })
      ..bodyBytes = body;
    final res = await _inner.send(req);
    final h = res.headers;
    final status = int.tryParse(h['x-status'] ?? '') ?? res.statusCode;
    return http.StreamedResponse(
      res.stream,
      status,
      request: request,
      headers: {
        if (h['content-type'] != null) 'content-type': h['content-type']!,
        if (h['x-location'] != null) 'location': h['x-location']!,
        if (h['x-set-cookie'] != null) 'set-cookie': h['x-set-cookie']!,
      },
    );
  }

  @override
  void close() => _inner.close();
}
