import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../models/task.dart';

class KaroxLogo extends StatelessWidget {
  final double size;
  const KaroxLogo({super.key, this.size = 24});

  @override
  Widget build(BuildContext context) {
    final kx = context.kx;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: kx.primaryBg,
        borderRadius: BorderRadius.circular(size * 0.27),
        boxShadow: [
          BoxShadow(
            color: kx.primaryBg.withValues(alpha: 0.35),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      alignment: Alignment.center,
      child: Text(
        'K',
        style: TextStyle(
          color: Colors.white,
          fontWeight: FontWeight.w800,
          fontSize: size * 0.56,
          height: 1.0,
        ),
      ),
    );
  }
}

class KaroxSegmentedBar extends StatelessWidget {
  final List<double> segments;
  final double percent;
  final TaskStatus status;
  final double height;

  const KaroxSegmentedBar({
    super.key,
    required this.segments,
    required this.percent,
    required this.status,
    this.height = 6,
  });

  Color _toneColor(KaroxPalette kx) {
    switch (status) {
      case TaskStatus.completed:
        return kx.ok;
      case TaskStatus.error:
        return kx.err;
      case TaskStatus.paused:
      case TaskStatus.queued:
        return kx.muted;
      default:
        return kx.accent;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kx = context.kx;
    final fillColor = _toneColor(kx);
    final hasDetailed = segments.any((v) => v > 0);
    final values = List<double>.generate(8, (i) {
      if (status == TaskStatus.completed) return 1.0;
      if (hasDetailed && i < segments.length) return segments[i].clamp(0.0, 1.0);
      final filled = (percent / 100.0) * 8.0;
      return (filled - i).clamp(0.0, 1.0);
    });

    return Row(
      children: List.generate(8, (i) {
        return Expanded(
          child: Container(
            height: height,
            margin: EdgeInsets.only(right: i == 7 ? 0 : 2.5),
            decoration: BoxDecoration(
              color: kx.track,
              borderRadius: BorderRadius.circular(2),
            ),
            clipBehavior: Clip.antiAlias,
            alignment: Alignment.centerLeft,
            child: FractionallySizedBox(
              widthFactor: values[i],
              child: Container(color: fillColor),
            ),
          ),
        );
      }),
    );
  }
}

class KaroxStatusTag extends StatelessWidget {
  final DownloadTask task;
  final String queueName;

  const KaroxStatusTag({
    super.key,
    required this.task,
    required this.queueName,
  });

  @override
  Widget build(BuildContext context) {
    final kx = context.kx;
    late final Color fg;
    late final Color bg;
    late final String label;

    switch (task.status) {
      case TaskStatus.downloading:
        fg = kx.accent;
        bg = kx.primaryTint;
        label = 'Downloading';
        break;
      case TaskStatus.finalizing:
        fg = kx.accent;
        bg = kx.primaryTint;
        label = 'Finalizing';
        break;
      case TaskStatus.completed:
        fg = kx.ok;
        bg = kx.okTint;
        label = 'Complete';
        break;
      case TaskStatus.error:
        fg = kx.err;
        bg = kx.errTint;
        label = 'Failed';
        break;
      case TaskStatus.queued:
        fg = kx.warn;
        bg = kx.warnTint;
        label = 'Waiting in $queueName';
        break;
      case TaskStatus.paused:
        fg = kx.text2;
        bg = kx.panel2;
        label = 'Paused';
        break;
      case TaskStatus.fetchingMetadata:
        fg = kx.accent;
        bg = kx.primaryTint;
        label = 'Connecting';
        break;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(color: fg, shape: BoxShape.circle),
          ),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              label,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: fg,
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class KaroxExtBadge extends StatelessWidget {
  final String ext;
  const KaroxExtBadge({super.key, required this.ext});

  @override
  Widget build(BuildContext context) {
    final kx = context.kx;
    return Container(
      width: 36,
      height: 24,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: kx.panel2,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: kx.line),
      ),
      child: Text(
        ext,
        style: TextStyle(
          color: kx.text2,
          fontSize: 10,
          fontWeight: FontWeight.w700,
          fontFamily: 'monospace',
        ),
      ),
    );
  }
}

IconData iconForQueue(String icon) {
  switch (icon) {
    case 'bolt':
      return Icons.bolt_rounded;
    case 'moon':
      return Icons.nightlight_round;
    case 'cal':
    case 'calendar':
      return Icons.calendar_today_rounded;
    case 'archive':
      return Icons.inventory_2_outlined;
    case 'gauge':
      return Icons.speed_rounded;
    case 'video':
      return Icons.movie_outlined;
    default:
      return Icons.inbox_rounded;
  }
}
