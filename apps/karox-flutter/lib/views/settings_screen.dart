import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import '../widgets/karox_widgets.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  int _section = 0; // 0=General, 1=Appearance, 2=Downloads, 3=About

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final s = provider.settings;
    final kx = context.kx;
    final isWide = MediaQuery.sizeOf(context).width >= 820;

    final navItems = [
      (0, 'General', Icons.tune_rounded),
      (1, 'Appearance', Icons.palette_outlined),
      (2, 'Downloads', Icons.download_rounded),
      (3, 'About Karox', Icons.info_outline_rounded),
    ];

    if (!isWide) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 28),
        children: [
          _sectionTitle('General', kx),
          _buildGeneral(provider, s, kx),
          const SizedBox(height: 18),
          _sectionTitle('Appearance', kx),
          _buildAppearance(provider, s, kx),
          const SizedBox(height: 18),
          _sectionTitle('Downloads & Download Data', kx),
          _buildDownloads(provider, s, kx),
          const SizedBox(height: 18),
          _sectionTitle('About Karox', kx),
          _buildAbout(provider, kx),
        ],
      );
    }

    return Padding(
      padding: const EdgeInsets.all(14),
      child: Container(
        decoration: BoxDecoration(
          color: kx.panel,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: kx.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              width: 220,
              color: kx.win,
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final item in navItems)
                    InkWell(
                      borderRadius: BorderRadius.circular(8),
                      onTap: () => setState(() => _section = item.$1),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 9),
                        margin: const EdgeInsets.only(bottom: 2),
                        decoration: BoxDecoration(
                          color: _section == item.$1
                              ? kx.active
                              : Colors.transparent,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Row(
                          children: [
                            Icon(item.$3,
                                size: 16,
                                color: _section == item.$1
                                    ? kx.text
                                    : kx.text2),
                            const SizedBox(width: 9),
                            Text(
                              item.$2,
                              style: TextStyle(
                                color: _section == item.$1
                                    ? kx.text
                                    : kx.text2,
                                fontSize: 13,
                                fontWeight: _section == item.$1
                                    ? FontWeight.w600
                                    : FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
            VerticalDivider(width: 1, color: kx.line),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 620),
                  child: switch (_section) {
                    0 => _buildGeneral(provider, s, kx),
                    1 => _buildAppearance(provider, s, kx),
                    2 => _buildDownloads(provider, s, kx),
                    _ => _buildAbout(provider, kx),
                  },
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _sectionTitle(String text, KaroxPalette kx) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(
          text,
          style: TextStyle(
            color: kx.text,
            fontSize: 17,
            fontWeight: FontWeight.w700,
          ),
        ),
      );

  Widget _buildGeneral(
      TaskProvider provider, CoreSettings s, KaroxPalette kx) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _row(
          'Open Karox on',
          'Choose your default startup tab',
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'downloads', label: Text('Downloads')),
              ButtonSegment(value: 'dashboard', label: Text('Dashboard')),
            ],
            selected: {s.startTab == 'dashboard' ? 'dashboard' : 'downloads'},
            onSelectionChanged: (v) =>
                provider.updateSettings(s.copyWith(startTab: v.first)),
          ),
          kx,
        ),
        Divider(color: kx.line),
        _row(
          'Default save folder',
          s.defaultSaveDir.isEmpty ? 'Platform Downloads folder' : s.defaultSaveDir,
          Icon(Icons.folder_outlined, color: kx.muted, size: 18),
          kx,
        ),
        Divider(color: kx.line),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('Watch clipboard for download links',
              style: TextStyle(color: kx.text, fontSize: 13.5)),
          value: s.watchClipboard,
          onChanged: (v) =>
              provider.updateSettings(s.copyWith(watchClipboard: v)),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('Notify me when a download finishes',
              style: TextStyle(color: kx.text, fontSize: 13.5)),
          value: s.notifyOnComplete,
          onChanged: (v) =>
              provider.updateSettings(s.copyWith(notifyOnComplete: v)),
        ),
      ],
    );
  }

  Widget _buildAppearance(
      TaskProvider provider, CoreSettings s, KaroxPalette kx) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _row(
          'Theme',
          'Switch between dark, light, or system appearance',
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'light', label: Text('Light')),
              ButtonSegment(value: 'dark', label: Text('Dark')),
              ButtonSegment(value: 'system', label: Text('System')),
            ],
            selected: {
              ['light', 'dark', 'system'].contains(s.theme) ? s.theme : 'dark'
            },
            onSelectionChanged: (v) =>
                provider.updateSettings(s.copyWith(theme: v.first)),
          ),
          kx,
        ),
        Divider(color: kx.line),
        _row(
          'Language',
          'Persian and Arabic switch layout to right-to-left (RTL)',
          DropdownButton<String>(
            value: ['en-US', 'fa', 'ar'].contains(s.language)
                ? s.language
                : 'en-US',
            dropdownColor: kx.panel2,
            items: const [
              DropdownMenuItem(value: 'en-US', child: Text('English')),
              DropdownMenuItem(value: 'fa', child: Text('فارسی')),
              DropdownMenuItem(value: 'ar', child: Text('العربية')),
            ],
            onChanged: (v) {
              if (v != null) {
                provider.updateSettings(s.copyWith(language: v));
              }
            },
          ),
          kx,
        ),
      ],
    );
  }

  Widget _buildDownloads(
      TaskProvider provider, CoreSettings s, KaroxPalette kx) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _row(
          'Connections per file',
          'Multi-segment connections per download (up to 8)',
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              IconButton(
                onPressed: s.connectionsPerFile > 1
                    ? () => provider.updateSettings(
                        s.copyWith(connectionsPerFile: s.connectionsPerFile - 1))
                    : null,
                icon: const Icon(Icons.remove_circle_outline),
              ),
              Text('${s.connectionsPerFile}',
                  style: TextStyle(
                      color: kx.text, fontWeight: FontWeight.w700)),
              IconButton(
                onPressed: s.connectionsPerFile < 8
                    ? () => provider.updateSettings(
                        s.copyWith(connectionsPerFile: s.connectionsPerFile + 1))
                    : null,
                icon: const Icon(Icons.add_circle_outline),
              ),
            ],
          ),
          kx,
        ),
        Divider(color: kx.line),
        _row(
          'Temporary download staging',
          'IDM-style Download Data isolates segmented chunks per file in Download Data/<id>, merges into your destination on finish, and deletes temp data automatically.',
          SegmentedButton<StagingMode>(
            segments: const [
              ButtonSegment(
                value: StagingMode.direct,
                label: Text('Direct'),
              ),
              ButtonSegment(
                value: StagingMode.tempFolder,
                label: Text('Download Data'),
              ),
            ],
            selected: {s.downloadStagingMode},
            onSelectionChanged: (v) => provider
                .updateSettings(s.copyWith(downloadStagingMode: v.first)),
          ),
          kx,
        ),
        if (s.downloadStagingMode == StagingMode.tempFolder) ...[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: kx.win,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: kx.line),
            ),
            child: Row(
              children: [
                Icon(Icons.folder_special_outlined,
                    size: 18, color: kx.accent),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    s.tempDownloadDir.isNotEmpty
                        ? s.tempDownloadDir
                        : '${s.defaultSaveDir}/Download Data (auto)',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: kx.text2,
                      fontSize: 12,
                      fontFamily: 'monospace',
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
        Divider(color: kx.line),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('Resume unfinished downloads on start',
              style: TextStyle(color: kx.text, fontSize: 13.5)),
          value: s.resumeOnStart,
          onChanged: (v) =>
              provider.updateSettings(s.copyWith(resumeOnStart: v)),
        ),
      ],
    );
  }

  Widget _buildAbout(TaskProvider provider, KaroxPalette kx) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: kx.win,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: kx.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const KaroxLogo(size: 52),
              const SizedBox(width: 14),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'KAROX',
                    style: TextStyle(
                      color: kx.text,
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    'Version 1.0.0 · Flutter 3 + Rust Core',
                    style: TextStyle(color: kx.muted, fontSize: 12.5),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),
          Text(
            'Built by Karo (@Karo-02) · github.com/Karo-02/KAROX',
            style: TextStyle(color: kx.text2, fontSize: 13),
          ),
          const SizedBox(height: 6),
          Text(
            'Engine: ${provider.isNativeEngine ? 'karox-core 1.0.0 (Native Rust FFI)' : 'karox-core fallback'}',
            style: TextStyle(
              color: kx.muted,
              fontSize: 12,
              fontFamily: 'monospace',
            ),
          ),
        ],
      ),
    );
  }

  Widget _row(String title, String sub, Widget trailing, KaroxPalette kx) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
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
