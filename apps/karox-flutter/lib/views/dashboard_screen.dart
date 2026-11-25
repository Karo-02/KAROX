import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import '../widgets/karox_widgets.dart';

class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final kx = context.kx;
    final activeTasks = provider.tasks
        .where((t) => t.status == TaskStatus.downloading)
        .toList();
    final totalDownloaded = provider.tasks.fold<int>(
      0,
      (sum, t) => sum + t.downloadedBytes,
    );
    final isWide = MediaQuery.sizeOf(context).width >= 820;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Header
          Row(
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Dashboard',
                    style: TextStyle(
                      color: kx.text,
                      fontSize: 22,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    'Live transfer telemetry and active queues',
                    style: TextStyle(color: kx.muted, fontSize: 12.5),
                  ),
                ],
              ),
              const Spacer(),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Checkbox(
                    value: provider.settings.startTab == 'dashboard',
                    onChanged: (v) => provider.updateSettings(
                      provider.settings.copyWith(
                        startTab: v == true ? 'dashboard' : 'downloads',
                      ),
                    ),
                  ),
                  Text(
                    'Open Karox on this tab',
                    style: TextStyle(color: kx.text2, fontSize: 12.5),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),

          // 4-Stat Strip
          GridView.count(
            crossAxisCount: isWide ? 4 : 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            crossAxisSpacing: 12,
            mainAxisSpacing: 12,
            childAspectRatio: isWide ? 2.4 : 1.9,
            children: [
              _statCard(
                'Download speed',
                formatSpeed(provider.totalDownloadSpeed),
                provider.settings.limitedMode ? 'Limited' : 'Full speed',
                kx.accent,
                kx,
              ),
              _statCard(
                'Transferred',
                formatBytes(totalDownloaded),
                '${provider.completedCount} completed',
                kx.ok,
                kx,
              ),
              _statCard(
                'Active now',
                '${provider.activeCount}',
                '${provider.settings.connectionsPerFile} conn/file',
                kx.text,
                kx,
              ),
              _statCard(
                'Waiting in queues',
                '${provider.waitingCount}',
                '${provider.queues.length} queues',
                kx.warn,
                kx,
              ),
            ],
          ),
          const SizedBox(height: 16),

          // Speed chart + Active now
          if (isWide)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  flex: 3,
                  child: _speedChartCard(provider.speedHistory, kx),
                ),
                const SizedBox(width: 12),
                Expanded(
                  flex: 2,
                  child: _activeNowCard(provider, activeTasks, kx),
                ),
              ],
            )
          else ...[
            _speedChartCard(provider.speedHistory, kx),
            const SizedBox(height: 12),
            _activeNowCard(provider, activeTasks, kx),
          ],
          const SizedBox(height: 16),

          // Engine + Staging Status Card
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: kx.panel,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: kx.line),
            ),
            child: Wrap(
              spacing: 24,
              runSpacing: 12,
              children: [
                _kv('Engine',
                    provider.isNativeEngine ? 'Native Rust Core (FFI)' : 'Dart Engine', kx),
                _kv(
                  'Staging mode',
                  provider.settings.downloadStagingMode == StagingMode.tempFolder
                      ? 'Download Data (IDM-style)'
                      : 'Direct in folder',
                  kx,
                ),
                _kv('Default folder', provider.settings.defaultSaveDir, kx),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _statCard(
    String label,
    String value,
    String sub,
    Color accent,
    KaroxPalette kx,
  ) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: kx.panel,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kx.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(label, style: TextStyle(color: kx.muted, fontSize: 12)),
          const SizedBox(height: 4),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: accent,
              fontSize: 20,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 2),
          Text(sub, style: TextStyle(color: kx.text2, fontSize: 11.5)),
        ],
      ),
    );
  }

  Widget _speedChartCard(List<int> history, KaroxPalette kx) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: kx.panel,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kx.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                'Download speed',
                style: TextStyle(
                  color: kx.text,
                  fontSize: 14.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const Spacer(),
              Text(
                'Live',
                style: TextStyle(
                  color: kx.ok,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SizedBox(
            height: 140,
            width: double.infinity,
            child: CustomPaint(
              painter: _SpeedChartPainter(
                points: history,
                lineColor: kx.accent,
                gridColor: kx.line,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _activeNowCard(
    TaskProvider provider,
    List<DownloadTask> activeTasks,
    KaroxPalette kx,
  ) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: kx.panel,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kx.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Active now',
            style: TextStyle(
              color: kx.text,
              fontSize: 14.5,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 12),
          if (activeTasks.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 34),
              child: Center(
                child: Text(
                  'No active downloads',
                  style: TextStyle(color: kx.muted, fontSize: 13),
                ),
              ),
            )
          else
            for (final task in activeTasks.take(4)) ...[
              Row(
                children: [
                  Expanded(
                    child: Text(
                      task.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: kx.text,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    formatSpeed(task.downloadSpeed),
                    style: TextStyle(color: kx.accent, fontSize: 12),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              KaroxSegmentedBar(
                segments: task.segmentProgress,
                percent: task.progressPercent,
                status: task.status,
              ),
              const SizedBox(height: 12),
            ],
        ],
      ),
    );
  }

  Widget _kv(String label, String value, KaroxPalette kx) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(color: kx.muted, fontSize: 11.5)),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              color: kx.text,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      );
}

class _SpeedChartPainter extends CustomPainter {
  final List<int> points;
  final Color lineColor;
  final Color gridColor;

  _SpeedChartPainter({
    required this.points,
    required this.lineColor,
    required this.gridColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    for (var i = 1; i <= 3; i++) {
      final y = size.height * (i / 4);
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    if (points.length < 2) return;
    final maxVal = math.max(1024 * 100, points.reduce(math.max)).toDouble();
    final path = Path();
    final fillPath = Path();

    for (var i = 0; i < points.length; i++) {
      final x = (i / (points.length - 1)) * size.width;
      final y = size.height - ((points[i] / maxVal) * (size.height - 12)) - 4;
      if (i == 0) {
        path.moveTo(x, y);
        fillPath.moveTo(x, size.height);
        fillPath.lineTo(x, y);
      } else {
        path.lineTo(x, y);
        fillPath.lineTo(x, y);
      }
    }
    fillPath.lineTo(size.width, size.height);
    fillPath.close();

    final fillPaint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [
          lineColor.withValues(alpha: 0.28),
          lineColor.withValues(alpha: 0.0),
        ],
      ).createShader(Rect.fromLTWH(0, 0, size.width, size.height));
    canvas.drawPath(fillPath, fillPaint);

    final strokePaint = Paint()
      ..color = lineColor
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;
    canvas.drawPath(path, strokePaint);
  }

  @override
  bool shouldRepaint(covariant _SpeedChartPainter oldDelegate) => true;
}
