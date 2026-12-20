export const SYNTHETIC_APP_BASE_URL = "https://ci.example.test";
export const SYNTHETIC_AUTH_SECRET =
  "ci-only-secret-that-is-never-used-000000000000";

/**
 * System and tool variables that child processes need to start Node, npm,
 * Docker, and the operating system shell. Everything else is dropped so a
 * developer shell or CI job can never leak application configuration or
 * production credentials into the synthetic integration environment.
 */
const SAFE_SYSTEM_ENV_KEYS = new Set([
  "path",
  "pathext",
  "systemroot",
  "systemdrive",
  "windir",
  "comspec",
  "temp",
  "tmp",
  "tmpdir",
  "home",
  "userprofile",
  "homedrive",
  "homepath",
  "appdata",
  "localappdata",
  "programdata",
  "programfiles",
  "programfiles(x86)",
  "commonprogramfiles",
  "commonprogramfiles(x86)",
  "allusersprofile",
  "public",
  "os",
  "number_of_processors",
  "processor_architecture",
  "processor_identifier",
  "processor_level",
  "processor_revision",
  "username",
  "userdomain",
  "computername",
  "sessionname",
  "logonserver",
  "shell",
  "user",
  "logname",
  "lang",
  "lc_all",
  "lc_ctype",
  "tz",
  "term",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "all_proxy",
  "docker_host",
  "docker_context",
  "docker_config",
  "docker_tls_verify",
  "docker_cert_path",
  "npm_execpath",
  "npm_node_execpath",
  "node_extra_ca_certs",
  "ssl_cert_file",
  "ssl_cert_dir",
]);

const SAFE_SYSTEM_ENV_PREFIXES = ["xdg_", "lc_"];

/**
 * Application, auth, email, storage, deployment, and dotenv variables that
 * must never be inherited from the developer shell or CI environment by a
 * synthetic integration-test process.
 */
const DENIED_ENV_PATTERNS = [
  /^APP_BASE_URL$/i,
  /^DATABASE_URL$/i,
  /^DIRECT_URL$/i,
  /^TEST_DATABASE_URL$/i,
  /^RUN_DATABASE_INTEGRATION_TESTS$/i,
  /^NODE_ENV$/i,
  /^BETTER_AUTH_/i,
  /^ADMIN_BOOTSTRAP_/i,
  /^DOCUMENT_STORAGE_/i,
  /^EMAIL_/i,
  /^RESEND_/i,
  /^CRON_/i,
  /^VERCEL_/i,
  /^PRODUCTION_/i,
  /^SMOKE_/i,
  /^NEXT_PUBLIC_/i,
  /^DOTENV_CONFIG_/i,
  /^PG(HOST|HOSTADDR|PORT|USER|PASSWORD|DATABASE|SERVICE|SSLMODE|OPTIONS|PASSFILE)$/i,
  /^AWS_/i,
  /^NEON_/i,
  /^SENTRY_/i,
  /^STRIPE_/i,
  /^SMTP_/i,
  /^SENDGRID_/i,
  /^MAILGUN_/i,
  /^POSTMARK_/i,
  /(SECRET|PASSWORD|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)/i,
];

export function isSafeSystemEnvKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return (
    SAFE_SYSTEM_ENV_KEYS.has(normalized) ||
    SAFE_SYSTEM_ENV_PREFIXES.some((prefix) => normalized.startsWith(prefix))
  );
}

export function isDeniedApplicationEnvKey(key: string): boolean {
  return DENIED_ENV_PATTERNS.some((pattern) => pattern.test(key));
}

export function buildIsolatedTestEnvironment(
  sourceEnv: Record<string, string | undefined>,
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const environment: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(sourceEnv)) {
    if (value === undefined || !isSafeSystemEnvKey(key)) {
      continue;
    }
    environment[key] = value;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete environment[key];
    } else {
      environment[key] = value;
    }
  }
  return environment;
}

export interface SyntheticIntegrationEnvironmentOptions {
  testDatabaseUrl: string;
  dotenvConfigPath: string;
  localStorageRoot: string;
}

export function buildSyntheticIntegrationEnvironment(
  sourceEnv: Record<string, string | undefined>,
  options: SyntheticIntegrationEnvironmentOptions,
): Record<string, string | undefined> {
  return buildIsolatedTestEnvironment(sourceEnv, {
    NODE_ENV: "test",
    DOTENV_CONFIG_PATH: options.dotenvConfigPath,
    DOTENV_CONFIG_QUIET: "true",
    RUN_DATABASE_INTEGRATION_TESTS: "true",
    TEST_DATABASE_URL: options.testDatabaseUrl,
    APP_BASE_URL: SYNTHETIC_APP_BASE_URL,
    BETTER_AUTH_URL: SYNTHETIC_APP_BASE_URL,
    BETTER_AUTH_SECRET: SYNTHETIC_AUTH_SECRET,
    EMAIL_DELIVERY_DRIVER: "log",
    EMAIL_FROM_ADDRESS: "no-reply@ci.example.test",
    EMAIL_FROM_NAME: "CareerBridge CI",
    EMAIL_REPLY_TO: "no-reply@ci.example.test",
    EMAIL_APP_BASE_URL: SYNTHETIC_APP_BASE_URL,
    DOCUMENT_STORAGE_DRIVER: "local",
    DOCUMENT_STORAGE_LOCAL_ROOT: options.localStorageRoot,
    ADMIN_BOOTSTRAP_ENABLED: "false",
  });
}

/**
 * Mutates a process environment in place so integration-test workers only see
 * synthetic application configuration. Safe system variables (PATH, HOME,
 * Docker host settings, etc.) are preserved.
 */
export function applySyntheticIntegrationEnvironment(
  targetEnv: Record<string, string | undefined>,
  options: SyntheticIntegrationEnvironmentOptions,
): void {
  for (const key of Object.keys(targetEnv)) {
    if (isDeniedApplicationEnvKey(key)) {
      delete targetEnv[key];
    }
  }
  const synthetic = buildSyntheticIntegrationEnvironment(targetEnv, options);
  for (const [key, value] of Object.entries(synthetic)) {
    if (value !== undefined) {
      targetEnv[key] = value;
    }
  }
}
