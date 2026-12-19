import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  classifyOnePasswordError,
  normalizeCliProvider,
  parseBitwardenCliItems,
  parseBitwardenStatus,
  parseOnePasswordAccounts,
  parseOnePasswordItemDetail,
  selectOnePasswordMatchingIds,
  type ExternalCliCredential,
  type ExternalCliState,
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

export interface ExternalCliLookup {
  state: ExternalCliState
  items: ExternalCliCredential[]
}

const runCli = (command: 'bw' | 'op', args: string[], timeout = CLI_QUERY_TIMEOUT_MS) =>
  execFileAsync(command, args, { timeout, maxBuffer: CLI_MAX_BUFFER, windowsHide: true })

const isMissingCommand = (err: unknown) => (err as NodeJS.ErrnoException)?.code === 'ENOENT'
const stderrOf = (err: unknown) => (err as { stderr?: unknown })?.stderr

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

async function bitwardenState(): Promise<ExternalCliState> {
  try {
    const { stdout } = await runCli('bw', ['status'])
    return parseBitwardenStatus(stdout)
  } catch (err) {
    return isMissingCommand(err) ? 'missing' : 'unknown'
  }
}

/*
 * `op whoami` reports "not signed in" under 1Password desktop app integration even when
 * `op item list` would authorize, and any authorizing call can pop up the app's unlock prompt.
 * Settings therefore only checks what can be known without that: whether `op` exists and has
 * an account. A locked or signed-out vault is reported from the real lookup at autofill time.
 */
async function onePasswordState(): Promise<ExternalCliState> {
  try {
    const { stdout } = await runCli('op', ['account', 'list', '--format', 'json'])
    return parseOnePasswordAccounts(stdout)
  } catch (err) {
    return isMissingCommand(err) ? 'missing' : 'unchecked'
  }
}

/** Whether the selected CLI can give logins now (never prompts, never unlocks anything). */
export async function getExternalCliState(rawProvider: unknown): Promise<ExternalCliState> {
  const provider = normalizeCliProvider(rawProvider)
  if (provider === 'off') return 'off'
  return provider === 'bw' ? bitwardenState() : onePasswordState()
}

/**
 * Strictly read-only query against an already-unlocked local `bw` or `op` CLI.
 * Never prompts for or stores master passwords; enforces exact HTTPS origin match.
 * Reports a locked or signed-out vault instead of returning an unexplained empty list.
 */
export async function lookupExternalCliCredentials(
  rawProvider: unknown,
  pageUrl: string
): Promise<ExternalCliLookup> {
  const provider: ExternalPasswordCliProvider = normalizeCliProvider(rawProvider)
  if (provider === 'off') return { state: 'off', items: [] }

  const origin = normalizeVaultOrigin(pageUrl)
  if (!origin) return { state: 'unknown', items: [] }

  if (provider === 'bw') {
    // `bw list` on a locked vault fails or waits for a password; ask for the state first.
    const state = await bitwardenState()
    if (state !== 'unlocked') return { state, items: [] }
    try {
      const { stdout } = await runCli('bw', ['list', 'items', '--url', origin])
      return { state, items: parseBitwardenCliItems(stdout, origin) }
    } catch {
      return { state: 'unknown', items: [] }
    }
  }

  let listOut: string
  try {
    ;({ stdout: listOut } = await runCli('op', [
      'item',
      'list',
      '--categories',
      'Login',
      '--format',
      'json'
    ]))
  } catch (err) {
    const state = isMissingCommand(err) ? 'missing' : classifyOnePasswordError(stderrOf(err))
    return { state, items: [] }
  }
  // Only matching logins are read in full, in parallel (at most 10, see selectOnePasswordMatchingIds).
  const ids = selectOnePasswordMatchingIds(listOut, origin)
  const details = await Promise.all(
    ids.map((id) =>
      runCli('op', ['item', 'get', id, '--format', 'json']).then(
        ({ stdout }) => parseOnePasswordItemDetail(stdout, origin),
        () => null
      )
    )
  )
  return {
    state: 'unlocked',
    items: details.filter((item): item is ExternalCliCredential => item !== null)
  }
}
