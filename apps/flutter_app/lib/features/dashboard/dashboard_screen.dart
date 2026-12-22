import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  Map<String, dynamic>? _analytics;
  List<dynamic> _resumes = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final dio = ref.read(apiClientProvider).dio;
      final results = await Future.wait([dio.get('/analytics/summary'), dio.get('/resumes')]);
      if (!mounted) return;
      setState(() {
        _analytics = results[0].data as Map<String, dynamic>;
        _resumes = results[1].data as List<dynamic>;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final aiCfg = ref.watch(aiConfigProvider);
    void select(AppSection s) => ref.read(selectedSectionProvider.notifier).state = s;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1120),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Good morning, welcome to AutoApply AI', style: AppTextStyles.display),
              const SizedBox(height: 6),
              const Text(
                'Build a stronger resume and move closer to your next opportunity.',
                style: AppTextStyles.bodyMuted,
              ),
              if (!aiCfg.isValidated) ...[
                const SizedBox(height: 16),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: AppColors.warningSoft,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFFDE68A)),
                  ),
                  child: Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 12,
                    runSpacing: 10,
                    children: [
                      const Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.vpn_key_outlined, color: Color(0xFFB45309), size: 20),
                          SizedBox(width: 10),
                          Flexible(
                            child: Text(
                              'Configure & validate your AI provider API key to unlock AI resume tailoring, matching & cover letters.',
                              style: TextStyle(fontSize: 13, color: Color(0xFF92400E), fontWeight: FontWeight.w500),
                            ),
                          ),
                        ],
                      ),
                      PrimaryButton(
                        label: 'Configure AI Provider',
                        onPressed: () => select(AppSection.aiConfig),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 20),
              if (_loading)
                const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator()))
              else
                LayoutBuilder(
                  builder: (ctx, c) {
                    final cols = c.maxWidth >= 900 ? 4 : (c.maxWidth >= 540 ? 2 : 1);
                    final width = (c.maxWidth - (cols - 1) * 14) / cols;
                    final avgAts = _analytics?['avg_estimated_ats_score'];
                    return Wrap(
                      spacing: 14,
                      runSpacing: 14,
                      children: [
                        SizedBox(
                          width: width,
                          child: DashboardStatCard(
                            label: 'Uploaded Resumes',
                            value: '${_resumes.length}',
                            subtitle: 'Master files preserved',
                            icon: Icons.upload_file_outlined,
                          ),
                        ),
                        SizedBox(
                          width: width,
                          child: DashboardStatCard(
                            label: 'Tailored Generated',
                            value: '${_analytics?['total_generated_resumes'] ?? 0}',
                            subtitle: 'Job-specific versions',
                            icon: Icons.auto_awesome_outlined,
                          ),
                        ),
                        SizedBox(
                          width: width,
                          child: DashboardStatCard(
                            label: 'Avg. Est. ATS Score',
                            value: avgAts != null ? '$avgAts%' : '—',
                            subtitle: 'Internal estimate only',
                            icon: Icons.analytics_outlined,
                          ),
                        ),
                        SizedBox(
                          width: width,
                          child: DashboardStatCard(
                            label: 'Applications Tracked',
                            value: '${_analytics?['total_applications'] ?? 0}',
                            subtitle: 'User-approved workflow',
                            icon: Icons.fact_check_outlined,
                          ),
                        ),
                      ],
                    );
                  },
                ),
              const SizedBox(height: 20),
              FormSectionCard(
                title: 'Create a job-ready resume',
                subtitle: 'Upload your master resume, analyze any job description, and export an ATS-friendly DOCX or PDF.',
                trailing: const StatusBadge(label: 'Zero Hallucination Gate', tone: BadgeTone.emerald),
                child: Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    PrimaryButton(
                      label: 'Open Resume Builder',
                      icon: Icons.description_outlined,
                      onPressed: () => select(AppSection.resumeBuilder),
                    ),
                    SecondaryButton(
                      label: 'Discover Jobs',
                      icon: Icons.travel_explore_outlined,
                      onPressed: () => select(AppSection.jobDiscovery),
                    ),
                    SecondaryButton(
                      label: 'Connected Portals',
                      icon: Icons.hub_outlined,
                      onPressed: () => select(AppSection.portals),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              FormSectionCard(
                title: 'Recent Master Resumes',
                child: _resumes.isEmpty
                    ? EmptyState(
                        icon: Icons.description_outlined,
                        title: 'No resumes uploaded yet',
                        message: 'Upload a PDF or DOCX resume to build your verified candidate profile.',
                        action: PrimaryButton(
                          label: 'Upload Resume',
                          onPressed: () => select(AppSection.resumeBuilder),
                        ),
                      )
                    : Column(
                        children: _resumes.take(5).map((r) {
                          final m = r as Map<String, dynamic>;
                          return ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.insert_drive_file_outlined, color: AppColors.primaryDark),
                            title: Text(m['file_name']?.toString() ?? 'Resume', style: AppTextStyles.title),
                            subtitle: Text(
                              'Extraction confidence: ${((m['extraction_confidence'] ?? 1.0) * 100).round()}%',
                              style: AppTextStyles.caption,
                            ),
                            trailing: const StatusBadge(label: 'Master', tone: BadgeTone.neutral),
                          );
                        }).toList(),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
