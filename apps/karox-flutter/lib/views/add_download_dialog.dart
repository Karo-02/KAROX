import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../providers/task_provider.dart';

class AddDownloadDialog extends StatefulWidget {
  final String? initialUrl;
  const AddDownloadDialog({super.key, this.initialUrl});

  @override
  State<AddDownloadDialog> createState() => _AddDownloadDialogState();
}

class _AddDownloadDialogState extends State<AddDownloadDialog> {
  late final TextEditingController _urlCtrl;
  late final TextEditingController _nameCtrl;
  late final TextEditingController _saveDirCtrl;
  late final TextEditingController _descCtrl;
  String _selectedQueueId = 'main';
  bool _fromClipboard = false;

  @override
  void initState() {
    super.initState();
    final provider = context.read<TaskProvider>();
    _urlCtrl = TextEditingController(text: widget.initialUrl ?? '');
    _nameCtrl = TextEditingController();
    _saveDirCtrl = TextEditingController(text: provider.settings.defaultSaveDir);
    _descCtrl = TextEditingController();
    if (provider.queues.isNotEmpty) {
      _selectedQueueId = provider.queues.first.id;
    }
    if (widget.initialUrl == null || widget.initialUrl!.isEmpty) {
      _prefillClipboard();
    } else {
      _syncFilenameFromUrl(widget.initialUrl!);
    }
  }

  Future<void> _prefillClipboard() async {
    try {
      final clip = await Clipboard.getData(Clipboard.kTextPlain);
      final text = clip?.text?.trim() ?? '';
      if ((text.startsWith('http://') ||
              text.startsWith('https://') ||
              text.startsWith('ftp://')) &&
          !text.contains('\n')) {
        if (!mounted) return;
        setState(() {
          _urlCtrl.text = text;
          _fromClipboard = true;
          _syncFilenameFromUrl(text);
        });
      }
    } catch (_) {}
  }

  void _syncFilenameFromUrl(String url) {
    final cleaned = url.split('?').first;
    final last = cleaned.split('/').last;
    if (last.isNotEmpty && _nameCtrl.text.trim().isEmpty) {
      _nameCtrl.text = Uri.decodeComponent(last);
    }
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _nameCtrl.dispose();
    _saveDirCtrl.dispose();
    _descCtrl.dispose();
    super.dispose();
  }

  void _submit({required bool startNow}) {
    final url = _urlCtrl.text.trim();
    if (url.isEmpty) return;
    context.read<TaskProvider>().addTask(
          uris: [url],
          name: _nameCtrl.text.trim().isEmpty ? null : _nameCtrl.text.trim(),
          saveDir: _saveDirCtrl.text.trim().isEmpty
              ? null
              : _saveDirCtrl.text.trim(),
          queueId: _selectedQueueId,
          start: startNow,
          description:
              _descCtrl.text.trim().isEmpty ? null : _descCtrl.text.trim(),
        );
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
        constraints: const BoxConstraints(maxWidth: 560),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text(
                    'Download file info',
                    style: TextStyle(
                      color: kx.text,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (_fromClipboard)
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(
                        color: kx.primaryTint,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        'From clipboard',
                        style: TextStyle(
                          color: kx.accent,
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  const Spacer(),
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    icon: Icon(Icons.close_rounded, size: 18, color: kx.muted),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              _label('Address', kx),
              const SizedBox(height: 6),
              TextField(
                controller: _urlCtrl,
                onChanged: _syncFilenameFromUrl,
                style: TextStyle(
                  color: kx.text,
                  fontSize: 12.5,
                  fontFamily: 'monospace',
                ),
                decoration: _inputDeco(kx, 'https://example.com/file.zip'),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        _label('File name', kx),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _nameCtrl,
                          style: TextStyle(color: kx.text, fontSize: 13),
                          decoration: _inputDeco(kx, 'Auto from link'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        _label('Queue', kx),
                        const SizedBox(height: 6),
                        DropdownButtonFormField<String>(
                          initialValue: provider.queues
                                  .any((q) => q.id == _selectedQueueId)
                              ? _selectedQueueId
                              : (provider.queues.isNotEmpty
                                  ? provider.queues.first.id
                                  : 'main'),
                          dropdownColor: kx.panel2,
                          style: TextStyle(color: kx.text, fontSize: 13),
                          decoration: _inputDeco(kx, null),
                          items: provider.queues
                              .map(
                                (q) => DropdownMenuItem(
                                  value: q.id,
                                  child: Text(q.name),
                                ),
                              )
                              .toList(),
                          onChanged: (v) {
                            if (v != null) {
                              setState(() => _selectedQueueId = v);
                            }
                          },
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              _label('Save to', kx),
              const SizedBox(height: 6),
              TextField(
                controller: _saveDirCtrl,
                style: TextStyle(
                  color: kx.text,
                  fontSize: 12.5,
                  fontFamily: 'monospace',
                ),
                decoration: _inputDeco(kx, 'Downloads folder'),
              ),
              const SizedBox(height: 12),
              _label('Description (optional)', kx),
              const SizedBox(height: 6),
              TextField(
                controller: _descCtrl,
                style: TextStyle(color: kx.text, fontSize: 13),
                decoration: _inputDeco(kx, 'Notes for this file'),
              ),
              const SizedBox(height: 20),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.end,
                children: [
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Cancel'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => _submit(startNow: false),
                    icon: const Icon(Icons.queue_rounded, size: 16),
                    label: const Text('Add to Queue'),
                  ),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: kx.primaryBg,
                      foregroundColor: Colors.white,
                    ),
                    onPressed: () => _submit(startNow: true),
                    icon: const Icon(Icons.download_rounded, size: 16),
                    label: const Text('Start Download'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _label(String text, KaroxPalette kx) => Text(
        text,
        style: TextStyle(
          color: kx.text2,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
      );

  InputDecoration _inputDeco(KaroxPalette kx, String? hint) => InputDecoration(
        hintText: hint,
        hintStyle: TextStyle(color: kx.muted, fontSize: 12.5),
        filled: true,
        fillColor: kx.win,
        isDense: true,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: kx.line2),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: kx.line2),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: kx.accent),
        ),
      );
}
