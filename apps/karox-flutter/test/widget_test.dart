import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:karox_app/main.dart';
import 'package:karox_app/providers/task_provider.dart';
import 'package:provider/provider.dart';

void main() {
  testWidgets('KAROX renders shell with queue menus and Delete All Completed',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      ChangeNotifierProvider(
        create: (_) => TaskProvider(enablePolling: false),
        child: const KaroxApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('KAROX'), findsOneWidget);
    expect(find.text('All downloads'), findsWidgets);
    expect(find.text('Start Queue'), findsOneWidget);
    expect(find.text('Pause Queue'), findsOneWidget);
    expect(find.text('Delete All Completed'), findsOneWidget);

    // Open Start Queue dropdown and verify Start All + Start Main + Start Sync
    await tester.tap(find.text('Start Queue'));
    await tester.pumpAndSettle();
    expect(find.text('Start All'), findsOneWidget);
    expect(find.text('Start Main'), findsOneWidget);
    expect(find.text('Start Sync'), findsOneWidget);
  });
}
