# Code Signing Policy

This document describes the code signing policy for **GitTree** (`https://github.com/yuandaowang/GitTree`).

## Attribution

> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

## Scope of Signed Artifacts

Code signing applies strictly to official Windows release installers built by GitHub Actions in [`.github/workflows/release.yml`](.github/workflows/release.yml):

- Windows NSIS setup installer (`*-setup.exe`)
- Windows MSI installer (`*.msi`)

Locally compiled binaries on developer machines are **never** submitted for signing.

## Build & Signing Pipeline

- All signed binaries are built exclusively on GitHub-hosted runners (`windows-latest`) from tagged commits (`v*`) or authorized `workflow_dispatch` runs in the official repository.
- Build artifacts are transferred directly from GitHub Actions to SignPath via `signpath/github-action-submit-signing-request` using GitHub Trusted Build verification.
- Private signing keys are managed solely within SignPath Foundation HSMs; project maintainers never possess or export private key material.

## Team Roles & Responsibilities

- **Project Maintainer / Author / Approver**: `@yuandaowang`
  - Reviews and merges pull requests into `main`
  - Approves release tags (`v*`) and signing requests in SignPath
  - Maintains GitHub repository security (2FA/MFA enabled on maintainer accounts)

## Security & Incident Response

- All releases are produced from public, auditable source code licensed under the [MIT License](LICENSE).
- If a compromise of any maintainer account, GitHub workflow, or released artifact is suspected, signing policies will be paused immediately and affected certificates/releases will be revoked and disclosed via GitHub Security Advisories.
