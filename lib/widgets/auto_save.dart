import 'dart:async';

import 'package:flutter/material.dart';

import '../i18n.dart';
import '../theme.dart';

/// Salva sozinho enquanto o usuário edita: cada mudança de texto ou de escolha (setState)
/// marca a tela como alterada e grava ~0,6 s depois da última. Ao sair, grava o que faltar.
mixin AutoSave<T extends StatefulWidget> on State<T> {
  Timer? _timer;
  bool _dirty = false;
  bool _saving = false;
  final _lastText = <TextEditingController, String>{};

  /// Grava o estado atual da tela.
  Future<void> autoWrite();

  /// Liga os campos de texto ao salvamento (chamar no initState).
  void watchFields(List<TextEditingController> fields) {
    for (final c in fields) {
      _lastText[c] = c.text;
      c.addListener(() {
        // o controlador também avisa quando só muda o cursor
        if (c.text == _lastText[c]) return;
        _lastText[c] = c.text;
        markDirty();
      });
    }
  }

  void markDirty() {
    _dirty = true;
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 600), flushSave);
  }

  /// Grava agora, se houver algo pendente.
  Future<void> flushSave() async {
    _timer?.cancel();
    _timer = null;
    if (!_dirty || _saving) return;
    _dirty = false;
    _saving = true;
    try {
      await autoWrite();
    } finally {
      _saving = false;
    }
    if (_dirty) markDirty(); // mudou de novo enquanto gravava
  }

  /// setState que conta como edição.
  @override
  void setState(VoidCallback fn) {
    super.setState(fn);
    markDirty();
  }

  /// setState que NÃO conta como edição (dados carregados, avisos).
  void setStateQuiet(VoidCallback fn) => super.setState(fn);

  @override
  void dispose() {
    _timer?.cancel();
    if (_dirty) autoWrite();
    super.dispose();
  }
}

/// Aviso discreto na barra do topo: "Salvo automaticamente".
class AutoSaveBadge extends StatelessWidget {
  const AutoSaveBadge({super.key});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(right: 14),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.cloud_done_outlined, size: 16, color: AppColors.textMuted),
          const SizedBox(width: 4),
          Text(tr('Salvo automaticamente'), style: const TextStyle(fontSize: 12, color: AppColors.textMuted)),
        ]),
      );
}
