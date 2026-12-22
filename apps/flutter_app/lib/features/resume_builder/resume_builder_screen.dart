import 'dart:io';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_colors.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class ResumeBuilderScreen extends ConsumerStatefulWidget {
  const ResumeBuilderScreen({super.key});

  @override
  ConsumerState<ResumeBuilderScreen> createState() => _ResumeBuilderScreenState();
}

class _ResumeBuilderScreenState extends ConsumerState<ResumeBuilderScreen> {
  static const _steps = ['Upload', 'Profile', 'Job Description', 'Customize', 'Preview'];
  int _step = 0;
  bool _busy = false;
  String? _statusMsg;
  String? _error;

  Map<String, dynamic>? _uploaded;
  Map<String, dynamic>? _profile;
  Map<String, dynamic>? _generated;

  final _jobTitleCtrl = TextEditingController();
  final _companyCtrl = TextEditingController();
  final _jdCtrl = TextEditingController();
  final _newSkillCtrl = TextEditingController();
  String _template = 'modern-emerald';

  @override
  void dispose() {
    _jobTitleCtrl.dispose();
    _companyCtrl.dispose();
    _jdCtrl.dispose();
    _newSkillCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickAndUpload() async {
    setState(() {
      _error = null;
      _statusMsg = null;
    });
    final res = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'docx', 'txt'],
      withData: true,
    );
    if (res == null || res.files.isEmpty) return;
    final file = res.files.first;
    final bytes = file.bytes;
    if (bytes == null) {
      setState(() => _error = 'Could not read selected file bytes.');
      return;
    }
    setState(() => _busy = true);
    try {
      final form = FormData.fromMap({
        'file': MultipartFile.fromBytes(bytes, filename: file.name),
      });
      final dio = ref.read(apiClientProvider).dio;
      final up = await dio.post('/resumes/upload', data: form);
      final prof = await dio.get('/profile');
      if (!mounted) return;
      setState(() {
        _uploaded = up.data as Map<String, dynamic>;
        _profile = prof.data as Map<String, dynamic>;
        _statusMsg = 'Uploaded & extracted ${file.name}. Review your facts in Step 2.';
        _step = 1;
      });
    } catch (e) {
      if (mounted) setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addSkill() async {
    final s = _newSkillCtrl.text.trim();
    if (s.isEmpty) return;
    try {
      final dio = ref.read(apiClientProvider).dio;
      await dio.post('/profile/skills', data: {'name': s});
      final prof = await dio.get('/profile');
      _newSkillCtrl.clear();
      if (mounted) setState(() => _profile = prof.data as Map<String, dynamic>);
    } catch (e) {
      if (mounted) setState(() => _error = ApiClient.extractErrorMessage(e));
    }
  }

  Future<void> _generate({required bool useAi}) async {
    if (_jdCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Paste a job description first.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _statusMsg = null;
    });
    try {
      final dio = ref.read(apiClientProvider).dio;
      final resp = await dio.post(
        '/resume/generate',
        data: {
          'job_description_text': _jdCtrl.text.trim(),
          'target_title': _jobTitleCtrl.text.trim().isEmpty ? 'Target Role' : _jobTitleCtrl.text.trim(),
          'target_company': _companyCtrl.text.trim(),
          'template_id': _template,
          'use_ai': useAi,
        },
      );
      if (!mounted) return;
      setState(() {
        _generated = resp.data as Map<String, dynamic>;
        _statusMsg = useAi ? 'Customized via your configured AI provider.' : 'Reordered deterministically (no AI call).';
        _step = 4;
      });
    } catch (e) {
      if (mounted) setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _revalidate() async {
    final genId = _generated?['generated_resume_id']?.toString();
    if (genId == null) return;
    setState(() {
      _busy = true;
      _error = null;
      _statusMsg = null;
    });
    try {
      final resp = await ref.read(apiClientProvider).dio.post(
        '/resume/validate',
        data: {'generated_resume_id': genId},
      );
      if (!mounted) return;
      setState(() {
        _generated = {..._generated!, 'fact_validation': resp.data};
        final st = (resp.data as Map<String, dynamic>)['status']?.toString().toUpperCase() ?? 'CHECKED';
        _statusMsg = 'Fact consistency re-validated: $st.';
      });
    } catch (e) {
      if (mounted) setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _export(String format) async {
    final genId = _generated?['generated_resume_id']?.toString();
    if (genId == null) return;
    setState(() {
      _busy = true;
      _error = null;
      _statusMsg = null;
    });
    try {
      final resp = await ref.read(apiClientProvider).dio.post<List<int>>(
        '/resume/export',
        data: {'generated_resume_id': genId, 'format': format},
        options: Options(responseType: ResponseType.bytes),
      );
      final bytes = Uint8List.fromList(resp.data ?? const <int>[]);
      if (bytes.isEmpty) {
        if (mounted) setState(() => _error = 'Server returned an empty $format file.');
        return;
      }
      final fileName = 'resume_${genId.substring(0, genId.length >= 8 ? 8 : genId.length)}.$format';
      final isDesktop = Platform.isWindows || Platform.isLinux || Platform.isMacOS;
      final savedPath = await FilePicker.platform.saveFile(
        dialogTitle: 'Export Resume (${format.toUpperCase()})',
        fileName: fileName,
        type: FileType.custom,
        allowedExtensions: [format],
        bytes: isDesktop ? null : bytes,
      );
      if (savedPath == null) {
        if (mounted) setState(() => _statusMsg = 'Export cancelled.');
        return;
      }
      if (isDesktop) {
        await File(savedPath).writeAsBytes(bytes, flush: true);
      }
      if (mounted) setState(() => _statusMsg = 'Saved ${format.toUpperCase()} to $savedPath');
    } catch (e) {
      if (mounted) setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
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
              StepProgressIndicator(
                steps: _steps,
                currentStep: _step,
                onStepTap: (i) => setState(() => _step = i),
              ),
              const SizedBox(height: 18),
              if (_error != null) ...[
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 14),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: AppColors.errorSoft, borderRadius: BorderRadius.circular(10)),
                  child: Text(_error!, style: const TextStyle(fontSize: 13, color: AppColors.error)),
                ),
              ],
              if (_statusMsg != null) ...[
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 14),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: AppColors.primarySoft, borderRadius: BorderRadius.circular(10)),
                  child: Text(_statusMsg!, style: const TextStyle(fontSize: 13, color: AppColors.primaryDark)),
                ),
              ],
              if (_step == 0)
                FormSectionCard(
                  title: 'Step 1 — Upload Existing Resume',
                  subtitle: 'Supported formats: PDF, DOCX, TXT (max 15 MB). Master file stays untouched.',
                  child: Column(
                    children: [
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 20),
                        decoration: BoxDecoration(
                          color: AppColors.background,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: AppColors.primaryBorder, width: 1.5),
                        ),
                        child: Column(
                          children: [
                            const Icon(Icons.cloud_upload_outlined, size: 38, color: AppColors.primaryDark),
                            const SizedBox(height: 10),
                            const Text('Select your resume file', style: AppTextStyles.title),
                            const SizedBox(height: 4),
                            const Text('PDF and DOCX supported', style: AppTextStyles.caption),
                            const SizedBox(height: 16),
                            PrimaryButton(
                              label: 'Browse Files',
                              icon: Icons.folder_open,
                              loading: _busy,
                              onPressed: _pickAndUpload,
                            ),
                          ],
                        ),
                      ),
                      if (_uploaded != null) ...[
                        const SizedBox(height: 12),
                        ListTile(
                          leading: const Icon(Icons.check_circle, color: AppColors.success),
                          title: Text('${_uploaded!['file_name']}'),
                          subtitle: Text('Skills: ${_uploaded!['skills_count']} · Confidence: ${((_uploaded!['extraction_confidence'] ?? 1.0) * 100).round()}%'),
                        ),
                      ],
                    ],
                  ),
                ),
              if (_step == 1)
                FormSectionCard(
                  title: 'Step 2 — Verified Candidate Profile',
                  subtitle: 'This profile is the source of truth. AI will never invent facts absent here.',
                  child: _profile == null
                      ? EmptyState(
                          icon: Icons.person_outline,
                          title: 'Upload a resume first',
                          message: 'Step 1 extracts your details into editable verified sections.',
                          action: PrimaryButton(label: 'Go to Upload', onPressed: () => setState(() => _step = 0)),
                        )
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Summary: ${_profile!['summary_text'] ?? '(none)'}', style: AppTextStyles.body),
                            const SizedBox(height: 14),
                            const Text('Skills', style: AppTextStyles.title),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: ((_profile!['skills'] as List<dynamic>?) ?? [])
                                  .map((s) => KeywordChip(label: s['name'].toString()))
                                  .toList(),
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: _newSkillCtrl,
                                    decoration: const InputDecoration(hintText: 'Add verified skill...'),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                SecondaryButton(label: 'Add', icon: Icons.add, onPressed: _addSkill),
                              ],
                            ),
                            const SizedBox(height: 18),
                            PrimaryButton(label: 'Continue to Job Description', onPressed: () => setState(() => _step = 2)),
                          ],
                        ),
                ),
              if (_step == 2)
                FormSectionCard(
                  title: 'Step 3 — Target Job Description',
                  subtitle: 'Paste the full JD to extract required vs preferred requirements.',
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      TextField(controller: _jobTitleCtrl, decoration: const InputDecoration(labelText: 'Job Title')),
                      const SizedBox(height: 12),
                      TextField(controller: _companyCtrl, decoration: const InputDecoration(labelText: 'Company Name')),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _jdCtrl,
                        maxLines: 8,
                        decoration: const InputDecoration(labelText: 'Job Description'),
                      ),
                      const SizedBox(height: 16),
                      PrimaryButton(label: 'Continue to Customize', onPressed: () => setState(() => _step = 3)),
                    ],
                  ),
                ),
              if (_step == 3)
                FormSectionCard(
                  title: 'Step 4 — Customize & Generate',
                  subtitle: 'Choose a clean ATS-safe template and generate with your validated AI provider (or free deterministic reorder).',
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      DropdownButtonFormField<String>(
                        initialValue: _template,
                        decoration: const InputDecoration(labelText: 'Resume Template'),
                        items: const [
                          DropdownMenuItem(value: 'modern-emerald', child: Text('Modern Clean Emerald')),
                          DropdownMenuItem(value: 'classic-slate', child: Text('Classic Executive Slate')),
                          DropdownMenuItem(value: 'compact-tech', child: Text('Technical Compact')),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _template = v);
                        },
                      ),
                      const SizedBox(height: 16),
                      Wrap(
                        spacing: 10,
                        runSpacing: 10,
                        children: [
                          PrimaryButton(
                            label: 'Generate with AI',
                            icon: Icons.auto_awesome,
                            loading: _busy,
                            onPressed: aiValidated ? () => _generate(useAi: true) : null,
                          ),
                          SecondaryButton(
                            label: 'Deterministic Reorder (No AI)',
                            icon: Icons.sort,
                            onPressed: _busy ? null : () => _generate(useAi: false),
                          ),
                        ],
                      ),
                      if (!aiValidated) ...[
                        const SizedBox(height: 10),
                        TextButton.icon(
                          onPressed: () => ref.read(selectedSectionProvider.notifier).state = AppSection.aiConfig,
                          icon: const Icon(Icons.vpn_key_outlined, size: 16, color: AppColors.primaryDark),
                          label: const Text('Configure AI Provider to enable AI generation', style: TextStyle(color: AppColors.primaryDark)),
                        ),
                      ],
                    ],
                  ),
                ),
              if (_step == 4)
                _generated == null
                    ? EmptyState(
                        icon: Icons.preview_outlined,
                        title: 'No generated resume yet',
                        message: 'Run Step 4 to preview and export your customized resume.',
                        action: PrimaryButton(label: 'Go to Customize', onPressed: () => setState(() => _step = 3)),
                      )
                    : Column(
                        children: [
                          AtsScoreCard(
                            overallScore: _generated!['ats_report']['overall_score'] as int,
                            keywordScore: _generated!['ats_report']['keyword_score'] as int,
                            skillsScore: _generated!['ats_report']['skills_score'] as int,
                            structureScore: _generated!['ats_report']['structure_score'] as int,
                            readabilityScore: _generated!['ats_report']['readability_score'] as int,
                            completenessScore: _generated!['ats_report']['completeness_score'] as int,
                            disclaimer: _generated!['ats_report']['disclaimer'].toString(),
                          ),
                          const SizedBox(height: 16),
                          FormSectionCard(
                            title: 'Customized Summary & Fact Audit',
                            trailing: StatusBadge(
                              label: 'Fact: ${_generated!['fact_validation']['status'].toString().toUpperCase()}',
                              tone: _generated!['fact_validation']['status'] == 'pass' ? BadgeTone.emerald : BadgeTone.warning,
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  (_generated!['customized']['summary']?['text'] ?? '').toString(),
                                  style: AppTextStyles.body,
                                ),
                                const SizedBox(height: 12),
                                const Text('Missing Skills (NOT Added):', style: AppTextStyles.caption),
                                const SizedBox(height: 6),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: ((_generated!['customized']['missing_skills'] as List<dynamic>?) ?? [])
                                      .map((m) => KeywordChip(label: m['term'].toString(), matched: false))
                                      .toList(),
                                ),
                                const SizedBox(height: 18),
                                Wrap(
                                  spacing: 10,
                                  runSpacing: 10,
                                  children: [
                                    PrimaryButton(
                                      label: 'Download DOCX',
                                      icon: Icons.description_outlined,
                                      loading: _busy,
                                      onPressed: () => _export('docx'),
                                    ),
                                    SecondaryButton(
                                      label: 'Export PDF',
                                      icon: Icons.picture_as_pdf_outlined,
                                      onPressed: _busy ? null : () => _export('pdf'),
                                    ),
                                    SecondaryButton(
                                      label: 'Re-validate Facts',
                                      icon: Icons.verified_user_outlined,
                                      onPressed: _busy ? null : _revalidate,
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
            ],
          ),
        ),
      ),
    );
  }
}
