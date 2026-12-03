import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_io.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';

void main() {
  test('notebooks, sections, pages, subpages, favourites, trash & restore', () async {
    final tmp = await Directory.systemTemp.createTemp('slop_ws_test_');
    addTearDown(() => tmp.delete(recursive: true));

    final ws = WorkspaceStore(storage: IoPlatformStorage(rootDirectory: tmp));
    await ws.load();
    // Website buildSeedState: a fresh install starts with no notebooks.
    expect(ws.activeNotebooks, isEmpty);

    final nb = await ws.createNotebook('AC116 Accounting', courseCode: 'AC116');
    await ws.toggleFavouriteNotebook(nb.id);
    expect(ws.notebookById(nb.id)?.isFavourite, isTrue);

    final sec = await ws.createSection(nb.id, 'Lectures');
    final parent = await ws.createPage(nb.id, sec.id, 'Chapter 1');
    final sub = await ws.createPage(
      nb.id,
      sec.id,
      'Worked Example',
      parentPageId: parent.id,
    );
    expect(ws.pageById(sub.id)?.parentPageId, parent.id);

    // Soft-delete removes from activePages / Recent Pages and puts in Recycle Bin
    await ws.deletePage(sub.id);
    expect(ws.activePages.any((p) => p.id == sub.id), isFalse);
    expect(ws.deletedPages.any((p) => p.id == sub.id), isTrue);

    // Restore brings it back
    await ws.restorePage(sub.id);
    expect(ws.activePages.any((p) => p.id == sub.id), isTrue);
    expect(ws.deletedPages.any((p) => p.id == sub.id), isFalse);

    // Viewport & ink persist across reopen
    final payload = await ws.loadPagePayload(parent.id);
    payload.inkDoc.beginStroke(
      pageIndex: 0,
      point: const InkPoint(x: 0.2, y: 0.3, pressure: 0.7, tilt: 0),
    );
    payload.inkDoc.appendPoint(
      const InkPoint(x: 0.4, y: 0.5, pressure: 0.8, tilt: 0),
    );
    payload.inkDoc.endStroke();
    await ws.savePagePayload(parent.id);
    await ws.saveViewport(
      parent.id,
      const PersistedViewport(
        tx: -120,
        ty: -840,
        scale: 1.25,
        worldY: 672,
        updatedAtMs: 123456,
      ),
    );

    final reopened = WorkspaceStore(
      storage: IoPlatformStorage(rootDirectory: tmp),
    );
    await reopened.load();
    final reloadedPage = reopened.pageById(parent.id);
    expect(reloadedPage?.lastViewport?.scale, 1.25);
    expect(reloadedPage?.lastViewport?.ty, -840);
    final reloadedPayload = await reopened.loadPagePayload(parent.id);
    expect(reloadedPayload.inkDoc.totalStrokeCount, 1);
  });

  test('TodoStore enforces dated-only notifications and urgent flags', () async {
    final tmp = await Directory.systemTemp.createTemp('slop_todo_test_');
    addTearDown(() => tmp.delete(recursive: true));

    final todos = TodoStore(storage: IoPlatformStorage(rootDirectory: tmp));
    await todos.load();

    await todos.addTodo('Undated urgent task', urgent: true);
    expect(todos.dueNotificationItems, isEmpty);

    await todos.addTodo(
      'Dated review task',
      dueDateIso: '2020-01-01',
    );
    expect(todos.dueNotificationItems.length, 1);
  });
}
