enum TaskStatus {
  queued,
  downloading,
  paused,
  completed,
  error,
  fetchingMetadata,
  finalizing,
}

class DownloadTask {
  final String id;
  final String name;
  final TaskStatus status;
  final int totalBytes;
  final int downloadedBytes;
  final int downloadSpeed;
  final int connections;
  final String saveDir;
  final List<String> uris;
  final String? queueId;
  final int createdAt;
  final int updatedAt;

  DownloadTask({
    required this.id,
    required this.name,
    required this.status,
    required this.totalBytes,
    required this.downloadedBytes,
    required this.downloadSpeed,
    required this.connections,
    required this.saveDir,
    required this.uris,
    this.queueId,
    required this.createdAt,
    required this.updatedAt,
  });

  factory DownloadTask.fromJson(Map<String, dynamic> json) {
    TaskStatus parseStatus(String s) {
      switch (s.toLowerCase()) {
        case 'downloading':
          return TaskStatus.downloading;
        case 'paused':
          return TaskStatus.paused;
        case 'completed':
          return TaskStatus.completed;
        case 'error':
          return TaskStatus.error;
        case 'fetchingmetadata':
          return TaskStatus.fetchingMetadata;
        case 'finalizing':
          return TaskStatus.finalizing;
        case 'queued':
        default:
          return TaskStatus.queued;
      }
    }

    return DownloadTask(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'Untitled',
      status: parseStatus(json['status'] as String? ?? 'queued'),
      totalBytes: (json['total_bytes'] as num?)?.toInt() ?? 0,
      downloadedBytes: (json['downloaded_bytes'] as num?)?.toInt() ?? 0,
      downloadSpeed: (json['download_speed'] as num?)?.toInt() ?? 0,
      connections: (json['connections'] as num?)?.toInt() ?? 1,
      saveDir: json['save_dir'] as String? ?? 'D:\\Downloads',
      uris: (json['uris'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [],
      queueId: json['queue_id'] as String?,
      createdAt: (json['created_at'] as num?)?.toInt() ?? 0,
      updatedAt: (json['updated_at'] as num?)?.toInt() ?? 0,
    );
  }

  double get progressPercent {
    if (totalBytes <= 0) return 0.0;
    final pct = (downloadedBytes / totalBytes) * 100.0;
    return pct.clamp(0.0, 100.0);
  }

  String get formattedTotal => formatBytes(totalBytes);
  String get formattedDownloaded => formatBytes(downloadedBytes);

  String get formattedSpeed {
    if (status != TaskStatus.downloading || downloadSpeed <= 0) return '--';
    return '${formatBytes(downloadSpeed)}/s';
  }

  String get eta {
    if (status != TaskStatus.downloading || downloadSpeed <= 0 || totalBytes <= downloadedBytes) {
      return '--';
    }
    final remaining = totalBytes - downloadedBytes;
    final seconds = (remaining / downloadSpeed).ceil();
    if (seconds < 60) return '${seconds}s';
    final minutes = seconds ~/ 60;
    final remSec = seconds % 60;
    if (minutes < 60) return '${minutes}m ${remSec}s';
    final hours = minutes ~/ 60;
    final remMin = minutes % 60;
    return '${hours}h ${remMin}m';
  }

  static String formatBytes(int bytes) {
    if (bytes <= 0) return '0 B';
    const suffixes = ['B', 'KB', 'MB', 'GB', 'TB'];
    var i = 0;
    double d = bytes.toDouble();
    while (d >= 1024 && i < suffixes.length - 1) {
      d /= 1024;
      i++;
    }
    return '${d.toStringAsFixed(i > 0 ? 2 : 0)} ${suffixes[i]}';
  }
}
