import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class ApplicationHistoryScreen extends ConsumerStatefulWidget {
  const ApplicationHistoryScreen({super.key});
  @override
  ConsumerState<ApplicationHistoryScreen> createState() => _ApplicationHistoryScreenState();
}

class _ApplicationHistoryScreenState extends ConsumerState<ApplicationHistoryScreen> {
  List<dynamic> _apps = [];
  Map<String, dynamic>? _selectedDetail;
  bool _loading = true;
  String? _statusMsg;

  static const _statuses = [
    'discovered',
    'analyzed',
    'resume_generated',
    'ready_for_review',
    'awaiting_approval',
    'approved',
    'submitted',
    'submission_failed',
    'requires_manual_action',
    'rejected_by_user',
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/applications');
      if (mounted) {
        setState(() {
          _apps = resp.data as List<dynamic>;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openDetail(String id) async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/applications/$id');
      if (mounted) setState(() => _selectedDetail = resp.data as Map<String, dynamic>);
    } catch (e) {
      if (mounted) setState(() => _statusMsg = ApiClient.extractErrorMessage(e));
    }
  }

  Future<void> _updateStatus(String id, String nextStatus) async {
    try {
      await ref.read(apiClientProvider).dio.patch('/applications/$id/status', data: {'status': nextStatus});
      await _load();
      await _openDetail(id);
      if (mounted) setState(() => _statusMsg = 'Updated status to $nextStatus.');
    } catch (e) {
      if (mounted) setState(() => _statusMsg = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1040),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Application History & Timeline', style: AppTextStyles.display),
              const SizedBox(height: 6),
              const Text('Track every status change, manual follow-up, and immutable event audit.', style: AppTextStyles.bodyMuted),
              if (_statusMsg != null) ...[
                const SizedBox(height: 12),
                StatusBadge(label: _statusMsg!, tone: BadgeTone.emerald),
              ],
              const SizedBox(height: 18),
              if (_apps.isEmpty)
                const EmptyState(
                  icon: Icons.history_outlined,
                  title: 'No application history yet',
                  message: 'Applications prepared from Job Discovery will appear here with full event timelines.',
                )
              else
                Column(
                  children: _apps.map((raw) {
                    final a = raw as Map<String, dynamic>;
                    final id = a['id'].toString();
                    final curStatus = a['status'].toString();
                    final expanded = _selectedDetail?['id']?.toString() == id;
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
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text('${a['job_title']} — ${a['company']}', style: AppTextStyles.title),
                                        const SizedBox(height: 4),
                                        Text('Updated: ${a['updated_at']}', style: AppTextStyles.caption),
                                      ],
                                    ),
                                  ),
                                  StatusBadge(label: curStatus.replaceAll('_', ' ').toUpperCase(), tone: BadgeTone.info),
                                ],
                              ),
                              const SizedBox(height: 12),
                              Wrap(
                                spacing: 10,
                                runSpacing: 10,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  SizedBox(
                                    width: 220,
                                    child: DropdownButtonFormField<String>(
                                      initialValue: _statuses.contains(curStatus) ? curStatus : 'discovered',
                                      decoration: const InputDecoration(labelText: 'Update Status', isDense: true),
                                      items: _statuses.map((s) => DropdownMenuItem(value: s, child: Text(s.replaceAll('_', ' ')))).toList(),
                                      onChanged: (v) {
                                        if (v != null && v != curStatus) _updateStatus(id, v);
                                      },
                                    ),
                                  ),
                                  SecondaryButton(
                                    label: expanded ? 'Refresh Timeline' : 'View Timeline',
                                    icon: Icons.timeline,
                                    onPressed: () => _openDetail(id),
                                  ),
                                ],
                              ),
                              if (expanded && _selectedDetail != null) ...[
                                const SizedBox(height: 14),
                                const Divider(),
                                const SizedBox(height: 10),
                                const Text('Event Audit Timeline', style: AppTextStyles.caption),
                                const SizedBox(height: 8),
                                ...((_selectedDetail!['events'] as List<dynamic>?) ?? []).map((ev) {
                                  final e = ev as Map<String, dynamic>;
                                  return Padding(
                                    padding: const EdgeInsets.only(bottom: 6),
                                    child: Row(
                                      children: [
                                        const Icon(Icons.circle, size: 8, color: AppColors.primary),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            '${e['from_status'] ?? 'init'} → ${e['to_status']} (${e['actor']})  •  ${e['created_at']}',
                                            style: AppTextStyles.bodyMuted,
                                          ),
                                        ),
                                      ],
                                    ),
                                  );
                                }),
                              ],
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
