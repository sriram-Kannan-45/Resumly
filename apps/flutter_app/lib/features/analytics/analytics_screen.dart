import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class AnalyticsScreen extends ConsumerStatefulWidget {
  const AnalyticsScreen({super.key});
  @override
  ConsumerState<AnalyticsScreen> createState() => _AnalyticsScreenState();
}

class _AnalyticsScreenState extends ConsumerState<AnalyticsScreen> {
  Map<String, dynamic>? _stats;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/analytics/summary');
      if (mounted) setState(() { _stats = resp.data as Map<String, dynamic>; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    final byStatus = (_stats?['applications_by_status'] as Map<String, dynamic>?) ?? {};

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 960),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Application Analytics', style: AppTextStyles.display),
              const SizedBox(height: 16),
              Wrap(
                spacing: 14,
                runSpacing: 14,
                children: [
                  SizedBox(width: 220, child: DashboardStatCard(label: 'Generated Resumes', value: '${_stats?['total_generated_resumes'] ?? 0}', subtitle: 'Versions created', icon: Icons.description_outlined)),
                  SizedBox(width: 220, child: DashboardStatCard(label: 'Total Applications', value: '${_stats?['total_applications'] ?? 0}', subtitle: 'Tracked across portals', icon: Icons.work_outline)),
                  SizedBox(width: 220, child: DashboardStatCard(label: 'Avg. Match Score', value: _stats?['avg_job_match_score'] != null ? '${_stats!['avg_job_match_score']}%' : '—', subtitle: 'Transparent fit score', icon: Icons.auto_awesome_outlined)),
                ],
              ),
              const SizedBox(height: 16),
              FormSectionCard(
                title: 'Status Breakdown',
                child: byStatus.isEmpty
                    ? const Text('No applications tracked yet.', style: AppTextStyles.bodyMuted)
                    : Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: byStatus.entries.map((e) => StatusBadge(label: '${e.key}: ${e.value}', tone: BadgeTone.emerald)).toList(),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
