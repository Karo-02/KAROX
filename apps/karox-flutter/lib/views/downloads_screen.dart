import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import '../widgets/karox_widgets.dart';
import 'add_download_dialog.dart';
import 'batch_download_dialog.dart';
import 'task_status_dialog.dart';

class DownloadsScreen extends StatefulWidget {
  const DownloadsScreen({super.key});

  @override
  State<DownloadsScreen> createState() => _DownloadsScreenState();
}

class _DownloadsScreenState extends State<DownloadsScreen> {
  String _category = 'all';
  String? _selectedTaskId;

  bool _matchesCategory(DownloadTask task, String cat) {
    if (cat == 'all') return true;
    if (cat == 'unf') return task.status != TaskStatus.completed;
    if (cat == 'fin') return task.status == TaskStatus.completed;
    if (cat.startsWith('queue:')) {
      return task.queueId == cat.substring('queue:'.length);
    }
    return task.fileCategory == cat;
  }

  String _categoryTitle(TaskProvider provider) {
    const map = {
      'all': 'All downloads',
      'unf': 'Unfinished',
      'fin': 'Finished',
      'compressed': 'Compressed',
      'documents': 'Documents',
      'music': 'Music',
      'programs': 'Programs',
      'video': 'Video',
      'torrents': 'Torrents',
    };
    if (_category.startsWith('queue:')) {
      return provider.queueNameFor(_category.substring('queue:'.length));
    }
    return map[_category] ?? 'All downloads';
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final kx = context.kx;
    final isDesktop = MediaQuery.sizeOf(context).width >= 820;
    final query = provider.searchQuery.trim().toLowerCase();

    final filtered = provider.tasks.where((t) {
      if (!_matchesCategory(t, _category)) return false;
      if (query.isEmpty) return true;
      return t.name.toLowerCase().contains(query) ||
          t.primaryUrl.toLowerCase().contains(query);
    }).toList();

    final selected = filtered.cast<DownloadTask?>().firstWhere(
          (t) => t?.id == _selectedTaskId,
          orElse: () => filtered.isNotEmpty ? filtered.first : null,
        );

    final completedCount = provider.completedCount;

    if (!isDesktop) {
      return _buildMobile(context, provider, kx, filtered, completedCount);
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Left 228px Categories Rail
          SizedBox(
            width: 228,
            child: _buildSidebar(context, provider, kx),
          ),
          const SizedBox(width: 12),
          // Right Rounded Content Card
          Expanded(
            child: Container(
              decoration: BoxDecoration(
                color: kx.panel,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: kx.line),
              ),
              clipBehavior: Clip.antiAlias,
              child: Column(
                children: [
                  _buildHeaderRow(context, provider, kx, filtered.length),
                  _buildActionToolbar(
                    context,
                    provider,
                    kx,
                    selected,
                    completedCount,
                  ),
                  Divider(height: 1, color: kx.line),
                  Expanded(
                    child: _buildDesktopTable(
                      context,
                      provider,
                      kx,
                      filtered,
                      selected,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSidebar(
      BuildContext context, TaskProvider provider, KaroxPalette kx) {
    final primary = [
      ('all', 'All downloads', Icons.inbox_rounded),
      ('unf', 'Unfinished', Icons.timelapse_rounded),
      ('fin', 'Finished', Icons.check_circle_outline_rounded),
    ];
    final fileTypes = [
      ('compressed', 'Compressed', Icons.folder_zip_outlined),
      ('documents', 'Documents', Icons.description_outlined),
      ('music', 'Music', Icons.music_note_outlined),
      ('programs', 'Programs', Icons.apps_rounded),
      ('video', 'Video', Icons.movie_outlined),
      ('torrents', 'Torrents', Icons.hub_outlined),
    ];

    Widget navItem(String key, String label, IconData icon) {
      final active = _category == key;
      final count =
          provider.tasks.where((t) => _matchesCategory(t, key)).length;
      return InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: () => setState(() => _category = key),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: active ? kx.active : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Row(
            children: [
              Icon(icon, size: 16, color: active ? kx.text : kx.text2),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: active ? kx.text : kx.text2,
                    fontSize: 13,
                    fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                  ),
                ),
              ),
              Text(
                '$count',
                style: TextStyle(color: kx.muted, fontSize: 12),
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.only(bottom: 12),
            children: [
              for (final item in primary) navItem(item.$1, item.$2, item.$3),
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 14, 10, 6),
                child: Text(
                  'File types',
                  style: TextStyle(
                    color: kx.muted,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              for (final item in fileTypes) navItem(item.$1, item.$2, item.$3),
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 14, 10, 6),
                child: Text(
                  'Queues',
                  style: TextStyle(
                    color: kx.muted,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              for (final q in provider.queues)
                navItem('queue:${q.id}', q.name, iconForQueue(q.icon)),
            ],
          ),
        ),
        // Bottom storage card
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: kx.panel,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: kx.line),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      provider.settings.downloadStagingMode ==
                              StagingMode.tempFolder
                          ? 'Download Data'
                          : 'Direct Storage',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: kx.text,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    provider.isNativeEngine ? 'Rust Core' : 'Ready',
                    style: TextStyle(color: kx.ok, fontSize: 11.5),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(3),
                child: LinearProgressIndicator(
                  minHeight: 5,
                  value: 0.42,
                  backgroundColor: kx.track,
                  valueColor: AlwaysStoppedAnimation<Color>(kx.text2),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '${provider.tasks.length} tracked ${provider.tasks.length == 1 ? 'file' : 'files'}',
                style: TextStyle(color: kx.muted, fontSize: 12),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildHeaderRow(
    BuildContext context,
    TaskProvider provider,
    KaroxPalette kx,
    int count,
  ) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 10),
      child: Wrap(
        spacing: 10,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(
            _categoryTitle(provider),
            style: TextStyle(
              color: kx.text,
              fontSize: 21,
              fontWeight: FontWeight.w700,
              letterSpacing: -0.3,
            ),
          ),
          Text(
            '$count ${count == 1 ? 'file' : 'files'}',
            style: TextStyle(color: kx.muted, fontSize: 13),
          ),
          const SizedBox(width: 8),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: kx.text,
              side: BorderSide(color: kx.line2),
              backgroundColor: kx.panel2,
            ),
            onPressed: () => showDialog<void>(
              context: context,
              builder: (_) => const BatchDownloadDialog(),
            ),
            icon: const Icon(Icons.playlist_add_rounded, size: 17),
            label: const Text('Add several links'),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: kx.primaryBg,
              foregroundColor: Colors.white,
            ),
            onPressed: () => showDialog<void>(
              context: context,
              builder: (_) => const AddDownloadDialog(),
            ),
            icon: const Icon(Icons.add_rounded, size: 17),
            label: const Text('Add download'),
          ),
        ],
      ),
    );
  }

  Widget _buildActionToolbar(
    BuildContext context,
    TaskProvider provider,
    KaroxPalette kx,
    DownloadTask? selected,
    int completedCount,
  ) {
    final canResume = selected != null &&
        (selected.status == TaskStatus.paused ||
            selected.status == TaskStatus.queued ||
            selected.status == TaskStatus.error);
    final canPause =
        selected != null && selected.status == TaskStatus.downloading;

    Widget ghostBtn(
        IconData icon, String label, VoidCallback? onPressed) {
      return TextButton.icon(
        style: TextButton.styleFrom(
          foregroundColor: onPressed != null ? kx.text : kx.muted,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          textStyle:
              const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500),
        ),
        onPressed: onPressed,
        icon: Icon(icon, size: 16),
        label: Text(label),
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 14, 10),
      child: Wrap(
        spacing: 4,
        runSpacing: 6,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          ghostBtn(
            Icons.play_arrow_rounded,
            'Resume',
            canResume ? () => provider.resumeTask(selected.id) : null,
          ),
          ghostBtn(
            Icons.pause_rounded,
            'Pause',
            canPause ? () => provider.pauseTask(selected.id) : null,
          ),
          ghostBtn(
            Icons.stop_rounded,
            'Stop all',
            provider.pauseAllTasks,
          ),
          ghostBtn(
            Icons.delete_outline_rounded,
            'Delete',
            selected != null
                ? () => provider.removeTask(selected.id, deleteFiles: false)
                : null,
          ),
          ghostBtn(
            Icons.check_circle_outline_rounded,
            'Delete All Completed',
            completedCount > 0
                ? () {
                    final removed = provider.deleteAllCompleted();
                    if (removed > 0) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                              'Removed $removed completed download(s) from queues (files kept on disk)'),
                          duration: const Duration(seconds: 2),
                        ),
                      );
                    }
                  }
                : null,
          ),
          Container(
            width: 1,
            height: 20,
            margin: const EdgeInsets.symmetric(horizontal: 4),
            color: kx.line2,
          ),
          ghostBtn(
            Icons.bar_chart_rounded,
            'File status',
            selected != null
                ? () => showDialog<void>(
                      context: context,
                      builder: (_) => TaskStatusDialog(taskId: selected.id),
                    )
                : null,
          ),
          const SizedBox(width: 12),
          ..._buildQueueControls(context, provider, kx),
        ],
      ),
    );
  }

  List<Widget> _buildQueueControls(
    BuildContext context,
    TaskProvider provider,
    KaroxPalette kx,
  ) {
    final isGeneral =
        _category == 'all' || _category == 'unf' || _category == 'fin';
    if (isGeneral) {
      return [
        _buildStartQueueMenu(provider, kx),
        const SizedBox(width: 6),
        _buildPauseQueueMenu(provider, kx),
      ];
    }

    if (_category.startsWith('queue:')) {
      final qid = _category.substring('queue:'.length);
      final queue = provider.queues.cast<DownloadQueue?>().firstWhere(
            (q) => q?.id == qid,
            orElse: () => null,
          );
      final rawName = queue?.name ?? provider.queueNameFor(qid);
      final label = rawName.toLowerCase().endsWith('queue')
          ? rawName
          : '$rawName queue';
      final isRunning = queue?.running ?? false;

      return [
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: !isRunning ? kx.text : kx.muted,
            side: BorderSide(color: kx.line2),
            backgroundColor: kx.panel2,
          ),
          onPressed: !isRunning ? () => provider.startQueue(qid) : null,
          icon: const Icon(Icons.play_arrow_rounded, size: 16),
          label: Text('Start $label'),
        ),
        const SizedBox(width: 6),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: isRunning ? kx.text : kx.muted,
            side: BorderSide(color: kx.line2),
            backgroundColor: kx.panel2,
          ),
          onPressed: isRunning ? () => provider.pauseQueue(qid) : null,
          icon: const Icon(Icons.stop_rounded, size: 16),
          label: Text('Stop $label'),
        ),
      ];
    }

    // File type category
    final rawName = _categoryTitle(provider);
    final label =
        rawName.toLowerCase().endsWith('queue') ? rawName : '$rawName queue';
    final matchingTasks =
        provider.tasks.where((t) => t.fileCategory == _category).toList();
    final canStart = matchingTasks.any((t) =>
        t.status == TaskStatus.paused ||
        t.status == TaskStatus.queued ||
        t.status == TaskStatus.error);
    final canStop =
        matchingTasks.any((t) => t.status == TaskStatus.downloading);

    return [
      OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: canStart ? kx.text : kx.muted,
          side: BorderSide(color: kx.line2),
          backgroundColor: kx.panel2,
        ),
        onPressed: canStart
            ? () {
                for (final t in matchingTasks) {
                  if (t.status == TaskStatus.paused ||
                      t.status == TaskStatus.queued ||
                      t.status == TaskStatus.error) {
                    provider.resumeTask(t.id);
                  }
                }
              }
            : null,
        icon: const Icon(Icons.play_arrow_rounded, size: 16),
        label: Text('Start $label'),
      ),
      const SizedBox(width: 6),
      OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: canStop ? kx.text : kx.muted,
          side: BorderSide(color: kx.line2),
          backgroundColor: kx.panel2,
        ),
        onPressed: canStop
            ? () {
                for (final t in matchingTasks) {
                  if (t.status == TaskStatus.downloading) {
                    provider.pauseTask(t.id);
                  }
                }
              }
            : null,
        icon: const Icon(Icons.stop_rounded, size: 16),
        label: Text('Stop $label'),
      ),
    ];
  }

  Widget _buildStartQueueMenu(TaskProvider provider, KaroxPalette kx) {
    return PopupMenuButton<String>(
      tooltip: 'Start queue',
      offset: const Offset(0, 38),
      onSelected: (value) {
        if (value == '__all__') {
          provider.startAllQueues();
        } else {
          provider.startQueue(value);
        }
      },
      itemBuilder: (context) => [
        PopupMenuItem<String>(
          value: '__all__',
          child: Row(
            children: [
              Icon(Icons.play_arrow_rounded, size: 16, color: kx.text),
              const SizedBox(width: 8),
              Text(
                'Start All',
                style: TextStyle(
                  color: kx.text,
                  fontWeight: FontWeight.w600,
                  fontSize: 13,
                ),
              ),
            ],
          ),
        ),
        const PopupMenuDivider(),
        for (final q in provider.queues)
          PopupMenuItem<String>(
            value: q.id,
            child: Row(
              children: [
                Icon(iconForQueue(q.icon), size: 15, color: kx.text2),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Start ${q.shortLabel}',
                    style: TextStyle(color: kx.text2, fontSize: 13),
                  ),
                ),
                if (q.isActive)
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: kx.ok,
                      shape: BoxShape.circle,
                    ),
                  ),
              ],
            ),
          ),
      ],
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: kx.panel2,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: kx.line2),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.play_arrow_rounded, size: 15, color: kx.text),
            const SizedBox(width: 5),
            Text(
              'Start Queue',
              style: TextStyle(
                color: kx.text,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(width: 4),
            Icon(Icons.keyboard_arrow_down_rounded, size: 15, color: kx.muted),
          ],
        ),
      ),
    );
  }

  Widget _buildPauseQueueMenu(TaskProvider provider, KaroxPalette kx) {
    return PopupMenuButton<String>(
      tooltip: 'Pause queue',
      offset: const Offset(0, 38),
      onSelected: (value) {
        if (value == '__all__') {
          provider.pauseAllQueues();
        } else {
          provider.pauseQueue(value);
        }
      },
      itemBuilder: (context) => [
        PopupMenuItem<String>(
          value: '__all__',
          child: Row(
            children: [
              Icon(Icons.pause_rounded, size: 16, color: kx.text),
              const SizedBox(width: 8),
              Text(
                'Pause All',
                style: TextStyle(
                  color: kx.text,
                  fontWeight: FontWeight.w600,
                  fontSize: 13,
                ),
              ),
            ],
          ),
        ),
        const PopupMenuDivider(),
        for (final q in provider.queues)
          PopupMenuItem<String>(
            value: q.id,
            child: Row(
              children: [
                Icon(iconForQueue(q.icon), size: 15, color: kx.text2),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Pause ${q.shortLabel}',
                    style: TextStyle(color: kx.text2, fontSize: 13),
                  ),
                ),
                if (q.isActive)
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: kx.ok,
                      shape: BoxShape.circle,
                    ),
                  ),
              ],
            ),
          ),
      ],
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: kx.panel2,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: kx.line2),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.pause_rounded, size: 15, color: kx.text),
            const SizedBox(width: 5),
            Text(
              'Pause Queue',
              style: TextStyle(
                color: kx.text,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(width: 4),
            Icon(Icons.keyboard_arrow_down_rounded, size: 15, color: kx.muted),
          ],
        ),
      ),
    );
  }

  Widget _buildDesktopTable(
    BuildContext context,
    TaskProvider provider,
    KaroxPalette kx,
    List<DownloadTask> tasks,
    DownloadTask? selected,
  ) {
    if (tasks.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.download_for_offline_outlined,
                size: 40, color: kx.muted),
            const SizedBox(height: 10),
            Text(
              'Nothing here yet',
              style: TextStyle(
                color: kx.text,
                fontSize: 15,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Add a download link or paste links to start.',
              style: TextStyle(color: kx.text2, fontSize: 13),
            ),
          ],
        ),
      );
    }

    return Column(
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: kx.line)),
          ),
          child: Row(
            children: [
              const SizedBox(width: 44),
              Expanded(
                  flex: 4,
                  child: Text('Name',
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
              SizedBox(
                  width: 82,
                  child: Text('Size',
                      textAlign: TextAlign.right,
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
              const SizedBox(width: 16),
              Expanded(
                  flex: 3,
                  child: Text('Progress',
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
              SizedBox(
                  width: 90,
                  child: Text('Speed',
                      textAlign: TextAlign.right,
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
              const SizedBox(width: 12),
              SizedBox(
                  width: 74,
                  child: Text('Time left',
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
              SizedBox(
                  width: 132,
                  child: Text('Status',
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
              SizedBox(
                  width: 96,
                  child: Text('Queue',
                      style: TextStyle(
                          color: kx.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))),
            ],
          ),
        ),
        Expanded(
          child: ListView.separated(
            itemCount: tasks.length,
            separatorBuilder: (_, __) => Divider(height: 1, color: kx.line),
            itemBuilder: (context, index) {
              final task = tasks[index];
              final isSelected = selected?.id == task.id;
              final qName = provider.queueNameFor(task.queueId);
              final pct = task.progressPercent;

              return InkWell(
                onTap: () => setState(() => _selectedTaskId = task.id),
                onDoubleTap: () {
                  setState(() => _selectedTaskId = task.id);
                  showDialog<void>(
                    context: context,
                    builder: (_) => TaskStatusDialog(taskId: task.id),
                  );
                },
                child: Container(
                  color: isSelected ? kx.selected : Colors.transparent,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                  child: Row(
                    children: [
                      KaroxExtBadge(ext: task.extensionBadge),
                      const SizedBox(width: 10),
                      Expanded(
                        flex: 4,
                        child: Text(
                          task.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: kx.text,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      SizedBox(
                        width: 82,
                        child: Text(
                          task.totalBytes > 0 ? formatBytes(task.totalBytes) : '—',
                          textAlign: TextAlign.right,
                          style: TextStyle(color: kx.text2, fontSize: 12.5),
                        ),
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        flex: 3,
                        child: Row(
                          children: [
                            Expanded(
                              child: KaroxSegmentedBar(
                                segments: task.segmentProgress,
                                percent: pct,
                                status: task.status,
                              ),
                            ),
                            const SizedBox(width: 8),
                            SizedBox(
                              width: 36,
                              child: Text(
                                '${pct.round()}%',
                                textAlign: TextAlign.right,
                                style:
                                    TextStyle(color: kx.text2, fontSize: 12),
                              ),
                            ),
                          ],
                        ),
                      ),
                      SizedBox(
                        width: 90,
                        child: Text(
                          task.status == TaskStatus.downloading &&
                                  task.downloadSpeed > 0
                              ? formatSpeed(task.downloadSpeed)
                              : '',
                          textAlign: TextAlign.right,
                          style: TextStyle(color: kx.text2, fontSize: 12.5),
                        ),
                      ),
                      const SizedBox(width: 12),
                      SizedBox(
                        width: 74,
                        child: Text(
                          task.etaString,
                          style: TextStyle(color: kx.text2, fontSize: 12),
                        ),
                      ),
                      SizedBox(
                        width: 132,
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: KaroxStatusTag(task: task, queueName: qName),
                        ),
                      ),
                      SizedBox(
                        width: 96,
                        child: Text(
                          qName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: kx.text2, fontSize: 12.5),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _buildMobile(
    BuildContext context,
    TaskProvider provider,
    KaroxPalette kx,
    List<DownloadTask> tasks,
    int completedCount,
  ) {
    final chips = [
      ('all', 'All'),
      ('unf', 'Unfinished'),
      ('fin', 'Finished'),
      for (final q in provider.queues) ('queue:${q.id}', q.shortLabel),
    ];

    return Column(
      children: [
        // Filter chips bar
        SizedBox(
          height: 44,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            itemCount: chips.length,
            separatorBuilder: (_, __) => const SizedBox(width: 6),
            itemBuilder: (context, index) {
              final item = chips[index];
              final active = _category == item.$1;
              return ChoiceChip(
                label: Text(item.$2),
                selected: active,
                onSelected: (_) => setState(() => _category = item.$1),
                backgroundColor: kx.panel,
                selectedColor: kx.primaryTint,
                labelStyle: TextStyle(
                  color: active ? kx.accent : kx.text2,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
                side: BorderSide(color: active ? kx.accent : kx.line),
              );
            },
          ),
        ),
        // Queue & Completed quick actions row
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            children: [
              _buildStartQueueMenu(provider, kx),
              const SizedBox(width: 8),
              _buildPauseQueueMenu(provider, kx),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: completedCount > 0 ? kx.text : kx.muted,
                  side: BorderSide(color: kx.line2),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                ),
                onPressed: completedCount > 0
                    ? () => provider.deleteAllCompleted()
                    : null,
                icon: const Icon(Icons.check_circle_outline_rounded, size: 15),
                label: const Text('Delete All Completed',
                    style: TextStyle(fontSize: 12)),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: kx.text,
                  side: BorderSide(color: kx.line2),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                ),
                onPressed: () => showDialog<void>(
                  context: context,
                  builder: (_) => const BatchDownloadDialog(),
                ),
                icon: const Icon(Icons.playlist_add_rounded, size: 15),
                label: const Text('Batch', style: TextStyle(fontSize: 12)),
              ),
            ],
          ),
        ),
        Expanded(
          child: tasks.isEmpty
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.download_for_offline_outlined,
                          size: 42, color: kx.muted),
                      const SizedBox(height: 10),
                      Text(
                        'No downloads yet',
                        style: TextStyle(
                          color: kx.text,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Tap + to start a new download',
                        style: TextStyle(color: kx.text2, fontSize: 13),
                      ),
                    ],
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(12, 4, 12, 88),
                  itemCount: tasks.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final task = tasks[index];
                    final pct = task.progressPercent;
                    final qName = provider.queueNameFor(task.queueId);
                    final isRunning = task.status == TaskStatus.downloading;
                    return InkWell(
                      borderRadius: BorderRadius.circular(14),
                      onTap: () => showDialog<void>(
                        context: context,
                        builder: (_) => TaskStatusDialog(taskId: task.id),
                      ),
                      child: Container(
                        padding: const EdgeInsets.all(14),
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
                                KaroxExtBadge(ext: task.extensionBadge),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    task.name,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      color: kx.text,
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                IconButton(
                                  visualDensity: VisualDensity.compact,
                                  icon: Icon(
                                    isRunning
                                        ? Icons.pause_rounded
                                        : Icons.play_arrow_rounded,
                                    size: 20,
                                    color: kx.accent,
                                  ),
                                  onPressed: task.status == TaskStatus.completed
                                      ? null
                                      : () => isRunning
                                          ? provider.pauseTask(task.id)
                                          : provider.resumeTask(task.id),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                Expanded(
                                  child: KaroxSegmentedBar(
                                    segments: task.segmentProgress,
                                    percent: pct,
                                    status: task.status,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  '${pct.round()}%',
                                  style:
                                      TextStyle(color: kx.text2, fontSize: 12),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                KaroxStatusTag(task: task, queueName: qName),
                                const Spacer(),
                                Text(
                                  isRunning && task.downloadSpeed > 0
                                      ? '${formatSpeed(task.downloadSpeed)} · ${formatBytes(task.totalBytes)}'
                                      : task.totalBytes > 0
                                          ? formatBytes(task.totalBytes)
                                          : qName,
                                  style:
                                      TextStyle(color: kx.muted, fontSize: 11.5),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
