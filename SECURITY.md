# Security Policy

## Supported Versions

Security fixes are applied to the latest `0.2.x` release line on `main`.

| Version | Supported |
| ------- | --------- |
| `0.2.x` | Yes       |
| `< 0.2.0` | No      |

## Reporting a Vulnerability

We take the security of Nitorel Surf seriously. If you discover a security vulnerability, please report it responsibly and **do not** open a public GitHub issue.

### How to Report

Please use GitHub's **Private Vulnerability Reporting** feature:

1. Navigate to the **Security** tab of this repository: https://github.com/chaoticbrainst-stack/nitorel-surf/security
2. Click **Report a vulnerability** (or open a private advisory directly at https://github.com/chaoticbrainst-stack/nitorel-surf/security/advisories/new)
3. Fill out the vulnerability report form with as much detail as possible

### What to Include

When reporting a vulnerability, please include:

- **Description**: A clear description of the vulnerability
- **Impact**: Potential impact and severity assessment
- **Reproduction Steps**: Detailed steps to reproduce the issue
- **Proof of Concept**: Code snippets, screenshots, or minimal repro steps demonstrating the vulnerability
- **Suggested Fix**: If you have ideas on how to resolve the issue (optional)
- **Environment Details**: Affected versions, operating systems, configurations, etc.

### Security Update Process

1. **Acknowledgment**: We aim to acknowledge receipt within 72 hours
2. **Validation**: We will validate and reproduce the reported vulnerability
3. **Fix Development**: We will develop and test a fix on a private branch/advisory
4. **Disclosure**: We will coordinate disclosure timing with the reporter
5. **Release**: We will release a security patch and publish a GitHub Security Advisory
6. **Credit**: We will credit you in our release notes unless you request anonymity

## Security Architecture & Known Boundaries

- Browser security model and current limitations: [docs/WEB_SECURITY.md](./docs/WEB_SECURITY.md)
- Release and commit-signing policy: [docs/security-release-gate.md](./docs/security-release-gate.md)

## Scope

The following are outside the scope of our security policy:

- Issues strictly in third-party websites visited inside Nitorel Surf
- Social engineering attacks
- Physical security issues
- Issues affecting outdated or unsupported versions

## Bug Bounty Program

We currently **do not** offer a paid bug bounty program, but we deeply appreciate responsible security reports that help keep Nitorel Surf and its users safe.

## Public Disclosure Policy

We follow a **coordinated disclosure** approach:

- Please allow us reasonable time to address the vulnerability
- We request that you do not publicly disclose the vulnerability until a fix has been released

## Maintainer Contact

- **Repository Maintainer**: `@chaoticbrainst-stack` (via GitHub Private Vulnerability Reporting)

---

Thank you for helping keep Nitorel Surf and its users safe!
