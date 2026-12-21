// "Pular este torneio" no meio do download (relato: o torneio pulado voltava sozinho).
// Jogador de verdade: Tiago Oliveira da Silva (FIDE 44747209), só a fonte FIDE.
//
// 1. cria o jogador e começa a baixar;
// 2. quando a lista do chess-results aparece, pula um torneio que ainda está na fila;
// 3. espera o download acabar (ou até 9 min) e confere que o torneio continua pulado,
//    não foi aberto (sem partidas dele) e que a tela Torneios mostra "pulado".
import 'package:chess_bookcase/chess/openings.dart';
import 'package:chess_bookcase/db/library_db.dart';
import 'package:chess_bookcase/i18n.dart';
import 'package:chess_bookcase/main.dart';
import 'package:chess_bookcase/prep/opponents.dart';
import 'package:chess_bookcase/prep/otb.dart';
import 'package:chess_bookcase/prep/prep_filter.dart';
import 'package:chess_bookcase/settings.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;

// ignore: avoid_print
void log(String s) => print('[pular] $s');

Future<void> settle(WidgetTester t, [double seconds = 1]) async {
  for (var i = 0; i < (seconds * 10).ceil(); i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('pular torneio no meio do download', (tester) async {
    final problems = <String>[];
    await AppSettings.instance.load();
    await Openings.instance.load();
    AppSettings.instance.lang = 'pt';
    AppSettings.instance.welcomed = true;
    AppSettings.instance.engineOnOpen = false;
    setLang('pt');
    await binding.convertFlutterSurfaceToImage();
    final db = LibraryDb.instance;

    // o chess-results responde daqui? (no CI o download deu "sem conexão")
    for (final u in ['https://chess-results.com/SpielerSuche.aspx?lan=1', 'https://s1.chess-results.com/SpielerSuche.aspx?lan=1', 'https://lichess.org/api/status']) {
      try {
        final r = await http.get(Uri.parse(u)).timeout(const Duration(seconds: 20));
        log('REDE $u -> ${r.statusCode} (${r.body.length} bytes)');
      } catch (e) {
        log('REDE $u -> ERRO ${e.runtimeType}: $e');
      }
    }

    final opp = await createOpponent(null, 'Tiago');
    final src = await addOtbSource(
        opp, FidePlayer(id: 44747209, name: 'Oliveira Da Silva, Tiago', federation: 'BRA'), PrepFilter());
    await tester.pumpWidget(const ChessBookcaseApp());
    await settle(tester, 2);

    final sw = Stopwatch()..start();
    PrepDownloads.instance.start(opp);

    // espera a lista do chess-results e pula um torneio que ainda está na fila
    String? skipped;
    String skippedName = '';
    var lastMsg = '';
    while (skipped == null && sw.elapsed < const Duration(minutes: 8)) {
      await tester.pump(const Duration(seconds: 1));
      final st = PrepDownloads.instance.stateOf(opp.id!);
      final msg = '${st?.running} ${st?.message} ${st?.errors}';
      if (msg != lastMsg) {
        lastMsg = msg;
        log('${sw.elapsed.inSeconds}s: $msg');
      }
      final f = await db.folder(src.id!);
      if (!(st?.running ?? false) && sw.elapsed > const Duration(seconds: 20)) {
        log('o download parou antes de aparecer a lista; torneios: ${otbFound(f!).length}; '
            'erros: ${folderMeta(f)['auto_errors']}');
        break;
      }
      final queued = otbFound(f!).where((t) => t.source == 'chess-results' && t.status.isEmpty && !t.isJunk).toList()
        ..sort((a, b) => a.date.compareTo(b.date)); // o mais antigo: é aberto por último
      if (queued.length >= 2) {
        skipped = queued.first.key;
        skippedName = queued.first.name;
        await setTourSkipped(src.id!, skipped, true);
        log('PULADO aos ${sw.elapsed.inSeconds} s: $skippedName ($skipped); na fila: ${queued.length}');
      }
    }
    if (skipped == null) {
      problems.add('a lista do chess-results não apareceu (veja o log)');
    } else {
      while (PrepDownloads.instance.isRunning(opp.id!) && sw.elapsed < const Duration(minutes: 11)) {
        await tester.pump(const Duration(seconds: 1));
      }
      final running = PrepDownloads.instance.isRunning(opp.id!);
      log('DOWNLOAD ${running ? 'ainda rodando' : 'terminou'} em ${sw.elapsed.inSeconds} s; '
          'erros: ${PrepDownloads.instance.stateOf(opp.id!)?.errors}');
      if (running) PrepDownloads.instance.pause(opp.id!);
      await settle(tester, 3);

      final f = (await db.folder(src.id!))!;
      final all = otbFound(f);
      final t = all.where((x) => x.key == skipped).firstOrNull;
      log('TORNEIOS: ${all.length}; com partidas: ${all.where((x) => x.games > 0).length}; '
          'pulado agora: status="${t?.status}" partidas=${t?.games}');
      for (final x in all) {
        log('  ${x.key} ${x.date} "${x.name}" status=${x.status} partidas=${x.games}');
      }
      if (!skippedTours(f).contains(skipped)) problems.add('o torneio pulado voltou (não está mais na lista de pulados)');
      if (t != null && t.status.isNotEmpty && t.status != 'junk:pulado') {
        problems.add('o torneio pulado foi aberto mesmo assim (status ${t.status})');
      }
      if ((t?.games ?? 0) > 0) problems.add('o torneio pulado tem ${t!.games} partida(s) baixadas depois de pular');

      // a tela Torneios: o torneio aparece como "pulado"
      await tester.tap(find.text('Biblioteca').hitTestable().first);
      await settle(tester, 1);
      final tiago = find.text('Tiago').hitTestable();
      if (tiago.evaluate().isNotEmpty) {
        await tester.tap(tiago.first);
        await settle(tester, 2);
        final fide = find.textContaining('FIDE (44747209)').hitTestable();
        if (fide.evaluate().isNotEmpty) {
          await tester.tap(fide.first);
          await settle(tester, 2);
          final tours = find.textContaining('Torneios').hitTestable();
          if (tours.evaluate().isNotEmpty) {
            await tester.tap(tours.first);
            await settle(tester, 3);
            try {
              await tester.scrollUntilVisible(find.textContaining('pulado'), 400,
                  scrollable: find.byType(Scrollable).first, maxScrolls: 40);
            } catch (_) {}
            await settle(tester, 1);
            await binding.takeScreenshot('pular_torneios');
            if (find.textContaining('pulado').evaluate().isEmpty) problems.add('a tela Torneios não mostra "pulado"');
          } else {
            log('botão Torneios não encontrado');
          }
        }
      }
    }
    log('PROBLEMAS: ${problems.isEmpty ? 'nenhum' : problems.join(' | ')}');
    expect(problems, isEmpty, reason: problems.join('\n'));
  }, timeout: const Timeout(Duration(minutes: 14)));
}
