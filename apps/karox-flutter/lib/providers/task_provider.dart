import 'dart:async';
import 'package:flutter/foundation.dart';
import '../core/ffi_bindings.dart';
import '../models/task.dart';

enum TaskFilter {
  all,
  downloading,
  completed,
  paused,
}

class TaskProvider extends ChangeNotifier {
  List<DownloadTask> _tasks = [];
  TaskFilter _filter = TaskFilter.all;
  String _searchQuery = '';
  DownloadTask? _selectedTask;
  Timer? _ticker;

  List<DownloadTask> get tasks => _tasks;
  TaskFilter get filter => _filter;
  String get searchQuery => _searchQuery;
  DownloadTask? get selectedTask => _selectedTask;

  List<DownloadTask> get filteredTasks {
    return _tasks.where((t) {
      if (_searchQuery.isNotEmpty) {
        if (!t.name.toLowerCase().contains(_searchQuery.toLowerCase())) {
          return false;
        }
      }
      switch (_filter) {
        case TaskFilter.downloading:
          return t.status == TaskStatus.downloading;
        case TaskFilter.completed:
          return t.status == TaskStatus.completed;
        case TaskFilter.paused:
          return t.status == TaskStatus.paused || t.status == TaskStatus.queued;
        case TaskFilter.all:
          return true;
      }
    }).toList();
  }

  TaskProvider() {
    _startPolling();
  }

  void _startPolling() {
    _refresh();
    _ticker = Timer.periodic(const Duration(milliseconds: 500), (_) {
      _refresh();
    });
  }

  void _refresh() {
    try {
      final updated = KaroxCoreBindings.instance.getTasks();
      _tasks = updated;
      if (_selectedTask != null) {
        final match = _tasks.where((t) => t.id == _selectedTask!.id);
        if (match.isNotEmpty) {
          _selectedTask = match.first;
        }
      }
      notifyListeners();
    } catch (_) {}
  }

  void setFilter(TaskFilter filter) {
    _filter = filter;
    notifyListeners();
  }

  void setSearchQuery(String q) {
    _searchQuery = q;
    notifyListeners();
  }

  void selectTask(DownloadTask? task) {
    _selectedTask = task;
    notifyListeners();
  }

  void addTask({
    required List<String> uris,
    String? name,
    String? saveDir,
    String? queueId,
    bool start = true,
  }) {
    KaroxCoreBindings.instance.addTask(
      uris: uris,
      name: name,
      saveDir: saveDir,
      queueId: queueId,
      start: start,
    );
    _refresh();
  }

  void pauseTask(String id) {
    KaroxCoreBindings.instance.pauseTask(id);
    _refresh();
  }

  void resumeTask(String id) {
    KaroxCoreBindings.instance.resumeTask(id);
    _refresh();
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }
}
