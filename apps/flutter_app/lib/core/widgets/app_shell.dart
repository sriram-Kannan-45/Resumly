import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';
import '../providers.dart';
import 'ui_components.dart';

IconData sectionIcon(AppSection s) => switch (s) {
      AppSection.dashboard => Icons.dashboard_outlined,
      AppSection.aiConfig => Icons.vpn_key_outlined,
      AppSection.profile => Icons.person_outline,
      AppSection.resumeBuilder => Icons.description_outlined,
      AppSection.jobDiscovery => Icons.travel_explore_outlined,
      AppSection.jobMatching => Icons.auto_awesome_outlined,
      AppSection.applications => Icons.fact_check_outlined,
      AppSection.portals => Icons.hub_outlined,
      AppSection.resumeLibrary => Icons.folder_copy_outlined,
      AppSection.history => Icons.history_outlined,
      AppSection.analytics => Icons.bar_chart_outlined,
      AppSection.settings => Icons.settings_outlined,
    };

class AppShell extends ConsumerWidget {
  final Widget child;
  const AppShell({super.key, required this.child});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final width = MediaQuery.sizeOf(context).width;
    final isDesktop = width >= 1024;
    final isTablet = width >= 640 && width < 1024;
    final section = ref.watch(selectedSectionProvider);
    final auth = ref.watch(authStateProvider);
    final aiCfg = ref.watch(aiConfigProvider);

    void select(AppSection s) => ref.read(selectedSectionProvider.notifier).state = s;

    final header = Container(
      height: 64,
      padding: const EdgeInsets.symmetric(horizontal: 24),
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(section.label, style: AppTextStyles.heading),
                Text('AutoApply AI  /  ${section.subtitle}', style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
              ],
            ),
          ),
          InkWell(
            borderRadius: BorderRadius.circular(999),
            onTap: () => select(AppSection.aiConfig),
            child: StatusBadge(
              label: aiCfg.isValidated ? 'AI Connected' : 'Configure AI Key',
              tone: aiCfg.isValidated ? BadgeTone.emerald : BadgeTone.warning,
            ),
          ),
          if (isDesktop) ...[
            const SizedBox(width: 14),
            CircleAvatar(
              radius: 16,
              backgroundColor: AppColors.primarySoft,
              child: Text(
                (auth.fullName?.isNotEmpty == true ? auth.fullName![0] : (auth.userEmail?[0] ?? 'U')).toUpperCase(),
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.primaryDark),
              ),
            ),
          ],
        ],
      ),
    );

    if (isDesktop) {
      return Scaffold(
        backgroundColor: AppColors.background,
        body: Row(
          children: [
            _AppSidebar(current: section, onSelect: select, userEmail: auth.userEmail ?? ''),
            Expanded(
              child: Column(
                children: [
                  header,
                  Expanded(child: child),
                ],
              ),
            ),
          ],
        ),
      );
    }

    if (isTablet) {
      return Scaffold(
        backgroundColor: AppColors.background,
        body: Row(
          children: [
            NavigationRail(
              backgroundColor: AppColors.surface,
              selectedIndex: AppSection.values.indexOf(section).clamp(0, 7),
              onDestinationSelected: (i) => select(AppSection.values[i]),
              labelType: NavigationRailLabelType.all,
              destinations: AppSection.values.take(8).map((s) {
                return NavigationRailDestination(
                  icon: Icon(sectionIcon(s), size: 20),
                  label: Text(s.label.split(' ').first, style: const TextStyle(fontSize: 11)),
                );
              }).toList(),
            ),
            const VerticalDivider(width: 1),
            Expanded(
              child: Column(
                children: [
                  header,
                  Expanded(child: child),
                ],
              ),
            ),
          ],
        ),
      );
    }

    // Android Mobile layout
    const primaryTabs = [
      AppSection.dashboard,
      AppSection.resumeBuilder,
      AppSection.jobDiscovery,
      AppSection.applications,
    ];
    final currentIdx = primaryTabs.indexOf(section);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(section.label, style: AppTextStyles.heading),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: InkWell(
              onTap: () => select(AppSection.aiConfig),
              child: StatusBadge(
                label: aiCfg.isValidated ? 'AI Ready' : 'AI Key',
                tone: aiCfg.isValidated ? BadgeTone.emerald : BadgeTone.warning,
              ),
            ),
          ),
        ],
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1),
        ),
      ),
      body: child,
      bottomNavigationBar: NavigationBar(
        selectedIndex: currentIdx >= 0 ? currentIdx : 4,
        onDestinationSelected: (idx) {
          if (idx < 4) {
            select(primaryTabs[idx]);
          } else {
            showModalBottomSheet<void>(
              context: context,
              backgroundColor: AppColors.surface,
              shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
              builder: (ctx) => SafeArea(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.all(16),
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(left: 8, bottom: 8),
                      child: Text('More Modules', style: AppTextStyles.heading),
                    ),
                    for (final s in AppSection.values.where((x) => !primaryTabs.contains(x)))
                      ListTile(
                        leading: Icon(sectionIcon(s), color: AppColors.primaryDark),
                        title: Text(s.label),
                        subtitle: Text(s.subtitle, style: AppTextStyles.caption),
                        onTap: () {
                          Navigator.pop(ctx);
                          select(s);
                        },
                      ),
                  ],
                ),
              ),
            );
          }
        },
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_outlined), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.description_outlined), label: 'Resume'),
          NavigationDestination(icon: Icon(Icons.travel_explore_outlined), label: 'Jobs'),
          NavigationDestination(icon: Icon(Icons.fact_check_outlined), label: 'Apps'),
          NavigationDestination(icon: Icon(Icons.menu), label: 'More'),
        ],
      ),
    );
  }
}

class _AppSidebar extends StatelessWidget {
  final AppSection current;
  final ValueChanged<AppSection> onSelect;
  final String userEmail;

  const _AppSidebar({required this.current, required this.onSelect, required this.userEmail});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 248,
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(right: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 20, 18, 16),
            child: Row(
              children: [
                Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(
                    color: AppColors.primary,
                    borderRadius: BorderRadius.circular(9),
                  ),
                  child: const Icon(Icons.auto_awesome, color: Colors.white, size: 18),
                ),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text('AutoApply AI', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.textPrimary)),
                ),
              ],
            ),
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              children: AppSection.values.map((s) {
                final active = s == current;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 3),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(9),
                    onTap: () => onSelect(s),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      decoration: BoxDecoration(
                        color: active ? AppColors.primarySoft : Colors.transparent,
                        borderRadius: BorderRadius.circular(9),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            sectionIcon(s),
                            size: 18,
                            color: active ? AppColors.primaryDark : AppColors.textSecondary,
                          ),
                          const SizedBox(width: 11),
                          Expanded(
                            child: Text(
                              s.label,
                              style: TextStyle(
                                fontSize: 13.5,
                                fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                                color: active ? AppColors.primaryDark : AppColors.textPrimary,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.border))),
            child: Row(
              children: [
                const Icon(Icons.account_circle_outlined, size: 22, color: AppColors.textSecondary),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    userEmail.isEmpty ? 'Signed in' : userEmail,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTextStyles.caption,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
