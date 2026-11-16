import 'dart:convert';
import 'dart:ffi';
import 'dart:io';
import 'package:ffi/ffi.dart';
import '../models/task.dart';

typedef KaroxCoreInitC = Int32 Function();
typedef KaroxCoreInitDart = int Function();

typedef KaroxCoreAddTaskC = Pointer<Utf8> Function(Pointer<Utf8>);
typedef KaroxCoreAddTaskDart = Pointer<Utf8> Function(Pointer<Utf8>);

typedef KaroxCoreGetTasksC = Pointer<Utf8> Function();
typedef KaroxCoreGetTasksDart = Pointer<Utf8> Function();

typedef KaroxCoreTaskIdC = Int32 Function(Pointer<Utf8>);
typedef KaroxCoreTaskIdDart = int Function(Pointer<Utf8>);

typedef KaroxCoreFreeStringC = Void Function(Pointer<Utf8>);
typedef KaroxCoreFreeStringDart = void Function(Pointer<Utf8>);

class KaroxCoreBindings {
  static final KaroxCoreBindings instance = KaroxCoreBindings._internal();

  late final DynamicLibrary _lib;
  late final KaroxCoreInitDart _init;
  late final KaroxCoreAddTaskDart _addTask;
  late final KaroxCoreGetTasksDart _getTasks;
  late final KaroxCoreTaskIdDart _pauseTask;
  late final KaroxCoreTaskIdDart _resumeTask;
  late final KaroxCoreTaskIdDart _startQueue;
  late final KaroxCoreTaskIdDart _pauseQueue;
  late final KaroxCoreFreeStringDart _freeString;

  bool get isInitialized => true;

  KaroxCoreBindings._internal() {
    _lib = _openLibrary();
    _init = _lib.lookupFunction<KaroxCoreInitC, KaroxCoreInitDart>('karox_core_init');
    _addTask = _lib.lookupFunction<KaroxCoreAddTaskC, KaroxCoreAddTaskDart>('karox_core_add_task');
    _getTasks = _lib.lookupFunction<KaroxCoreGetTasksC, KaroxCoreGetTasksDart>('karox_core_get_tasks');
    _pauseTask = _lib.lookupFunction<KaroxCoreTaskIdC, KaroxCoreTaskIdDart>('karox_core_pause_task');
    _resumeTask = _lib.lookupFunction<KaroxCoreTaskIdC, KaroxCoreTaskIdDart>('karox_core_resume_task');
    _startQueue = _lib.lookupFunction<KaroxCoreTaskIdC, KaroxCoreTaskIdDart>('karox_core_start_queue');
    _pauseQueue = _lib.lookupFunction<KaroxCoreTaskIdC, KaroxCoreTaskIdDart>('karox_core_pause_queue');
    _freeString = _lib.lookupFunction<KaroxCoreFreeStringC, KaroxCoreFreeStringDart>('karox_core_free_string');

    _init();
  }

  static DynamicLibrary _openLibrary() {
    if (Platform.isWindows) {
      // 1. Try adjacent to the binary
      try {
        return DynamicLibrary.open('karox_core.dll');
      } catch (_) {}

      // 2. Try relative workspace paths for dev/debug
      final candidates = [
        'karox_core.dll',
        '../../crates/karox-core/target/release/karox_core.dll',
        '../crates/karox-core/target/release/karox_core.dll',
        'crates/karox-core/target/release/karox_core.dll',
        'C:/Users/Karo/.gemini/antigravity/worktrees/KAROX/native_windows_migration_redesign/crates/karox-core/target/release/karox_core.dll',
      ];

      for (final p in candidates) {
        if (File(p).existsSync()) {
          try {
            return DynamicLibrary.open(p);
          } catch (_) {}
        }
      }

      return DynamicLibrary.open('karox_core.dll');
    } else if (Platform.isLinux || Platform.isAndroid) {
      return DynamicLibrary.open('libkarox_core.so');
    } else if (Platform.isMacOS || Platform.isIOS) {
      return DynamicLibrary.open('libkarox_core.dylib');
    }
    throw UnsupportedError('Unsupported platform');
  }

  DownloadTask? addTask({
    required List<String> uris,
    String? name,
    String? saveDir,
    String? queueId,
    bool start = true,
    int? totalBytes,
  }) {
    final payload = jsonEncode({
      'uris': uris,
      'name': name,
      'save_dir': saveDir,
      'queue_id': queueId,
      'start': start,
      'total_bytes': totalBytes,
    });

    final ptr = payload.toNativeUtf8();
    final resPtr = _addTask(ptr);
    malloc.free(ptr);

    if (resPtr.address == 0) return null;

    final jsonStr = resPtr.toDartString();
    _freeString(resPtr);

    final map = jsonDecode(jsonStr) as Map<String, dynamic>;
    return DownloadTask.fromJson(map);
  }

  List<DownloadTask> getTasks() {
    final resPtr = _getTasks();
    if (resPtr.address == 0) return [];

    final jsonStr = resPtr.toDartString();
    _freeString(resPtr);

    final list = jsonDecode(jsonStr) as List<dynamic>;
    return list.map((e) => DownloadTask.fromJson(e as Map<String, dynamic>)).toList();
  }

  bool pauseTask(String id) {
    final ptr = id.toNativeUtf8();
    final res = _pauseTask(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool resumeTask(String id) {
    final ptr = id.toNativeUtf8();
    final res = _resumeTask(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool startQueue(String queueId) {
    final ptr = queueId.toNativeUtf8();
    final res = _startQueue(ptr);
    malloc.free(ptr);
    return res == 0;
  }

  bool pauseQueue(String queueId) {
    final ptr = queueId.toNativeUtf8();
    final res = _pauseQueue(ptr);
    malloc.free(ptr);
    return res == 0;
  }
}
