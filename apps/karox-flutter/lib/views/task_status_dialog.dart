import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import '../widgets/karox_widgets.dart';

class TaskStatusDialog extends StatelessWidget {
  final String taskId;

  const TaskStatusDialog({super.key, required this.taskId});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final kx = context.kx;
    final task = provider.tasks.cast<DownloadTask?>().firstWhere(
          (t) => t?.id == taskId,
          orElse: () => null,
        );

    if (task == null) {
      return AlertDialog(
        content: const Text('Task no longer exists.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('OK'),
          ),
        ],
      );
    }

    final pct = task.progressPercent;
    final queueName = provider.queueNameFor(task.queueId);
    final isRunning = task.status == TaskStatus.downloading;
    final canStart = task.status == TaskStatus.paused ||
        task.status == TaskStatus.queued ||
        task.status == TaskStatus.error;

    return Dialog(
      backgroundColor: kx.panel,
      insetPadding: const EdgeInsets.all(16),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 640),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header: Protocol badge + filename + status tag + close
              Row(
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                    decoration: BoxDecoration(
                      color: kx.panel2,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: kx.line),
                    ),
                    child: Text(
                      task.protocolBadge,
                      style: TextStyle(
                        color: kx.text2,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                        fontFamily: 'monospace',
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      task.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: kx.text,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  KaroxStatusTag(task: task, queueName: queueName),
                  const SizedBox(width: 6),
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    icon: Icon(Icons.close_rounded, size: 18, color: kx.muted),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                task.primaryUrl,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: kx.muted,
                  fontSize: 11.5,
                  fontFamily: 'monospace',
                ),
              ),
              const SizedBox(height: 18),

              // Big percentage + bytes + live speed
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    '${pct.toStringAsFixed(pct == 100 || pct == 0 ? 0 : 1)}%',
                    style: TextStyle(
                      color: kx.text,
                      fontSize: 30,
                      fontWeight: FontWeight.w700,
                      height: 1.0,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      '${formatBytes(task.downloadedBytes)} / ${task.totalBytes > 0 ? formatBytes(task.totalBytes) : 'Unknown'}',
                      style: TextStyle(color: kx.text2, fontSize: 12.5),
                    ),
                  ),
                  if (isRunning && task.downloadSpeed > 0)
                    Text(
                      formatSpeed(task.downloadSpeed),
                      style: TextStyle(
                        color: kx.accent,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 12),

              // Main 10px progress bar
              ClipRRect(
                borderRadius: BorderRadius.circular(5),
                child: LinearProgressIndicator(
                  minHeight: 10,
                  value: (pct / 100.0).clamp(0.0, 1.0),
                  backgroundColor: kx.track,
                  valueColor: AlwaysStoppedAnimation<Color>(
                    task.status == TaskStatus.completed
                        ? kx.ok
                        : task.status == TaskStatus.error
                            ? kx.err
                            : kx.accent,
                  ),
                ),
              ),
              const SizedBox(height: 14),

              // 8 Vertical Connection Lanes Visualizer
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    '${task.connections > 0 ? task.connections : 8} connections',
                    style: TextStyle(
                      color: kx.muted,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    task.stagingMode == StagingMode.tempFolder
                        ? 'Download Data staging'
                        : 'Direct in folder',
                    style: TextStyle(color: kx.muted, fontSize: 11.5),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SizedBox(
                height: 36,
                child: Row(
                  children: List.generate(8, (i) {
                    final segVal = task.status == TaskStatus.completed
                        ? 1.0
                        : (i < task.segmentProgress.length
                            ? task.segmentProgress[i].clamp(0.0, 1.0)
                            : 0.0);
                    return Expanded(
                      child: Container(
                        margin: EdgeInsets.only(right: i == 7 ? 0 : 4),
                        decoration: BoxDecoration(
                          color: kx.win,
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(color: kx.line),
                        ),
                        clipBehavior: Clip.antiAlias,
                        alignment: Alignment.bottomCenter,
                        child: FractionallySizedBox(
                          heightFactor: segVal == 0 ? 0.06 : segVal,
                          widthFactor: 1.0,
                          child: Container(
                            color: task.status == TaskStatus.completed
                                ? kx.ok.withValues(alpha: 0.85)
                                : kx.accent.withValues(
                                    alpha: segVal > 0 ? 0.85 : 0.2),
                          ),
                        ),
                      ),
                    );
                  }),
                ),
              ),
              const SizedBox(height: 16),

              // 2-Column Metrics Card
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: kx.win,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: kx.line),
                ),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: _metric('Status',
                              task.errorMessage ?? task.status.name.toUpperCase(),
                              kx),
                        ),
                        Expanded(
                          child: _metric(
                              'Transfer rate',
                              isRunning && task.downloadSpeed > 0
                                  ? formatSpeed(task.downloadSpeed)
                                  : '--',
                              kx),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: _metric(
                              'File size',
                              task.totalBytes > 0
                                  ? formatBytes(task.totalBytes)
                                  : 'Unknown',
                              kx),
                        ),
                        Expanded(
                          child: _metric(
                              'Time left',
                              task.etaString.isEmpty ? '--' : task.etaString,
                              kx),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: _metric('Queue', queueName, kx),
                        ),
                        Expanded(
                          child: _metric(
                              'Resume support',
                              task.canResume ? 'Yes' : 'Auto',
                              kx),
                        ),
                      ],
                    ),
                    Divider(color: kx.line, height: 20),
                    Row(
                      children: [
                        Text(
                          'Save to',
                          style: TextStyle(color: kx.muted, fontSize: 12),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            task.displaySavePath,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: kx.text,
                              fontSize: 12,
                              fontFamily: 'monospace',
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'Copy path',
                          visualDensity: VisualDensity.compact,
                          icon: Icon(Icons.copy_rounded,
                              size: 16, color: kx.text2),
                          onPressed: () {
                            Clipboard.setData(
                                ClipboardData(text: task.displaySavePath));
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Path copied to clipboard'),
                                duration: Duration(seconds: 1),
                              ),
                            );
                          },
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),

              // Footer buttons
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.end,
                children: [
                  if (isRunning)
                    OutlinedButton.icon(
                      onPressed: () => provider.pauseTask(task.id),
                      icon: const Icon(Icons.pause_rounded, size: 16),
                      label: const Text('Pause'),
                    ),
                  if (canStart)
                    OutlinedButton.icon(
                      onPressed: () => provider.resumeTask(task.id),
                      icon: const Icon(Icons.play_arrow_rounded, size: 16),
                      label: const Text('Resume'),
                    ),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: kx.err,
                      side: BorderSide(color: kx.err.withValues(alpha: 0.45)),
                    ),
                    onPressed: () {
                      provider.removeTask(task.id, deleteFiles: false);
                      Navigator.of(context).pop();
                    },
                    icon: const Icon(Icons.delete_outline_rounded, size: 16),
                    label: const Text('Remove'),
                  ),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: kx.primaryBg,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('OK'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _metric(String label, String value, KaroxPalette kx) {
    return Row(
      children: [
        Text(
          '$label: ',
          style: TextStyle(color: kx.muted, fontSize: 12),
        ),
        Expanded(
          child: Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: kx.text,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}
