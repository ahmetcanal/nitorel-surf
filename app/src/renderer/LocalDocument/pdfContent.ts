import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { pickLang } from '@deta/utils/i18n'

GlobalWorkerOptions.workerSrc = workerUrl

export async function renderPdf(data: Uint8Array, container: HTMLElement): Promise<void> {
  const task = getDocument({
    data: Uint8Array.from(data),
    isEvalSupported: false,
    enableXfa: false
  })

  try {
    const pdf = await task.promise

    const controls = document.createElement('nav')
    controls.className = 'pdf-controls'

    const previous = document.createElement('button')
    previous.textContent = pickLang('← Önceki', '← Previous')

    const next = document.createElement('button')
    next.textContent = pickLang('Sonraki →', 'Next →')

    const status = document.createElement('span')
    status.setAttribute('aria-live', 'polite')

    const canvas = document.createElement('canvas')
    canvas.className = 'pdf-page'

    controls.append(previous, status, next)
    container.append(controls, canvas)

    let pageNumber = 1
    let busy = false

    const showPage = async (): Promise<void> => {
      if (busy) return
      busy = true
      previous.disabled = true
      next.disabled = true

      try {
        const page = await pdf.getPage(pageNumber)
        const original = page.getViewport({ scale: 1 })

        const scale = Math.min(2, Math.max(0.1, container.clientWidth - 64) / original.width)

        const viewport = page.getViewport({ scale })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)

        await page.render({
          canvas,
          canvasContext: canvas.getContext('2d')!,
          viewport
        }).promise

        status.textContent = `${pageNumber} / ${pdf.numPages}`

        canvas.setAttribute(
          'aria-label',
          pickLang(`PDF sayfası ${pageNumber}`, `PDF page ${pageNumber}`)
        )

        page.cleanup()
      } catch {
        status.textContent = pickLang('Sayfa görüntülenemedi.', 'Could not render page.')
      } finally {
        busy = false
        previous.disabled = pageNumber <= 1
        next.disabled = pageNumber >= pdf.numPages
      }
    }

    previous.onclick = () => {
      if (busy || pageNumber <= 1) return
      pageNumber--
      void showPage()
    }

    next.onclick = () => {
      if (busy || pageNumber >= pdf.numPages) return
      pageNumber++
      void showPage()
    }

    window.addEventListener(
      'pagehide',
      () => {
        void task.destroy()
      },
      { once: true }
    )

    await showPage()
  } catch (error) {
    await task.destroy()
    throw error
  }
}
