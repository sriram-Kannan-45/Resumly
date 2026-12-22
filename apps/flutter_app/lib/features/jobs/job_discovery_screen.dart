import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class JobDiscoveryScreen extends ConsumerStatefulWidget {
  const JobDiscoveryScreen({super.key});
  @override
  ConsumerState<JobDiscoveryScreen> createState() => _JobDiscoveryScreenState();
}

class _JobDiscoveryScreenState extends ConsumerState<JobDiscoveryScreen> {
  final _queryCtrl = TextEditingController();
  final _boardCtrl = TextEditingController();
  String _ats = 'greenhouse';
  List<dynamic> _jobs = [];
  bool _loading = false;
  String? _status;

  @override
  void initState() {
    super.initState();
    _loadJobs();
  }

  Future<void> _loadJobs() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/jobs', queryParameters: {'q': _queryCtrl.text.trim()});
      if (mounted) setState(() => _jobs = resp.data as List<dynamic>);
    } catch (_) {}
  }

  Future<void> _searchLive() async {
    setState(() { _loading = true; _status = null; });
    try {
      final tokens = _boardCtrl.text.split(',').map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
      final resp = await ref.read(apiClientProvider).dio.post('/jobs/search', data: {
        'query': _queryCtrl.text.trim(),
        if (tokens.isNotEmpty) 'portal_slugs': [_ats],
        if (tokens.isNotEmpty) 'board_tokens': {_ats: tokens},
      });
      final data = resp.data as Map<String, dynamic>;
      if (mounted) {
        setState(() {
          _jobs = data['jobs'] as List<dynamic>;
          _status = 'Fetched ${data['newly_fetched']} new listing(s). Showing ${_jobs.length} total.';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _status = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _prepare(String jobId) async {
    try {
      await ref.read(apiClientProvider).dio.post('/applications/prepare', data: {'job_id': jobId, 'include_cover_letter': false});
      if (mounted) {
        setState(() => _status = 'Draft prepared — review & approve in Application Center.');
        ref.read(selectedSectionProvider.notifier).state = AppSection.applications;
      }
    } catch (e) {
      if (mounted) setState(() => _status = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  void dispose() {
    _queryCtrl.dispose();
    _boardCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1040),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              FormSectionCard(
                title: 'Search Public Career Boards',
                subtitle: 'Official read-only public APIs: Greenhouse, Lever, and Ashby. Never scrapes restricted boards.',
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          flex: 2,
                          child: TextField(controller: _queryCtrl, decoration: const InputDecoration(labelText: 'Job Title / Keyword', hintText: 'e.g. Python, Flutter')),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: _ats,
                            decoration: const InputDecoration(labelText: 'Source'),
                            items: const [
                              DropdownMenuItem(value: 'greenhouse', child: Text('Greenhouse')),
                              DropdownMenuItem(value: 'lever', child: Text('Lever')),
                              DropdownMenuItem(value: 'ashby', child: Text('Ashby')),
                            ],
                            onChanged: (v) { if (v != null) setState(() => _ats = v); },
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _boardCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Company Board Token(s) (comma-separated)',
                        hintText: 'e.g. stripe, figma (optional to search cached jobs)',
                      ),
                    ),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        PrimaryButton(label: 'Search Jobs', icon: Icons.search, loading: _loading, onPressed: _searchLive),
                        const SizedBox(width: 10),
                        SecondaryButton(label: 'Refresh Saved', onPressed: _loadJobs),
                      ],
                    ),
                    if (_status != null) ...[
                      const SizedBox(height: 10),
                      Align(alignment: Alignment.centerLeft, child: Text(_status!, style: AppTextStyles.caption)),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 16),
              if (_jobs.isEmpty)
                const EmptyState(
                  icon: Icons.work_outline,
                  title: 'No job listings yet',
                  message: 'Enter a Greenhouse, Lever, or Ashby company board token above to discover live openings.',
                )
              else
                Column(
                  children: _jobs.map((raw) {
                    final j = raw as Map<String, dynamic>;
                    final url = (j['apply_url'] ?? '').toString();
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
                                  Expanded(child: Text(j['title'].toString(), style: AppTextStyles.heading)),
                                  StatusBadge(label: j['work_mode'].toString(), tone: BadgeTone.emerald),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text('${j['company']}  •  ${j['location']}', style: AppTextStyles.bodyMuted),
                              const SizedBox(height: 10),
                              Text(j['description_preview'].toString(), maxLines: 2, overflow: TextOverflow.ellipsis, style: AppTextStyles.body),
                              const SizedBox(height: 12),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: [
                                  PrimaryButton(
                                    label: 'Prepare Application',
                                    icon: Icons.edit_note,
                                    onPressed: () => _prepare(j['id'].toString()),
                                  ),
                                  if (url.isNotEmpty)
                                    SecondaryButton(
                                      label: 'Original Posting',
                                      icon: Icons.open_in_new,
                                      onPressed: () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication),
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
