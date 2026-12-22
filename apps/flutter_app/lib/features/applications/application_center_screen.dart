import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class ApplicationCenterScreen extends ConsumerStatefulWidget {
  const ApplicationCenterScreen({super.key});
  @override
  ConsumerState<ApplicationCenterScreen> createState() => _ApplicationCenterScreenState();
}

class _ApplicationCenterScreenState extends ConsumerState<ApplicationCenterScreen> {
  List<dynamic> _apps = [];
  String? _status;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/applications');
      if (mounted) setState(() { _apps = resp.data as List<dynamic>; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _action(String id, String verb, {Map<String, dynamic>? data}) async {
    try {
      final resp = await ref.read(apiClientProvider).dio.post('/applications/$id/$verb', data: data ?? {});
      final body = resp.data as Map<String, dynamic>;
      if (mounted) {
        setState(() => _status = body['message']?.toString() ?? 'Status updated: ${body['status']}');
      }
      await _load();
    } catch (e) {
      if (mounted) setState(() => _status = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 960),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Application Approval Center', style: AppTextStyles.display),
              const SizedBox(height: 6),
              const Text('No application is ever submitted without your explicit approval.', style: AppTextStyles.bodyMuted),
              if (_status != null) ...[
                const SizedBox(height: 12),
                StatusBadge(label: _status!, tone: BadgeTone.info),
              ],
              const SizedBox(height: 16),
              if (_apps.isEmpty)
                const EmptyState(
                  icon: Icons.fact_check_outlined,
                  title: 'No prepared applications',
                  message: 'Prepare an application from Job Discovery to review and approve it here.',
                )
              else
                ..._apps.map((raw) {
                  final a = raw as Map<String, dynamic>;
                  final id = a['id'].toString();
                  final status = a['status'].toString();
                  final applyUrl = (a['apply_url'] ?? '').toString();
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
                                Expanded(child: Text('${a['job_title']} — ${a['company']}', style: AppTextStyles.title)),
                                StatusBadge(
                                  label: status.replaceAll('_', ' ').toUpperCase(),
                                  tone: status == 'approved' || status == 'submitted'
                                      ? BadgeTone.emerald
                                      : (status == 'rejected_by_user' ? BadgeTone.error : BadgeTone.warning),
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                if (status != 'approved' && status != 'submitted')
                                  PrimaryButton(label: 'Approve & Continue', icon: Icons.check, onPressed: () => _action(id, 'approve')),
                                if (status == 'approved')
                                  PrimaryButton(label: 'Submit / Handoff', icon: Icons.send_outlined, onPressed: () => _action(id, 'submit')),
                                if (status != 'rejected_by_user' && status != 'submitted')
                                  SecondaryButton(label: 'Reject', icon: Icons.close, onPressed: () => _action(id, 'reject', data: {'reason': 'User skipped'})),
                                if (applyUrl.isNotEmpty)
                                  SecondaryButton(
                                    label: 'Open Portal Page',
                                    icon: Icons.open_in_new,
                                    onPressed: () => launchUrl(Uri.parse(applyUrl), mode: LaunchMode.externalApplication),
                                  ),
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
