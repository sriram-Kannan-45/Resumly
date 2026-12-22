import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class ConnectedPortalsScreen extends ConsumerStatefulWidget {
  const ConnectedPortalsScreen({super.key});
  @override
  ConsumerState<ConnectedPortalsScreen> createState() => _ConnectedPortalsScreenState();
}

class _ConnectedPortalsScreenState extends ConsumerState<ConnectedPortalsScreen> {
  List<dynamic> _portals = [];
  String? _message;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/portals');
      if (mounted) setState(() { _portals = resp.data as List<dynamic>; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _attemptConnect(String slug) async {
    try {
      await ref.read(apiClientProvider).dio.post('/portals/$slug/connect');
    } catch (e) {
      if (mounted) setState(() => _message = ApiClient.extractErrorMessage(e));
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
              const Text('Job Portal Capability Matrix', style: AppTextStyles.display),
              const SizedBox(height: 6),
              const Text(
                'AutoApply AI never stores portal passwords, never scrapes against Terms of Service, and never shows a portal as Connected without official API verification.',
                style: AppTextStyles.bodyMuted,
              ),
              if (_message != null) ...[
                const SizedBox(height: 12),
                StatusBadge(label: _message!, tone: BadgeTone.warning),
              ],
              const SizedBox(height: 18),
              ..._portals.map((raw) {
                final p = raw as Map<String, dynamic>;
                final tier = p['integration_tier'].toString();
                final caps = (p['capabilities'] as Map<String, dynamic>?) ?? {};
                final tone = tier == 'official_public'
                    ? BadgeTone.emerald
                    : (tier == 'partner_gated' ? BadgeTone.warning : BadgeTone.neutral);
                final label = tier == 'official_public'
                    ? 'Official Public Read'
                    : (tier == 'partner_gated' ? 'Partner-Gated' : 'Manual Handoff Only');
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
                              Expanded(child: Text(p['display_name'].toString(), style: AppTextStyles.title)),
                              StatusBadge(label: label, tone: tone),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(p['limitations'].toString(), style: AppTextStyles.bodyMuted),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              StatusBadge(label: 'Discovery: ${caps['job_discovery'] == true ? 'Yes' : 'No'}', tone: caps['job_discovery'] == true ? BadgeTone.success : BadgeTone.neutral),
                              StatusBadge(label: 'OAuth: ${caps['authentication'] == true ? 'Yes' : 'No'}', tone: caps['authentication'] == true ? BadgeTone.success : BadgeTone.neutral),
                              StatusBadge(label: 'Auto-Submit: ${caps['application_submission'] == true ? 'Yes' : 'No'}', tone: caps['application_submission'] == true ? BadgeTone.success : BadgeTone.neutral),
                              const StatusBadge(label: 'Draft Prep: Yes', tone: BadgeTone.emerald),
                            ],
                          ),
                          const SizedBox(height: 10),
                          SecondaryButton(
                            label: 'Check Connect Support',
                            onPressed: () => _attemptConnect(p['slug'].toString()),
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
