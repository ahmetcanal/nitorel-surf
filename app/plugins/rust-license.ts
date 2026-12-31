import { spawnSync } from 'child_process'
import { join, dirname } from 'path'
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync } from 'fs'
import type { Plugin } from 'vite'

// Same rule as parseLicenses in src/renderer/Settings/licenses.ts, which reads the bundled list.
const LICENSE_ENTRY_SEPARATOR = /\n-{3,}\n+(?=Name: )/

const NOTICE_FILE_VARIATIONS = [
  'NOTICE',
  'NOTICE.txt',
  'NOTICE.md',
  'Notice',
  'notice',
  'notice.txt',
  'notice.md'
]

const isApacheLicense = (license: string): boolean => {
  if (!license) return false
  const normalized = license.toLowerCase()
  return normalized.includes('apache')
}

const findNoticeInCargoRegistry = (packageName: string, version: string): string | null => {
  const cargoHome = process.env.CARGO_HOME || join(process.env.HOME || '', '.cargo')
  const registryPath = join(cargoHome, 'registry', 'src')

  try {
    if (!existsSync(registryPath)) {
      console.warn(`Registry path does not exist: ${registryPath}`)
      return null
    }

    const registries = readdirSync(registryPath)

    for (const registry of registries) {
      const packageDir = join(registryPath, registry, `${packageName}-${version}`)

      if (existsSync(packageDir)) {
        for (const noticeFile of NOTICE_FILE_VARIATIONS) {
          const noticePath = join(packageDir, noticeFile)
          if (existsSync(noticePath)) {
            console.log(`Found NOTICE file for ${packageName}@${version}: ${noticePath}`)
            return readFileSync(noticePath, 'utf8')
          }
        }
      }
    }
  } catch (error) {
    console.warn(`Could not search cargo registry for NOTICE file: ${error}`)
  }

  return null
}

/**
 * Appends the NOTICE file of every Apache licensed crate to its entry. The template can be checked
 * out with CRLF on Windows, so line endings are made equal first.
 */
export const addNotices = (
  raw: string,
  findNotice: (name: string, version: string) => string | null
): string => {
  const content = raw.replace(/\r\n/g, '\n')
  if (!/^Name: /m.test(content)) throw new Error('cargo-about listed no crates')
  return content
    .split(LICENSE_ENTRY_SEPARATOR)
    .map((entry) => {
      const [, name, version, license] =
        entry.match(/^Name: (.+)\nVersion: (.+)\nLicense: (.+)$/m) ?? []
      const notice = name && isApacheLicense(license) ? findNotice(name, version) : null
      if (!notice) return entry
      // The last entry still carries its own separator.
      const body = entry.replace(/\n-{3,}\s*$/, '').trimEnd()
      return `${body}\n\nNotice:\n===\n\n${notice.replace(/\r\n/g, '\n').trim()}\n`
    })
    .join('\n---\n\n')
    .replace(/(\n-{3,})?\s*$/, '\n\n---\n')
}

const generateCargoLicenseFile = (cargoTomlPath: string, outputPath: string) => {
  const absoluteCargoPath = join(process.cwd(), '..', cargoTomlPath)
  console.log(
    `Generating cargo license file for ${cargoTomlPath} at ${outputPath} (absolute path: ${absoluteCargoPath})`
  )

  const templatePath = join(absoluteCargoPath, 'about.hbs')
  if (!existsSync(templatePath)) {
    throw new Error(
      `Template file not found at ${templatePath}. Please create an about.hbs file in your Cargo project root.`
    )
  }

  const configPath = join(absoluteCargoPath, 'about.toml')
  if (!existsSync(configPath)) {
    throw new Error(
      `Config file not found at ${configPath}. Please create an about.toml file in your Cargo project root.`
    )
  }

  // A list left by an earlier build must never stand in for this one.
  mkdirSync(dirname(outputPath), { recursive: true })
  rmSync(outputPath, { force: true })

  const result = spawnSync(
    'cargo',
    [
      'about',
      'generate',
      '--all-features',
      '--config',
      'about.toml',
      '--output-file',
      outputPath,
      'about.hbs'
    ],
    {
      cwd: absoluteCargoPath,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${process.env.PATH}:${process.env.HOME}/.cargo/bin`
      }
    }
  )

  if (result.error) {
    throw new Error(`Failed to generate license info: ${result.error}`)
  }

  if (result.status !== 0) {
    throw new Error(
      `cargo-about failed with status ${result.status}:\nstdout: ${result.stdout}\nstderr: ${result.stderr}`
    )
  }

  console.log(`Cargo about generated license info successfully`)

  if (!existsSync(outputPath)) {
    throw new Error(`cargo-about did not create output file at ${outputPath}`)
  }

  const content = addNotices(readFileSync(outputPath, 'utf8'), findNoticeInCargoRegistry)

  writeFileSync(outputPath, content)
  console.log(`License file written to ${outputPath}`)
}

export const createRustLicensePlugin = (cargoTomlPath: string, outputName: string) => {
  const outputPath = join(process.cwd(), 'plugins', 'out', 'licenses', outputName)

  return {
    name: 'vite-plugin-rust-license',
    generateBundle() {
      try {
        console.log(`Generating Rust license info for ${cargoTomlPath}...`)
        this.info(`Generating Rust license info for ${cargoTomlPath}...`)
        generateCargoLicenseFile(cargoTomlPath, outputPath)
      } catch (error) {
        // Release builds must ship the list (packaging/arch/PKGBUILD, release.yml); a development
        // build may go without it.
        if (process.env.REQUIRE_RUST_LICENSES === '1') {
          this.error(`Rust license list is required for a release: ${error}`)
        }
        this.warn(`Failed to generate Rust license info: ${error}`)
      }
    }
  } as Plugin
}
