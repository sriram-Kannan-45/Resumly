import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app/theme/app_text_styles.dart';
import '../../core/providers.dart';
import '../../core/widgets/ui_components.dart';

class ResumeLibraryScreen extends ConsumerStatefulWidget {
  const ResumeLibraryScreen({super.key});
  @override
  ConsumerState<ResumeLibraryScreen> createState() => _ResumeLibraryScreenState();
}

class _ResumeLibraryScreenState extends ConsumerState<ResumeLibraryScreen> {
  List<dynamic> _resumes = [];
  bool _loading = true;
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/resumes');
      if (mounted) setState(() { _resumes = resp.data as List<dynamic>; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _delete(String id) async {
    await ref.read(apiClientProvider).dio.delete('/resumes/$id');
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _resumes.where((r) => r['file_name'].toString().toLowerCase().contains(_search.toLowerCase())).toList();

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 960),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Resume Library', style: AppTextStyles.display),
              const SizedBox(height: 12),
              TextField(
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search resumes...'),
                onChanged: (v) => setState(() => _search = v),
              ),
              const SizedBox(height: 16),
              if (_loading)
                const Center(child: CircularProgressIndicator())
              else if (filtered.isEmpty)
                const EmptyState(icon: Icons.folder_open, title: 'No matching resumes', message: 'Upload PDF or DOCX files in Resume Builder.')
              else
                ...filtered.map((raw) {
                  final r = raw as Map<String, dynamic>;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: ListTile(
                        leading: const Icon(Icons.description_outlined),
                        title: Text(r['file_name'].toString(), style: AppTextStyles.title),
                        subtitle: Text('Confidence: ${((r['extraction_confidence'] ?? 1.0) * 100).round()}% · ${(r['byte_size'] ?? 0)} bytes'),
                        trailing: IconButton(
                          icon: const Icon(Icons.delete_outline),
                          onPressed: () => _delete(r['id'].toString()),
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
