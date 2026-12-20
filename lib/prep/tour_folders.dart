import '../chess/pgn_io.dart';
import '../db/library_db.dart';
import '../db/models.dart';
import 'opponents.dart';
import 'otb_search.dart';
import 'position_index.dart';
import 'views.dart';

/// Copia as partidas (completas, com os lances) para uma nova subpasta de [parent].
Future<Folder> copyToSubfolder(Folder parent, String name, Iterable<int> ids) async {
  final db = LibraryDb.instance;
  final full = await db.gamesByIds(ids.toList());
  final folder = Folder(parentId: parent.id, name: name);
  await db.insertFolder(folder);
  await db.insertGames([
    for (final g in full)
      g.copy()
        ..id = null
        ..uid = ''
        ..folderId = folder.id
        ..createdAt = DateTime.now().millisecondsSinceEpoch
        ..openedAt = 0
  ]);
  PositionIndexer.instance.catchUp();
  return folder;
}

/// Partidas da fonte FIDE que são deste torneio: pelas partidas guardadas no último
/// download; se o torneio ainda não as tem, pelo nome do torneio (Event).
Future<List<GameRecord>> gamesOfTour(Folder source, FoundTour t) async {
  final games = await LibraryDb.instance.gamesDeep(source.id!);
  if (t.keys.isNotEmpty) {
    final ks = t.keys.toSet();
    final r = games.where((g) => ks.contains(crossKey(exportPgn(g)))).toList();
    if (r.isNotEmpty) return r;
  }
  final n = normName(t.name);
  if (n.isEmpty) return [];
  return games.where((g) {
    final e = normName(g.event);
    return e.isNotEmpty && (e == n || (e.length >= 6 && n.contains(e)) || (n.length >= 6 && e.contains(n)));
  }).toList();
}

/// Partidas presenciais (FIDE) do jogador agrupadas pelo torneio (Event), do mais recente.
Future<List<(String, List<GameRecord>)>> otbGamesByEvent(Folder opponent) async {
  final folders = {for (final x in await LibraryDb.instance.allFolders()) x.id!: x};
  final by = <String, List<GameRecord>>{};
  for (final g in await treeGames(opponent, folders, light: true)) {
    if (siteOfGame(g, folders) != 'otb' || g.event.trim().isEmpty) continue;
    (by[g.event.trim()] ??= []).add(g);
  }
  String last(List<GameRecord> l) => l.map((g) => g.date).fold('', (a, b) => b.compareTo(a) > 0 ? b : a);
  return [for (final e in by.entries) (e.key, e.value)]..sort((a, b) => last(b.$2).compareTo(last(a.$2)));
}

/// Uma subpasta por torneio dentro da pasta "Torneios" do jogador. Torneios que já
/// têm subpasta com o mesmo nome ficam como estão. Devolve quantas subpastas criou.
Future<int> splitByTournament(Folder opponent, String parentName) async {
  final db = LibraryDb.instance;
  final all = await db.allFolders();
  var parent = all.where((f) => f.parentId == opponent.id && f.name == parentName && f.kind.isEmpty).firstOrNull;
  if (parent == null) {
    parent = Folder(parentId: opponent.id, name: parentName);
    await db.insertFolder(parent);
  }
  final have = {for (final f in all) if (f.parentId == parent.id) f.name};
  var n = 0;
  for (final (event, games) in await otbGamesByEvent(opponent)) {
    if (have.contains(event)) continue;
    await copyToSubfolder(parent, event, [for (final g in games) g.id!]);
    n++;
  }
  return n;
}
