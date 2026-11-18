import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/theme.dart';
import 'providers/task_provider.dart';
import 'views/karox_shell.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    ChangeNotifierProvider(
      create: (_) => TaskProvider(),
      child: const KaroxApp(),
    ),
  );
}

class KaroxApp extends StatelessWidget {
  const KaroxApp({super.key});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    return MaterialApp(
      title: 'KAROX',
      debugShowCheckedModeBanner: false,
      theme: KaroxTheme.lightTheme,
      darkTheme: KaroxTheme.darkTheme,
      themeMode: provider.themeMode,
      builder: (context, child) => Directionality(
        textDirection: provider.textDirection,
        child: child ?? const SizedBox.shrink(),
      ),
      home: const KaroxShell(),
    );
  }
}
