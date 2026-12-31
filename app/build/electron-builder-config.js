const productName = process.env.PRODUCT_NAME || 'Nitorel Surf'

const params = {
  buildName: process.env.BUILD_TAG ? `${productName}-${process.env.BUILD_TAG}` : productName,
  buildResourcesDir: process.env.BUILD_RESOURCES_DIR,
  appVersion: process.env.APP_VERSION || '0.0.1',
  // Package release (Arch pkgrel), shown next to the version in Settings.
  pkgrel: process.env.APP_PKGREL || ''
}

function electronBuilderConfig() {
  return {
    appId: 'com.nitorel.surf',
    productName: params.buildName,
    directories: {
      buildResources: params.buildResourcesDir || 'build/resources/prod'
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
      identity: null, // this skips code signing
      extendInfo: [
        "NSCameraUsageDescription: Application requests access to the device's camera.",
        "NSMicrophoneUsageDescription: Application requests access to the device's microphone.",
        "NSDocumentsFolderUsageDescription: Application requests access to the user's Documents folder.",
        "NSDownloadsFolderUsageDescription: Application requests access to the user's Downloads folder.",
        'NSScreenCaptureUsageDescription: Application requests access to capture the screen.'
      ]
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
        isPackage: true,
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
