import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/providers.dart';
import '../core/widgets/app_shell.dart';
import '../features/ai_config/ai_config_screen.dart';
import '../features/analytics/analytics_screen.dart';
import '../features/applications/application_center_screen.dart';
import '../features/auth/auth_screen.dart';
import '../features/dashboard/dashboard_screen.dart';
import '../features/history/application_history_screen.dart';
import '../features/jobs/job_discovery_screen.dart';
import '../features/library/resume_library_screen.dart';
import '../features/matching/job_matching_screen.dart';
import '../features/portals/connected_portals_screen.dart';
import '../features/profile/profile_screen.dart';
import '../features/resume_builder/resume_builder_screen.dart';
import '../features/settings/settings_screen.dart';
import 'theme/app_theme.dart';

class AutoApplyApp extends ConsumerWidget {
  const AutoApplyApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authStateProvider);
    final section = ref.watch(selectedSectionProvider);

    Widget screen = switch (section) {
      AppSection.dashboard => const DashboardScreen(),
      AppSection.aiConfig => const AiConfigScreen(),
      AppSection.profile => const ProfileScreen(),
      AppSection.resumeBuilder => const ResumeBuilderScreen(),
      AppSection.jobDiscovery => const JobDiscoveryScreen(),
      AppSection.jobMatching => const JobMatchingScreen(),
      AppSection.applications => const ApplicationCenterScreen(),
      AppSection.portals => const ConnectedPortalsScreen(),
      AppSection.resumeLibrary => const ResumeLibraryScreen(),
      AppSection.history => const ApplicationHistoryScreen(),
      AppSection.analytics => const AnalyticsScreen(),
      AppSection.settings => const SettingsScreen(),
    };

    return MaterialApp(
      title: 'AutoApply AI',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      home: auth.loading
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : (auth.authenticated ? AppShell(child: screen) : const AuthScreen()),
    );
  }
}
