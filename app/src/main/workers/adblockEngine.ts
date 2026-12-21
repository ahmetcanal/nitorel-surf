import { parentPort } from 'worker_threads'
import { FiltersEngine } from '@ghostery/adblocker'
import { createBridgedFetch } from '../adblockBridgedFetch'

/*
 * Downloads and parses the ad filter lists off the main thread. Parsing them on the main
 * process froze it for ~0.6 s, which held back the first window on a fresh profile (and
 * on every launch that refreshed the lists). The main process only deserializes the result.
 * The lists themselves are downloaded by the main process through Chromium's network stack,
 * so the app's proxy settings apply (see adblockListFetch.ts).
 */
const bridge = createBridgedFetch((msg) => parentPort?.postMessage(msg))
parentPort?.on('message', bridge.receive)

// Ads, trackers (EasyPrivacy, uBO privacy) and cookie notices (EasyList Cookie, uBO annoyances).
FiltersEngine.fromPrebuiltFull(bridge.fetch as any)
  .then((engine) => {
    const data = engine.serialize()
    parentPort?.postMessage({ data }, [data.buffer as ArrayBuffer])
  })
  .catch((err) => parentPort?.postMessage({ error: String(err) }))
