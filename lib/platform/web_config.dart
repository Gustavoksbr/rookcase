/// Versão web. O intermediário que lê para o navegador os sites sem CORS (chess-results,
/// FIDE) é a função `api/proxy.js`, publicada na Vercel junto com o site (mesmo endereço).
const kProxyPath = '/api/proxy';

/// Supabase (nuvem, nas próximas etapas). A chave "anon" é pública por definição.
const kSupabaseUrl = String.fromEnvironment('SUPABASE_URL', defaultValue: 'https://bikmzriutcqogeblowyg.supabase.co');
const kSupabaseAnon = String.fromEnvironment('SUPABASE_ANON',
    defaultValue:
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJpa216cml1dGNxb2dlYmxvd3lnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg2MDIyODAsImV4cCI6MjExNDE3ODI4MH0.7ugRpQd7xJ4Y5S0t_mn3m4s7JP5gGGC1Kb38P_X4cTc');

/// Sites que o navegador não consegue ler direto: vão pelo intermediário.
final kProxiedHosts = RegExp(r'^((s\d+\.)?chess-results\.com|(www\.|ratings\.)?fide\.com)$', caseSensitive: false);

/// Chave publicável (pública por definição) do projeto rookcase no Supabase.
const kSupabasePublishable =
    String.fromEnvironment('SUPABASE_PUBLISHABLE', defaultValue: 'sb_publishable_72H3xQ83cSc0UZaz9QL69g_6d68e91D');
