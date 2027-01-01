import { sanitizeAndMinifyHTML, sanitizeHTML } from '../utils'

export class DOMExtractor {
  document: Document

  constructor(document: Document) {
    this.document = document
  }

  getElementByAttribute(atttribute: string, value?: string) {
    const selector = value ? `[${atttribute}="${value}"]` : `[${atttribute}]`
    return this.document.querySelector(selector)
  }

  private getRawHTML() {
    return this.document.body.outerHTML
  }

  private getInnerText() {
    return this.document.body.innerText
  }

  async getContent() {
    const html = this.getRawHTML()
    const plain = this.getInnerText()

    const cleanPlain = sanitizeHTML(plain)

    return {
      html: sanitizeAndMinifyHTML(html),
      plain: cleanPlain
    }
  }

  attachEventListener(node: Document | Element | Window, event: string, callback: EventListener) {
    node.addEventListener(event, callback)

    return () => {
      node.removeEventListener(event, callback)
    }
  }
}
