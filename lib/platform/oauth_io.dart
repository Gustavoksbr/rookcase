import 'package:url_launcher/url_launcher.dart';

String oauthRedirect(String native) => native;

void listenOAuth(bool Function(String url) handle) {}

Future<bool> openOAuth(Uri url) => launchUrl(url, mode: LaunchMode.externalApplication);
