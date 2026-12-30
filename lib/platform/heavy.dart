import 'dart:isolate';

import 'package:flutter/foundation.dart';

/// Conta pesada fora da tela: num isolate no celular; na web (sem isolates) na hora,
/// depois de devolver o controle ao navegador.
Future<R> heavy<R>(R Function() f) => kIsWeb ? Future(f) : Isolate.run(f);
