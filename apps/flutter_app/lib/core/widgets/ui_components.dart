import 'package:flutter/material.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';

class PrimaryButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final bool loading;
  final bool expand;

  const PrimaryButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.loading = false,
    this.expand = false,
  });

  @override
  Widget build(BuildContext context) {
    final child = loading
        ? const SizedBox(
            width: 16,
            height: 16,
            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
          )
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[Icon(icon, size: 17), const SizedBox(width: 8)],
              Text(label),
            ],
          );

    final btn = ElevatedButton(
      onPressed: loading ? null : onPressed,
      child: child,
    );
    return expand ? SizedBox(width: double.infinity, child: btn) : btn;
  }
}

class SecondaryButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;

  const SecondaryButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    return OutlinedButton(
      onPressed: onPressed,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[Icon(icon, size: 17), const SizedBox(width: 8)],
          Text(label),
        ],
      ),
    );
  }
}

enum BadgeTone { success, warning, error, info, neutral, emerald }

class StatusBadge extends StatelessWidget {
  final String label;
  final BadgeTone tone;

  const StatusBadge({super.key, required this.label, this.tone = BadgeTone.neutral});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) {
      BadgeTone.emerald => (AppColors.primarySoft, AppColors.primaryDark),
      BadgeTone.success => (AppColors.successSoft, AppColors.success),
      BadgeTone.warning => (AppColors.warningSoft, const Color(0xFFB45309)),
      BadgeTone.error => (AppColors.errorSoft, AppColors.error),
      BadgeTone.info => (AppColors.infoSoft, AppColors.info),
      BadgeTone.neutral => (AppColors.surfaceSubtle, AppColors.textSecondary),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: fg),
      ),
    );
  }
}

class KeywordChip extends StatelessWidget {
  final String label;
  final bool matched;

  const KeywordChip({super.key, required this.label, this.matched = true});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: matched ? AppColors.primarySoft : AppColors.warningSoft,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: matched ? AppColors.primaryBorder : const Color(0xFFFDE68A)),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w500,
          color: matched ? AppColors.primaryDark : const Color(0xFF92400E),
        ),
      ),
    );
  }
}

class DashboardStatCard extends StatelessWidget {
  final String label;
  final String value;
  final String subtitle;
  final IconData icon;

  const DashboardStatCard({
    super.key,
    required this.label,
    required this.value,
    required this.subtitle,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(label, style: AppTextStyles.caption),
                Container(
                  padding: const EdgeInsets.all(7),
                  decoration: BoxDecoration(
                    color: AppColors.primarySoft,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(icon, size: 16, color: AppColors.primaryDark),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(value, style: AppTextStyles.statValue),
            const SizedBox(height: 4),
            Text(subtitle, style: const TextStyle(fontSize: 12, color: AppColors.textMuted)),
          ],
        ),
      ),
    );
  }
}

class FormSectionCard extends StatelessWidget {
  final String title;
  final String? subtitle;
  final Widget child;
  final Widget? trailing;

  const FormSectionCard({
    super.key,
    required this.title,
    this.subtitle,
    required this.child,
    this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: AppTextStyles.heading),
                      if (subtitle != null) ...[
                        const SizedBox(height: 4),
                        Text(subtitle!, style: AppTextStyles.bodyMuted),
                      ],
                    ],
                  ),
                ),
                if (trailing != null) trailing!,
              ],
            ),
            const SizedBox(height: 16),
            child,
          ],
        ),
      ),
    );
  }
}

class AtsScoreCard extends StatelessWidget {
  final int overallScore;
  final int keywordScore;
  final int skillsScore;
  final int structureScore;
  final int readabilityScore;
  final int completenessScore;
  final String disclaimer;

  const AtsScoreCard({
    super.key,
    required this.overallScore,
    required this.keywordScore,
    required this.skillsScore,
    required this.structureScore,
    required this.readabilityScore,
    required this.completenessScore,
    required this.disclaimer,
  });

  @override
  Widget build(BuildContext context) {
    final rows = [
      ('Keyword Match (25%)', keywordScore),
      ('Skills Coverage (20%)', skillsScore),
      ('Section Structure (20%)', structureScore),
      ('Document Readability (20%)', readabilityScore),
      ('Content Completeness (15%)', completenessScore),
    ];

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                SizedBox(
                  width: 84,
                  height: 84,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      CircularProgressIndicator(
                        value: overallScore / 100.0,
                        strokeWidth: 8,
                        backgroundColor: AppColors.surfaceSubtle,
                        color: overallScore >= 75
                            ? AppColors.primary
                            : (overallScore >= 50 ? AppColors.warning : AppColors.error),
                      ),
                      Center(
                        child: Text(
                          '$overallScore',
                          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 20),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Estimated Compatibility Score', style: AppTextStyles.heading),
                      const SizedBox(height: 6),
                      Text(disclaimer, style: AppTextStyles.bodyMuted),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            for (final (label, score) in rows) ...[
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(label, style: AppTextStyles.caption),
                  Text('$score%', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                ],
              ),
              const SizedBox(height: 5),
              ClipRRect(
                borderRadius: BorderRadius.circular(999),
                child: LinearProgressIndicator(
                  value: score / 100.0,
                  minHeight: 7,
                  backgroundColor: AppColors.surfaceSubtle,
                  color: score >= 75 ? AppColors.primary : (score >= 50 ? AppColors.warning : AppColors.error),
                ),
              ),
              const SizedBox(height: 12),
            ],
          ],
        ),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;
  final Widget? action;

  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.action,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(28),
      decoration: BoxDecoration(
        color: AppColors.surfaceSubtle,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          Icon(icon, size: 32, color: AppColors.textMuted),
          const SizedBox(height: 10),
          Text(title, style: AppTextStyles.title, textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text(message, style: AppTextStyles.bodyMuted, textAlign: TextAlign.center),
          if (action != null) ...[const SizedBox(height: 14), action!],
        ],
      ),
    );
  }
}

class StepProgressIndicator extends StatelessWidget {
  final List<String> steps;
  final int currentStep;
  final ValueChanged<int> onStepTap;

  const StepProgressIndicator({
    super.key,
    required this.steps,
    required this.currentStep,
    required this.onStepTap,
  });

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: List.generate(steps.length, (i) {
        final active = i == currentStep;
        final done = i < currentStep;
        return InkWell(
          borderRadius: BorderRadius.circular(999),
          onTap: () => onStepTap(i),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            decoration: BoxDecoration(
              color: active
                  ? AppColors.primary
                  : (done ? AppColors.primarySoft : AppColors.surface),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: active || done ? AppColors.primary : AppColors.border,
              ),
            ),
            child: Text(
              '${i + 1}. ${steps[i]}',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: active ? Colors.white : (done ? AppColors.primaryDark : AppColors.textSecondary),
              ),
            ),
          ),
        );
      }),
    );
  }
}
