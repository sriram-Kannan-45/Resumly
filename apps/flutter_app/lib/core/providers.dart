import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/network/api_client.dart';
import '../core/storage/token_store.dart';

final tokenStoreProvider = Provider<TokenStore>((ref) => TokenStore());

final apiClientProvider = Provider<ApiClient>((ref) {
  final store = ref.watch(tokenStoreProvider);
  return ApiClient(
    tokenStore: store,
    onSessionExpired: () => ref.read(authStateProvider.notifier).markLoggedOut(),
  );
});

enum AppSection {
  dashboard('Dashboard', 'Overview'),
  aiConfig('AI Configuration', 'BYOK Setup'),
  profile('My Profile', 'Candidate Truth'),
  resumeBuilder('Resume Builder', '5-Step Studio'),
  jobDiscovery('Job Discovery', 'Live Search'),
  jobMatching('Job Matching', 'Fit Ranking'),
  applications('Application Center', 'Approval Gate'),
  portals('Connected Portals', 'Capabilities'),
  resumeLibrary('Resume Library', 'Versions'),
  history('Application History', 'Timeline'),
  analytics('Analytics', 'Insights'),
  settings('Settings', 'Account');

  final String label;
  final String subtitle;
  const AppSection(this.label, this.subtitle);
}

final selectedSectionProvider = StateProvider<AppSection>((ref) => AppSection.dashboard);

class AuthState {
  final bool loading;
  final bool authenticated;
  final String? userEmail;
  final String? fullName;
  final bool emailVerified;
  final String? error;

  const AuthState({
    this.loading = false,
    this.authenticated = false,
    this.userEmail,
    this.fullName,
    this.emailVerified = false,
    this.error,
  });
}

class AuthNotifier extends StateNotifier<AuthState> {
  final Ref ref;
  AuthNotifier(this.ref) : super(const AuthState(loading: true)) {
    restoreSession();
  }

  Future<void> restoreSession() async {
    final token = await ref.read(tokenStoreProvider).readAccessToken();
    if (token == null || token.isEmpty) {
      state = const AuthState(loading: false, authenticated: false);
      return;
    }
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/auth/me');
      final data = resp.data as Map<String, dynamic>;
      state = AuthState(
        loading: false,
        authenticated: true,
        userEmail: data['email'] as String?,
        fullName: data['full_name'] as String?,
        emailVerified: data['email_verified'] == true,
      );
      await ref.read(aiConfigProvider.notifier).load();
    } catch (_) {
      state = const AuthState(loading: false, authenticated: false);
    }
  }

  Future<bool> login(String email, String password) async {
    state = const AuthState(loading: true);
    try {
      final resp = await ref.read(apiClientProvider).dio.post(
        '/auth/login',
        data: {'email': email.trim(), 'password': password, 'device_label': 'AutoApply Flutter Client'},
      );
      final data = resp.data as Map<String, dynamic>;
      await ref.read(tokenStoreProvider).saveTokens(
        accessToken: data['access_token'] as String,
        refreshToken: data['refresh_token'] as String,
      );
      await restoreSession();
      return true;
    } catch (e) {
      state = AuthState(loading: false, authenticated: false, error: ApiClient.extractErrorMessage(e));
      return false;
    }
  }

  Future<String?> register(String email, String password, String fullName) async {
    state = const AuthState(loading: true);
    try {
      final resp = await ref.read(apiClientProvider).dio.post(
        '/auth/register',
        data: {'email': email.trim(), 'password': password, 'full_name': fullName.trim()},
      );
      final data = resp.data as Map<String, dynamic>;
      await ref.read(tokenStoreProvider).saveTokens(
        accessToken: data['access_token'] as String,
        refreshToken: data['refresh_token'] as String,
      );
      final devToken = data['verification_token_dev'] as String?;
      await restoreSession();
      return devToken;
    } catch (e) {
      state = AuthState(loading: false, authenticated: false, error: ApiClient.extractErrorMessage(e));
      return null;
    }
  }

  Future<void> logout() async {
    try {
      final refresh = await ref.read(tokenStoreProvider).readRefreshToken();
      if (refresh != null) {
        await ref.read(apiClientProvider).dio.post('/auth/logout', data: {'refresh_token': refresh});
      }
    } catch (_) {}
    await ref.read(tokenStoreProvider).clear();
    ref.read(aiConfigProvider.notifier).clear();
    state = const AuthState(loading: false, authenticated: false);
  }

  void markLoggedOut() {
    ref.read(aiConfigProvider.notifier).clear();
    state = const AuthState(loading: false, authenticated: false);
  }
}

final authStateProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) => AuthNotifier(ref));

class AiConfigState {
  final bool loading;
  final Map<String, dynamic>? config;
  final List<String> availableModels;
  final String? message;
  final String? error;

  const AiConfigState({
    this.loading = false,
    this.config,
    this.availableModels = const [],
    this.message,
    this.error,
  });

  bool get isValidated => config != null && config!['is_validated'] == true;
}

class AiConfigNotifier extends StateNotifier<AiConfigState> {
  final Ref ref;
  AiConfigNotifier(this.ref) : super(const AiConfigState());

  Future<void> load() async {
    state = const AiConfigState(loading: true);
    try {
      final resp = await ref.read(apiClientProvider).dio.get('/ai/config');
      final data = resp.data;
      state = AiConfigState(
        loading: false,
        config: data is Map<String, dynamic> ? data : null,
      );
    } catch (e) {
      state = AiConfigState(loading: false, error: ApiClient.extractErrorMessage(e));
    }
  }

  Future<bool> saveConfig({
    required String provider,
    required String modelId,
    required String apiKey,
    String? baseUrlOverride,
  }) async {
    state = AiConfigState(loading: true, config: state.config);
    try {
      final resp = await ref.read(apiClientProvider).dio.post(
        '/ai/config',
        data: {
          'provider': provider,
          'model_id': modelId.trim(),
          'api_key': apiKey.trim(),
          if (baseUrlOverride != null && baseUrlOverride.trim().isNotEmpty)
            'base_url_override': baseUrlOverride.trim(),
        },
      );
      state = AiConfigState(
        loading: false,
        config: resp.data as Map<String, dynamic>,
        message: 'Encrypted key saved. Click Validate Connection to activate AI features.',
      );
      return true;
    } catch (e) {
      state = AiConfigState(loading: false, config: state.config, error: ApiClient.extractErrorMessage(e));
      return false;
    }
  }

  Future<bool> validateConnection() async {
    state = AiConfigState(loading: true, config: state.config);
    try {
      final resp = await ref.read(apiClientProvider).dio.post('/ai/validate', data: {});
      final data = resp.data as Map<String, dynamic>;
      final models = (data['available_models'] as List<dynamic>? ?? []).map((e) => e.toString()).toList();
      await load();
      state = AiConfigState(
        loading: false,
        config: state.config,
        availableModels: models,
        message: data['message']?.toString() ?? 'Connection verified.',
      );
      return data['valid'] == true;
    } catch (e) {
      state = AiConfigState(loading: false, config: state.config, error: ApiClient.extractErrorMessage(e));
      return false;
    }
  }

  Future<void> deleteConfig() async {
    state = AiConfigState(loading: true, config: state.config);
    try {
      await ref.read(apiClientProvider).dio.delete('/ai/config');
      state = const AiConfigState(loading: false, message: 'API key removed from encrypted storage.');
    } catch (e) {
      state = AiConfigState(loading: false, config: state.config, error: ApiClient.extractErrorMessage(e));
    }
  }

  void clear() {
    state = const AiConfigState();
  }
}

final aiConfigProvider = StateNotifierProvider<AiConfigNotifier, AiConfigState>((ref) => AiConfigNotifier(ref));
