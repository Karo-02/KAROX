import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import '../widgets/karox_widgets.dart';

class QueuesScreen extends StatefulWidget {
  const QueuesScreen({super.key});

  @override
  State<QueuesScreen> createState() => _QueuesScreenState();
}

class _QueuesScreenState extends State<QueuesScreen> {
  String _selectedQueueId = 'main';
  int _tab = 0; // 0 = Settings/Schedule, 1 = Files

  Future<void> _promptCreateQueue(BuildContext context) async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New queue'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'e.g. Night downloads'),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text.trim()),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (name != null && name.isNotEmpty && context.mounted) {
      final created = context.read<TaskProvider>().createQueue(name: name);
      if (created != null) {
        setState(() => _selectedQueueId = created.id);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final kx = context.kx;
    final queues = provider.queues;
    final selected = queues.cast<DownloadQueue?>().firstWhere(
          (q) => q?.id == _selectedQueueId,
          orElse: () => queues.isNotEmpty ? queues.first : null,
        );
    final isWide = MediaQuery.sizeOf(context).width >= 820;

    if (selected == null) {
      return Center(
        child: Text('No queues configured', style: TextStyle(color: kx.muted)),
      );
    }

    final queueTasks =
        provider.tasks.where((t) => t.queueId == selected.id).toList();

    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        children: [
          // Header actions
          Row(
            children: [
              Text(
                'Queues',
                style: TextStyle(
                  color: kx.text,
                  fontSize: 21,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const Spacer(),
              OutlinedButton.icon(
                onPressed: () => _promptCreateQueue(context),
                icon: const Icon(Icons.add_rounded, size: 16),
                label: const Text('New queue'),
              ),
              const SizedBox(width: 8),
              if (selected.id != 'main')
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(foregroundColor: kx.err),
                  onPressed: () {
                    provider.deleteQueue(selected.id);
                    setState(() => _selectedQueueId = 'main');
                  },
                  icon: const Icon(Icons.delete_outline_rounded, size: 16),
                  label: const Text('Delete'),
                ),
              const SizedBox(width: 8),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: selected.isActive ? kx.panel2 : kx.primaryBg,
                  foregroundColor: selected.isActive ? kx.text : Colors.white,
                ),
                onPressed: () => selected.isActive
                    ? provider.pauseQueue(selected.id)
                    : provider.startQueue(selected.id),
                icon: Icon(
                  selected.isActive
                      ? Icons.pause_rounded
                      : Icons.play_arrow_rounded,
                  size: 16,
                ),
                label: Text(selected.isActive ? 'Stop' : 'Start now'),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Expanded(
            child: isWide
                ? Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SizedBox(
                        width: 240,
                        child: _buildQueueList(queues, selected, provider, kx),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: _buildQueueDetail(
                            selected, queueTasks, provider, kx),
                      ),
                    ],
                  )
                : Column(
                    children: [
                      SizedBox(
                        height: 60,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          itemCount: queues.length,
                          separatorBuilder: (_, __) =>
                              const SizedBox(width: 8),
                          itemBuilder: (_, i) {
                            final q = queues[i];
                            final active = q.id == selected.id;
                            return ChoiceChip(
                              avatar: Icon(iconForQueue(q.icon), size: 16),
                              label: Text(q.name),
                              selected: active,
                              onSelected: (_) =>
                                  setState(() => _selectedQueueId = q.id),
                            );
                          },
                        ),
                      ),
                      const SizedBox(height: 10),
                      Expanded(
                        child: _buildQueueDetail(
                            selected, queueTasks, provider, kx),
                      ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildQueueList(
    List<DownloadQueue> queues,
    DownloadQueue selected,
    TaskProvider provider,
    KaroxPalette kx,
  ) {
    return Container(
      decoration: BoxDecoration(
        color: kx.panel,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kx.line),
      ),
      child: ListView.separated(
        padding: const EdgeInsets.all(8),
        itemCount: queues.length,
        separatorBuilder: (_, __) => const SizedBox(height: 4),
        itemBuilder: (context, index) {
          final q = queues[index];
          final active = q.id == selected.id;
          final count =
              provider.tasks.where((t) => t.queueId == q.id).length;
          return InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: () => setState(() => _selectedQueueId = q.id),
            child: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: active ? kx.active : Colors.transparent,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: q.isActive ? kx.primaryTint : kx.panel2,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(
                      iconForQueue(q.icon),
                      size: 17,
                      color: q.isActive ? kx.accent : kx.text2,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          q.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: kx.text,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          '${q.isActive ? 'Running' : 'Stopped'} · $count files',
                          style: TextStyle(color: kx.muted, fontSize: 11.5),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildQueueDetail(
    DownloadQueue queue,
    List<DownloadTask> queueTasks,
    TaskProvider provider,
    KaroxPalette kx,
  ) {
    return Container(
      decoration: BoxDecoration(
        color: kx.panel,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kx.line),
      ),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SegmentedButton<int>(
            segments: [
              const ButtonSegment(value: 0, label: Text('Schedule & Rules')),
              ButtonSegment(
                  value: 1, label: Text('Files (${queueTasks.length})')),
            ],
            selected: {_tab},
            onSelectionChanged: (s) => setState(() => _tab = s.first),
          ),
          const SizedBox(height: 16),
          Expanded(
            child: _tab == 0
                ? ListView(
                    children: [
                      _settingRow(
                        'Concurrent downloads',
                        'Maximum active files in ${queue.name}',
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              onPressed: queue.maxConcurrent > 1
                                  ? () => provider.updateQueue(queue.copyWith(
                                      maxConcurrent: queue.maxConcurrent - 1))
                                  : null,
                              icon: const Icon(Icons.remove_circle_outline),
                            ),
                            Text(
                              '${queue.maxConcurrent}',
                              style: TextStyle(
                                  color: kx.text,
                                  fontWeight: FontWeight.w700),
                            ),
                            IconButton(
                              onPressed: queue.maxConcurrent < 16
                                  ? () => provider.updateQueue(queue.copyWith(
                                      maxConcurrent: queue.maxConcurrent + 1))
                                  : null,
                              icon: const Icon(Icons.add_circle_outline),
                            ),
                          ],
                        ),
                        kx,
                      ),
                      Divider(color: kx.line),
                      _settingRow(
                        'Schedule mode',
                        'Run this queue manually or on a daily schedule',
                        DropdownButton<String>(
                          value: queue.scheduleMode,
                          dropdownColor: kx.panel2,
                          items: const [
                            DropdownMenuItem(
                                value: 'none', child: Text('Manual')),
                            DropdownMenuItem(
                                value: 'once', child: Text('Once')),
                            DropdownMenuItem(
                                value: 'daily', child: Text('Daily')),
                          ],
                          onChanged: (v) {
                            if (v != null) {
                              provider.updateQueue(
                                  queue.copyWith(scheduleMode: v));
                            }
                          },
                        ),
                        kx,
                      ),
                      Divider(color: kx.line),
                      _settingRow(
                        'When queue finishes',
                        'Action after all files in this queue complete',
                        DropdownButton<String>(
                          value: queue.postAction,
                          dropdownColor: kx.panel2,
                          items: const [
                            DropdownMenuItem(
                                value: 'none', child: Text('Do nothing')),
                            DropdownMenuItem(
                                value: 'notify', child: Text('Notify me')),
                          ],
                          onChanged: (v) {
                            if (v != null) {
                              provider
                                  .updateQueue(queue.copyWith(postAction: v));
                            }
                          },
                        ),
                        kx,
                      ),
                    ],
                  )
                : queueTasks.isEmpty
                    ? Center(
                        child: Text(
                          'No files in ${queue.name}',
                          style: TextStyle(color: kx.muted),
                        ),
                      )
                    : ListView.separated(
                        itemCount: queueTasks.length,
                        separatorBuilder: (_, __) =>
                            Divider(height: 1, color: kx.line),
                        itemBuilder: (_, i) {
                          final t = queueTasks[i];
                          return ListTile(
                            dense: true,
                            leading: KaroxExtBadge(ext: t.extensionBadge),
                            title: Text(t.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(color: kx.text, fontSize: 13)),
                            subtitle: Text(
                              '${t.progressPercent.round()}% · ${formatBytes(t.totalBytes)}',
                              style: TextStyle(color: kx.muted, fontSize: 11.5),
                            ),
                            trailing:
                                KaroxStatusTag(task: t, queueName: queue.name),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }

  Widget _settingRow(
      String title, String sub, Widget trailing, KaroxPalette kx) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title,
                    style: TextStyle(
                        color: kx.text,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text(sub, style: TextStyle(color: kx.muted, fontSize: 12)),
              ],
            ),
          ),
          const SizedBox(width: 12),
          trailing,
        ],
      ),
    );
  }
}
