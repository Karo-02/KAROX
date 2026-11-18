import 'dart:math' as math;

enum TaskStatus {
  queued,
  downloading,
  paused,
  completed,
  error,
  fetchingMetadata,
  finalizing;

  static TaskStatus fromString(String value) {
    switch (value.toLowerCase()) {
      case 'downloading':
        return TaskStatus.downloading;
      case 'paused':
        return TaskStatus.paused;
      case 'completed':
        return TaskStatus.completed;
      case 'error':
        return TaskStatus.error;
      case 'fetchingmetadata':
      case 'fetching_metadata':
        return TaskStatus.fetchingMetadata;
      case 'finalizing':
        return TaskStatus.finalizing;
      default:
        return TaskStatus.queued;
    }
  }
}

enum StagingMode {
  direct,
  tempFolder;

  String get wire => this == StagingMode.tempFolder ? 'temp-folder' : 'direct';

  static StagingMode fromString(String? value) {
    return value == 'temp-folder' ? StagingMode.tempFolder : StagingMode.direct;
  }
}

class DownloadTask {
  final String id;
  final String name;
  final TaskStatus status;
  final String kind;
  final int totalBytes;
  final int downloadedBytes;
  final int downloadSpeed;
  final int connections;
  final String saveDir;
  final String? diskPath;
  final String? finalPath;
  final List<String> uris;
  final String queueId;
  final String? errorMessage;
  final bool canResume;
  final List<double> segmentProgress;
  final StagingMode stagingMode;
  final String? description;
  final int createdAt;
  final int updatedAt;
  final int? completedAt;

  const DownloadTask({
    required this.id,
    required this.name,
    required this.status,
    required this.kind,
    required this.totalBytes,
    required this.downloadedBytes,
    required this.downloadSpeed,
    required this.connections,
    required this.saveDir,
    this.diskPath,
    this.finalPath,
    required this.uris,
    required this.queueId,
    this.errorMessage,
    this.canResume = false,
    this.segmentProgress = const [0, 0, 0, 0, 0, 0, 0, 0],
    this.stagingMode = StagingMode.direct,
    this.description,
    required this.createdAt,
    required this.updatedAt,
    this.completedAt,
  });

  factory DownloadTask.fromJson(Map<String, dynamic> json) {
    final rawSegs = json['segment_progress'] as List<dynamic>?;
    final segs = rawSegs != null && rawSegs.isNotEmpty
        ? rawSegs.map((e) => (e as num).toDouble().clamp(0.0, 1.0)).toList()
        : List<double>.filled(8, 0.0);
    while (segs.length < 8) {
      segs.add(0.0);
    }

    return DownloadTask(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'download.bin',
      status: TaskStatus.fromString(json['status'] as String? ?? 'queued'),
      kind: json['kind'] as String? ?? 'direct',
      totalBytes: (json['total_bytes'] as num?)?.toInt() ?? 0,
      downloadedBytes: (json['downloaded_bytes'] as num?)?.toInt() ?? 0,
      downloadSpeed: (json['download_speed'] as num?)?.toInt() ?? 0,
      connections: (json['connections'] as num?)?.toInt() ?? 0,
      saveDir: json['save_dir'] as String? ?? '',
      diskPath: json['disk_path'] as String?,
      finalPath: json['final_path'] as String?,
      uris: (json['uris'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .toList() ??
          const [],
      queueId: json['queue_id'] as String? ?? 'main',
      errorMessage: json['error_message'] as String?,
      canResume: json['can_resume'] as bool? ?? false,
      segmentProgress: segs.take(8).toList(),
      stagingMode: StagingMode.fromString(json['staging_mode'] as String?),
      description: json['description'] as String?,
      createdAt: (json['created_at'] as num?)?.toInt() ?? 0,
      updatedAt: (json['updated_at'] as num?)?.toInt() ?? 0,
      completedAt: (json['completed_at'] as num?)?.toInt(),
    );
  }

  double get progressPercent {
    if (status == TaskStatus.completed) return 100.0;
    if (totalBytes <= 0) return 0.0;
    return ((downloadedBytes / totalBytes) * 100.0).clamp(0.0, 100.0);
  }

  String get extensionBadge {
    if (kind == 'bt') return 'BT';
    final dot = name.lastIndexOf('.');
    if (dot > 0 && dot < name.length - 1) {
      return name
          .substring(dot + 1, math.min(name.length, dot + 5))
          .toUpperCase();
    }
    return 'FILE';
  }

  String get fileCategory {
    if (kind == 'bt') return 'torrents';
    final dot = name.lastIndexOf('.');
    final ext = dot > 0 ? name.substring(dot + 1).toLowerCase() : '';
    const groups = {
      'compressed': {'zip', 'rar', '7z', 'gz', 'tar', 'bz2', 'xz', 'tgz'},
      'documents': {'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'epub', 'txt', 'md', 'csv'},
      'music': {'mp3', 'flac', 'm4a', 'wav', 'ogg', 'aac', 'wma', 'opus'},
      'programs': {'exe', 'msi', 'iso', 'dmg', 'apk', 'deb', 'rpm', 'appimage', 'pkg', 'img', 'ipa'},
      'video': {'mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'm4v'},
    };
    for (final entry in groups.entries) {
      if (entry.value.contains(ext)) return entry.key;
    }
    return 'other';
  }

  String get primaryUrl => uris.isNotEmpty ? uris.first : '';

  String get protocolBadge {
    if (kind == 'bt') return 'BT';
    final u = primaryUrl.toLowerCase();
    if (u.startsWith('https://')) return 'HTTPS';
    if (u.startsWith('ftp://')) return 'FTP';
    return 'HTTP';
  }

  String get displaySavePath {
    if (finalPath != null && finalPath!.isNotEmpty) return finalPath!;
    if (saveDir.isEmpty) return name;
    final sep = saveDir.contains('\\') ? '\\' : '/';
    return '${saveDir.replaceAll(RegExp(r'[\\/]+$'), '')}$sep$name';
  }

  String get etaString {
    if (status != TaskStatus.downloading || downloadSpeed <= 0 || totalBytes <= 0) {
      return '';
    }
    final remaining = math.max(0, totalBytes - downloadedBytes);
    if (remaining == 0) return '';
    final sec = (remaining / downloadSpeed).ceil();
    if (sec < 60) return '$sec s';
    final min = sec ~/ 60;
    final remSec = sec % 60;
    if (min < 60) return remSec > 0 ? '$min min $remSec s' : '$min min';
    final hr = min ~/ 60;
    final remMin = min % 60;
    return '$hr h $remMin min';
  }
}

class DownloadQueue {
  final String id;
  final String name;
  final String icon;
  final int maxConcurrent;
  final int maxRetries;
  final int speedLimitBps;
  final String scheduleMode;
  final String scheduleStart;
  final String scheduleStop;
  final String postAction;
  final bool isActive;
  final List<String> taskIds;

  bool get running => isActive;

  const DownloadQueue({
    required this.id,
    required this.name,
    this.icon = 'bolt',
    this.maxConcurrent = 3,
    this.maxRetries = 3,
    this.speedLimitBps = 0,
    this.scheduleMode = 'none',
    this.scheduleStart = '02:00',
    this.scheduleStop = '07:00',
    this.postAction = 'none',
    this.isActive = false,
    this.taskIds = const [],
  });

  factory DownloadQueue.fromJson(Map<String, dynamic> json) {
    return DownloadQueue(
      id: json['id'] as String? ?? 'main',
      name: json['name'] as String? ?? 'Main queue',
      icon: json['icon'] as String? ?? 'bolt',
      maxConcurrent: (json['max_concurrent'] as num?)?.toInt() ?? 3,
      maxRetries: (json['max_retries'] as num?)?.toInt() ?? 3,
      speedLimitBps: (json['speed_limit_bps'] as num?)?.toInt() ?? 0,
      scheduleMode: json['schedule_mode'] as String? ?? 'none',
      scheduleStart: json['schedule_start'] as String? ?? '02:00',
      scheduleStop: json['schedule_stop'] as String? ?? '07:00',
      postAction: json['post_action'] as String? ?? 'none',
      isActive: json['is_active'] as bool? ?? false,
      taskIds: (json['task_ids'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .toList() ??
          const [],
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'icon': icon,
        'max_concurrent': maxConcurrent,
        'max_retries': maxRetries,
        'speed_limit_bps': speedLimitBps,
        'schedule_mode': scheduleMode,
        'schedule_start': scheduleStart,
        'schedule_stop': scheduleStop,
        'post_action': postAction,
        'is_active': isActive,
        'task_ids': taskIds,
      };

  String get shortLabel {
    final trimmed = name.trim();
    if (trimmed.toLowerCase().endsWith(' queue') && trimmed.length > 6) {
      return trimmed.substring(0, trimmed.length - 6).trim();
    }
    return trimmed.isEmpty ? 'Main' : trimmed;
  }

  DownloadQueue copyWith({
    String? name,
    String? icon,
    int? maxConcurrent,
    int? maxRetries,
    int? speedLimitBps,
    String? scheduleMode,
    String? scheduleStart,
    String? scheduleStop,
    String? postAction,
    bool? isActive,
    List<String>? taskIds,
  }) {
    return DownloadQueue(
      id: id,
      name: name ?? this.name,
      icon: icon ?? this.icon,
      maxConcurrent: maxConcurrent ?? this.maxConcurrent,
      maxRetries: maxRetries ?? this.maxRetries,
      speedLimitBps: speedLimitBps ?? this.speedLimitBps,
      scheduleMode: scheduleMode ?? this.scheduleMode,
      scheduleStart: scheduleStart ?? this.scheduleStart,
      scheduleStop: scheduleStop ?? this.scheduleStop,
      postAction: postAction ?? this.postAction,
      isActive: isActive ?? this.isActive,
      taskIds: taskIds ?? this.taskIds,
    );
  }
}

class CoreSettings {
  final String defaultSaveDir;
  final StagingMode downloadStagingMode;
  final String tempDownloadDir;
  final int maxConcurrentDownloads;
  final int connectionsPerFile;
  final int retryCount;
  final int speedLimitBps;
  final bool limitedMode;
  final String theme;
  final String language;
  final String startTab;
  final bool notifyOnComplete;
  final bool watchClipboard;
  final bool resumeOnStart;

  const CoreSettings({
    this.defaultSaveDir = '',
    this.downloadStagingMode = StagingMode.direct,
    this.tempDownloadDir = '',
    this.maxConcurrentDownloads = 5,
    this.connectionsPerFile = 8,
    this.retryCount = 5,
    this.speedLimitBps = 0,
    this.limitedMode = false,
    this.theme = 'dark',
    this.language = 'en-US',
    this.startTab = 'downloads',
    this.notifyOnComplete = true,
    this.watchClipboard = true,
    this.resumeOnStart = true,
  });

  factory CoreSettings.fromJson(Map<String, dynamic> json) {
    return CoreSettings(
      defaultSaveDir: json['default_save_dir'] as String? ?? '',
      downloadStagingMode:
          StagingMode.fromString(json['download_staging_mode'] as String?),
      tempDownloadDir: json['temp_download_dir'] as String? ?? '',
      maxConcurrentDownloads:
          (json['max_concurrent_downloads'] as num?)?.toInt() ?? 5,
      connectionsPerFile: (json['connections_per_file'] as num?)?.toInt() ?? 8,
      retryCount: (json['retry_count'] as num?)?.toInt() ?? 5,
      speedLimitBps: (json['speed_limit_bps'] as num?)?.toInt() ?? 0,
      limitedMode: json['limited_mode'] as bool? ?? false,
      theme: json['theme'] as String? ?? 'dark',
      language: json['language'] as String? ?? 'en-US',
      startTab: json['start_tab'] as String? ?? 'downloads',
      notifyOnComplete: json['notify_on_complete'] as bool? ?? true,
      watchClipboard: json['watch_clipboard'] as bool? ?? true,
      resumeOnStart: json['resume_on_start'] as bool? ?? true,
    );
  }

  Map<String, dynamic> toJson() => {
        'default_save_dir': defaultSaveDir,
        'download_staging_mode': downloadStagingMode.wire,
        'temp_download_dir': tempDownloadDir,
        'max_concurrent_downloads': maxConcurrentDownloads,
        'connections_per_file': connectionsPerFile,
        'retry_count': retryCount,
        'speed_limit_bps': speedLimitBps,
        'limited_mode': limitedMode,
        'theme': theme,
        'language': language,
        'start_tab': startTab,
        'notify_on_complete': notifyOnComplete,
        'watch_clipboard': watchClipboard,
        'resume_on_start': resumeOnStart,
      };

  CoreSettings copyWith({
    String? defaultSaveDir,
    StagingMode? downloadStagingMode,
    String? tempDownloadDir,
    int? maxConcurrentDownloads,
    int? connectionsPerFile,
    int? retryCount,
    int? speedLimitBps,
    bool? limitedMode,
    String? theme,
    String? language,
    String? startTab,
    bool? notifyOnComplete,
    bool? watchClipboard,
    bool? resumeOnStart,
  }) {
    return CoreSettings(
      defaultSaveDir: defaultSaveDir ?? this.defaultSaveDir,
      downloadStagingMode: downloadStagingMode ?? this.downloadStagingMode,
      tempDownloadDir: tempDownloadDir ?? this.tempDownloadDir,
      maxConcurrentDownloads:
          maxConcurrentDownloads ?? this.maxConcurrentDownloads,
      connectionsPerFile: connectionsPerFile ?? this.connectionsPerFile,
      retryCount: retryCount ?? this.retryCount,
      speedLimitBps: speedLimitBps ?? this.speedLimitBps,
      limitedMode: limitedMode ?? this.limitedMode,
      theme: theme ?? this.theme,
      language: language ?? this.language,
      startTab: startTab ?? this.startTab,
      notifyOnComplete: notifyOnComplete ?? this.notifyOnComplete,
      watchClipboard: watchClipboard ?? this.watchClipboard,
      resumeOnStart: resumeOnStart ?? this.resumeOnStart,
    );
  }
}

class CoreSnapshot {
  final List<DownloadTask> tasks;
  final List<DownloadQueue> queues;
  final CoreSettings settings;
  final int totalDownloadSpeed;
  final int activeCount;
  final int waitingCount;
  final int completedCount;

  const CoreSnapshot({
    this.tasks = const [],
    this.queues = const [],
    this.settings = const CoreSettings(),
    this.totalDownloadSpeed = 0,
    this.activeCount = 0,
    this.waitingCount = 0,
    this.completedCount = 0,
  });

  factory CoreSnapshot.fromJson(Map<String, dynamic> json) {
    return CoreSnapshot(
      tasks: (json['tasks'] as List<dynamic>? ?? [])
          .map((e) => DownloadTask.fromJson(e as Map<String, dynamic>))
          .toList(),
      queues: (json['queues'] as List<dynamic>? ?? [])
          .map((e) => DownloadQueue.fromJson(e as Map<String, dynamic>))
          .toList(),
      settings: json['settings'] is Map<String, dynamic>
          ? CoreSettings.fromJson(json['settings'] as Map<String, dynamic>)
          : const CoreSettings(),
      totalDownloadSpeed: (json['total_download_speed'] as num?)?.toInt() ?? 0,
      activeCount: (json['active_count'] as num?)?.toInt() ?? 0,
      waitingCount: (json['waiting_count'] as num?)?.toInt() ?? 0,
      completedCount: (json['completed_count'] as num?)?.toInt() ?? 0,
    );
  }
}

String formatBytes(int bytes) {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  var value = bytes.toDouble();
  var idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return idx == 0
      ? '${value.toInt()} ${units[idx]}'
      : '${value.toStringAsFixed(value >= 100 ? 0 : 1)} ${units[idx]}';
}

String formatSpeed(int bytesPerSec) {
  if (bytesPerSec <= 0) return '0 B/s';
  return '${formatBytes(bytesPerSec)}/s';
}
