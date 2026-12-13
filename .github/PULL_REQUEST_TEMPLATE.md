## Summary

<!-- Describe what this PR changes and why. Link any related issues. -->

## Type of Change

- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Security hardening (`security:` / `fix:`)
- [ ] Documentation (`docs:`)
- [ ] Chore / CI / Maintenance (`chore:`)

## Verification

- [ ] Ran `node --test app/scripts/test-*.mjs`
- [ ] Verified build (`yarn build:frontend` and/or `cargo test`) where applicable

## Checklist

- [ ] PR title follows `type: description` format (e.g., `fix: validate drag file path`)
- [ ] Every commit is cryptographically signed (`git commit -S`) and GitHub Verified
- [ ] Every commit includes DCO `Signed-off-by:` (`git commit -s`)
- [ ] No secrets, tokens, or personal data are included in the diff
- [ ] Security boundaries (IPC, navigation, filesystem, permissions) were considered
