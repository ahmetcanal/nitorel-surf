const productName = process.env.PRODUCT_NAME || 'Nitorel Surf'

const params = {
  buildName: process.env.BUILD_TAG ? `${productName}-${process.env.BUILD_TAG}` : productName,
  buildResourcesDir: process.env.BUILD_RESOURCES_DIR,
  appVersion: process.env.APP_VERSION || '0.0.1',
  // Package release (Arch pkgrel), shown next to the version in Settings.
  pkgrel: process.env.APP_PKGREL || ''
}

const buildResources = params.buildResourcesDir || 'build/resources/prod'

// Developer ID signing and notarization need the Apple secrets (see docs/MACOS.md). Without
// MAC_SIGN=true the app only gets an ad-hoc signature in afterpack.js.
const signMac = process.env.MAC_SIGN === 'true'

if (signMac && process.platform === 'darwin') {
  // Fail here instead of shipping a build that is unsigned or not notarized by accident.
  const missing = [
    'CSC_LINK',
    'CSC_KEY_PASSWORD',
    'APPLE_ID',
    'APPLE_APP_SPECIFIC_PASSWORD',
    'APPLE_TEAM_ID'
  ].filter((name) => !process.env[name])
  if (missing.length) throw new Error(`MAC_SIGN=true but missing: ${missing.join(', ')}`)
}

function electronBuilderConfig() {
  return {
    ...(signMac ? { forceCodeSigning: true } : {}),
    appId: 'com.nitorel.surf',
    productName: params.buildName,
    directories: {
      buildResources
    },
    extraMetadata: {
      version: params.appVersion,
      ...(params.pkgrel ? { nitorelPkgrel: params.pkgrel } : {})
    },
    files: [
      '!**/backend/target*',
      '!**/backend/src/*',
      '!**/backend/migrations/*',
      '!**/backend-server/target*',
      '!**/backend-server/src/*',
      '!**/trackpad/target*',
      '!**/trackpad/src/*',
      '!**/.vscode/*',
      '!src/*',
      '!electron.vite.config.{js,ts,mjs,cjs}',
      '!{.eslintignore,.eslintrc.cjs,.prettierignore,.prettierrc.yaml,CHANGELOG.md,README.md}',
      '!{.env,.env.*,.npmrc,pnpm-lock.yaml}',
      '!{tsconfig.json,tsconfig.node.json,tsconfig.web.json}',
      '!**/*.js.map',
      // Electron's Linux builds are glibc-only; the musl build of @napi-rs/canvas (~32 MB,
      // pulled in next to the gnu one as an optional dependency) can never load.
      '!**/node_modules/@napi-rs/canvas-linux-*-musl/**',
      // `yarn dev` leaves its debug backend (~141 MB) next to the release one. A packaged app
      // only starts surf-backend(.exe), see setupBackendServer in src/main/index.ts.
      '!resources/bin/surf-backend-dev{,.exe}'
    ],
    // Named here because electron-builder 26 stops after packaging when it cannot read the
    // repository from .git/config. The release builds upload nothing: they pass --publish never.
    publish: { provider: 'github', owner: 'ahmetcanal', repo: 'nitorel-surf' },
    asar: true,
    asarUnpack: [
      'resources/**',
      '**/*.node',
      '**/main/imageProcessor.js*',
      '**/main/adblockEngine.js*'
    ],
    afterPack: 'build/afterpack.js',
    protocols: [
      {
        name: 'HTTP link',
        schemes: ['http', 'https']
      },
      {
        name: 'File',
        schemes: ['file']
      }
    ],
    win: {
      executableName: params.buildName,
      target: ['nsis']
    },
    nsis: {
      artifactName: `${params.buildName}-${params.appVersion}-setup.\${ext}`,
      shortcutName: params.buildName,
      uninstallDisplayName: params.buildName,
      createDesktopShortcut: 'always',
      include: 'build/installer.nsh',
      installerLanguages: ['en_US', 'tr_TR'],
      language: '1033',
      displayLanguageSelector: true,
      perMachine: true,
      allowElevation: true,
      deleteAppDataOnUninstall: false
    },
    mac: {
      target: ['dmg'],
      category: 'public.app-category.productivity',
      // The oldest macOS that Electron 45 runs on (44 dropped macOS 12).
      minimumSystemVersion: '13.0',
      darkModeSupport: true,
      hardenedRuntime: true,
      entitlements: `${buildResources}/entitlements.mac.plist`,
      entitlementsInherit: `${buildResources}/entitlements.mac.plist`,
      ...(signMac
        ? { notarize: true }
        : { identity: null, notarize: false }),
      // An object, merged into Info.plist as is. macOS shows these texts in its permission
      // prompts, so each one is in both languages.
      extendInfo: {
        NSCameraUsageDescription:
          'A website you opened wants to use the camera. · Açtığın bir site kamerayı kullanmak istiyor.',
        NSMicrophoneUsageDescription:
          'A website you opened wants to use the microphone. · Açtığın bir site mikrofonu kullanmak istiyor.',
        NSDocumentsFolderUsageDescription:
          'Nitorel Surf opens and saves files you choose in Documents. · Nitorel Surf, Belgeler klasöründe seçtiğin dosyaları açar ve kaydeder.',
        NSDownloadsFolderUsageDescription:
          'Nitorel Surf saves your downloads here. · Nitorel Surf indirmelerini buraya kaydeder.',
        NSScreenCaptureUsageDescription:
          'A website you opened wants to share your screen. · Açtığın bir site ekranını paylaşmak istiyor.'
      }
    },
    dmg: {
      artifactName: `${params.buildName}-${params.appVersion}.\${arch}.\${ext}`
    },
    linux: {
      executableName: 'nitorel-surf',
      // LINUX_TARGETS=dir is what scripts/omarchy/install.sh uses (no FUSE needed)
      target: (process.env.LINUX_TARGETS || 'AppImage').split(',').map((t) => t.trim()),
      maintainer: 'Nitorel <hello@ahmetcanal.com>',
      synopsis:
        'Local-first open-source PKM browser with Defuddle Markdown clipper and privacy tools',
      description:
        'Nitorel Surf is a local-first, open-source (Apache-2.0) PKM desktop browser with Defuddle Markdown clipping, Research Desk, persistent split-tab groups, Glance previews, built-in encrypted password vault, and optional E2EE sync.',
      artifactName: `${params.buildName}-${params.appVersion}.\${arch}.\${ext}`,
      category: 'Network;WebBrowser'
    },
    npmRebuild: false,
    fileAssociations: [
      {
        name: 'Hypertext Markup Language',
        role: 'Editor',
        rank: 'Default',
        ext: 'html'
      },
      {
        name: 'Portable Document Format',
        role: 'Viewer',
        rank: 'Alternate',
        ext: 'pdf',
        mimeType: 'application/pdf'
      }
    ]
  }
}

module.exports = electronBuilderConfig
