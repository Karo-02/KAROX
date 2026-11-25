import 'dart:convert';
import 'dart:ffi';
import 'dart:io';
import 'package:ffi/ffi.dart';
import '../models/task.dart';

typedef _InitC = Int32 Function();
typedef _InitDart = int Function();
typedef _InitDirC = Int32 Function(Pointer<Utf8>);
typedef _InitDirDart = int Function(Pointer<Utf8>);
typedef _GetStrC = Pointer<Utf8> Function();
typedef _GetStrDart = Pointer<Utf8> Function();
typedef _StrToStrC = Pointer<Utf8> Function(Pointer<Utf8>);
typedef _StrToStrDart = Pointer<Utf8> Function(Pointer<Utf8>);
typedef _StrToIntC = Int32 Function(Pointer<Utf8>);
typedef _StrToIntDart = int Function(Pointer<Utf8>);
typedef _RemoveC = Int32 Function(Pointer<Utf8>, Int32);
typedef _RemoveDart = int Function(Pointer<Utf8>, int);
typedef _VoidToIntC = Int32 Function();
typedef _VoidToIntDart = int Function();
typedef _FreeStrC = Void Function(Pointer<Utf8>);
typedef _FreeStrDart = void Function(Pointer<Utf8>);

class KaroxCoreBindings {
  static final KaroxCoreBindings instance = KaroxCoreBindings._internal();

  bool _nativeLoaded = false;
  late final _InitDirDart _initWithDir;
  late final _GetStrDart _getSnapshot;
  late final _StrToStrDart _addTask;
  late final _StrToIntDart _pauseTask;
  late final _StrToIntDart _resumeTask;
  late final _VoidToIntDart _pauseAll;
  late final _RemoveDart _removeTask;
  late final _VoidToIntDart _deleteAllCompleted;
  late final _StrToIntDart _startQueue;
  late final _StrToIntDart _pauseQueue;
  late final _VoidToIntDart _startAllQueues;
  late final _VoidToIntDart _pauseAllQueues;
  late final _StrToStrDart _createQueue;
  late final _StrToIntDart _updateQueue;
  late final _StrToIntDart _deleteQueue;
  late final _StrToStrDart _updateSettings;
  late final _FreeStrDart _freeString;

  // Fallback in-memory state used in widget tests when native FFI is absent
  final List<DownloadTask> _fallbackTasks = [];
  final List<DownloadQueue> _fallbackQueues = [
    const DownloadQueue(id: 'main', name: 'Main queue', icon: 'bolt'),
    const DownloadQueue(id: 'sync', name: 'Sync', icon: 'inbox'),
  ];
  CoreSettings _fallbackSettings = const CoreSettings();
  int _fallbackSeq = 0;

  bool get isNativeLoaded => _nativeLoaded;

  KaroxCoreBindings._internal() {
    try {
      final lib = _openLibrary();
      _initWithDir = lib
          .lookupFunction<_InitDirC, _InitDirDart>('karox_core_init_with_dir');
      _getSnapshot =
          lib.lookupFunction<_GetStrC, _GetStrDart>('karox_core_get_snapshot');
      _addTask =
          lib.lookupFunction<_StrToStrC, _StrToStrDart>('karox_core_add_task');
      _pauseTask = lib
          .lookupFunction<_StrToIntC, _StrToIntDart>('karox_core_pause_task');
      _resumeTask = lib
          .lookupFunction<_StrToIntC, _StrToIntDart>('karox_core_resume_task');
      _pauseAll = lib
          .lookupFunction<_VoidToIntC, _VoidToIntDart>('karox_core_pause_all');
      _removeTask = lib
          .lookupFunction<_RemoveC, _RemoveDart>('karox_core_remove_task');
      _deleteAllCompleted = lib.lookupFunction<_VoidToIntC, _VoidToIntDart>(
          'karox_core_delete_all_completed');
      _startQueue = lib
          .lookupFunction<_StrToIntC, _StrToIntDart>('karox_core_start_queue');
      _pauseQueue = lib
          .lookupFunction<_StrToIntC, _StrToIntDart>('karox_core_pause_queue');
      _startAllQueues = lib.lookupFunction<_VoidToIntC, _VoidToIntDart>(
          'karox_core_start_all_queues');
      _pauseAllQueues = lib.lookupFunction<_VoidToIntC, _VoidToIntDart>(
          'karox_core_pause_all_queues');
      _createQueue = lib.lookupFunction<_StrToStrC, _StrToStrDart>(
          'karox_core_create_queue');
      _updateQueue = lib.lookupFunction<_StrToIntC, _StrToIntDart>(
          'karox_core_update_queue');
      _deleteQueue = lib.lookupFunction<_StrToIntC, _StrToIntDart>(
          'karox_core_delete_queue');
      _updateSettings = lib.lookupFunction<_StrToStrC, _StrToStrDart>(
          'karox_core_update_settings');
      _freeString = lib
          .lookupFunction<_FreeStrC, _FreeStrDart>('karox_core_free_string');
      // Verify init symbol exists
      lib.lookupFunction<_InitC, _InitDart>('karox_core_init');
      _nativeLoaded = true;
    } catch (_) {
      _nativeLoaded = false;
    }
  }

  static DynamicLibrary _openLibrary() {
    if (Platform.isIOS) {
      // Static library linked directly into iOS Runner binary
      try {
        final proc = DynamicLibrary.process();
        proc.lookup('karox_core_init');
        return proc;
      } catch (_) {
        return DynamicLibrary.open('karox_core.framework/karox_core');
      }
    }
    if (Platform.isAndroid || Platform.isLinux) {
      return DynamicLibrary.open('libkarox_core.so');
    }
    if (Platform.isMacOS) {
      try {
        return DynamicLibrary.open('libkarox_core.dylib');
      } catch (_) {
        final exeDir = File(Platform.resolvedExecutable).parent.path;
        return DynamicLibrary.open('$exeDir/../Frameworks/libkarox_core.dylib');
      }
    }
    if (Platform.isWindows) {
      try {
        return DynamicLibrary.open('karox_core.dll');
      } catch (_) {}
      final candidates = [
        'karox_core.dll',
        '../../crates/karox-core/target/release/karox_core.dll',
        '../crates/karox-core/target/release/karox_core.dll',
        'crates/karox-core/target/release/karox_core.dll',
      ];
      for (final p in candidates) {
        if (File(p).existsSync()) {
          return DynamicLibrary.open(p);
        }
      }
      return DynamicLibrary.open('karox_core.dll');
    }
    throw UnsupportedError('Unsupported platform');
  }

  void init({String? dataDir, String? defaultSaveDir}) {
    if (_nativeLoaded) {
      final ptr = (dataDir ?? '').toNativeUtf8();
      _initWithDir(ptr);
      malloc.free(ptr);
      if (defaultSaveDir != null && defaultSaveDir.isNotEmpty) {
        final snap = getSnapshot();
        if (snap.settings.defaultSaveDir.isEmpty ||
            snap.settings.defaultSaveDir == 'Downloads') {
          updateSettings(snap.settings.copyWith(defaultSaveDir: defaultSaveDir));
        }
      }
      return;
    }
    if (defaultSaveDir != null && defaultSaveDir.isNotEmpty) {
      _fallbackSettings =
          _fallbackSettings.copyWith(defaultSaveDir: defaultSaveDir);
    }
  }

  CoreSnapshot getSnapshot() {
    if (!_nativeLoaded) {
      final active = _fallbackTasks
          .where((t) => t.status == TaskStatus.downloading)
          .length;
      final waiting = _fallbackTasks
          .where((t) =>
              t.status == TaskStatus.queued || t.status == TaskStatus.paused)
          .length;
      final completed = _fallbackTasks
          .where((t) => t.status == TaskStatus.completed)
          .length;
      return CoreSnapshot(
        tasks: List.unmodifiable(_fallbackTasks),
        queues: List.unmodifiable(_fallbackQueues),
        settings: _fallbackSettings,
        totalDownloadSpeed: _fallbackTasks.fold(0, (s, t) => s + t.downloadSpeed),
        activeCount: active,
        waitingCount: waiting,
        completedCount: completed,
      );
    }
    final ptr = _getSnapshot();
    if (ptr.address == 0) return const CoreSnapshot();
    final str = ptr.toDartString();
    _freeString(ptr);
    return CoreSnapshot.fromJson(jsonDecode(str) as Map<String, dynamic>);
  }

  DownloadTask? addTask({
    required List<String> uris,
    String? name,
    String? saveDir,
    String? queueId,
    bool start = true,
    int? totalBytes,
    String? description,
    StagingMode? stagingMode,
  }) {
    if (!_nativeLoaded) {
      final now = DateTime.now().millisecondsSinceEpoch;
      final id = 'fallback-${++_fallbackSeq}';
      final derivedName = (name != null && name.trim().isNotEmpty)
          ? name.trim()
          : (uris.isNotEmpty
              ? uris.first.split('?').first.split('/').last
              : 'download.bin');
      final task = DownloadTask(
        id: id,
        name: derivedName.isEmpty ? 'download.bin' : derivedName,
        status: start ? TaskStatus.downloading : TaskStatus.queued,
        kind: 'direct',
        totalBytes: totalBytes ?? 0,
        downloadedBytes: 0,
        downloadSpeed: 0,
        connections: start ? _fallbackSettings.connectionsPerFile : 0,
        saveDir: (saveDir != null && saveDir.isNotEmpty)
            ? saveDir
            : _fallbackSettings.defaultSaveDir,
        uris: uris,
        queueId: queueId ?? 'main',
        stagingMode: stagingMode ?? _fallbackSettings.downloadStagingMode,
        description: description,
        createdAt: now,
        updatedAt: now,
      );
      _fallbackTasks.insert(0, task);
      return task;
    }

    final payload = jsonEncode({
      'uris': uris,
      'name': name,
      'save_dir': saveDir,
      'queue_id': queueId,
      'start': start,
      'total_bytes': totalBytes,
      'description': description,
      'staging_mode': stagingMode?.wire,
    });
    final ptr = payload.toNativeUtf8();
    final resPtr = _addTask(ptr);
    malloc.free(ptr);
    if (resPtr.address == 0) return null;
    final jsonStr = resPtr.toDartString();
    _freeString(resPtr);
    return DownloadTask.fromJson(jsonDecode(jsonStr) as Map<String, dynamic>);
  }

  bool pauseTask(String id) {
    if (!_nativeLoaded) {
      final idx = _fallbackTasks.indexWhere((t) => t.id == id);
      if (idx >= 0) {
        final t = _fallbackTasks[idx];
        _fallbackTasks[idx] = DownloadTask(
          id: t.id,
          name: t.name,
          status: TaskStatus.paused,
          kind: t.kind,
          totalBytes: t.totalBytes,
          downloadedBytes: t.downloadedBytes,
          downloadSpeed: 0,
          connections: 0,
          saveDir: t.saveDir,
          uris: t.uris,
          queueId: t.queueId,
          createdAt: t.createdAt,
          updatedAt: DateTime.now().millisecondsSinceEpoch,
        );
      }
      return true;
    }
    final ptr = id.toNativeUtf8();
    final res = _pauseTask(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool resumeTask(String id) {
    if (!_nativeLoaded) {
      final idx = _fallbackTasks.indexWhere((t) => t.id == id);
      if (idx >= 0) {
        final t = _fallbackTasks[idx];
        _fallbackTasks[idx] = DownloadTask(
          id: t.id,
          name: t.name,
          status: TaskStatus.downloading,
          kind: t.kind,
          totalBytes: t.totalBytes,
          downloadedBytes: t.downloadedBytes,
          downloadSpeed: t.downloadSpeed,
          connections: _fallbackSettings.connectionsPerFile,
          saveDir: t.saveDir,
          uris: t.uris,
          queueId: t.queueId,
          createdAt: t.createdAt,
          updatedAt: DateTime.now().millisecondsSinceEpoch,
        );
      }
      return true;
    }
    final ptr = id.toNativeUtf8();
    final res = _resumeTask(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool pauseAll() {
    if (!_nativeLoaded) {
      for (var i = 0; i < _fallbackTasks.length; i++) {
        if (_fallbackTasks[i].status == TaskStatus.downloading) {
          pauseTask(_fallbackTasks[i].id);
        }
      }
      return true;
    }
    return _pauseAll() == 0;
  }

  bool removeTask(String id, {bool deleteFiles = false}) {
    if (!_nativeLoaded) {
      _fallbackTasks.removeWhere((t) => t.id == id);
      return true;
    }
    final ptr = id.toNativeUtf8();
    final res = _removeTask(ptr, deleteFiles ? 1 : 0);
    malloc.free(ptr);
    return res == 0;
  }

  int deleteAllCompleted() {
    if (!_nativeLoaded) {
      final before = _fallbackTasks.length;
      _fallbackTasks.removeWhere((t) => t.status == TaskStatus.completed);
      return before - _fallbackTasks.length;
    }
    return _deleteAllCompleted();
  }

  bool startQueue(String queueId) {
    if (!_nativeLoaded) {
      final idx = _fallbackQueues.indexWhere((q) => q.id == queueId);
      if (idx >= 0) {
        _fallbackQueues[idx] = _fallbackQueues[idx].copyWith(isActive: true);
      }
      return true;
    }
    final ptr = queueId.toNativeUtf8();
    final res = _startQueue(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool pauseQueue(String queueId) {
    if (!_nativeLoaded) {
      final idx = _fallbackQueues.indexWhere((q) => q.id == queueId);
      if (idx >= 0) {
        _fallbackQueues[idx] = _fallbackQueues[idx].copyWith(isActive: false);
      }
      return true;
    }
    final ptr = queueId.toNativeUtf8();
    final res = _pauseQueue(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool startAllQueues() {
    if (!_nativeLoaded) {
      for (var i = 0; i < _fallbackQueues.length; i++) {
        _fallbackQueues[i] = _fallbackQueues[i].copyWith(isActive: true);
      }
      return true;
    }
    return _startAllQueues() == 0;
  }

  bool pauseAllQueues() {
    if (!_nativeLoaded) {
      for (var i = 0; i < _fallbackQueues.length; i++) {
        _fallbackQueues[i] = _fallbackQueues[i].copyWith(isActive: false);
      }
      return true;
    }
    return _pauseAllQueues() == 0;
  }

  DownloadQueue? createQueue({
    required String name,
    String icon = 'inbox',
    int maxConcurrent = 3,
  }) {
    if (!_nativeLoaded) {
      final q = DownloadQueue(
        id: 'q-${++_fallbackSeq}',
        name: name,
        icon: icon,
        maxConcurrent: maxConcurrent,
      );
      _fallbackQueues.add(q);
      return q;
    }
    final payload = jsonEncode({
      'name': name,
      'icon': icon,
      'max_concurrent': maxConcurrent,
    });
    final ptr = payload.toNativeUtf8();
    final resPtr = _createQueue(ptr);
    malloc.free(ptr);
    if (resPtr.address == 0) return null;
    final jsonStr = resPtr.toDartString();
    _freeString(resPtr);
    return DownloadQueue.fromJson(jsonDecode(jsonStr) as Map<String, dynamic>);
  }

  bool updateQueue(DownloadQueue queue) {
    if (!_nativeLoaded) {
      final idx = _fallbackQueues.indexWhere((q) => q.id == queue.id);
      if (idx >= 0) _fallbackQueues[idx] = queue;
      return idx >= 0;
    }
    final ptr = jsonEncode(queue.toJson()).toNativeUtf8();
    final res = _updateQueue(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool deleteQueue(String queueId) {
    if (!_nativeLoaded) {
      if (queueId == 'main') return false;
      _fallbackQueues.removeWhere((q) => q.id == queueId);
      return true;
    }
    final ptr = queueId.toNativeUtf8();
    final res = _deleteQueue(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  CoreSettings updateSettings(CoreSettings next) {
    if (!_nativeLoaded) {
      _fallbackSettings = next;
      return next;
    }
    final ptr = jsonEncode(next.toJson()).toNativeUtf8();
    final resPtr = _updateSettings(ptr);
    malloc.free(ptr);
    if (resPtr.address == 0) return next;
    final jsonStr = resPtr.toDartString();
    _freeString(resPtr);
    return CoreSettings.fromJson(jsonDecode(jsonStr) as Map<String, dynamic>);
  }
}
