import 'package:autoapply_ai/app/app.dart';
import 'package:autoapply_ai/core/network/api_client.dart';
import 'package:autoapply_ai/core/providers.dart';
import 'package:autoapply_ai/core/storage/token_store.dart';
import 'package:autoapply_ai/core/widgets/ui_components.dart';
import 'package:autoapply_ai/features/dashboard/dashboard_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeAuth extends AuthNotifier {
  _FakeAuth(super.ref);
  @override
  Future<void> restoreSession() async {
    state = const AuthState(loading: false, authenticated: false);
  }
}

class _FakeAiConfig extends AiConfigNotifier {
  _FakeAiConfig(super.ref);
  @override
  Future<void> load() async {
    state = const AiConfigState(loading: false);
  }
}

class _FakeTokenStore extends TokenStore {
  @override
  Future<String?> readAccessToken() async => null;
  @override
  Future<String?> readRefreshToken() async => null;
  @override
  Future<void> saveTokens({required String accessToken, required String refreshToken}) async {}
  @override
  Future<void> clear() async {}
}

ApiClient _makeStubApiClient() {
  final client = ApiClient(tokenStore: _FakeTokenStore());
  client.dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (options, handler) {
        if (options.path == '/analytics/summary') {
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'total_generated_resumes': 3,
                'total_applications': 2,
                'avg_estimated_ats_score': 84,
              },
            ),
          );
          return;
        }
        handler.resolve(Response(requestOptions: options, statusCode: 200, data: <dynamic>[]));
      },
    ),
  );
  return client;
}

void main() {
  testWidgets('renders AuthScreen in light Emerald theme when signed out', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [authStateProvider.overrideWith((ref) => _FakeAuth(ref))],
        child: const AutoApplyApp(),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('AutoApply AI'), findsWidgets);
    expect(find.text('Sign In'), findsOneWidget);
  });

  testWidgets('AuthScreen Forgot password button opens Reset Password dialog', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [authStateProvider.overrideWith((ref) => _FakeAuth(ref))],
        child: const AutoApplyApp(),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Forgot password?'));
    await tester.pumpAndSettle();
    expect(find.text('Reset Password'), findsOneWidget);
    expect(find.text('Request Token'), findsOneWidget);
  });

  testWidgets('DashboardScreen displays stats and AI gate banner when unvalidated', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => _FakeAuth(ref)),
          aiConfigProvider.overrideWith((ref) => _FakeAiConfig(ref)),
          tokenStoreProvider.overrideWithValue(_FakeTokenStore()),
          apiClientProvider.overrideWithValue(_makeStubApiClient()),
        ],
        child: const MaterialApp(home: Scaffold(body: DashboardScreen())),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Configure AI Provider'), findsOneWidget);
    expect(find.text('Zero Hallucination Gate'), findsOneWidget);
    expect(find.text('84%'), findsOneWidget);
  });

  testWidgets('AtsScoreCard renders estimated score and disclaimer', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: AtsScoreCard(
            overallScore: 82,
            keywordScore: 80,
            skillsScore: 85,
            structureScore: 90,
            readabilityScore: 78,
            completenessScore: 75,
            disclaimer: 'Internal estimate only.',
          ),
        ),
      ),
    );
    expect(find.text('82'), findsOneWidget);
    expect(find.text('Internal estimate only.'), findsOneWidget);
  });
}
