# Security on the web

Nitorel Surf contains browsing — the ability to open web pages. We have to assume that you will encounter untrusted content and therefore Nitorel Surf should protect what’s important to you — other web pages you visit, your data in Nitorel Surf, and your computer — from potentially malicious actors.

Nitorel Surf’s core browsing engine is [Chromium](https://www.chromium.org/Home/), which is an open-source browsing engine that powers Google Chrome, Microsoft Edge and other notable browsers (Brave, Vivaldi, etc). We ship Nitorel Surf alongside Chromium’s extended stable release channel (via the [Electron project](https://www.electronjs.org/)). If there is an important fix in Chromium, the fix needs to be shipped as soon as possible.

Isolation is a core tenet of Nitorel Surf’s architecture to ensure security. Any website loaded is sandboxed — so even if the website is malicious, other websites you access, other parts of Nitorel Surf and your system are protected. Similarly, we design other systems within Nitorel Surf to be isolated.

Because Nitorel Surf is at an early stage, we have not yet implemented certain measures that are present in many browsers.

- Phishing and malware: before a page or a download opens, its host is checked on your computer against the [malware-filter](https://gitlab.com/malware-filter) lists (phishing-filter: OpenPhish, PhishTank, PhishStats; urlhaus-filter: abuse.ch URLhaus). A listed host is stopped and you are warned; you can still open it. The lists are downloaded once a day; the addresses you visit are never sent anywhere. This is a blocklist, not Google Safe Browsing: new phishing sites can be missing from it, so stay careful with untrusted sites. (On Android, WebView's Google Safe Browsing does this.)
- HTTPS-first: http:// pages are tried over HTTPS, falling back to HTTP only when the site has no working HTTPS. The stricter HTTPS-only mode never falls back.
- For the technically minded: certificate transparency is not supported.

If you find a vulnerability, report it here: [https://github.com/chaoticbrainst-stack/nitorel-surf/security/policy](https://github.com/chaoticbrainst-stack/nitorel-surf/security/policy)
