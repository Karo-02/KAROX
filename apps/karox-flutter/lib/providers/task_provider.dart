import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import '../core/ffi_bindings.dart';
import '../models/task.dart';

class TaskProvider extends ChangeNotifier {
  final KaroxCoreBindings _core = KaroxCoreBindings.instance;
  CoreSnapshot _snapshot = const CoreSnapshot(
    queues: [
      DownloadQueue(id: 'main', name: 'Main queue', icon: 'bolt'),
      DownloadQueue(id: 'sync', name: 'Sync', icon: 'inbox'),
    ],
  );
  final List<int> _speedHistory = List<int>.filled(48, 0, growable: true);
  Timer? _pollTimer;
  String _searchQuery = '';
  bool _initialized = false;

  TaskProvider({bool enablePolling = true}) {
    _bootstrap(enablePolling);
  }

  CoreSnapshot get snapshot => _snapshot;
  List<DownloadTask> get tasks => _snapshot.tasks;
  List<DownloadQueue> get queues => _snapshot.queues;
  CoreSettings get settings => _snapshot.settings;
  List<int> get speedHistory => List.unmodifiable(_speedHistory);
  int get totalDownloadSpeed => _snapshot.totalDownloadSpeed;
  int get activeCount => _snapshot.activeCount;
  int get waitingCount => _snapshot.waitingCount;
  int get completedCount => _snapshot.completedCount;
  bool get isNativeEngine => _core.isNativeLoaded;
  String get searchQuery => _searchQuery;

  ThemeMode get themeMode {
    switch (settings.theme) {
      case 'light':
        return ThemeMode.light;
      case 'system':
      case 'auto':
        return ThemeMode.system;
      default:
        return ThemeMode.dark;
    }
  }

  TextDirection get textDirection {
    final lang = settings.language.toLowerCase();
    if (lang.startsWith('fa') || lang.startsWith('ar')) {
      return TextDirection.rtl;
    }
    return TextDirection.ltr;
  }

  void setSearchQuery(String query) {
    _searchQuery = query;
    notifyListeners();
  }

  Future<void> _bootstrap(bool enablePolling) async {
    String? dataDir;
    String? defaultSaveDir;
    try {
      final support = await getApplicationSupportDirectory();
      dataDir = support.path;
      if (Platform.isAndroid) {
        final ext = await getExternalStorageDirectory();
        defaultSaveDir = ext != null
            ? '${ext.path}/Downloads'
            : '${(await getApplicationDocumentsDirectory()).path}/Downloads';
      } else if (Platform.isIOS) {
        final docs = await getApplicationDocumentsDirectory();
        defaultSaveDir = docs.path;
      } else {
        final dl = await getDownloadsDirectory();
        defaultSaveDir = dl?.path ?? (await getApplicationDocumentsDirectory()).path;
      }
    } catch (_) {
      // Safe fallback in test environment
      defaultSaveDir = 'Downloads';
    }

    _core.init(dataDir: dataDir, defaultSaveDir: defaultSaveDir);
    _initialized = true;
    refresh();

    if (enablePolling) {
      _pollTimer = Timer.periodic(const Duration(milliseconds: 500), (_) {
        refresh();
      });
    }
  }

  void refresh() {
    if (!_initialized) return;
    _snapshot = _core.getSnapshot();
    _speedHistory.add(_snapshot.totalDownloadSpeed);
    if (_speedHistory.length > 48) {
      _speedHistory.removeAt(0);
    }
    notifyListeners();
  }

  DownloadTask? addTask({
    required List<String> uris,
    String? name,
    String? saveDir,
    String? queueId,
    bool start = true,
    int? totalBytes,
    String? description,
  }) {
    final created = _core.addTask(
      uris: uris,
      name: name,
      saveDir: saveDir,
      queueId: queueId,
      start: start,
      totalBytes: totalBytes,
      description: description,
    );
    refresh();
    return created;
  }

  void pauseTask(String id) {
    _core.pauseTask(id);
    refresh();
  }

  void resumeTask(String id) {
    _core.resumeTask(id);
    refresh();
  }

  void pauseAllTasks() {
    _core.pauseAll();
    refresh();
  }

  void removeTask(String id, {bool deleteFiles = false}) {
    _core.removeTask(id, deleteFiles: deleteFiles);
    refresh();
  }

  int deleteAllCompleted() {
    final count = _core.deleteAllCompleted();
    refresh();
    return count;
  }

  void startQueue(String queueId) {
    _core.startQueue(queueId);
    refresh();
  }

  void pauseQueue(String queueId) {
    _core.pauseQueue(queueId);
    refresh();
  }

  void startAllQueues() {
    _core.startAllQueues();
    refresh();
  }

  void pauseAllQueues() {
    _core.pauseAllQueues();
    refresh();
  }

  DownloadQueue? createQueue({
    required String name,
    String icon = 'inbox',
    int maxConcurrent = 3,
  }) {
    final created = _core.createQueue(
      name: name,
      icon: icon,
      maxConcurrent: maxConcurrent,
    );
    refresh();
    return created;
  }

  void updateQueue(DownloadQueue queue) {
    _core.updateQueue(queue);
    refresh();
  }

  void deleteQueue(String queueId) {
    _core.deleteQueue(queueId);
    refresh();
  }

  void updateSettings(CoreSettings next) {
    _core.updateSettings(next);
    refresh();
  }

  String queueNameFor(String queueId) {
    for (final q in queues) {
      if (q.id == queueId) return q.name;
    }
    return 'Main queue';
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }
}
