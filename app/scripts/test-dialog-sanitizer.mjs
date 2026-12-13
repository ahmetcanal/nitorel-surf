import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitizeBasicHtml } from '../../packages/ui/src/lib/utils/sanitizeHtml.ts'

test('sanitizeBasicHtml preserves safe inline formatting tags', () => {
  assert.equal(
    sanitizeBasicHtml('Sil: <i>My Note</i>'),
    'Sil: <i>My Note</i>'
  )
  assert.equal(
    sanitizeBasicHtml('Bu işlem geri alınamaz. <br>Kaynakların silinmeyecek.'),
    'Bu işlem geri alınamaz. <br>Kaynakların silinmeyecek.'
  )
  assert.equal(
    sanitizeBasicHtml('<b>Bold</b> and <em>em</em> and <strong>strong</strong><br />'),
    '<b>Bold</b> and <em>em</em> and <strong>strong</strong><br>'
  )
})

test('sanitizeBasicHtml neutralizes XSS payloads in titles and messages', () => {
  const imgXss = 'Sil: <i><img src=x onerror=alert(1)></i>'
  assert.equal(
    sanitizeBasicHtml(imgXss),
    'Sil: <i>&lt;img src=x onerror=alert(1)&gt;</i>'
  )

  const svgXss = 'Sil: <i><svg onload=eval(name)></i>'
  assert.equal(
    sanitizeBasicHtml(svgXss),
    'Sil: <i>&lt;svg onload=eval(name)&gt;</i>'
  )

  const attrXss = '<i onmouseover="alert(1)">hover</i>'
  assert.equal(
    sanitizeBasicHtml(attrXss),
    '&lt;i onmouseover=&quot;alert(1)&quot;&gt;hover</i>'
  )

  const scriptXss = '<script>alert(1)</script>'
  assert.equal(
    sanitizeBasicHtml(scriptXss),
    '&lt;script&gt;alert(1)&lt;/script&gt;'
  )
})
