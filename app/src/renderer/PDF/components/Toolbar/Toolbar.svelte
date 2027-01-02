<script lang="ts">
  import { onDestroy } from 'svelte'
  import { clsx } from 'clsx'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { formatCitation, type CitationStyle } from '../../../../shared/citationFormat'
  import { pdfSlickStore, isThumbsbarOpen } from '../../store'
  import { Button } from '@deta/ui'
  import Splitter from './Splitter.svelte'
  //import ZoomSelector from './ZoomSelector.svelte'
  //import MoreActions from './MoreActions.svelte'
  import DocumentInfo from './DocumentInfo.svelte'
  import Tooltip from '../../Tooltip.svelte'

  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, appLanguage.get())
  onDestroy(
    appLanguage.subscribe((lang) => {
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )

  let wantedPageNumber: number | string = 1
  let currentPageNumber = 1
  // let openPdfFileRef: HTMLInputElement
  const urlParams = new URLSearchParams(window.location.search)
  const url = decodeURIComponent(urlParams.get('path'))

  let copiedPdfQuote = false
  let copiedCitationStyle: CitationStyle | '' = ''

  function writeTextToClipboard(text: string) {
    void navigator.clipboard?.writeText?.(text).catch(() => {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    })
  }

  function copyPdfSelectionQuote() {
    const raw = (window.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim()
    if (!raw) return
    const pageNo = $pdfSlickStore?.pageNumber ?? 1
    const docTitle = (document.title || L('Belge.pdf', 'Document.pdf')).replace(/\s+/g, ' ').trim()
    const quote = `> “${raw}”\n— ${docTitle}, ${L('s.', 'p.')} ${pageNo}`
    writeTextToClipboard(quote)
    copiedPdfQuote = true
    setTimeout(() => {
      copiedPdfQuote = false
    }, 1400)
  }

  function copyPdfCitation(style: CitationStyle) {
    const raw = (window.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim()
    const pageNo = $pdfSlickStore?.pageNumber ?? 1
    const docTitle = (document.title || L('Belge.pdf', 'Document.pdf')).replace(/\s+/g, ' ').trim()
    const text = formatCitation(style, {
      title: docTitle,
      url: /^https?:\/\//i.test(url) ? url : undefined,
      quote: raw || undefined,
      pageNumber: pageNo,
      lang: appLanguage.get()
    })
    writeTextToClipboard(text)
    copiedCitationStyle = style
    setTimeout(() => {
      if (copiedCitationStyle === style) copiedCitationStyle = ''
    }, 1400)
  }

  $: currentPageNumber = $pdfSlickStore?.pageNumber ?? 1
  $: wantedPageNumber = currentPageNumber
</script>

<div
  class={`toolbar-wrapper w-full h-9 px-0.5 flex items-center justify-between shadow-sm text-xs select-none sticky top-0 z-30`}
>
  <div class="px-1 flex items-center space-x-1">
    <Button size="md" square onclick={() => isThumbsbarOpen.set(!$isThumbsbarOpen)}>
      <iconify-icon
        height="1em"
        icon="codicon:layout-sidebar-left-off"
        class={clsx({
          hidden: !$isThumbsbarOpen
        })}
      />

      <iconify-icon
        height="1em"
        icon="codicon:layout-sidebar-left"
        class={clsx({
          hidden: $isThumbsbarOpen
        })}
      />
    </Button>

    <Splitter />
    <!-----------------------<ZoomSelector />
    <Splitter />-->

    <Button
      size="md"
      square
      onclick={() => $pdfSlickStore?.pdfSlick?.viewer?.previousPage()}
      disabled={$pdfSlickStore?.pageNumber <= 1}
    >
      <iconify-icon height="1em" icon="codicon:chevron-up" />
    </Button>
    <Button
      size="md"
      square
      onclick={() => $pdfSlickStore?.pdfSlick?.viewer?.nextPage()}
      disabled={!$pdfSlickStore?.pdfSlick || $pdfSlickStore?.pageNumber >= $pdfSlickStore?.numPages}
    >
      <iconify-icon height="1em" icon="codicon:chevron-down" />
    </Button>

    <div class="flex items-center text-center space-x-2">
      <form
        on:submit|preventDefault={() => {
          const newPageNumber = parseInt(wantedPageNumber + '')
          if (
            Number.isInteger(newPageNumber) &&
            newPageNumber > 0 &&
            newPageNumber <= $pdfSlickStore.numPages
          ) {
            $pdfSlickStore.pdfSlick?.linkService.goToPage(newPageNumber)
          } else {
            wantedPageNumber = $pdfSlickStore.pageNumber
          }
        }}
      >
        <input
          type="text"
          bind:value={wantedPageNumber}
          class="block w-12 text-right rounded-sm focus:shadow focus:ring-0 outline-none text-xs p-1 px-1.5 placeholder:italic"
          style="color: light-dark(rgba(27, 23, 18, 0.5), rgba(255,255,255,0.6)); background: light-dark(#ffffff, #312d28); border: 1px solid light-dark(rgba(222, 217, 208, 1), rgba(94, 90, 83, 0.4)); border-radius: 8px;"
          on:focus={(e) => {
            e.currentTarget.select()
          }}
          on:keydown={(e) => {
            switch (e.key) {
              case 'Down':
              case 'ArrowDown': {
                e.preventDefault()
                const page = Math.max(1, ($pdfSlickStore.pageNumber ?? 0) - 1)
                $pdfSlickStore.pdfSlick?.gotoPage(page)
                wantedPageNumber = page
                break
              }
              case 'Up':
              case 'ArrowUp': {
                e.preventDefault()
                const page = Math.min(
                  $pdfSlickStore.numPages ?? 0,
                  ($pdfSlickStore.pageNumber ?? 0) + 1
                )
                $pdfSlickStore.pdfSlick?.gotoPage(page)
                wantedPageNumber = page
                break
              }
              default:
                return
            }
          }}
        />
      </form>

      <span style="color: light-dark(rgba(27, 23, 18, 0.5), rgba(255,255,255,0.6));">
        {L('/', 'of')} {$pdfSlickStore?.numPages ?? ''}</span
      >
    </div>
  </div>

  <div class="px-1 space-x-1 flex items-center justify-end">
    <Button
      size="md"
      onclick={copyPdfSelectionQuote}
      data-pdf-quote-btn
      title={L(
        'Seçili metni sayfa numarasıyla Markdown alıntısı olarak kopyala',
        'Copy selected text as a Markdown quote with page number'
      )}
    >
      <iconify-icon height="1em" icon={copiedPdfQuote ? 'tabler:check' : 'tabler:quote'} />
      <span class="ml-1">
        {copiedPdfQuote ? L('Kopyalandı', 'Copied') : L('Alıntı (.md)', 'Quote (.md)')}
      </span>
    </Button>
    <button
      type="button"
      class="pdf-cite-btn"
      on:click={() => copyPdfCitation('apa')}
      data-pdf-cite-apa
      title={L('APA 7. baskı kaynakça olarak kopyala', 'Copy as APA 7th citation')}
    >
      {copiedCitationStyle === 'apa' ? '✓ APA' : 'APA'}
    </button>
    <button
      type="button"
      class="pdf-cite-btn"
      on:click={() => copyPdfCitation('bibtex')}
      data-pdf-cite-bibtex
      title={L('BibTeX kaynakça olarak kopyala', 'Copy as BibTeX citation')}
    >
      {copiedCitationStyle === 'bibtex' ? '✓ BibTeX' : 'BibTeX'}
    </button>
    <button
      type="button"
      class="pdf-cite-btn"
      on:click={() => copyPdfCitation('footnote')}
      data-pdf-cite-footnote
      title={L('Markdown dipnot olarak kopyala', 'Copy as Markdown footnote')}
    >
      {copiedCitationStyle === 'footnote' ? L('✓ Dipnot', '✓ Note') : L('Dipnot', 'Footnote')}
    </button>
    <Button size="md" square onclick={() => $pdfSlickStore?.pdfSlick?.downloadOrSave()}>
      <iconify-icon height="1em" icon="tabler:download" />
      <Tooltip position="bottom" alignX="right">
        <p class="whitespace-nowrap">{L('Sisteme İndir', 'Download to System')}</p>
      </Tooltip>
    </Button>
    <DocumentInfo />
    <!--------<MoreActions />-->
  </div>
</div>

<!-- <div class="absolute -top-10 overflow-hidden w-0 h-0">
  <input
    id="openPdfFile"
    bind:this={openPdfFileRef}
    tabIndex={-1}
    type="file"
    accept=".pdf,application/pdf"
    on:change={(e) => {
      if (e.currentTarget?.files && e.currentTarget?.files[0]) {
        const file = e.currentTarget.files[0]
        const url = URL.createObjectURL(file)
        $pdfSlickStore.pdfSlick?.loadDocument(url, { filename: file.name })
      }
    }}
    class="absolute -top-[10000px]"
  />
</div> -->

<style>
  .toolbar-wrapper {
    background: light-dark(#ffffff, #1d1914);
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.15), rgba(94, 90, 83, 0.4));
    color: light-dark(rgba(27, 23, 18, 0.9), rgba(255, 255, 255, 0.9));
  }

  .pdf-cite-btn {
    padding: 4px 8px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(244, 238, 227, 0.22));
    background: light-dark(#faf3e5, #2b261f);
    color: inherit;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    line-height: 1.2;
  }

  .pdf-cite-btn:hover {
    background: light-dark(#f2e4ce, #383127);
  }
</style>
