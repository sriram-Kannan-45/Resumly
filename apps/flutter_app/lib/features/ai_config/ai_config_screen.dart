import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class AiConfigScreen extends ConsumerStatefulWidget {
  const AiConfigScreen({super.key});

  @override
  ConsumerState<AiConfigScreen> createState() => _AiConfigScreenState();
}

class _AiConfigScreenState extends ConsumerState<AiConfigScreen> {
  final _keyCtrl = TextEditingController();
  final _modelCtrl = TextEditingController();
  final _baseUrlCtrl = TextEditingController();
  String _provider = 'openai';
  List<dynamic> _providers = const [
    {'id': 'openai', 'label': 'OpenAI', 'requires_base_url': false},
    {'id': 'gemini', 'label': 'Google Gemini', 'requires_base_url': false},
    {'id': 'anthropic', 'label': 'Anthropic Claude', 'requires_base_url': false},
    {'id': 'groq', 'label': 'Groq', 'requires_base_url': false},
    {'id': 'custom', 'label': 'Custom OpenAI-Compatible', 'requires_base_url': true},
  ];

  @override
  void initState() {
    super.initState();
    _loadProviders();
  }

  Future<void> _loadProviders() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/ai/providers');
      if (!mounted) return;
      setState(() => _providers = resp.data as List<dynamic>);
    } catch (_) {}
  }

  @override
  void dispose() {
    _keyCtrl.dispose();
    _modelCtrl.dispose();
    _baseUrlCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ai = ref.watch(aiConfigProvider);
    final cfg = ai.config;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 820),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              FormSectionCard(
                title: 'Active AI Provider Status',
                subtitle: 'Full API keys are encrypted server-side with AES-256-GCM and never returned to this app.',
                trailing: StatusBadge(
                  label: ai.isValidated ? 'Validated' : (cfg != null ? 'Pending Validation' : 'Not Configured'),
                  tone: ai.isValidated ? BadgeTone.emerald : BadgeTone.warning,
                ),
                child: cfg == null
                    ? const Text('No provider key configured yet. Add one below to enable AI features.', style: AppTextStyles.bodyMuted)
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Wrap(
                            spacing: 12,
                            runSpacing: 8,
                            children: [
                              StatusBadge(label: 'Provider: ${cfg['provider']}', tone: BadgeTone.info),
                              StatusBadge(label: 'Model: ${cfg['model_id']}', tone: BadgeTone.neutral),
                              StatusBadge(label: 'Key: ${cfg['key_fingerprint']}', tone: BadgeTone.neutral),
                            ],
                          ),
                          const SizedBox(height: 14),
                          Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            children: [
                              PrimaryButton(
                                label: 'Validate Connection',
                                icon: Icons.verified_user_outlined,
                                loading: ai.loading,
                                onPressed: () => ref.read(aiConfigProvider.notifier).validateConnection(),
                              ),
                              SecondaryButton(
                                label: 'Remove API Key',
                                icon: Icons.delete_outline,
                                onPressed: () => ref.read(aiConfigProvider.notifier).deleteConfig(),
                              ),
                            ],
                          ),
                        ],
                      ),
              ),
              const SizedBox(height: 16),
              FormSectionCard(
                title: 'Configure or Rotate Provider Key',
                subtitle: 'Enter your own key from OpenAI, Google Gemini, Anthropic Claude, Groq, or a custom HTTPS endpoint.',
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    DropdownButtonFormField<String>(
                      initialValue: _provider,
                      decoration: const InputDecoration(labelText: 'AI Provider'),
                      items: _providers
                          .map((p) => DropdownMenuItem<String>(
                                value: p['id'] as String,
                                child: Text(p['label'] as String),
                              ))
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setState(() => _provider = v);
                      },
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _modelCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Model ID',
                        hintText: 'Enter a model available on your key (verified dynamically)',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _keyCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Provider API Key',
                        hintText: 'sk-... / AIza... / gsk_...',
                      ),
                    ),
                    if (_provider == 'custom') ...[
                      const SizedBox(height: 12),
                      TextField(
                        controller: _baseUrlCtrl,
                        decoration: const InputDecoration(
                          labelText: 'HTTPS Base URL',
                          hintText: 'https://your-provider.example.com/v1',
                        ),
                      ),
                    ],
                    if (ai.availableModels.isNotEmpty) ...[
                      const SizedBox(height: 14),
                      const Text('Live Verified Models Returned by Provider:', style: AppTextStyles.caption),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: ai.availableModels.take(15).map((m) => ActionChip(
                              label: Text(m, style: const TextStyle(fontSize: 11)),
                              onPressed: () => setState(() => _modelCtrl.text = m),
                            )).toList(),
                      ),
                    ],
                    if (ai.message != null) ...[
                      const SizedBox(height: 12),
                      Text(ai.message!, style: const TextStyle(fontSize: 13, color: AppColors.primaryDark, fontWeight: FontWeight.w500)),
                    ],
                    if (ai.error != null) ...[
                      const SizedBox(height: 12),
                      Text(ai.error!, style: const TextStyle(fontSize: 13, color: AppColors.error)),
                    ],
                    const SizedBox(height: 16),
                    PrimaryButton(
                      label: 'Save Encrypted Key',
                      icon: Icons.lock_outline,
                      loading: ai.loading,
                      onPressed: () async {
                        if (_modelCtrl.text.trim().isEmpty || _keyCtrl.text.trim().isEmpty) return;
                        final ok = await ref.read(aiConfigProvider.notifier).saveConfig(
                              provider: _provider,
                              modelId: _modelCtrl.text,
                              apiKey: _keyCtrl.text,
                              baseUrlOverride: _provider == 'custom' ? _baseUrlCtrl.text : null,
                            );
                        if (ok) _keyCtrl.clear();
                      },
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
