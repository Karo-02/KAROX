import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../providers/task_provider.dart';

class BatchDownloadDialog extends StatefulWidget {
  final List<String> initialUrls;
  const BatchDownloadDialog({super.key, this.initialUrls = const []});

  @override
  State<BatchDownloadDialog> createState() => _BatchDownloadDialogState();
}

class _BatchDownloadDialogState extends State<BatchDownloadDialog> {
  late final TextEditingController _pasteCtrl;
  final Set<int> _selected = {};
  List<String> _parsedLinks = [];
  bool _hideHtml = true;
  bool _hideImages = false;
  bool _hideDuplicates = true;
  String _selectedQueueId = 'main';

  @override
  void initState() {
    super.initState();
    _pasteCtrl = TextEditingController(text: widget.initialUrls.join('\n'));
    final queues = context.read<TaskProvider>().queues;
    if (queues.isNotEmpty) {
      _selectedQueueId = queues.first.id;
    }
    _reparse();
  }

  void _reparse() {
    final rawLines = _pasteCtrl.text
        .split(RegExp(r'[\r\n]+'))
        .map((e) => e.trim())
        .where((e) =>
            e.startsWith('http://') ||
            e.startsWith('https://') ||
            e.startsWith('ftp://'))
        .toList();

    final seen = <String>{};
    final out = <String>[];
    for (final url in rawLines) {
      final base = url.split('#').first;
      if (_hideDuplicates && !seen.add(base)) continue;
      final pathPart = base.split('?').first.toLowerCase();
      if (_hideHtml &&
          (pathPart.endsWith('.html') ||
              pathPart.endsWith('.htm') ||
              pathPart.endsWith('.php'))) {
        continue;
      }
      if (_hideImages &&
          (pathPart.endsWith('.png') ||
              pathPart.endsWith('.jpg') ||
              pathPart.endsWith('.jpeg') ||
              pathPart.endsWith('.gif') ||
              pathPart.endsWith('.webp'))) {
        continue;
      }
      out.add(url);
    }

    setState(() {
      _parsedLinks = out;
      _selected
        ..clear()
        ..addAll(List.generate(out.length, (i) => i));
    });
  }

  @override
  void dispose() {
    _pasteCtrl.dispose();
    super.dispose();
  }

  void _enqueueSelected({required bool startNow}) {
    final provider = context.read<TaskProvider>();
    for (final idx in _selected) {
      if (idx >= 0 && idx < _parsedLinks.length) {
        provider.addTask(
          uris: [_parsedLinks[idx]],
          queueId: _selectedQueueId,
          start: startNow,
        );
      }
    }
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final kx = context.kx;

    return Dialog(
      backgroundColor: kx.panel,
      insetPadding: const EdgeInsets.all(16),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 740, maxHeight: 620),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text(
                    'Download all links with Karox',
                    style: TextStyle(
                      color: kx.text,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const Spacer(),
                  Text(
                    '${_selected.length} of ${_parsedLinks.length} selected',
                    style: TextStyle(color: kx.muted, fontSize: 12),
                  ),
                  const SizedBox(width: 8),
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    icon: Icon(Icons.close_rounded, size: 18, color: kx.muted),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _pasteCtrl,
                maxLines: 3,
                onChanged: (_) => _reparse(),
                style: TextStyle(
                  color: kx.text,
                  fontSize: 12,
                  fontFamily: 'monospace',
                ),
                decoration: InputDecoration(
                  hintText: 'Paste one download URL per line...',
                  hintStyle: TextStyle(color: kx.muted),
                  filled: true,
                  fillColor: kx.win,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                    borderSide: BorderSide(color: kx.line2),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                    borderSide: BorderSide(color: kx.line2),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  OutlinedButton(
                    onPressed: () => setState(() {
                      _selected
                        ..clear()
                        ..addAll(List.generate(_parsedLinks.length, (i) => i));
                    }),
                    child: const Text('Select all'),
                  ),
                  OutlinedButton(
                    onPressed: () => setState(() => _selected.clear()),
                    child: const Text('Select none'),
                  ),
                  FilterChip(
                    label: const Text('Hide HTML pages'),
                    selected: _hideHtml,
                    onSelected: (v) {
                      _hideHtml = v;
                      _reparse();
                    },
                  ),
                  FilterChip(
                    label: const Text('Hide images'),
                    selected: _hideImages,
                    onSelected: (v) {
                      _hideImages = v;
                      _reparse();
                    },
                  ),
                  FilterChip(
                    label: const Text('Hide duplicates'),
                    selected: _hideDuplicates,
                    onSelected: (v) {
                      _hideDuplicates = v;
                      _reparse();
                    },
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Expanded(
                child: Container(
                  decoration: BoxDecoration(
                    color: kx.win,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: kx.line),
                  ),
                  child: _parsedLinks.isEmpty
                      ? Center(
                          child: Text(
                            'Paste links above to select files to download',
                            style: TextStyle(color: kx.muted, fontSize: 13),
                          ),
                        )
                      : ListView.separated(
                          itemCount: _parsedLinks.length,
                          separatorBuilder: (_, __) =>
                              Divider(height: 1, color: kx.line),
                          itemBuilder: (context, index) {
                            final url = _parsedLinks[index];
                            final name = url.split('?').first.split('/').last;
                            final checked = _selected.contains(index);
                            return CheckboxListTile(
                              dense: true,
                              value: checked,
                              onChanged: (v) {
                                setState(() {
                                  if (v == true) {
                                    _selected.add(index);
                                  } else {
                                    _selected.remove(index);
                                  }
                                });
                              },
                              title: Text(
                                name.isEmpty ? url : name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: kx.text,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              subtitle: Text(
                                url,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: kx.muted,
                                  fontSize: 11.5,
                                  fontFamily: 'monospace',
                                ),
                              ),
                            );
                          },
                        ),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Text('Queue:',
                      style: TextStyle(color: kx.text2, fontSize: 12.5)),
                  const SizedBox(width: 8),
                  DropdownButton<String>(
                    value:
                        provider.queues.any((q) => q.id == _selectedQueueId)
                            ? _selectedQueueId
                            : (provider.queues.isNotEmpty
                                ? provider.queues.first.id
                                : 'main'),
                    dropdownColor: kx.panel2,
                    items: provider.queues
                        .map((q) => DropdownMenuItem(
                              value: q.id,
                              child: Text(q.name,
                                  style:
                                      TextStyle(color: kx.text, fontSize: 13)),
                            ))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setState(() => _selectedQueueId = v);
                    },
                  ),
                  const Spacer(),
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Cancel'),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: _selected.isEmpty
                        ? null
                        : () => _enqueueSelected(startNow: false),
                    child: Text('Add to Queue (${_selected.length})'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: kx.primaryBg,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: _selected.isEmpty
                        ? null
                        : () => _enqueueSelected(startNow: true),
                    child: Text('Start Download (${_selected.length})'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
