export function findSiteConfigPlaceholders(config: Record<string, string | undefined>): string[] {
  const found: string[] = [];
  for (const [key, val] of Object.entries(config)) {
    if (typeof val === 'string' && /\[[^\]]+\]/.test(val)) {
      found.push(`${key}: ${val}`);
    }
  }
  return found;
}

export function validateSiteConfigForBuild(
  config: Record<string, string | undefined>,
  requireRealConfig: boolean,
  warn: (msg: string) => void = console.warn,
): string[] {
  const placeholders = findSiteConfigPlaceholders(config);
  if (placeholders.length > 0) {
    const message = `[siteConfig] Placeholder values detected: ${placeholders.join(', ')}`;
    warn(message);
    if (requireRealConfig) {
      throw new Error(`${message}. Set real values before building with REQUIRE_REAL_CONFIG=true.`);
    }
  }
  return placeholders;
}
