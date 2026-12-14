import { readFile } from 'node:fs/promises'

const ORIGIN = 'https://surf.nitorel.com'
const HOST = 'surf.nitorel.com'
const ENDPOINT = process.env.INDEXNOW_ENDPOINT ?? 'https://api.indexnow.org/indexnow'

async function main() {
  const key = (await readFile(new URL('./public/indexnow-key.txt', import.meta.url), 'utf8')).trim()
  if (!/^[a-f0-9]{32}$/.test(key)) {
    throw new Error('Invalid IndexNow key in site/public/indexnow-key.txt')
  }

  const cliUrls = process.argv.slice(2).filter(Boolean)
  let urlList = cliUrls
  if (urlList.length === 0) {
    const sitemap = await readFile(new URL('./public/sitemap.xml', import.meta.url), 'utf8')
    urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
  }

  for (const raw of urlList) {
    const parsed = new URL(raw)
    if (parsed.hostname !== HOST || parsed.protocol !== 'https:') {
      throw new Error(`Refusing cross-host or non-HTTPS URL: ${raw}`)
    }
  }

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: HOST,
      key,
      keyLocation: `${ORIGIN}/indexnow-key.txt`,
      urlList
    })
  })

  if (res.status !== 200 && res.status !== 202) {
    const body = await res.text().catch(() => '')
    throw new Error(`IndexNow rejected submission (${res.status}): ${body}`)
  }

  console.log(`IndexNow accepted ${urlList.length} URL(s) with HTTP ${res.status}.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
