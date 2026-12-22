import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});
  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  Map<String, dynamic>? _profile;
  bool _loading = true;
  String? _msg;

  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _locCtrl = TextEditingController();
  final _summaryCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/profile');
      final data = resp.data as Map<String, dynamic>;
      final contact = (data['contact'] as Map<String, dynamic>?) ?? {};
      _nameCtrl.text = (contact['full_name'] ?? '').toString();
      _phoneCtrl.text = (contact['phone'] ?? '').toString();
      _locCtrl.text = (contact['location'] ?? '').toString();
      _summaryCtrl.text = (data['summary_text'] ?? '').toString();
      if (mounted) setState(() { _profile = data; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    try {
      await ref.read(apiClientProvider).dio.put('/profile', data: {
        'full_name': _nameCtrl.text.trim(),
        'phone': _phoneCtrl.text.trim(),
        'location': _locCtrl.text.trim(),
        'summary_text': _summaryCtrl.text.trim(),
      });
      if (mounted) setState(() => _msg = 'Candidate profile saved.');
    } catch (e) {
      if (mounted) setState(() => _msg = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _locCtrl.dispose();
    _summaryCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_profile == null) {
      return Padding(
        padding: const EdgeInsets.all(24),
        child: EmptyState(
          icon: Icons.person_outline,
          title: 'No candidate profile yet',
          message: 'Upload your master resume in Resume Builder to populate your verified profile.',
          action: PrimaryButton(
            label: 'Open Resume Builder',
            onPressed: () => ref.read(selectedSectionProvider.notifier).state = AppSection.resumeBuilder,
          ),
        ),
      );
    }

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 820),
          child: FormSectionCard(
            title: 'Verified Candidate Profile',
            subtitle: 'Source of truth for all customized resumes, job matches, and application drafts.',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
                const SizedBox(height: 12),
                TextField(controller: _phoneCtrl, decoration: const InputDecoration(labelText: 'Phone')),
                const SizedBox(height: 12),
                TextField(controller: _locCtrl, decoration: const InputDecoration(labelText: 'Location')),
                const SizedBox(height: 12),
                TextField(controller: _summaryCtrl, maxLines: 4, decoration: const InputDecoration(labelText: 'Professional Summary')),
                const SizedBox(height: 16),
                const Text('Skills', style: AppTextStyles.title),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: ((_profile!['skills'] as List<dynamic>?) ?? [])
                      .map((s) => KeywordChip(label: s['name'].toString()))
                      .toList(),
                ),
                if (_msg != null) ...[const SizedBox(height: 12), Text(_msg!, style: AppTextStyles.caption)],
                const SizedBox(height: 18),
                PrimaryButton(label: 'Save Profile', icon: Icons.save_outlined, onPressed: _save),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
