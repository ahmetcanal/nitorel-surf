# Privacy: what leaves the machine

This note lists the requests Nitorel Surf makes on its own, outside the pages you open. It covers the renderer side (the windows, the address bar, the library, notes); it was checked with a Chromium net log (`--log-net-log`) on a fresh profile. Requests the main process makes with Node's `fetch` (for example the ad-blocker's filter lists) do not show up in that log and are not covered here.

## Search suggestions: off unless you turn them on

- Setting: **Ayarlar → Genel → Arama → Yazarken arama önerileri** (`search_suggestions` in the user config). The default is off, for new profiles and for existing ones: older profiles are migrated to off on the next start.
- Off: nothing you type is sent anywhere until you press Enter.
- On: what you type is sent to the search engine you picked, to fetch suggestions. Only Google offers suggestions today (`suggestqueries.google.com`). With any other engine (DuckDuckGo, Bing, Ecosia, Perplexity, …) nothing is sent: there is no fallback to Google.
- The decision lives in `getSearchSuggestionEngine()` (`packages/utils/src/browser/searchEngines.ts`) and is covered by `packages/services/src/lib/browser/searchSuggestions.test.ts`.

## Favicons: from the site itself

Library cards, citations, source cards, @-mentions in notes and context items load a site's icon from that site, `https://<site>/favicon.ico` (`siteFavicon()` in `packages/utils/src/browser/favicon.ts`). No third-party favicon service (such as `google.com/s2/favicons`) sees which domains are in your library. A site that has no `/favicon.ico` answers with an error and Surf shows a generic globe or file icon instead of a broken image.

Loading the icon does tell that site that its icon was shown, the same as visiting it would.

## Other requests seen on a fresh profile

| Host                                   | Why                                                                                                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nitorel.com`, `auth.nitorel.com`      | The Nitorel start page in the first tab, and the session check for the Nitorel account.                                                                                                                                               |
| `redirector.gvt1.com` and `*.gvt1.com` | **Blocked:** Chromium's background `.bdic` spell-check dictionary download requests (`*/edgedl/chrome/dict/*`, `*.bdic`) are cancelled at the `webRequest` layer, and spell-check languages are cleared when spell-check is disabled. |
| Pages you open                         | Each page loads its own resources and may run its own analytics (for example `static.cloudflareinsights.com` on nitorel.com).                                                                                                         |

## Surf assistant: explicit submission only

The Sor toolbar opens `https://nitorel.surf/sor`, a normal first-party web page.
The page checks whether the service is configured; no question is sent when opening it.
On the first submission per page session, a consent dialog explains Google's free API data use.
Only messages deliberately submitted and up to the two preceding question/answer pairs are sent
to the Surf Worker and its fixed Google Gemma 4 endpoint (falling back to free-tier Gemini Flash-Lite models only on service outage). If the user explicitly clicks Page or Selection in the browser sidebar, up to 12,000 characters of readable page text or selected text are staged locally for review. The attachment is submitted only when the user sends a message; no automatic page transfer. The Worker does not forward cookies, tab URLs, files, browsing history or account data.
Google may use free-tier inputs and outputs to improve its products. Do not submit personal data.
Messages are kept in page memory (not local storage); the theme preference alone is stored locally.
The service has its own key in a dedicated unbilled Google project and never switches to a paid model.

## Lists the main process downloads

| Host                                                                                   | When                                             | What                                                                                                                                  |
| -------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `raw.githubusercontent.com` (`/ghostery/adblocker/…`)                                  | at most every 3 days, while the ad-blocker is on | Filter lists: EasyList, EasyPrivacy, uBlock Origin lists and cookie-notice lists                                                      |
| `malware-filter.gitlab.io` (mirrors: `malware-filter.pages.dev`, `curbengh.github.io`) | once a day, while phishing protection is on      | Phishing and malware host lists. Only the lists are downloaded; visited addresses are checked locally. Turn off in Settings → Privacy |
| `web.archive.org`                                                                      | only when you click "Arşivi aç" on a 404 page    | The archived copy of that page                                                                                                        |

## Browser state sync: optional end-to-end encryption

Cloud saving of tabs, workspaces and collections (`sync.nitorel.com/api/sync/surf-state`) can be
encrypted on the device with the **Senkron Şifrelemesi** command. It is off until you turn it on.

- AES-256-GCM. The key is derived from your sync passphrase (PBKDF2-SHA256, 600,000 rounds, random
  salt). The server stores the salt and ciphertext, never the passphrase or key. Each device keeps the
  derived key, protected by the OS keystore where one is available.
- Android joins an already encrypted copy (account sheet → sync passphrase); it does not turn
  encryption on.
- Not covered: the notebook/vault sync (plain Markdown), and what the server necessarily sees
  (account, size and time of each save).
- A forgotten passphrase cannot be recovered. Reset it from a desktop: the cloud copy is replaced
  with that device's state.
