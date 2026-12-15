import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cropRegionToPixels, decodeScreenshotPng } from '../src/main/regionScreenshotPolicy.ts'

test('normalized crop uses actual captured pixel dimensions', () => {
  assert.deepEqual(cropRegionToPixels({x: .25, y: .25, width: .5, height: .5}, 3840, 2160), {x: 960, y: 540, width: 1920, height: 1080})
  assert.deepEqual(cropRegionToPixels({x: 0, y: 0, width: 1, height: 1}, 1365, 767), {x: 0, y: 0, width: 1365, height: 767})
})
test('invalid or out of bounds selections are rejected', () => {
  for (const input of [null, {x: -1,y: 0,width: 1,height: 1}, {x: .8,y: 0,width: .5,height: 1}, {x: 0,y: 0,width: 0,height: 1}, {x: NaN,y: 0,width: 1,height: 1}]) assert.throws(() => cropRegionToPixels(input, 1920, 1080))
})
test('invalid input and oversized PNG dimensions are rejected', () => {
  assert.throws(() => decodeScreenshotPng('data:image/jpeg;base64,AAAA'))
  assert.throws(() => decodeScreenshotPng('data:image/png;base64,AAAA'))
  const png = Buffer.alloc(33)
  Buffer.from([137,80,78,71,13,10,26,10]).copy(png)
  png.writeUInt32BE(13, 8)
  png.write('IHDR', 12)
  png.writeUInt32BE(100_000, 16)
  png.writeUInt32BE(100_000, 20)
  assert.throws(() => decodeScreenshotPng('data:image/png;base64,' + png.toString('base64')))
})
