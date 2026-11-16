import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';

class TaskStatusDialog extends StatelessWidget {
  final DownloadTask task;

  const TaskStatusDialog({super.key, required this.task});

  static Future<void> show(BuildContext context, DownloadTask task) {
    return showDialog(
      context: context,
      barrierDismissible: true,
      barrierColor: Colors.black.withValues(alpha: 0.75),
      builder: (_) => TaskStatusDialog(task: task),
    );
  }

  @override
  Widget build(BuildContext context) {
    // Watch task updates from provider
    final provider = context.watch<TaskProvider>();
    final current = provider.tasks.firstWhere(
      (t) => t.id == task.id,
      orElse: () => task,
    );

    final isDownloading = current.status == TaskStatus.downloading;
    final isPaused = current.status == TaskStatus.paused || current.status == TaskStatus.queued;
    final isComplete = current.status == TaskStatus.completed;

    return Dialog(
      backgroundColor: const Color(0xFF0F1014),
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: Color(0xFF272932), width: 1),
      ),
      child: Container(
        width: 580,
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Header
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: const Color(0xFF1E2028),
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(color: const Color(0xFF333644)),
                  ),
                  child: const Text(
                    'HTTP',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: KaroxTheme.textSecondary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    current.name,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: KaroxTheme.textPrimary,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                const SizedBox(width: 8),
                _buildStatusPill(current.status),
                const SizedBox(width: 6),
                IconButton(
                  icon: const Icon(Icons.close, size: 18, color: KaroxTheme.textSecondary),
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              current.uris.isNotEmpty ? current.uris.first : current.name,
              style: const TextStyle(
                fontSize: 11,
                fontFamily: 'monospace',
                color: Color(0xFF71717A),
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            const SizedBox(height: 16),

            // Live IDM Progress Bar
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${current.progressPercent.toStringAsFixed(1)}%',
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.bold,
                    color: KaroxTheme.textPrimary,
                  ),
                ),
                Text(
                  '${current.formattedDownloaded} / ${current.formattedTotal}',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    fontFamily: 'monospace',
                    color: KaroxTheme.textSecondary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Container(
              height: 14,
              decoration: BoxDecoration(
                color: const Color(0xFF181920),
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: const Color(0xFF272932)),
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(3),
                child: LinearProgressIndicator(
                  value: current.progressPercent / 100.0,
                  backgroundColor: Colors.transparent,
                  valueColor: AlwaysStoppedAnimation<Color>(
                    isComplete
                        ? KaroxTheme.emerald
                        : (isPaused ? KaroxTheme.amber : KaroxTheme.emerald),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 4),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Connection Threads (${current.connections})',
                  style: const TextStyle(
                    fontSize: 10,
                    color: KaroxTheme.textTertiary,
                  ),
                ),
                Text(
                  '${current.progressPercent.toInt()}%',
                  style: const TextStyle(
                    fontSize: 10,
                    color: KaroxTheme.textTertiary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),

            // Metrics Grid
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: const Color(0xFF15161C),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFF262832)),
              ),
              child: Column(
                children: [
                  Row(
                    children: [
                      Expanded(child: _buildMetricItem('Status:', current.status.name.toUpperCase(), isBold: true)),
                      Expanded(child: _buildMetricItem('Transfer Rate:', current.formattedSpeed, color: KaroxTheme.sky)),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(child: _buildMetricItem('File Size:', current.formattedTotal)),
                      Expanded(child: _buildMetricItem('Time Left:', current.eta)),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(child: _buildMetricItem('Downloaded:', current.formattedDownloaded, color: KaroxTheme.emerald)),
                      Expanded(child: _buildMetricItem('Connections:', '${current.connections}')),
                    ],
                  ),
                  const Divider(height: 16, color: Color(0xFF262832)),
                  Row(
                    children: [
                      const Text(
                        'Save To:',
                        style: TextStyle(fontSize: 11, color: KaroxTheme.textSecondary),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${current.saveDir}\\${current.name}',
                          style: const TextStyle(
                            fontSize: 11,
                            fontFamily: 'monospace',
                            color: KaroxTheme.textPrimary,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.copy, size: 14, color: KaroxTheme.textSecondary),
                        padding: EdgeInsets.zero,
                        constraints: const BoxConstraints(),
                        tooltip: 'Copy path',
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: '${current.saveDir}\\${current.name}'));
                        },
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),

            // Footer Actions
            Row(
              children: [
                if (isDownloading)
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF262832),
                      foregroundColor: KaroxTheme.textPrimary,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                    ),
                    icon: const Icon(Icons.pause, size: 16),
                    label: const Text('Pause'),
                    onPressed: () => provider.pauseTask(current.id),
                  )
                else
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: KaroxTheme.emerald,
                      foregroundColor: Colors.black,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                    ),
                    icon: const Icon(Icons.play_arrow, size: 16),
                    label: const Text('Resume'),
                    onPressed: () => provider.resumeTask(current.id),
                  ),
                const SizedBox(width: 8),
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFEF4444),
                    side: const BorderSide(color: Color(0xFFEF4444)),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                  ),
                  icon: const Icon(Icons.stop, size: 16),
                  label: const Text('Cancel'),
                  onPressed: () {
                    provider.pauseTask(current.id);
                    Navigator.of(context).pop();
                  },
                ),
                const Spacer(),
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: KaroxTheme.textPrimary,
                    side: const BorderSide(color: Color(0xFF2E313D)),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                  ),
                  icon: const Icon(Icons.folder_open, size: 16),
                  label: const Text('Open Folder'),
                  onPressed: () {
                    // Open folder in explorer
                  },
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF262832),
                    foregroundColor: KaroxTheme.textPrimary,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                  ),
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('OK'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMetricItem(String label, String value, {Color? color, bool isBold = false}) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 11, color: KaroxTheme.textSecondary),
        ),
        Padding(
          padding: const EdgeInsets.only(right: 16),
          child: Text(
            value,
            style: TextStyle(
              fontSize: 11,
              fontFamily: 'monospace',
              fontWeight: isBold ? FontWeight.bold : FontWeight.w600,
              color: color ?? KaroxTheme.textPrimary,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildStatusPill(TaskStatus status) {
    Color bg;
    Color fg;
    String text;

    switch (status) {
      case TaskStatus.downloading:
        bg = KaroxTheme.emerald.withValues(alpha: 0.15);
        fg = KaroxTheme.emerald;
        text = 'Downloading';
        break;
      case TaskStatus.paused:
        bg = KaroxTheme.amber.withValues(alpha: 0.15);
        fg = KaroxTheme.amber;
        text = 'Paused';
        break;
      case TaskStatus.completed:
        bg = KaroxTheme.sky.withValues(alpha: 0.15);
        fg = KaroxTheme.sky;
        text = 'Completed';
        break;
      case TaskStatus.queued:
        bg = Colors.blue.withValues(alpha: 0.15);
        fg = Colors.lightBlueAccent;
        text = 'Queued';
        break;
      case TaskStatus.error:
        bg = KaroxTheme.rose.withValues(alpha: 0.15);
        fg = KaroxTheme.rose;
        text = 'Error';
        break;
      default:
        bg = Colors.grey.withValues(alpha: 0.15);
        fg = Colors.grey;
        text = status.name;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: fg,
        ),
      ),
    );
  }
}
