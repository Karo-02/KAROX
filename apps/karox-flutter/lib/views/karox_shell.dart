import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/theme.dart';
import '../models/task.dart';
import '../providers/task_provider.dart';
import '../widgets/karox_widgets.dart';
import 'add_download_dialog.dart';
import 'dashboard_screen.dart';
import 'downloads_screen.dart';
import 'queues_screen.dart';
import 'settings_screen.dart';

class KaroxShell extends StatefulWidget {
  const KaroxShell({super.key});

  @override
  State<KaroxShell> createState() => _KaroxShellState();
}

class _KaroxShellState extends State<KaroxShell> {
  int _tab = 0; // 0=Downloads, 1=Dashboard, 2=Queues, 3=Settings
  bool _mobileSearchOpen = false;
  final TextEditingController _searchCtrl = TextEditingController();

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TaskProvider>();
    final kx = context.kx;
    final isDesktop = MediaQuery.sizeOf(context).width >= 820;

    final body = switch (_tab) {
      0 => const DownloadsScreen(),
      1 => const DashboardScreen(),
      2 => const QueuesScreen(),
      _ => const SettingsScreen(),
    };

    if (!isDesktop) {
      return Scaffold(
        backgroundColor: kx.win,
        appBar: AppBar(
          backgroundColor: kx.panel,
          elevation: 0,
          scrolledUnderElevation: 0,
          title: _mobileSearchOpen
              ? TextField(
                  controller: _searchCtrl,
                  autofocus: true,
                  style: TextStyle(color: kx.text, fontSize: 14),
                  decoration: InputDecoration(
                    hintText: 'Search downloads...',
                    hintStyle: TextStyle(color: kx.muted),
                    border: InputBorder.none,
                  ),
                  onChanged: provider.setSearchQuery,
                )
              : Row(
                  children: [
                    const KaroxLogo(size: 26),
                    const SizedBox(width: 10),
                    Text(
                      'KAROX',
                      style: TextStyle(
                        color: kx.text,
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.4,
                      ),
                    ),
                  ],
                ),
          actions: [
            IconButton(
              icon: Icon(
                _mobileSearchOpen ? Icons.close_rounded : Icons.search_rounded,
                color: kx.text2,
              ),
              onPressed: () {
                setState(() {
                  _mobileSearchOpen = !_mobileSearchOpen;
                  if (!_mobileSearchOpen) {
                    _searchCtrl.clear();
                    provider.setSearchQuery('');
                  }
                });
              },
            ),
          ],
        ),
        body: body,
        floatingActionButton: _tab == 0
            ? FloatingActionButton(
                backgroundColor: kx.primaryBg,
                foregroundColor: Colors.white,
                onPressed: () => showDialog<void>(
                  context: context,
                  builder: (_) => const AddDownloadDialog(),
                ),
                child: const Icon(Icons.add_rounded),
              )
            : null,
        bottomNavigationBar: NavigationBar(
          backgroundColor: kx.panel,
          indicatorColor: kx.primaryTint,
          selectedIndex: _tab,
          onDestinationSelected: (i) => setState(() => _tab = i),
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.download_outlined),
              selectedIcon: Icon(Icons.download_rounded),
              label: 'Downloads',
            ),
            NavigationDestination(
              icon: Icon(Icons.bar_chart_outlined),
              selectedIcon: Icon(Icons.bar_chart_rounded),
              label: 'Dashboard',
            ),
            NavigationDestination(
              icon: Icon(Icons.queue_outlined),
              selectedIcon: Icon(Icons.queue_rounded),
              label: 'Queues',
            ),
            NavigationDestination(
              icon: Icon(Icons.settings_outlined),
              selectedIcon: Icon(Icons.settings_rounded),
              label: 'Settings',
            ),
          ],
        ),
      );
    }

    // Desktop Layout: 52px top bar + main content + 46px bottom status bar
    return Scaffold(
      backgroundColor: kx.win,
      body: Column(
        children: [
          // Top 52px Karox Titlebar / Nav Shell
          Container(
            height: 52,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            decoration: BoxDecoration(
              color: kx.win,
              border: Border(bottom: BorderSide(color: kx.line)),
            ),
            child: Row(
              children: [
                const KaroxLogo(size: 24),
                const SizedBox(width: 9),
                Text(
                  'KAROX',
                  style: TextStyle(
                    color: kx.text,
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                  ),
                ),
                const SizedBox(width: 24),
                // Top 3-tab pill switcher
                Container(
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    color: kx.panel,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: kx.line),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      _topTab(0, 'Downloads', Icons.download_rounded, kx),
                      _topTab(1, 'Dashboard', Icons.bar_chart_rounded, kx),
                      _topTab(2, 'Queues', Icons.queue_rounded, kx),
                    ],
                  ),
                ),
                const Spacer(),
                // Search pill
                SizedBox(
                  width: 220,
                  height: 32,
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: provider.setSearchQuery,
                    style: TextStyle(color: kx.text, fontSize: 12.5),
                    decoration: InputDecoration(
                      hintText: 'Search files...',
                      hintStyle: TextStyle(color: kx.muted, fontSize: 12.5),
                      prefixIcon:
                          Icon(Icons.search_rounded, size: 16, color: kx.muted),
                      filled: true,
                      fillColor: kx.panel,
                      isDense: true,
                      contentPadding: const EdgeInsets.symmetric(vertical: 6),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(999),
                        borderSide: BorderSide(color: kx.line),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(999),
                        borderSide: BorderSide(color: kx.line),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton(
                  tooltip: 'Settings',
                  style: IconButton.styleFrom(
                    backgroundColor: _tab == 3 ? kx.active : Colors.transparent,
                  ),
                  icon: Icon(
                    Icons.settings_outlined,
                    size: 18,
                    color: _tab == 3 ? kx.text : kx.text2,
                  ),
                  onPressed: () => setState(() => _tab = _tab == 3 ? 0 : 3),
                ),
              ],
            ),
          ),

          // Main Content
          Expanded(child: body),

          // Bottom 46px Status Bar
          Container(
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            decoration: BoxDecoration(
              color: kx.win,
              border: Border(top: BorderSide(color: kx.line)),
            ),
            child: Row(
              children: [
                Icon(Icons.arrow_downward_rounded, size: 14, color: kx.accent),
                const SizedBox(width: 4),
                Text(
                  formatSpeed(provider.totalDownloadSpeed),
                  style: TextStyle(
                    color: kx.text,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 16),
                Text(
                  '${provider.activeCount} active · ${provider.waitingCount} waiting',
                  style: TextStyle(color: kx.muted, fontSize: 12),
                ),
                const Spacer(),
                InkWell(
                  borderRadius: BorderRadius.circular(999),
                  onTap: () => provider.updateSettings(
                    provider.settings
                        .copyWith(limitedMode: !provider.settings.limitedMode),
                  ),
                  child: Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: provider.settings.limitedMode
                          ? kx.warnTint
                          : kx.panel,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: kx.line),
                    ),
                    child: Text(
                      provider.settings.limitedMode ? 'Limited' : 'Full speed',
                      style: TextStyle(
                        color: provider.settings.limitedMode
                            ? kx.warn
                            : kx.text2,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 14),
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: kx.ok,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 6),
                Text(
                  provider.isNativeEngine ? 'Rust core ready' : 'Engine ready',
                  style: TextStyle(color: kx.muted, fontSize: 12),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _topTab(int index, String label, IconData icon, KaroxPalette kx) {
    final active = _tab == index;
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: () => setState(() => _tab = index),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: active ? kx.panel2 : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: active ? kx.text : kx.text2),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                color: active ? kx.text : kx.text2,
                fontSize: 12.5,
                fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
