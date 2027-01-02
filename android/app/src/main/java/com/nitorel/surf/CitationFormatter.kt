package com.nitorel.surf

import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Pure citation formatter matching desktop's `app/src/shared/citationFormat.ts`:
 * APA 7th, BibTeX (@misc), and Markdown Footnote.
 */
object CitationFormatter {
    enum class Style { APA, BIBTEX, FOOTNOTE }

    data class Input(
        val title: String,
        val url: String = "",
        val quote: String = "",
        val author: String = "",
        val published: String = "",
        val site: String = "",
        val accessedDate: String = todayIso(),
        val lang: String = "tr",
    )

    private fun todayIso(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun clean(raw: String, maxLen: Int = 300): String =
        raw.replace(Regex("\\s+"), " ").trim().take(maxLen)

    private fun extractHost(url: String): String {
        val after = url.substringAfter("://", "")
        if (after.isEmpty()) return ""
        return after.substringBefore('/').substringBefore(':').removePrefix("www.")
    }

    private fun extractYear(published: String, fallbackDate: String): String {
        val re = Regex("\\b(19\\d{2}|20\\d{2})\\b")
        return re.find(published)?.groupValues?.get(1)
            ?: re.find(fallbackDate)?.groupValues?.get(1)
            ?: todayIso().take(4)
    }

    private fun makeBibtexKey(author: String, title: String, year: String): String {
        val base = author.ifEmpty { title }.ifEmpty { "source" }
        val normalized = Normalizer.normalize(base.lowercase(Locale.US), Normalizer.Form.NFKD)
            .replace(Regex("[\\u0300-\\u036f]"), "")
            .replace(Regex("[^a-z0-9]+"), " ")
            .trim()
        val firstWord = normalized.split(Regex("\\s+")).firstOrNull()?.takeIf { it.isNotEmpty() } ?: "source"
        return "$firstWord$year"
    }

    fun format(style: Style, input: Input): String {
        val isEn = input.lang.equals("en", ignoreCase = true)
        val title = clean(input.title, 240).ifEmpty { if (isEn) "Untitled source" else "Başlıksız kaynak" }
        val url = clean(input.url, 600)
        val quote = clean(input.quote, 2000)
        val author = clean(input.author, 160)
        val site = clean(input.site, 120).ifEmpty { extractHost(url) }
        val accessed = input.accessedDate.ifBlank { todayIso() }
        val year = extractYear(input.published, accessed)
        val hasHttpUrl = url.startsWith("http://", ignoreCase = true) || url.startsWith("https://", ignoreCase = true)

        return when (style) {
            Style.BIBTEX -> {
                val key = makeBibtexKey(author, title, year)
                val esc = { s: String -> s.replace("{", "").replace("}", "") }
                val lines = buildList {
                    add("@misc{$key,")
                    if (author.isNotEmpty()) add("  author = {${esc(author)}},")
                    add("  title = {${esc(title)}},")
                    add("  year = {$year},")
                    if (site.isNotEmpty()) add("  howpublished = {${esc(site)}},")
                    if (hasHttpUrl) add("  url = {$url},")
                    add("  note = {${if (isEn) "Accessed" else "Erişim"}: $accessed}")
                    add("}")
                }
                val bib = lines.joinToString("\n")
                if (quote.isNotEmpty()) "> “$quote”\n\n```bibtex\n$bib\n```" else bib
            }
            Style.APA -> {
                val who = author.ifEmpty { site }.ifEmpty { title }
                val parts = mutableListOf("$who ($year).")
                if (who != title) parts.add("$title.")
                if (site.isNotEmpty() && site != who) parts.add("$site.")
                if (hasHttpUrl) parts.add(url)
                val ref = parts.joinToString(" ").replace(Regex("\\s+"), " ").trim()
                if (quote.isNotEmpty()) "“$quote” ($who, $year).\n\n$ref" else ref
            }
            Style.FOOTNOTE -> {
                val sourceLink = if (hasHttpUrl) "[$title]($url)" else title
                val meta = listOf(author, site.takeIf { it != author }.orEmpty(), accessed).filter { it.isNotEmpty() }
                val body = if (meta.isNotEmpty()) "$sourceLink — ${meta.joinToString(" · ")}" else sourceLink
                if (quote.isNotEmpty()) "> “$quote”[^1]\n\n[^1]: $body" else "$title[^1]\n\n[^1]: $body"
            }
        }
    }
}
