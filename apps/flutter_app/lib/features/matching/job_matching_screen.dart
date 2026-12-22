import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class JobMatchingScreen extends ConsumerStatefulWidget {
  const JobMatchingScreen({super.key});
  @override
  ConsumerState<JobMatchingScreen> createState() => _JobMatchingScreenState();
}

class _JobMatchingScreenState extends ConsumerState<JobMatchingScreen> {
  List<dynamic> _jobs = [];
  final Map<String, Map<String, dynamic>> _matches = {};
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/jobs');
      if (mounted) setState(() => _jobs = resp.data as List<dynamic>);
    } catch (_) {}
  }

  Future<void> _runMatch(String jobId, bool useAi) async {
    setState(() => _error = null);
    try {
      final resp = await ref.read(apiClientProvider).dio.post('/jobs/$jobId/match', queryParameters: {'use_ai': useAi});
      if (mounted) setState(() => _matches[jobId] = resp.data as Map<String, dynamic>);
    } catch (e) {
      if (mounted) setState(() => _error = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final aiValidated = ref.watch(aiConfigProvider).isValidated;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 960),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Transparent Job Matching', style: AppTextStyles.display),
              const SizedBox(height: 6),
              const Text('Ranks jobs strictly against your verified skills and surfaces gaps openly.', style: AppTextStyles.bodyMuted),
              if (_error != null) ...[const SizedBox(height: 12), StatusBadge(label: _error!, tone: BadgeTone.error)],
              const SizedBox(height: 16),
              if (_jobs.isEmpty)
                const EmptyState(icon: Icons.auto_awesome_outlined, title: 'No jobs to rank', message: 'Discover or add a job listing first.')
              else
                ..._jobs.map((raw) {
                  final j = raw as Map<String, dynamic>;
                  final id = j['id'].toString();
                  final m = _matches[id];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(18),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(child: Text('${j['title']} — ${j['company']}', style: AppTextStyles.title)),
                                if (m != null) StatusBadge(label: 'Match: ${m['match_score']}%', tone: BadgeTone.emerald),
                              ],
                            ),
                            if (m != null) ...[
                              const SizedBox(height: 8),
                              Text(m['explanation'].toString(), style: AppTextStyles.bodyMuted),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: [
                                  ...(m['matched_skills'] as List<dynamic>).map((s) => KeywordChip(label: s.toString())),
                                  ...(m['missing_skills'] as List<dynamic>).map((s) => KeywordChip(label: s.toString(), matched: false)),
                                ],
                              ),
                            ],
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              children: [
                                PrimaryButton(label: 'Match (Deterministic)', onPressed: () => _runMatch(id, false)),
                                SecondaryButton(label: 'Match + AI Explain', onPressed: aiValidated ? () => _runMatch(id, true) : null),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                }),
            ],
          ),
        ),
      ),
    );
  }
}
