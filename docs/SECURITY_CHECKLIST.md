# Security Checklist

Operational security checklist for Ziwani Management (`main` / Vercel / Neon / GitHub).

## 1. Vercel environment separation (Finding #5)

- Keep **Production** secrets scoped to the `Production` environment only:
  - `DATABASE_URL` (Neon `production` pooled host, `sslmode=require&pgbouncer=true&connect_timeout=15`)
  - `DIRECT_URL` (Neon `production` direct host, `sslmode=require`)
  - `JWT_SECRET` (unique strong random secret for production only)
  - `CLIENT_ORIGIN` (`https://ziwani-management-sys.vercel.app`, no trailing slash)
  - `TRUST_PROXY`, `REQUIRE_REAL_CONFIG`, `NODE_ENV`
- Point **Preview** deployments to the Neon **`test` branch** (never `production`) with a **separate** `JWT_SECRET`.
- Mark all secrets as **Sensitive** in Vercel Project Settings → Environment Variables.
- Never run `vercel env pull` for production into local files or commit `.env` files.
- Use `https://ziwani-management-sys.vercel.app` as the canonical production URL; avoid sharing old deployment URLs.

## 2. GitHub repository security

- Enable **Two-Factor Authentication (2FA)** on every maintainer GitHub account (and Vercel / Neon accounts).
- Enable **Private Vulnerability Reporting** under **Settings → Code security** so `SECURITY.md` points to an active channel.
- Enable **Dependabot alerts** and **Dependabot security updates** under **Settings → Code security**.
- Configure **Branch protection** on `main`:
  - Require pull requests before merging (or restrict direct pushes).
  - Require status checks to pass: `Typecheck, Unit Tests & Build` and `Secret Scan (Gitleaks)`.
  - Block force pushes and branch deletions.
- Review Dependabot PRs before merging; keep major upgrades (`zod@4`, `react-router-dom@7`, `prisma@7`) on dedicated tested branches.
- Keep all third-party GitHub Actions pinned to full 40-character commit SHAs.
- **Gitleaks licensing note:** `gitleaks/gitleaks-action` is free for personal GitHub repositories. If this repository is transferred to a GitHub Organization, configure `GITLEAKS_LICENSE` in repository secrets and pass it via `env` in `.github/workflows/ci.yml`.
- **PR annotation note:** `secret-scan` runs with least-privilege `permissions: contents: read`; add `pull-requests: read` only if inline PR comments are later required.

## 3. Expected npm install scripts (Finding #12)

During dependency reviews and upgrades, confirm only expected packages execute lifecycle/install scripts:

- `@prisma/client`, `@prisma/engines`, `prisma` (Prisma query engine binaries and generation)
- `esbuild` (Vite / `tsx` bundler binary)
- `core-js` (transitive polyfill postinstall banner)
- `fsevents` (macOS optional file watcher; skipped on Linux/Windows)

Investigate any **new** package introducing `preinstall`, `install`, or `postinstall` scripts before approving a dependency update.

## 4. Incident response, secret rotation & token revocation

If a secret, credential, token, or personal data exposure is suspected:

1. **Contain immediately:**
   - Rotate compromised database passwords in Neon Console and update `DATABASE_URL` / `DIRECT_URL` in Vercel.
   - Rotate `JWT_SECRET` in Vercel and trigger a production redeploy (invalidates all existing signed JWTs and CSRF tokens immediately).
   - For a single compromised user account, increment `"tokenVersion"` on that `"User"` row (invalidates existing sessions for that account without affecting other users) and reset/lock as needed.
2. **Assess scope:**
   - Inspect Vercel runtime logs and the `AuditLog` table (read-only first).
   - Never copy raw passwords, hashes, tokens, cookies, or connection strings into tickets, chat, or git history.
3. **Clean up & verify:**
   - If a secret was ever committed to Git, **rotate it first** — assume it is compromised even after removal.
   - Verify `/api/health` and `/api/health/db` return `200`, confirm unauthorized/stale sessions receive `401`, and verify `secret-scan` passes on `main`.
4. **Record lessons learned:**
   - Document timeline, root cause, affected accounts (without secrets), and follow-up controls.
