import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  normalizeCliProvider,
  parseBitwardenCliItems,
  parseOnePasswordItemDetail,
  selectOnePasswordMatchingIds,
  type ExternalCliCredential,
  type ExternalPasswordCliProvider
} from './passwordCliPolicy'
import { normalizeVaultOrigin } from './passwordVaultPolicy'

const execFileAsync = promisify(execFile)
const CLI_PROBE_TIMEOUT_MS = 2500
const CLI_QUERY_TIMEOUT_MS = 6000
const CLI_MAX_BUFFER = 2 * 1024 * 1024

export interface ExternalPasswordCliAvailability {
  bw: boolean
  op: boolean
}

async function isCliAvailable(command: 'bw' | 'op'): Promise<boolean> {
  try {
    await execFileAsync(command, ['--version'], {
      timeout: CLI_PROBE_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
      windowsHide: true
    })
    return true
  } catch {
    return false
  }
}

export async function detectAvailablePasswordClis(): Promise<ExternalPasswordCliAvailability> {
  const [bw, op] = await Promise.all([isCliAvailable('bw'), isCliAvailable('op')])
  return { bw, op }
}

/**
 * Strictly read-only query against an already-unlocked local `bw` or `op` CLI.
 * Never prompts for or stores master passwords; enforces exact HTTPS origin match.
 */
export async function lookupExternalCliCredentials(
  rawProvider: unknown,
  pageUrl: string
): Promise<ExternalCliCredential[]> {
  const provider: ExternalPasswordCliProvider = normalizeCliProvider(rawProvider)
  if (provider === 'off') return []

  const origin = normalizeVaultOrigin(pageUrl)
  if (!origin) return []

  if (provider === 'bw') {
    try {
      const { stdout } = await execFileAsync('bw', ['list', 'items', '--url', origin], {
        timeout: CLI_QUERY_TIMEOUT_MS,
        maxBuffer: CLI_MAX_BUFFER,
        windowsHide: true
      })
      return parseBitwardenCliItems(stdout, origin)
    } catch {
      return []
    }
  }

  try {
    const { stdout: listOut } = await execFileAsync(
      'op',
      ['item', 'list', '--categories', 'Login', '--format', 'json'],
      {
        timeout: CLI_QUERY_TIMEOUT_MS,
        maxBuffer: CLI_MAX_BUFFER,
        windowsHide: true
      }
    )
    const ids = selectOnePasswordMatchingIds(listOut, origin)
    const items: ExternalCliCredential[] = []
    for (const id of ids) {
      try {
        const { stdout: detailOut } = await execFileAsync(
          'op',
          ['item', 'get', id, '--format', 'json'],
          {
            timeout: CLI_QUERY_TIMEOUT_MS,
            maxBuffer: CLI_MAX_BUFFER,
            windowsHide: true
          }
        )
        const parsed = parseOnePasswordItemDetail(detailOut, origin)
        if (parsed) items.push(parsed)
      } catch {
        // skip unreadable item
      }
    }
    return items
  } catch {
    return []
  }
}
