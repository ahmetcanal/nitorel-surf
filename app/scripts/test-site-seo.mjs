import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SITE_PUBLIC = path.join(ROOT, 'site/public')
const WORKER_SRC = fs.readFileSync(path.join(ROOT, 'site/src/worker.js'), 'utf8')

const HTML_PAGES = [
  { route: '/', file: 'index.html', canonical: 'https://nitorel.surf/' },
  { route: '/en', file: 'en.html', canonical: 'https://nitorel.surf/en' },
  { route: '/gizlilik', file: 'gizlilik.html', canonical: 'https://nitorel.surf/gizlilik' },
  {
    route: '/kullanim-sartlari',
    file: 'kullanim-sartlari.html',
    canonical: 'https://nitorel.surf/kullanim-sartlari'
  },
  {
    route: '/cerez-politikasi',
    file: 'cerez-politikasi.html',
    canonical: 'https://nitorel.surf/cerez-politikasi'
  },
  { route: '/guvenlik', file: 'guvenlik.html', canonical: 'https://nitorel.surf/guvenlik' },
  { route: '/lisans', file: 'lisans.html', canonical: 'https://nitorel.surf/lisans' }
]

test('OG share image is a valid 1200x630 PNG and bundled by the Worker', () => {
  const buf = fs.readFileSync(path.join(SITE_PUBLIC, 'og-image.png'))
  assert.deepEqual(
    buf.subarray(0, 8),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'og-image.png must have a PNG signature'
  )
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  assert.equal(width, 1200)
  assert.equal(height, 630)
  assert.match(WORKER_SRC, /'\/og-image\.png'/)
})

test('Every public HTML page has canonical, Open Graph, Twitter Card, and valid JSON-LD', () => {
  for (const page of HTML_PAGES) {
    const html = fs.readFileSync(path.join(SITE_PUBLIC, page.file), 'utf8')
    assert.ok(html.includes(`<link rel="canonical" href="${page.canonical}" />`), page.file)
    assert.ok(
      html.includes('<meta property="og:image" content="https://nitorel.surf/og-image.png" />'),
      page.file
    )
    assert.ok(
      html.includes('<meta name="twitter:card" content="summary_large_image" />'),
      page.file
    )
    assert.ok(
      html.includes('<meta name="twitter:image" content="https://nitorel.surf/og-image.png" />'),
      page.file
    )

    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
    assert.ok(match, `${page.file} should include JSON-LD`)
    const parsed = JSON.parse(match[1])
    assert.equal(parsed['@context'], 'https://schema.org')
    assert.ok(Array.isArray(parsed['@graph']) && parsed['@graph'].length >= 2)
    assert.ok(WORKER_SRC.includes(`'${page.route}'`), `worker.js should serve ${page.route}`)
  }
})

test('Landing page includes SoftwareApplication, visible FAQ and matching FAQPage JSON-LD', () => {
  const html = fs.readFileSync(path.join(SITE_PUBLIC, 'index.html'), 'utf8')
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
  assert.ok(match)
  const graph = JSON.parse(match[1])['@graph']
  const app = graph.find((node) => node['@type'] === 'SoftwareApplication')
  const faq = graph.find((node) => node['@type'] === 'FAQPage')
  assert.ok(app, 'index.html must include SoftwareApplication schema')
  assert.equal(app.license, 'https://www.apache.org/licenses/LICENSE-2.0')
  assert.ok(faq && Array.isArray(faq.mainEntity) && faq.mainEntity.length >= 5)

  for (const item of faq.mainEntity) {
    assert.ok(
      html.includes(`<summary>${item.name}</summary>`),
      `Visible FAQ summary missing for: ${item.name}`
    )
  }
})

test('robots.txt, sitemap.xml, llms.txt, llms-full.txt, security.txt, manifest and 404 are valid', () => {
  const robots = fs.readFileSync(path.join(SITE_PUBLIC, 'robots.txt'), 'utf8')
  assert.ok(robots.includes('Sitemap: https://nitorel.surf/sitemap.xml'))
  assert.ok(robots.includes('Content-Signal: search=yes, ai-input=yes, ai-train=no'))
  assert.ok(robots.includes('User-agent: GPTBot'))

  const sitemap = fs.readFileSync(path.join(SITE_PUBLIC, 'sitemap.xml'), 'utf8')
  for (const page of HTML_PAGES) {
    assert.ok(sitemap.includes(`<loc>${page.canonical}</loc>`), `sitemap missing ${page.canonical}`)
  }

  const llms = fs.readFileSync(path.join(SITE_PUBLIC, 'llms.txt'), 'utf8')
  const llmsFull = fs.readFileSync(path.join(SITE_PUBLIC, 'llms-full.txt'), 'utf8')
  for (const page of HTML_PAGES) {
    assert.ok(llms.includes(page.canonical), `llms.txt missing ${page.canonical}`)
    assert.ok(llmsFull.includes(page.canonical), `llms-full.txt missing ${page.canonical}`)
  }
  assert.ok(llms.includes('https://nitorel.surf/llms-full.txt'))

  const sec = fs.readFileSync(path.join(SITE_PUBLIC, 'security.txt'), 'utf8')
  assert.ok(sec.includes('Contact:'))
  assert.ok(sec.includes('Expires:'))
  assert.ok(sec.includes('Canonical: https://nitorel.surf/.well-known/security.txt'))
  assert.ok(sec.includes('Policy: https://nitorel.surf/guvenlik'))

  const manifest = JSON.parse(
    fs.readFileSync(path.join(SITE_PUBLIC, 'manifest.webmanifest'), 'utf8')
  )
  assert.equal(manifest.name, 'Nitorel Surf')
  assert.equal(manifest.start_url, '/')

  const indexnowKey = fs.readFileSync(path.join(SITE_PUBLIC, 'indexnow-key.txt'), 'utf8').trim()
  assert.match(indexnowKey, /^[a-f0-9]{32}$/)
  assert.match(WORKER_SRC, /'\/indexnow-key\.txt'/)
  assert.match(WORKER_SRC, /'x-frame-options': 'DENY'/)
  assert.match(WORKER_SRC, /'permissions-policy': PERMISSIONS_POLICY/)
  assert.match(WORKER_SRC, /'content-security-policy'/)
  assert.match(WORKER_SRC, /frame-ancestors 'none'/)
  assert.match(WORKER_SRC, /url\.hostname === 'surf\.nitorel\.com'/)
  assert.match(WORKER_SRC, /url\.hostname = 'nitorel\.surf'/)

  const notFound = fs.readFileSync(path.join(SITE_PUBLIC, '404.html'), 'utf8')
  assert.ok(notFound.includes('<meta name="robots" content="noindex, follow" />'))

  assert.ok(llms.includes('Bellek Tasarrufu'))
  assert.ok(llmsFull.includes('Bellek tasarrufu ve güvenli sekme uyutma'))
})
