import '../assets/style.css'
import '@deta/ui/src/app.css'
import 'iconify-icon'
import PDF from './components/PDF.svelte'
import { mount } from 'svelte'
import '@pdfslick/core/dist/pdf_viewer.css'
import { initRendererAppLanguage } from '@deta/utils/i18n'

initRendererAppLanguage()

const app = mount(PDF, {
  target: document.getElementById('app')
})

export default app
