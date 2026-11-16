import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import 'batch_download_dialog.dart';
import 'task_status_dialog.dart';

class DownloadsScreen extends StatefulWidget {
  const DownloadsScreen({super.key});

  @override
  State<DownloadsScreen> createState() => _DownloadsScreenState();
}

class _DownloadsScreenState extends State<DownloadsScreen> {
  final TextEditingController _searchCtrl = TextEditingController();

  void _showAddSingleDialog(BuildContext context) {
    final urlCtrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: const Color(0xFF14151C),
          title: const Text('New Download', style: TextStyle(fontWeight: FontWeight.bold)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: urlCtrl,
                autofocus: true,
                style: const TextStyle(fontSize: 13, color: KaroxTheme.textPrimary),
                decoration: const InputDecoration(
                  labelText: 'Download URL (HTTP/HTTPS/Magnet)',
                  hintText: 'https://...',
                  filled: true,
                  fillColor: Color(0xFF1C1E26),
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: KaroxTheme.emerald,
                foregroundColor: Colors.black,
              ),
              onPressed: () {
                final url = urlCtrl.text.trim();
                if (url.isNotEmpty) {
                  context.read<TaskProvider>().addTask(uris: [url], start: true);
                }
                Navigator.of(ctx).pop();
              },
              child: const Text('Start Download'),
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final tasks = provider.filteredTasks;

    return Scaffold(
      body: Row(
        children: [
          // Sidebar
          Container(
            width: 220,
            color: const Color(0xFF0F1015),
            padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // App Logo
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(6),
                        decoration: BoxDecoration(
                          color: KaroxTheme.emerald.withValues(alpha: 0.2),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: const Icon(Icons.bolt, color: KaroxTheme.emerald, size: 20),
                      ),
                      const SizedBox(width: 10),
                      const Text(
                        'KAROX',
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 1.5,
                          color: KaroxTheme.textPrimary,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 24),

                // Navigation Items
                _buildSidebarItem(
                  icon: Icons.list_alt,
                  label: 'All Downloads',
                  count: provider.tasks.length,
                  isSelected: provider.filter == TaskFilter.all,
                  onTap: () => provider.setFilter(TaskFilter.all),
                ),
                _buildSidebarItem(
                  icon: Icons.arrow_downward,
                  label: 'Downloading',
                  count: provider.tasks.where((t) => t.status == TaskStatus.downloading).length,
                  isSelected: provider.filter == TaskFilter.downloading,
                  onTap: () => provider.setFilter(TaskFilter.downloading),
                ),
                _buildSidebarItem(
                  icon: Icons.pause_circle_outline,
                  label: 'Paused & Queued',
                  count: provider.tasks.where((t) => t.status == TaskStatus.paused || t.status == TaskStatus.queued).length,
                  isSelected: provider.filter == TaskFilter.paused,
                  onTap: () => provider.setFilter(TaskFilter.paused),
                ),
                _buildSidebarItem(
                  icon: Icons.check_circle_outline,
                  label: 'Completed',
                  count: provider.tasks.where((t) => t.status == TaskStatus.completed).length,
                  isSelected: provider.filter == TaskFilter.completed,
                  onTap: () => provider.setFilter(TaskFilter.completed),
                ),

                const Spacer(),
                const Divider(color: Color(0xFF22242F)),
                // Batch Links Trigger (for Ctrl+C or multi-link import)
                ListTile(
                  leading: const Icon(Icons.copy_all, color: KaroxTheme.sky, size: 20),
                  title: const Text('Batch Links', style: TextStyle(fontSize: 13, color: KaroxTheme.textSecondary)),
                  dense: true,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                  onTap: () {
                    BatchDownloadDialog.show(context, [
                      'https://dl3.soft98.ir/win/Windows.11.v26H2.Build.26300.part1.rar',
                      'https://dl3.soft98.ir/win/Windows.11.v26H2.Build.26300.part2.rar',
                      'https://dl3.soft98.ir/win/Windows.11.v26H2.Build.26300.part3.rar',
                      'https://dl3.soft98.ir/win/Windows.11.v26H2.Build.26300.part4.rar',
                      'https://dl3.soft98.ir/win/Windows.11.v26H2.Build.26300.part5.rar',
                    ]);
                  },
                ),
              ],
            ),
          ),

          // Main Content Area
          Expanded(
            child: Container(
              color: const Color(0xFF13141B),
              child: Column(
                children: [
                  // Top Toolbar
                  Container(
                    height: 56,
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    decoration: const BoxDecoration(
                      border: Border(bottom: BorderSide(color: Color(0xFF22242F))),
                    ),
                    child: Row(
                      children: [
                        // Search
                        SizedBox(
                          width: 260,
                          height: 36,
                          child: TextField(
                            controller: _searchCtrl,
                            onChanged: provider.setSearchQuery,
                            style: const TextStyle(fontSize: 12, color: KaroxTheme.textPrimary),
                            decoration: InputDecoration(
                              hintText: 'Search downloads...',
                              hintStyle: const TextStyle(fontSize: 12, color: KaroxTheme.textTertiary),
                              prefixIcon: const Icon(Icons.search, size: 16, color: KaroxTheme.textTertiary),
                              filled: true,
                              fillColor: const Color(0xFF191A23),
                              contentPadding: EdgeInsets.zero,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(6),
                                borderSide: const BorderSide(color: Color(0xFF282B38)),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(6),
                                borderSide: const BorderSide(color: Color(0xFF282B38)),
                              ),
                            ),
                          ),
                        ),
                        const Spacer(),
                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: KaroxTheme.emerald,
                            foregroundColor: Colors.black,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                          ),
                          icon: const Icon(Icons.add, size: 18),
                          label: const Text('Add Task', style: TextStyle(fontWeight: FontWeight.bold)),
                          onPressed: () => _showAddSingleDialog(context),
                        ),
                      ],
                    ),
                  ),

                  // Table Header
                  Container(
                    height: 38,
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    decoration: const BoxDecoration(
                      color: Color(0xFF101117),
                      border: Border(bottom: BorderSide(color: Color(0xFF22242F))),
                    ),
                    child: const Row(
                      children: [
                        Expanded(flex: 5, child: Text('File Name', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: KaroxTheme.textSecondary))),
                        Expanded(flex: 2, child: Text('Size', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: KaroxTheme.textSecondary))),
                        Expanded(flex: 3, child: Text('Progress', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: KaroxTheme.textSecondary))),
                        Expanded(flex: 2, child: Text('Status', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: KaroxTheme.textSecondary))),
                        Expanded(flex: 2, child: Text('Speed', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: KaroxTheme.textSecondary))),
                        SizedBox(width: 80, child: Text('Actions', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: KaroxTheme.textSecondary))),
                      ],
                    ),
                  ),

                  // Tasks List
                  Expanded(
                    child: tasks.isEmpty
                        ? Center(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.inbox_outlined, size: 48, color: KaroxTheme.textTertiary.withValues(alpha: 0.5)),
                                const SizedBox(height: 12),
                                const Text('No downloads in this view', style: TextStyle(color: KaroxTheme.textSecondary)),
                              ],
                            ),
                          )
                        : ListView.separated(
                            itemCount: tasks.length,
                            separatorBuilder: (context, index) => const Divider(height: 1, color: Color(0xFF1B1D27)),
                            itemBuilder: (context, index) {
                              final task = tasks[index];
                              return InkWell(
                                onDoubleTap: () => TaskStatusDialog.show(context, task),
                                hoverColor: const Color(0xFF1A1C26),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                                  child: Row(
                                    children: [
                                      // Name
                                      Expanded(
                                        flex: 5,
                                        child: Row(
                                          children: [
                                            const Icon(Icons.insert_drive_file, size: 18, color: KaroxTheme.textSecondary),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Text(
                                                task.name,
                                                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: KaroxTheme.textPrimary),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      // Size
                                      Expanded(
                                        flex: 2,
                                        child: Text(task.formattedTotal, style: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: KaroxTheme.textSecondary)),
                                      ),
                                      // Progress
                                      Expanded(
                                        flex: 3,
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            ClipRRect(
                                              borderRadius: BorderRadius.circular(2),
                                              child: LinearProgressIndicator(
                                                value: task.progressPercent / 100.0,
                                                minHeight: 5,
                                                backgroundColor: const Color(0xFF262836),
                                                valueColor: AlwaysStoppedAnimation<Color>(
                                                  task.status == TaskStatus.downloading ? KaroxTheme.emerald : KaroxTheme.sky,
                                                ),
                                              ),
                                            ),
                                            const SizedBox(height: 4),
                                            Text(
                                              '${task.progressPercent.toStringAsFixed(1)}% (${task.formattedDownloaded})',
                                              style: const TextStyle(fontSize: 10, color: KaroxTheme.textTertiary),
                                            ),
                                          ],
                                        ),
                                      ),
                                      // Status
                                      Expanded(
                                        flex: 2,
                                        child: Text(
                                          task.status.name.toUpperCase(),
                                          style: TextStyle(
                                            fontSize: 11,
                                            fontWeight: FontWeight.bold,
                                            color: task.status == TaskStatus.downloading
                                                ? KaroxTheme.emerald
                                                : (task.status == TaskStatus.completed ? KaroxTheme.sky : KaroxTheme.amber),
                                          ),
                                        ),
                                      ),
                                      // Speed
                                      Expanded(
                                        flex: 2,
                                        child: Text(
                                          task.formattedSpeed,
                                          style: const TextStyle(fontSize: 11, fontFamily: 'monospace', color: KaroxTheme.sky),
                                        ),
                                      ),
                                      // Actions
                                      SizedBox(
                                        width: 80,
                                        child: Row(
                                          children: [
                                            IconButton(
                                              icon: Icon(
                                                task.status == TaskStatus.downloading ? Icons.pause : Icons.play_arrow,
                                                size: 18,
                                                color: KaroxTheme.textSecondary,
                                              ),
                                              onPressed: () {
                                                if (task.status == TaskStatus.downloading) {
                                                  provider.pauseTask(task.id);
                                                } else {
                                                  provider.resumeTask(task.id);
                                                }
                                              },
                                            ),
                                            IconButton(
                                              icon: const Icon(Icons.info_outline, size: 18, color: KaroxTheme.textSecondary),
                                              tooltip: 'Status Details',
                                              onPressed: () => TaskStatusDialog.show(context, task),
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
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSidebarItem({
    required IconData icon,
    required String label,
    required int count,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return Container(
      margin: const EdgeInsets.only(bottom: 4),
      decoration: BoxDecoration(
        color: isSelected ? const Color(0xFF1E202B) : Colors.transparent,
        borderRadius: BorderRadius.circular(6),
      ),
      child: ListTile(
        leading: Icon(icon, size: 18, color: isSelected ? KaroxTheme.emerald : KaroxTheme.textSecondary),
        title: Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
            color: isSelected ? KaroxTheme.textPrimary : KaroxTheme.textSecondary,
          ),
        ),
        trailing: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(
            color: isSelected ? KaroxTheme.emerald.withValues(alpha: 0.2) : const Color(0xFF1A1C24),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            '$count',
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.bold,
              color: isSelected ? KaroxTheme.emerald : KaroxTheme.textTertiary,
            ),
          ),
        ),
        dense: true,
        onTap: onTap,
      ),
    );
  }
}
