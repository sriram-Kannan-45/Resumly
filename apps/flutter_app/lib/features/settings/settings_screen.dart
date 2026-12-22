import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authStateProvider);
    final ai = ref.watch(aiConfigProvider);

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              FormSectionCard(
                title: 'Account & Security',
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Email: ${auth.userEmail ?? '—'}', style: AppTextStyles.body),
                    const SizedBox(height: 6),
                    StatusBadge(
                      label: auth.emailVerified ? 'Email Verified' : 'Email Verification Pending',
                      tone: auth.emailVerified ? BadgeTone.success : BadgeTone.warning,
                    ),
                    const SizedBox(height: 10),
                    const Text('API Backend: ${ApiClient.defaultBaseUrl}', style: AppTextStyles.caption),
                    const SizedBox(height: 16),
                    SecondaryButton(
                      label: 'Sign Out',
                      icon: Icons.logout,
                      onPressed: () => ref.read(authStateProvider.notifier).logout(),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              FormSectionCard(
                title: 'AI Provider & Privacy',
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      ai.isValidated
                          ? 'Active provider validated (${ai.config!['provider']} / ${ai.config!['key_fingerprint']}).'
                          : 'No validated AI provider key active.',
                      style: AppTextStyles.bodyMuted,
                    ),
                    const SizedBox(height: 12),
                    PrimaryButton(
                      label: 'Manage AI Key',
                      icon: Icons.vpn_key_outlined,
                      onPressed: () => ref.read(selectedSectionProvider.notifier).state = AppSection.aiConfig,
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
