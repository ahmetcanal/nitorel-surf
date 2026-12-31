/**
 * RFC 8252 external system browser discovery and launch for Google OAuth sign-in.
 * Pure module (no Electron imports) so it can be unit-tested with node --test.
 *
 * When Nitorel Surf is NOT the default browser, OS default openExternal suffices.
 * When Nitorel Surf IS the default browser, openExternal would loop back into Surf,
 * so we locate an installed standalone non-Surf browser (Chromium, Chrome, Firefox,
 * Brave, Edge, Safari) and launch it directly with shell: false.
 */
import { spawn } from 'child_process'
import { accessSync, constants, existsSync } from 'fs'
import path from 'path'
import { pickLang } from '../shared/lang.mjs'

const ALLOWED_OAUTH_AUTHORIZE_ORIGIN = 'https://auth.nitorel.com'
const ALLOWED_OAUTH_AUTHORIZE_PATH = '/api/auth/oauth2/authorize'

function isAllowedExternalAuthorizeUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl)
    return (
      parsed.origin === ALLOWED_OAUTH_AUTHORIZE_ORIGIN &&
      parsed.pathname === ALLOWED_OAUTH_AUTHORIZE_PATH &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}

export type ExternalBrowserCandidate = {
  name: string
  command: string
  argsPrefix: readonly string[]
}

export type ExternalBrowserTarget =
  | { kind: 'default-browser'; label: string }
  | { kind: 'standalone-browser'; label: string; command: string; argsPrefix: readonly string[] }

const LINUX_CANDIDATES: readonly { name: string; bin: string }[] = [
  { name: 'Chromium', bin: 'chromium' },
  { name: 'Chromium', bin: 'chromium-browser' },
  { name: 'Google Chrome', bin: 'google-chrome-stable' },
  { name: 'Google Chrome', bin: 'google-chrome' },
  { name: 'Firefox', bin: 'firefox' },
  { name: 'Brave', bin: 'brave' },
  { name: 'Brave', bin: 'brave-browser' },
  { name: 'Vivaldi', bin: 'vivaldi-stable' },
  { name: 'Microsoft Edge', bin: 'microsoft-edge-stable' }
]

const MACOS_CANDIDATES: readonly { name: string; appPath: string; appName: string }[] = [
  { name: 'Google Chrome', appPath: '/Applications/Google Chrome.app', appName: 'Google Chrome' },
  { name: 'Firefox', appPath: '/Applications/Firefox.app', appName: 'Firefox' },
  { name: 'Brave', appPath: '/Applications/Brave Browser.app', appName: 'Brave Browser' },
  { name: 'Chromium', appPath: '/Applications/Chromium.app', appName: 'Chromium' },
  { name: 'Safari', appPath: '/Applications/Safari.app', appName: 'Safari' },
  { name: 'Safari', appPath: '/System/Applications/Safari.app', appName: 'Safari' }
]

function isExecutableFile(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function defaultPathDirs(env: NodeJS.ProcessEnv): string[] {
  const raw = env.PATH || '/usr/local/bin:/usr/bin:/bin'
  return raw.split(path.delimiter).filter(Boolean)
}

function windowsBrowserCandidates(
  env: NodeJS.ProcessEnv
): readonly { name: string; file: string }[] {
  const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(
    (v): v is string => Boolean(v)
  )

  const rels: readonly { name: string; rel: string }[] = [
    { name: 'Google Chrome', rel: 'Google\\Chrome\\Application\\chrome.exe' },
    { name: 'Microsoft Edge', rel: 'Microsoft\\Edge\\Application\\msedge.exe' },
    { name: 'Firefox', rel: 'Mozilla Firefox\\firefox.exe' },
    { name: 'Brave', rel: 'BraveSoftware\\Brave-Browser\\Application\\brave.exe' }
  ]

  const out: { name: string; file: string }[] = []
  for (const { name, rel } of rels) {
    for (const root of roots) {
      out.push({ name, file: path.win32.join(root, rel) })
    }
  }
  return out
}

export function findInstalledExternalBrowser(opts?: {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  exists?: (p: string) => boolean
  isExecutable?: (p: string) => boolean
}): ExternalBrowserCandidate | null {
  const platform = opts?.platform ?? process.platform
  const env = opts?.env ?? process.env
  const checkExists = opts?.exists ?? existsSync
  const checkExec = opts?.isExecutable ?? isExecutableFile

  if (platform === 'linux') {
    const dirs = defaultPathDirs(env)
    for (const candidate of LINUX_CANDIDATES) {
      for (const dir of dirs) {
        const full = path.posix.join(dir, candidate.bin)
        if (checkExec(full)) {
          return { name: candidate.name, command: full, argsPrefix: [] }
        }
      }
    }
    return null
  }

  if (platform === 'darwin') {
    for (const candidate of MACOS_CANDIDATES) {
      if (checkExists(candidate.appPath)) {
        return {
          name: candidate.name,
          command: '/usr/bin/open',
          argsPrefix: ['-a', candidate.appName]
        }
      }
    }
    return null
  }

  if (platform === 'win32') {
    for (const candidate of windowsBrowserCandidates(env)) {
      if (checkExists(candidate.file)) {
        return { name: candidate.name, command: candidate.file, argsPrefix: [] }
      }
    }
    return null
  }

  return null
}

export function resolveExternalOAuthTarget(opts: {
  surfIsDefaultBrowser: boolean
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  exists?: (p: string) => boolean
  isExecutable?: (p: string) => boolean
}): ExternalBrowserTarget | null {
  if (!opts.surfIsDefaultBrowser) {
    return { kind: 'default-browser', label: pickLang('sistem tarayıcısı', 'system browser') }
  }
  const found = findInstalledExternalBrowser(opts)
  if (!found) return null
  return {
    kind: 'standalone-browser',
    label: found.name,
    command: found.command,
    argsPrefix: found.argsPrefix
  }
}

export async function launchExternalOAuthTarget(
  url: string,
  target: ExternalBrowserTarget,
  openDefaultExternal: (u: string) => Promise<void>
): Promise<void> {
  if (!isAllowedExternalAuthorizeUrl(url)) {
    throw new Error('Unsafe OAuth authorize URL for external browser launch')
  }
  if (target.kind === 'default-browser') {
    await openDefaultExternal(url)
    return
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(target.command, [...target.argsPrefix, url], {
      detached: true,
      stdio: 'ignore',
      shell: false
    })
    let settled = false
    child.once('error', (err) => {
      if (settled) return
      settled = true
      reject(err)
    })
    child.once('spawn', () => {
      if (settled) return
      settled = true
      child.unref()
      resolve()
    })
  })
}
