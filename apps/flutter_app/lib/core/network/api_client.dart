import 'package:dio/dio.dart';
import '../storage/token_store.dart';

class ApiClient {
  static const String defaultBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://127.0.0.1:8000/api/v1',
  );

  final Dio dio;
  final TokenStore tokenStore;
  final void Function()? onSessionExpired;
  bool _refreshing = false;

  ApiClient({
    String? baseUrl,
    required this.tokenStore,
    this.onSessionExpired,
  }) : dio = Dio(
          BaseOptions(
            baseUrl: baseUrl ?? defaultBaseUrl,
            connectTimeout: const Duration(seconds: 20),
            receiveTimeout: const Duration(seconds: 60),
            headers: {'Content-Type': 'application/json'},
          ),
        ) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await tokenStore.readAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          if (err.response?.statusCode == 401 &&
              !_refreshing &&
              !err.requestOptions.path.contains('/auth/login') &&
              !err.requestOptions.path.contains('/auth/refresh')) {
            _refreshing = true;
            try {
              final refresh = await tokenStore.readRefreshToken();
              if (refresh != null && refresh.isNotEmpty) {
                final refreshDio = Dio(BaseOptions(baseUrl: dio.options.baseUrl));
                final resp = await refreshDio.post(
                  '/auth/refresh',
                  data: {'refresh_token': refresh},
                );
                final data = resp.data as Map<String, dynamic>;
                await tokenStore.saveTokens(
                  accessToken: data['access_token'] as String,
                  refreshToken: data['refresh_token'] as String,
                );
                err.requestOptions.headers['Authorization'] = 'Bearer ${data['access_token']}';
                final retry = await dio.fetch(err.requestOptions);
                handler.resolve(retry);
                return;
              }
            } catch (_) {
              await tokenStore.clear();
              onSessionExpired?.call();
            } finally {
              _refreshing = false;
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  static String extractErrorMessage(Object error) {
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map<String, dynamic>) {
        final detail = data['detail'];
        if (detail is Map<String, dynamic> && detail['message'] != null) {
          return detail['message'].toString();
        }
        if (detail is String) return detail;
      }
      if (error.type == DioExceptionType.connectionError ||
          error.type == DioExceptionType.connectionTimeout) {
        return 'Cannot reach AutoApply AI backend server. Check that FastAPI is running.';
      }
      return error.message ?? 'Unexpected network error.';
    }
    return error.toString();
  }
}
