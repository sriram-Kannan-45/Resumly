import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class AuthScreen extends ConsumerStatefulWidget {
  const AuthScreen({super.key});

  @override
  ConsumerState<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends ConsumerState<AuthScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  bool _isSignUp = false;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final notifier = ref.read(authStateProvider.notifier);
    if (_isSignUp) {
      await notifier.register(_emailCtrl.text, _passCtrl.text, _nameCtrl.text);
    } else {
      await notifier.login(_emailCtrl.text, _passCtrl.text);
    }
  }

  Future<void> _showForgotPasswordDialog() async {
    final messenger = ScaffoldMessenger.of(context);
    final emailCtrl = TextEditingController(text: _emailCtrl.text);
    final tokenCtrl = TextEditingController();
    final newPassCtrl = TextEditingController();
    String? feedback;
    bool busy = false;
    bool requested = false;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Reset Password'),
          content: SizedBox(
            width: 380,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (!requested)
                  TextField(
                    controller: emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(labelText: 'Account Email'),
                  )
                else ...[
                  TextField(
                    controller: tokenCtrl,
                    decoration: const InputDecoration(labelText: 'Reset Token'),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: newPassCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'New Password (min 8 chars)'),
                  ),
                ],
                if (feedback != null) ...[
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(feedback!, style: AppTextStyles.caption),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      setLocal(() {
                        busy = true;
                        feedback = null;
                      });
                      try {
                        final dio = ref.read(apiClientProvider).dio;
                        if (!requested) {
                          final resp = await dio.post('/auth/forgot-password', data: {'email': emailCtrl.text.trim()});
                          final data = resp.data as Map<String, dynamic>;
                          final devTok = data['reset_token_dev']?.toString();
                          if (devTok != null && devTok.isNotEmpty) {
                            tokenCtrl.text = devTok;
                          }
                          setLocal(() {
                            requested = true;
                            feedback = devTok != null
                                ? 'Reset token generated (dev console mode).'
                                : 'If that account exists, a reset token has been sent.';
                          });
                        } else {
                          await dio.post('/auth/reset-password', data: {
                            'token': tokenCtrl.text.trim(),
                            'new_password': newPassCtrl.text,
                          });
                          if (ctx.mounted) {
                            Navigator.pop(ctx);
                            messenger.showSnackBar(
                              const SnackBar(content: Text('Password reset complete. Sign in with your new password.')),
                            );
                          }
                        }
                      } catch (e) {
                        setLocal(() => feedback = ApiClient.extractErrorMessage(e));
                      } finally {
                        setLocal(() => busy = false);
                      }
                    },
              child: Text(requested ? 'Set Password' : 'Request Token'),
            ),
          ],
        ),
      ),
    );
    emailCtrl.dispose();
    tokenCtrl.dispose();
    newPassCtrl.dispose();
  }

  Future<void> _showVerifyEmailDialog() async {
    final messenger = ScaffoldMessenger.of(context);
    final tokenCtrl = TextEditingController();
    String? feedback;
    bool busy = false;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Verify Email'),
          content: SizedBox(
            width: 380,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: tokenCtrl,
                  decoration: const InputDecoration(labelText: 'Verification Token'),
                ),
                if (feedback != null) ...[
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(feedback!, style: AppTextStyles.caption),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      setLocal(() {
                        busy = true;
                        feedback = null;
                      });
                      try {
                        await ref.read(apiClientProvider).dio.post('/auth/verify-email', data: {'token': tokenCtrl.text.trim()});
                        if (ctx.mounted) {
                          Navigator.pop(ctx);
                          messenger.showSnackBar(
                            const SnackBar(content: Text('Email verified.')),
                          );
                        }
                      } catch (e) {
                        setLocal(() => feedback = ApiClient.extractErrorMessage(e));
                      } finally {
                        setLocal(() => busy = false);
                      }
                    },
              child: const Text('Verify'),
            ),
          ],
        ),
      ),
    );
    tokenCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authStateProvider);
    final wide = MediaQuery.sizeOf(context).width >= 900;

    final formCard = ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 38,
                      height: 38,
                      decoration: BoxDecoration(
                        color: AppColors.primary,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.auto_awesome, color: Colors.white, size: 20),
                    ),
                    const SizedBox(width: 12),
                    const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('AutoApply AI', style: AppTextStyles.heading),
                        Text('BYOK Career Platform', style: AppTextStyles.caption),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 24),
                Text(
                  _isSignUp ? 'Create your account' : 'Sign in to continue',
                  style: AppTextStyles.display.copyWith(fontSize: 22),
                ),
                const SizedBox(height: 6),
                const Text(
                  'Your provider API keys are encrypted server-side and never shared.',
                  style: AppTextStyles.bodyMuted,
                ),
                const SizedBox(height: 20),
                if (_isSignUp) ...[
                  TextFormField(
                    controller: _nameCtrl,
                    decoration: const InputDecoration(labelText: 'Full Name'),
                  ),
                  const SizedBox(height: 12),
                ],
                TextFormField(
                  controller: _emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Email Address'),
                  validator: (v) => (v == null || !v.contains('@')) ? 'Enter a valid email' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _passCtrl,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Password'),
                  validator: (v) => (v == null || v.length < 8) ? 'Minimum 8 characters' : null,
                ),
                if (auth.error != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.errorSoft,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFECACA)),
                    ),
                    child: Text(auth.error!, style: const TextStyle(fontSize: 12, color: AppColors.error)),
                  ),
                ],
                const SizedBox(height: 20),
                PrimaryButton(
                  label: _isSignUp ? 'Create Account' : 'Sign In',
                  icon: _isSignUp ? Icons.person_add_outlined : Icons.login,
                  loading: auth.loading,
                  expand: true,
                  onPressed: _submit,
                ),
                const SizedBox(height: 14),
                Center(
                  child: TextButton(
                    onPressed: () => setState(() => _isSignUp = !_isSignUp),
                    child: Text(
                      _isSignUp ? 'Already have an account? Sign in' : 'New here? Create an account',
                      style: const TextStyle(color: AppColors.primaryDark, fontWeight: FontWeight.w600),
                    ),
                  ),
                ),
                Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 8,
                  children: [
                    TextButton(
                      onPressed: _showForgotPasswordDialog,
                      child: const Text('Forgot password?', style: AppTextStyles.caption),
                    ),
                    TextButton(
                      onPressed: _showVerifyEmailDialog,
                      child: const Text('Verify email', style: AppTextStyles.caption),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );

    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: wide
                ? Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const SizedBox(
                        width: 440,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            StatusBadge(label: 'Bring Your Own API Key', tone: BadgeTone.emerald),
                            SizedBox(height: 16),
                            Text('Your career.\nSmarter with AI.', style: TextStyle(fontSize: 40, fontWeight: FontWeight.w700, height: 1.1, letterSpacing: -1, color: AppColors.textPrimary)),
                            SizedBox(height: 14),
                            Text(
                              'Discover verified openings, customize ATS-friendly resumes grounded strictly in your real experience, review every answer, and approve before applying.',
                              style: TextStyle(fontSize: 15, height: 1.55, color: AppColors.textSecondary),
                            ),
                            SizedBox(height: 24),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                KeywordChip(label: 'OpenAI'),
                                KeywordChip(label: 'Google Gemini'),
                                KeywordChip(label: 'Anthropic Claude'),
                                KeywordChip(label: 'Groq'),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 56),
                      formCard,
                    ],
                  )
                : formCard,
          ),
        ),
      ),
    );
  }
}
