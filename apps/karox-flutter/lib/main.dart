import 'dart:io';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:window_manager/window_manager.dart';
import 'core/theme.dart';
import 'providers/task_provider.dart';
import 'views/downloads_screen.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  if (Platform.isWindows || Platform.isLinux || Platform.isMacOS) {
    await windowManager.ensureInitialized();

    const windowOptions = WindowOptions(
      size: Size(1100, 720),
      minimumSize: Size(880, 560),
      center: true,
      backgroundColor: Colors.transparent,
      skipTaskbar: false,
      title: 'KAROX - Modern Cross-Platform Download Manager',
    );

    windowManager.waitUntilReadyToShow(windowOptions, () async {
      await windowManager.show();
      await windowManager.focus();
    });
  }

  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => TaskProvider()),
      ],
      child: const KaroxApp(),
    ),
  );
}

class KaroxApp extends StatelessWidget {
  const KaroxApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'KAROX',
      debugShowCheckedModeBanner: false,
      theme: KaroxTheme.darkTheme,
      home: const DownloadsScreen(),
    );
  }
}
