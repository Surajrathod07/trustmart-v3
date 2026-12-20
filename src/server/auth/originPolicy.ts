function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*') {
    return null;
  }
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

export interface AllowedOriginConfig {
  allowedOrigins: string[];
  isProduction: boolean;
}

/**
 * Computes strict allowed origins for CORS & CSRF validation.
 * Never permits wildcard '*' with credentials.
 * - Production: strictly FRONTEND_ORIGIN entries (plus APP_URL when explicitly set).
 * - Development / AI Studio preview: includes APP_URL and matching same-origin Host
 *   so retaining a production FRONTEND_ORIGIN never breaks preview testing.
 */
export function resolveAllowedOrigins(
  env: Record<string, string | undefined> = process.env
): AllowedOriginConfig {
  const isProduction = env.NODE_ENV === 'production';
  const origins = new Set<string>();

  const configured = env.FRONTEND_ORIGIN || '';
  for (const entry of configured.split(',')) {
    const normalized = normalizeOrigin(entry);
    if (normalized) {
      origins.add(normalized);
    }
  }

  if (env.APP_URL) {
    const appOrigin = normalizeOrigin(env.APP_URL);
    if (appOrigin) {
      origins.add(appOrigin);
    }
  }

  return {
    allowedOrigins: Array.from(origins),
    isProduction,
  };
}

export function isAiStudioPreviewHost(host: string): boolean {
  const normalized = host.split(':')[0].toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    (normalized.startsWith('ais-dev-') && normalized.endsWith('.run.app')) ||
    (normalized.startsWith('ais-pre-') && normalized.endsWith('.run.app'))
  );
}

/**
 * Validates whether an HTTP Origin header is permitted for a mutating request or CORS response.
 */
export function isOriginAllowed(
  originHeader: string | undefined,
  requestHost: string,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (!originHeader) {
    return true;
  }
  const normalizedOrigin = normalizeOrigin(originHeader);
  if (!normalizedOrigin) {
    return false;
  }

  const { allowedOrigins, isProduction } = resolveAllowedOrigins(env);
  if (allowedOrigins.includes(normalizedOrigin)) {
    return true;
  }

  try {
    const originUrl = new URL(normalizedOrigin);
    const cleanHost = requestHost.split(',')[0].trim();
    // Exact same-origin match (scheme-agnostic host match for reverse proxies)
    if (cleanHost && originUrl.host === cleanHost) {
      return true;
    }
    // Non-production AI Studio preview origins matching current preview host class
    if (!isProduction && isAiStudioPreviewHost(originUrl.host) && isAiStudioPreviewHost(cleanHost)) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}
