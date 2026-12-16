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
