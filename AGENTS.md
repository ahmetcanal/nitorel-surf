# AGENTS.md — Nitorel Surf Repository Rules

## Mandatory Bilingual Policy (Turkish + English)

**Every feature, UI string, setting, dialog, menu item, notification, onboarding step, and website change added to Nitorel Surf MUST ship in BOTH Turkish (`tr`) and English (`en`) in the same pull request.**

No single-language feature or landing-page addition is allowed.

### 1. Desktop App (`app/` and `packages/`)

- Use `@deta/utils/i18n`:
  - In `.ts` files (`app/src/main/`, `app/src/preload/`, `app/src/shared/`, `packages/`): use `pickLang(tr, en)` or `t(key, params)`.
  - In `.svelte` files: use `fromStore(appLanguage)` + `pickLang(tr, en, langState.current)` or `t(key, params, langState.current)` so language changes apply immediately without restart and without ESLint unused-var issues.
  - In `packages/types/src/` (which cannot import `@deta/utils`): read `(globalThis as Record<string, unknown>).__NITOREL_APP_LANG__ === 'en'`.
- First-time installations (`language_selected: false`) MUST prompt the user to choose Turkish or English on startup (`LanguageSetupModal.svelte`).
- Users MUST always be able to switch language live under **Settings → General → App Language / Ayarlar → Genel → Uygulama Dili**.
- Every key added to `I18N_TR` in `packages/utils/src/i18n/index.ts` MUST be added to `I18N_EN` with identical `{placeholder}` parameters.

### 2. Android App (`android/`)

- Every user-facing string MUST be added to BOTH `android/app/src/main/res/values/strings.xml` (English) AND `android/app/src/main/res/values-tr/strings.xml` (Turkish) with 100% key parity.
- Do not hardcode user-facing Turkish or English copy in Kotlin files.
- Keep both the in-app **Language / Dil** picker and the first-run language prompt working via `AppCompatDelegate.setApplicationLocales`.

### 3. Website (`site/` — `nitorel.surf`)

- `site/public/index.html` (Turkish, `/`) and `site/public/en.html` (English, `/en`) MUST maintain **1:1 visual, structural, and content parity**:
  - Same CSS `<style>` block, same sections, same feature cards, same bento cards, same badges, same interactive demos, same install commands/versions, and matching visible + JSON-LD FAQs.
  - When updating `index.html` (new feature card, badge, install version, FAQ, or layout change), update `en.html` in the exact same commit/PR.

### 4. Automated Enforcement & Release Gates

Before opening a PR, run and verify all checks pass:

- `node --test app/scripts/test-*.mjs` (includes `test-i18n-parity.mjs` and `test-site-seo.mjs`)
- `node --test site/tests/*.test.mjs` (enforces 1:1 `index.html` ↔ `en.html` parity)
- `yarn --cwd app typecheck:node`
- `yarn --cwd app svelte-check`
- `yarn --cwd app build`
- `python3 app/scripts/verify-lint-baseline.py`
- For Android changes: `cd android && ./gradlew testDebugUnitTest compileDebugKotlin`

## Security & Git Rules

- All PR commits MUST be cryptographically signed (`-S`) and DCO signed-off (`-s`).
- Never relax session isolation boundaries (`persist:nitorel-extension-lab`, `persist:nitorel-workspace-*`, `nitorel-local-document-*`, `persist:horizon`).
- Never merge or deploy without explicit user approval.
