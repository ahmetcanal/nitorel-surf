import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  iconLookupOrigin,
  isPrivateHost,
  parseIconLinks,
  pickIconFromHtml,
  resolveIconHref
} from '../src/main/siteIconPolicy.ts'
import { clampCaptureSize, MAX_FULL_PAGE_HEIGHT } from '../src/main/fullPageCapture.ts'

test('declared icons are found in <head> and resolved against the page', () => {
  const html = `<html><head>
    <link rel="stylesheet" href="/x.css">
    <link rel="apple-touch-icon" href="/apple.png">
    <link rel='icon' sizes='16x16' href='/fav-16.png'>
    <link href="/static/favicon-32x32.png" rel="icon" sizes="32x32" type="image/png">
    <link rel="mask-icon" href="/mask.svg">
  </head><body><link rel="icon" href="/ignored-in-body.svg"></body></html>`
  assert.equal(parseIconLinks(html).length, 3)
  assert.equal(pickIconFromHtml(html, 'https://bsky.app/'), 'https://bsky.app/static/favicon-32x32.png')
})

test('scalable icons win, apple-touch-icon is the last resort', () => {
  const svg = `<head><link rel="icon" href="/a.png" sizes="16x16"><link rel="icon" href="/b.svg" type="image/svg+xml"></head>`
  assert.equal(pickIconFromHtml(svg, 'https://grok.com/'), 'https://grok.com/b.svg')
  const apple = `<head><link rel="apple-touch-icon" href="https://cdn.example/apple.png"></head>`
  assert.equal(pickIconFromHtml(apple, 'https://example.com/'), 'https://cdn.example/apple.png')
  assert.equal(pickIconFromHtml('<head></head>', 'https://example.com/'), null)
  const entity = `<head><link rel="shortcut icon" href="/i.ico?a=1&amp;b=2"></head>`
  assert.equal(pickIconFromHtml(entity, 'https://example.com/'), 'https://example.com/i.ico?a=1&b=2')
  const doubled = `<head><link rel="icon" href="/i.png?q=&amp;lt;x"></head>`
  assert.equal(pickIconFromHtml(doubled, 'https://example.com/'), 'https://example.com/i.png?q=&lt;x')
})

test('icon hrefs never resolve to script or local schemes', () => {
  assert.equal(resolveIconHref('javascript:alert(1)', 'https://example.com/'), null)
  assert.equal(resolveIconHref('file:///etc/passwd', 'https://example.com/'), null)
  assert.equal(resolveIconHref('https://u:p@example.com/i.png', 'https://example.com/'), null)
  assert.equal(resolveIconHref('data:text/html,<b>x</b>', 'https://example.com/'), null)
  assert.match(resolveIconHref('data:image/png;base64,AAAA', 'https://example.com/'), /^data:image\/png/)
})

test('main process never looks up icons on private or local hosts', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.1.1', '::1', 'router', 'nas.local'])
    assert.equal(isPrivateHost(host), true, host)
  for (const host of ['bsky.app', '8.8.8.8', '172.32.0.1', 'gemini.google.com'])
    assert.equal(isPrivateHost(host), false, host)
  assert.equal(iconLookupOrigin('https://bsky.app/profile/x'), 'https://bsky.app')
  assert.equal(iconLookupOrigin('http://localhost:3000/'), null)
  assert.equal(iconLookupOrigin('surf://surf/notebook'), null)
})

test('full-page capture size keeps the viewport width and caps the height', () => {
  assert.deepEqual(clampCaptureSize({ width: 2000, height: 5000, viewportWidth: 906, viewportHeight: 634 }), {
    width: 906,
    height: 5000
  })
  assert.equal(
    clampCaptureSize({ width: 900, height: 999999, viewportWidth: 900, viewportHeight: 600 }).height,
    MAX_FULL_PAGE_HEIGHT
  )
  assert.deepEqual(clampCaptureSize({ width: 0, height: 0, viewportWidth: 800, viewportHeight: 600 }), {
    width: 800,
    height: 600
  })
})
