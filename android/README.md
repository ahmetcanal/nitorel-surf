# Nitorel Surf for Android

A native browser (Kotlin, Android System WebView) with Surf's research tools: tabs and private tabs, a start page, collections, notebooks, reading mode, a Markdown clipper, ad and tracker blocking, and saving to Nitorel Dump, Marks and Day.

## Build

Requires JDK 17+ and the Android SDK (platform 36). Point Gradle at the SDK with `ANDROID_HOME` or `local.properties` (`sdk.dir=...`).

```bash
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

A signed release build needs `android/keystore.properties` (never committed; `*.jks` and `*.keystore` are ignored too):

```properties
storeFile=nitorel-surf-release.jks
storePassword=...
keyAlias=nitorel-surf
keyPassword=...
```

`storeFile` is relative to `android/`. With it, `./gradlew assembleRelease` writes `app-release.apk` signed with that key; without it the release build stays unsigned. Every update must be signed with the same key, or Android refuses to install it over the old one.

The debug build installs as `com.nitorel.surf.debug` next to a release build. Debug builds can be inspected from `chrome://inspect`.

## Nitorel

- **Save menu** (⋮ → Save to Nitorel): Marks (with a note), Dump, Day, a collection, a notebook, or share. The start page's "Capture" section writes straight to Dump or Day.
- **Floating dock**: folds into a pill as you scroll, steps aside while you type and for the page's own bottom UI (cookie banners, drawers, game panels); a draggable dock key with Surf's logo brings it back, and the shrink button folds it into the key on demand. Past 600dp (tablets, landscape) it keeps a phone's width, centred.
- **Selected text**: Send to Dump, Quote to Marks (the quote goes on the page's bookmark, on top of its note when the bookmark exists), Add to Day, Ask Surf.
- **Offline**: a save that can't reach Nitorel (no connection, timeout, server busy) waits in a queue and is sent when the network comes back, like on desktop.
- **Marks panel** (⋮ → Marks): the task agenda (tick tasks done) and the library shelf (search, collections, bookmarks).

Dump, Marks and Day use the browser's own sign-in: sign in at `nitorel.com/profil` in a Surf tab with the email code. Requests run from a hidden `nitorel.com` page with the session cookie, as on desktop. Google sign-in does not work inside an app WebView.

### Account and sync (⋮ → Settings → Nitorel account and sync)

Connecting the account uses the same OAuth flow as desktop (dynamic client registration, PKCE, consent screen). Tokens are encrypted with an Android Keystore key. Both syncs are off until turned on:

- **Collections** sync with the cloud copy Surf desktop keeps (`sync.nitorel.com`, surf-state). Only its collections change; desktop's tabs and workspaces stay as they are. Writes use `If-Match`, so a desktop change in between is merged on the next run, never overwritten. Desktop must have created the cloud copy first.
- **Notebooks** sync with the vault's `Surf/` folder (free with a Nitorel account), with desktop's rules: `Surf/<notebook>/<title>.md`, drafts in `Surf/Taslaklar/`, etag-checked writes, both versions kept when a note changed on both sides, saved pages written one way as `surf: sayfa` files.
- The clipper can also write a page to the vault's `Marks/` folder.

## Browsing

- **Start page**: search, where you left off, collections, recent Marks quotes, notes, and saves waiting to be sent.
- **Tabs**: links that open a new window open as a tab (only from a tap); back closes it. Open tabs are restored on the next launch.
- **Private tabs** (⋮, long-press Home, long-press "New tab", or the launcher shortcut): no history, never saved, and on WebView versions with multi-profile support their cookies and site data live in a separate profile that is deleted when the last private tab closes.
- **Address suggestions** from open tabs, collections and history. **Site icons** in tabs, collections and history.
- **Reading mode** and the **Markdown clipper** read the article with Defuddle (MIT, vendored in `assets/`). The clipper saves a `.md` file to the phone, to a notebook, to Marks with a summary, or to the vault.
- **Ask Surf** opens `nitorel.surf/sor` with the page or selection attached.
- **Content blocking**: plain host rules from EasyList, EasyPrivacy and Peter Lowe's list (refreshed weekly). It can be paused per site (⋮) or turned off (Settings).
- **Page tools** (⋮ on a page): find in page, translate the page (Google Translate, in a new tab), desktop site per tab, text size, add the page to the Home screen, print or save as PDF, and clear the site's cookies and stored data.
- **Settings** (⋮ → Settings): one screen, grouped like desktop's: account, language, appearance, text size, default browser, search engine and suggestions, privacy, clearing browsing data, and version with an update check.
- **Privacy and security** (in Settings): HTTPS first (back to HTTP only when a site has no HTTPS), tracking parameters (`utm_*`, `fbclid`, `gclid`…) removed from links, and common cookie-consent windows hidden while blocking is on. Phishing and malware pages are stopped by WebView's Google Safe Browsing. A page that answers 404 or 410 offers its Wayback Machine copy.
- **Downloads** (⋮ → Downloads): Surf's downloads with their state; tap to open, × to delete, or open Android's Downloads folder.
- **Launcher shortcuts** (long-press the icon): New tab, New private tab, Collections, Note to Dump. Surf asks a few times to become the default browser.

## Behavior

- Opens `http`/`https` links from other apps, and "Share → Nitorel Surf" opens a shared link (or searches the shared text).
- Other schemes (`mailto:`, `tel:`, `intent:`) go to the matching app; `intent:` links can't name a specific component. `javascript:`, `file:`, `content:` and `data:` navigations are blocked.
- No file or content access from pages, no mixed content, Safe Browsing on, third-party cookies off. Camera, microphone and location requests are refused.
