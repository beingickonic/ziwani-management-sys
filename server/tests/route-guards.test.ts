import { Router } from 'express';
import { describe, expect, it } from 'vitest';
import { requireAuth, requireRole } from '../src/middleware/auth';
import { apiRouter } from '../src/routes/index';

/**
 * Automated Express 5 route-table authorization guard (Security Audit Finding #10, Change 1).
 * Database-independent: inspects the mounted `apiRouter` stack directly and fails closed
 * if any endpoint lacks the required authentication/role middleware.
 */

const PUBLIC_ALLOWLIST = new Set<string>([
  'GET /api/health',
  'GET /api/health/db',
  'POST /api/auth/login',
  'POST /api/auth/register',
]);

const SELF_SCOPED_ALLOWLIST = new Set<string>([
  'GET /api/auth/me',
  'POST /api/auth/logout',
  'PATCH /api/auth/profile',
  'POST /api/auth/change-password',
  'GET /api/notifications',
  'POST /api/notifications/read-all',
  'PATCH /api/notifications/:id/read',
]);

// `requireRole(...)` returns a closure over `roles`, so comparing the compiled function source
// against a canonical invocation verifies exact middleware identity without modifying auth.ts.
const CANONICAL_ROLE_GUARD_SOURCE = requireRole('ADMIN').toString();

function isRequireAuth(fn: unknown): boolean {
  return fn === requireAuth;
}

function isRequireRole(fn: unknown): boolean {
  return typeof fn === 'function' && fn.toString() === CANONICAL_ROLE_GUARD_SOURCE;
}

function normalizePath(path: string): string {
  const collapsed = path.replace(/\/+/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed || '/';
}

function joinPaths(prefix: string, segment: string): string {
  if (!segment || segment === '/') return normalizePath(prefix);
  const base = prefix === '/' ? '' : prefix.replace(/\/+$/, '');
  const part = segment.startsWith('/') ? segment : `/${segment}`;
  return normalizePath(`${base}${part}`);
}

function extractRawPaths(rawPath: unknown): string[] {
  if (typeof rawPath === 'string') return [rawPath];
  if (Array.isArray(rawPath)) {
    return rawPath.filter((p): p is string => typeof p === 'string');
  }
  return [''];
}

interface RouterLayerLike {
  rawPath?: unknown;
  handle?: unknown;
  route?: {
    path?: unknown;
    methods?: Record<string, boolean>;
    stack?: Array<{ handle?: unknown }>;
  };
}

interface DiscoveredRoute {
  key: string;
  method: string;
  path: string;
  hasAuth: boolean;
  hasRole: boolean;
}

function isRouterInstance(handle: unknown): handle is { stack: RouterLayerLike[] } {
  return (
    typeof handle === 'function' &&
    typeof (handle as { stack?: unknown }).stack === 'object' &&
    Array.isArray((handle as { stack?: unknown }).stack)
  );
}

function isRouterWideMount(rawPath: unknown): boolean {
  const paths = extractRawPaths(rawPath);
  return paths.length === 1 && (paths[0] === '' || paths[0] === '/');
}

interface ScopedGuard {
  prefix: string;
  hasAuth: boolean;
  hasRole: boolean;
}

function matchesPathPrefix(routePath: string, guardPrefix: string): boolean {
  if (guardPrefix === '/' || guardPrefix === '') return true;
  const normRoute = normalizePath(routePath);
  const normPrefix = normalizePath(guardPrefix);
  return normRoute === normPrefix || normRoute.startsWith(`${normPrefix}/`);
}

function discoverRoutes(
  router: { stack: RouterLayerLike[] },
  prefix: string,
  inheritedGuards: ScopedGuard[] = [],
  out: DiscoveredRoute[] = [],
): DiscoveredRoute[] {
  const activeGuards: ScopedGuard[] = [...inheritedGuards];

  for (const layer of router.stack) {
    if (layer.route) {
      const routePaths = extractRawPaths(layer.route.path);
      let routeStackAuth = false;
      let routeStackRole = false;
      for (const s of layer.route.stack ?? []) {
        if (isRequireAuth(s.handle)) routeStackAuth = true;
        if (isRequireRole(s.handle)) routeStackRole = true;
      }

      const rawMethods = Object.entries(layer.route.methods ?? {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([method]) => method);

      // Express `.all()` sets `_all: true` on route.methods; never silently skip it.
      const methods = rawMethods.includes('_all')
        ? ['ALL']
        : rawMethods.map((method) => method.toUpperCase());

      for (const rp of routePaths) {
        const fullPath = joinPaths(prefix, rp);
        let hasAuth = routeStackAuth;
        let hasRole = routeStackRole;
        for (const guard of activeGuards) {
          if (matchesPathPrefix(fullPath, guard.prefix)) {
            if (guard.hasAuth) hasAuth = true;
            if (guard.hasRole) hasRole = true;
          }
        }
        for (const method of methods) {
          out.push({
            key: `${method} ${fullPath}`,
            method,
            path: fullPath,
            hasAuth,
            hasRole,
          });
        }
      }
      continue;
    }

    if (isRouterInstance(layer.handle)) {
      const mountPaths = extractRawPaths(layer.rawPath);
      for (const mp of mountPaths) {
        discoverRoutes(layer.handle, joinPaths(prefix, mp), activeGuards, out);
      }
      continue;
    }

    // Track router-level middleware with its exact mount prefix so path-scoped guards
    // apply only to matching subpaths and never leak to unrelated sibling routes.
    const guardAuth = isRequireAuth(layer.handle);
    const guardRole = isRequireRole(layer.handle);
    if (guardAuth || guardRole) {
      for (const mp of extractRawPaths(layer.rawPath)) {
        activeGuards.push({
          prefix: isRouterWideMount(mp) ? prefix : joinPaths(prefix, mp),
          hasAuth: guardAuth,
          hasRole: guardRole,
        });
      }
    }
  }

  return out;
}

function evaluateRouteGuards(routes: DiscoveredRoute[]): string[] {
  const violations: string[] = [];
  const seen = new Set<string>();

  for (const route of routes) {
    if (seen.has(route.key)) {
      violations.push(`Duplicate route registered: ${route.key}`);
      continue;
    }
    seen.add(route.key);

    if (route.method === 'ALL') {
      violations.push(
        `Route uses .all() and must be enumerated explicitly with per-method guards: ${route.key}`,
      );
      continue;
    }

    if (PUBLIC_ALLOWLIST.has(route.key)) continue;

    if (SELF_SCOPED_ALLOWLIST.has(route.key)) {
      if (!route.hasAuth) {
        violations.push(`Self-scoped route missing requireAuth: ${route.key}`);
      }
      continue;
    }

    if (!route.hasAuth && !route.hasRole) {
      violations.push(`Route missing requireAuth and requireRole: ${route.key}`);
    } else if (!route.hasAuth) {
      violations.push(`Route missing requireAuth: ${route.key}`);
    } else if (!route.hasRole) {
      violations.push(`Route missing requireRole: ${route.key}`);
    }
  }

  for (const allowed of PUBLIC_ALLOWLIST) {
    if (!seen.has(allowed)) {
      violations.push(`Public allowlist entry not found in apiRouter: ${allowed}`);
    }
  }
  for (const allowed of SELF_SCOPED_ALLOWLIST) {
    if (!seen.has(allowed)) {
      violations.push(`Self-scoped allowlist entry not found in apiRouter: ${allowed}`);
    }
  }

  return violations;
}

describe('Express apiRouter authorization guard coverage', () => {
  const discovered = discoverRoutes(apiRouter as unknown as { stack: RouterLayerLike[] }, '/api');

  it('discovers all mounted endpoints without duplicates and matches exact allowlists', () => {
    const keys = discovered.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(discovered.length).toBeGreaterThan(0);

    const publicFound = discovered.filter((r) => PUBLIC_ALLOWLIST.has(r.key)).map((r) => r.key);
    const selfFound = discovered.filter((r) => SELF_SCOPED_ALLOWLIST.has(r.key)).map((r) => r.key);

    expect(new Set(publicFound)).toEqual(PUBLIC_ALLOWLIST);
    expect(new Set(selfFound)).toEqual(SELF_SCOPED_ALLOWLIST);
    expect(publicFound).toHaveLength(4);
    expect(selfFound).toHaveLength(7);
  });

  it('requires requireAuth on every self-scoped route and both guards on every other route', () => {
    const violations = evaluateRouteGuards(discovered);
    expect(violations).toEqual([]);
  });

  it('reports all 177 expected endpoints with explicit breakdown', () => {
    const publicCount = discovered.filter((r) => PUBLIC_ALLOWLIST.has(r.key)).length;
    const selfCount = discovered.filter((r) => SELF_SCOPED_ALLOWLIST.has(r.key)).length;
    const guardedCount = discovered.length - publicCount - selfCount;

    expect(publicCount).toBe(4);
    expect(selfCount).toBe(7);
    expect(guardedCount).toBe(166);
    expect(discovered.length).toBe(177);
  });

  it('fails closed on unknown unguarded routes and routes missing either guard', () => {
    const synthetic = Router();
    synthetic.get('/health', (_req, res) => res.end());
    synthetic.get('/unprotected', (_req, res) => res.end());
    synthetic.get('/auth-only', requireAuth, (_req, res) => res.end());
    synthetic.get('/role-only', requireRole('ADMIN'), (_req, res) => res.end());

    const nested = Router();
    nested.use(requireAuth);
    nested.delete('/deep/:id', (_req, res) => res.end());
    nested.get('/ok/:id', requireRole('ADMIN'), (_req, res) => res.end());
    synthetic.use('/nested', nested);

    const routes = discoverRoutes(synthetic as unknown as { stack: RouterLayerLike[] }, '/api');
    const violations = evaluateRouteGuards(routes);

    expect(violations).toContain('Route missing requireAuth and requireRole: GET /api/unprotected');
    expect(violations).toContain('Route missing requireRole: GET /api/auth-only');
    expect(violations).toContain('Route missing requireAuth: GET /api/role-only');
    expect(violations).toContain('Route missing requireRole: DELETE /api/nested/deep/:id');
    expect(violations.some((v) => v.includes('GET /api/nested/ok/:id'))).toBe(false);
  });

  it('flags Express .all() routes explicitly instead of silently excluding _all', () => {
    const synthetic = Router();
    synthetic.all('/catch-all', (_req, res) => res.end());

    const routes = discoverRoutes(synthetic as unknown as { stack: RouterLayerLike[] }, '/api');
    const violations = evaluateRouteGuards(routes);

    expect(routes.map((r) => r.key)).toContain('ALL /api/catch-all');
    expect(violations).toContain(
      'Route uses .all() and must be enumerated explicitly with per-method guards: ALL /api/catch-all',
    );
  });

  it('scopes path-mounted middleware to matching subpaths without leaking to siblings', () => {
    const synthetic = Router();
    synthetic.use('/protected', requireAuth, requireRole('ADMIN'));
    synthetic.get('/protected', (_req, res) => res.end());
    synthetic.get('/protected/:id', (_req, res) => res.end());
    synthetic.get('/protected-sibling', (_req, res) => res.end());
    synthetic.get('/other', (_req, res) => res.end());

    const routes = discoverRoutes(synthetic as unknown as { stack: RouterLayerLike[] }, '/api');
    const violations = evaluateRouteGuards(routes);

    expect(violations.some((v) => v.endsWith(': GET /api/protected'))).toBe(false);
    expect(violations.some((v) => v.endsWith(': GET /api/protected/:id'))).toBe(false);
    expect(violations).toContain(
      'Route missing requireAuth and requireRole: GET /api/protected-sibling',
    );
    expect(violations).toContain('Route missing requireAuth and requireRole: GET /api/other');
  });

  it('respects Express registration order and does not retroactively protect earlier routes', () => {
    const synthetic = Router();
    synthetic.get('/before', (_req, res) => res.end());
    synthetic.use(requireAuth, requireRole('ADMIN'));
    synthetic.get('/after', (_req, res) => res.end());

    const routes = discoverRoutes(synthetic as unknown as { stack: RouterLayerLike[] }, '/api');
    const violations = evaluateRouteGuards(routes);

    expect(violations).toContain('Route missing requireAuth and requireRole: GET /api/before');
    expect(violations.some((v) => v.endsWith(': GET /api/after'))).toBe(false);
  });

  it('inherits parent guards only for nested routers mounted after the guard', () => {
    const synthetic = Router();
    const earlyNested = Router();
    earlyNested.get('/item', (_req, res) => res.end());
    synthetic.use('/early', earlyNested);

    synthetic.use(requireAuth, requireRole('ADMIN'));

    const lateNested = Router();
    lateNested.get('/item', (_req, res) => res.end());
    synthetic.use('/late', lateNested);

    const routes = discoverRoutes(synthetic as unknown as { stack: RouterLayerLike[] }, '/api');
    const violations = evaluateRouteGuards(routes);

    expect(violations).toContain(
      'Route missing requireAuth and requireRole: GET /api/early/item',
    );
    expect(violations.some((v) => v.endsWith(': GET /api/late/item'))).toBe(false);
  });
});
