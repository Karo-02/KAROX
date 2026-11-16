import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../providers/task_provider.dart';

class BatchLinkItem {
  final String url;
  final String filename;
  final String type;
  final String size;
  bool selected;

  BatchLinkItem({
    required this.url,
    required this.filename,
    required this.type,
    required this.size,
    this.selected = true,
  });
}

class BatchDownloadDialog extends StatefulWidget {
  final List<String> initialUrls;

  const BatchDownloadDialog({super.key, required this.initialUrls});

  static Future<void> show(BuildContext context, List<String> urls) {
    return showDialog(
      context: context,
      barrierDismissible: true,
      barrierColor: Colors.black.withValues(alpha: 0.8),
      builder: (_) => BatchDownloadDialog(initialUrls: urls),
    );
  }

  @override
  State<BatchDownloadDialog> createState() => _BatchDownloadDialogState();
}

class _BatchDownloadDialogState extends State<BatchDownloadDialog> {
  late List<BatchLinkItem> _items;
  bool _hideHtml = true;
  bool _hideDuplicates = true;
  final String _saveDir = 'D:\\Downloads';
  String _selectedQueue = 'main';
  bool _alwaysUseQueue = false;

  @override
  void initState() {
    super.initState();
    _items = widget.initialUrls.map((u) {
      final name = u.split('?').first.split('/').last;
      return BatchLinkItem(
        url: u,
        filename: name.isNotEmpty ? name : 'file',
        type: name.endsWith('.rar') || name.endsWith('.zip') ? 'Archive' : 'Generic',
        size: '2.15 GB',
        selected: true,
      );
    }).toList();
  }

  int get _selectedCount => _items.where((i) => i.selected).length;

  void _selectAll(bool val) {
    setState(() {
      for (final item in _items) {
        item.selected = val;
      }
    });
  }

  void _showQueueSelectionModal(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return AlertDialog(
              backgroundColor: const Color(0xFF14151C),
              title: const Text(
                'Select Destination Queue',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Choose which queue to add these tasks to. Tasks will wait in the queue until you start it.',
                    style: TextStyle(fontSize: 12, color: KaroxTheme.textSecondary),
                  ),
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    decoration: BoxDecoration(
                      color: const Color(0xFF1C1E26),
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: const Color(0xFF2C2F3D)),
                    ),
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        value: _selectedQueue,
                        isExpanded: true,
                        dropdownColor: const Color(0xFF1C1E26),
                        items: const [
                          DropdownMenuItem(value: 'main', child: Text('Main Queue (Default)')),
                          DropdownMenuItem(value: 'night', child: Text('Night Downloads')),
                          DropdownMenuItem(value: 'games', child: Text('Games & Media')),
                        ],
                        onChanged: (val) {
                          if (val != null) {
                            setModalState(() => _selectedQueue = val);
                          }
                        },
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Checkbox(
                        value: _alwaysUseQueue,
                        activeColor: KaroxTheme.emerald,
                        onChanged: (val) {
                          setModalState(() => _alwaysUseQueue = val ?? false);
                        },
                      ),
                      const Expanded(
                        child: Text(
                          'Always use this Queue without asking',
                          style: TextStyle(fontSize: 12, color: KaroxTheme.textPrimary),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  child: const Text('Cancel', style: TextStyle(color: KaroxTheme.textSecondary)),
                ),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: KaroxTheme.emerald,
                    foregroundColor: Colors.black,
                  ),
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _submitBatch(start: false, queueId: _selectedQueue);
                  },
                  child: const Text('Add to Queue (Paused)'),
                ),
              ],
            );
          },
        );
      },
    );
  }

  void _submitBatch({required bool start, String? queueId}) {
    final provider = context.read<TaskProvider>();
    for (final item in _items.where((i) => i.selected)) {
      provider.addTask(
        uris: [item.url],
        name: item.filename,
        saveDir: _saveDir,
        queueId: queueId ?? 'main',
        start: start,
      );
    }
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: const Color(0xFF0F1014),
      insetPadding: const EdgeInsets.all(24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: Color(0xFF272932), width: 1),
      ),
      child: Container(
        width: 860,
        height: 560,
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Header
            Row(
              children: [
                const Icon(Icons.download_for_offline, color: KaroxTheme.emerald, size: 22),
                const SizedBox(width: 8),
                const Text(
                  'KAROX Batch Download - All Selected Links',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                    color: KaroxTheme.textPrimary,
                  ),
                ),
                const Spacer(),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: KaroxTheme.emerald.withValues(alpha: 0.15),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    '$_selectedCount of ${_items.length} Selected',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: KaroxTheme.emerald,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Links Table
            Expanded(
              child: Container(
                decoration: BoxDecoration(
                  color: const Color(0xFF14151C),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFF262832)),
                ),
                child: ListView.separated(
                  itemCount: _items.length,
                  separatorBuilder: (context, index) => const Divider(height: 1, color: Color(0xFF1E2028)),
                  itemBuilder: (context, index) {
                    final item = _items[index];
                    return Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      child: Row(
                        children: [
                          Checkbox(
                            value: item.selected,
                            activeColor: KaroxTheme.emerald,
                            onChanged: (val) {
                              setState(() => item.selected = val ?? false);
                            },
                          ),
                          const Icon(Icons.insert_drive_file_outlined, size: 18, color: KaroxTheme.textSecondary),
                          const SizedBox(width: 8),
                          Expanded(
                            flex: 3,
                            child: Text(
                              item.filename,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: KaroxTheme.textPrimary,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            flex: 1,
                            child: Text(
                              item.type,
                              style: const TextStyle(fontSize: 11, color: KaroxTheme.textSecondary),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            flex: 4,
                            child: Text(
                              item.url,
                              style: const TextStyle(
                                fontSize: 11,
                                fontFamily: 'monospace',
                                color: Color(0xFF64748B),
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Filter & Selection Controls
            Row(
              children: [
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: KaroxTheme.textSecondary,
                    side: const BorderSide(color: Color(0xFF2B2E3C)),
                  ),
                  onPressed: () => _selectAll(true),
                  child: const Text('Select All'),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: KaroxTheme.textSecondary,
                    side: const BorderSide(color: Color(0xFF2B2E3C)),
                  ),
                  onPressed: () => _selectAll(false),
                  child: const Text('Deselect All'),
                ),
                const Spacer(),
                Row(
                  children: [
                    Checkbox(
                      value: _hideHtml,
                      activeColor: KaroxTheme.emerald,
                      onChanged: (v) => setState(() => _hideHtml = v ?? false),
                    ),
                    const Text('Hide HTML', style: TextStyle(fontSize: 11, color: KaroxTheme.textSecondary)),
                  ],
                ),
                const SizedBox(width: 12),
                Row(
                  children: [
                    Checkbox(
                      value: _hideDuplicates,
                      activeColor: KaroxTheme.emerald,
                      onChanged: (v) => setState(() => _hideDuplicates = v ?? false),
                    ),
                    const Text('Hide Duplicates', style: TextStyle(fontSize: 11, color: KaroxTheme.textSecondary)),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Actions Footer
            Row(
              children: [
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: KaroxTheme.textSecondary,
                    side: const BorderSide(color: Color(0xFF2B2E3C)),
                  ),
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Cancel'),
                ),
                const Spacer(),
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: KaroxTheme.sky,
                    side: const BorderSide(color: KaroxTheme.sky),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  ),
                  icon: const Icon(Icons.playlist_add, size: 18),
                  label: const Text('Add to Queue'),
                  onPressed: _selectedCount > 0 ? () => _showQueueSelectionModal(context) : null,
                ),
                const SizedBox(width: 12),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: KaroxTheme.emerald,
                    foregroundColor: Colors.black,
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                  ),
                  icon: const Icon(Icons.download, size: 18),
                  label: Text('Start Download ($_selectedCount)'),
                  onPressed: _selectedCount > 0 ? () => _submitBatch(start: true) : null,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
