# Security Policy

## Supported versions

Security fixes are applied to the latest commit on the default branch (`main`), which backs the production deployment.

| Version / Branch | Supported |
| --- | --- |
| `main` (production) | Yes |
| Older commits / tags | No |

## Reporting a vulnerability

Please **do not** report security vulnerabilities in public GitHub issues, pull requests, or discussions.

Use **GitHub Private Vulnerability Reporting** to submit a confidential report directly to the repository maintainers:

1. Open the repository on GitHub.
2. Select the **Security** tab.
3. Click **Report a vulnerability**.
4. Provide a clear description, affected endpoint/file or component, reproduction steps, and potential impact. Please omit any real customer data, live credentials, or production tokens.

> **Administrator note:** Repository administrators must confirm that **Private Vulnerability Reporting** is enabled under **Settings → Code security** (or **Security & analysis**) before relying on this channel.

## Response expectations

This is a single-farm production application maintained on a best-effort schedule:

- **Acknowledgement:** within 3 business days where possible.
- **Triage & severity assessment:** within 7 business days.
- **Remediation:** Critical and High issues affecting authentication, authorization, payments, or customer data are prioritized ahead of feature work.

## Coordinated / responsible disclosure

- Give maintainers reasonable time to investigate, patch, and deploy a fix before any public disclosure.
- Do not test against production customer orders, initiate real payments, brute-force or lock real user accounts, or access/modify other users' data.
- Do not run destructive scans or denial-of-service traffic against the live site.
- Report findings honestly and delete any temporary local test artifacts once the issue is resolved.
