import 'package:flutter/material.dart';

import '../i18n.dart';

/// Larguras do layout: celular (o de sempre), e PC/tablet deitado (navegação lateral,
/// conteúdo em coluna centralizada).
const kWideWidth = 900.0;
const kRailExtendedWidth = 1200.0;

/// Largura máxima das telas de lista e formulário no PC (biblioteca, pastas, ajustes).
const kContentMaxWidth = 960.0;

bool isWide(BuildContext context) => MediaQuery.sizeOf(context).width >= kWideWidth;

/// Botão "+" das listas: no PC vira "Adicionar", com texto (o "+" sozinho ficava perdido).
Widget addFab(BuildContext context, {required VoidCallback onPressed, Object? heroTag}) {
  final tip = tr('Nova pasta ou partida');
  if (isWide(context)) {
    return FloatingActionButton.extended(
      heroTag: heroTag,
      tooltip: tip,
      onPressed: onPressed,
      icon: const Icon(Icons.add),
      label: Text(tr('Adicionar')),
    );
  }
  return FloatingActionButton(heroTag: heroTag, tooltip: tip, onPressed: onPressed, child: const Icon(Icons.add, size: 28));
}
