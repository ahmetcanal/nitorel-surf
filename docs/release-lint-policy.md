# Nitorel Surf release lint policy

Approved 2026-12-15. Baseline `f95d63922ead3f2910ed87ea101e3ac5743bf0b8`.

Prior measurement: 371/371 maintained application files; 2,310 matched inherited errors, 269 new/unmatched errors before the final targeted source fixes. These are historical figures under the old rules, not a claim about the current total.

- TypeScript public module boundaries require explicit types; internal functions use type inference. JavaScript and Svelte component scripts do not require TypeScript return annotations.
- Nine known Svelte auto-subscription false positives have exact per-file variable exemptions, guarded against missing subscription references. Other unused-variable rules remain active.
- Run `python3 app/scripts/verify-lint-baseline.py` from the Surf repository. The same current config and installed ESLint lint the original and current sources. A diagnostic is inherited only if the same rule, message, severity, column and unchanged mapped line match. New/unmatched errors, fatal parser failures or incomplete coverage block release. The report includes inherited error locations for cleanup.
- The historical technical debt is deferred, not fixed or ignored globally. No release is authorized by lint alone. Full regression, main typecheck, clean build, native interaction QA, account isolation, live R2 checks, and signed release remain required.
