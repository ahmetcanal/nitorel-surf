import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import { type UserConfig } from '@deta/types'
import { BUILT_IN_MODELS, BuiltInModelIDs, DEFAULT_AI_MODEL } from '@deta/types/src/ai.types'
import {
  detectSystemLanguage,
  normalizeAppLanguage,
  setAppLanguage,
  useLogScope
} from '@deta/utils'

const log = useLogScope('Config')

export type Config = {
  [key: string]: any
}

export interface PermissionDecision {
  [origin: string]: {
    [permission: string]: boolean
  }
}

export type PermissionCache = {
  [sessionId: string]: PermissionDecision
}

const USER_CONFIG_NAME = 'user.json'
const PERMISSION_CONFIG_NAME = 'permissions.json'
const SEEN_ANNOUNCEMENTS_STATE = 'seen_announcements.json'

export const getConfig = <T extends Config>(
  configPath: string,
  fileName = 'config.json'
): Partial<T> => {
  try {
    const fullPath = path.join(configPath, fileName)

    if (fs.existsSync(fullPath)) {
      const raw = fs.readFileSync(fullPath, 'utf8')
      const data = JSON.parse(raw)
      return data as T
    } else {
      fs.writeFileSync(fullPath, JSON.stringify({}), { mode: 0o600 })
      return {} as T
    }
  } catch (error) {
    log.error('Error reading config file:', error)
    return {} as T
  }
}

export const setConfig = <T extends Config>(
  configPath: string,
  config: T,
  fileName = 'config.json'
) => {
  try {
    const fullPath = path.join(configPath, fileName)
    fs.writeFileSync(fullPath, JSON.stringify(config), { mode: 0o600 })
  } catch (error) {
    log.error('Error writing config file:', error)
  }
}

export const getAnnouncementsState = () => {
  return getConfig(app.getPath('userData'), SEEN_ANNOUNCEMENTS_STATE)
}

export const setAnnouncementsState = (state: any) => {
  setConfig(app.getPath('userData'), state, SEEN_ANNOUNCEMENTS_STATE)
}

let userConfig: UserConfig | null = null

export const getUserConfig = (configPath?: string): UserConfig => {
  // Hot paths (webRequest adblocker/phishing/tracking hooks, before-input-event, dom-ready)
  // call getUserConfig() thousands of times per minute. Serve the in-memory cache once loaded
  // instead of synchronously reading and JSON-parsing user.json on the main event loop.
  if (!configPath && userConfig) {
    return userConfig
  }

  const resolvedPath = configPath || app?.getPath?.('userData') || ''
  const storedConfig = getConfig<UserConfig>(resolvedPath, USER_CONFIG_NAME)

  /*
    --- Default settings values for new users ---
  */
  if (!storedConfig.settings) {
    const detectedLanguage = detectSystemLanguage(
      typeof app?.getLocale === 'function' ? app.getLocale() : undefined
    )
    storedConfig.settings = {
      app_language: detectedLanguage,
      language_selected: false,
      intro_completed: false,
      search_engine: 'google',
      custom_search_url: '',
      custom_search_name: '',
      search_suggestions: false,
      embedding_model: 'multilingual_small',
      tabs_orientation: 'vertical',
      app_style: 'light',
      app_theme: 'paper',
      app_accent_color: '',
      app_font_preset: 'default',
      reader_font_scale: 1,
      ai_provider: 'default',
      ai_openai_base_url: '',
      ai_openai_model: '',
      ai_profiles: [],
      ai_active_profile_id: '',
      use_semantic_search: false,
      save_to_user_downloads: true,
      automatic_chat_prompt_generation: true,
      adblockerEnabled: true,
      adblock_allowlist: [],
      force_dark_enabled: false,
      force_dark_sites: {},
      shortcut_overrides: {},
      spellcheck_enabled: true,
      https_only_mode: false,
      https_upgrade: true,
      phishing_protection: true,
      strip_tracking_params: true,
      use_system_proxy: false,
      password_autofill_enabled: true,
      external_password_cli: 'off',
      custom_search_bangs: [],
      memory_saver: false,
      tab_sleep_minutes: 30,
      tab_sleep_allowlist: [],
      site_zoom_levels: {},
      historySwipeGesture: false,
      has_seen_hero_screen: false,
      skipped_hero_screen: false,
      annotations_sidebar: false,
      cleanup_filenames: false,
      save_to_active_context: true,
      onboarding: {
        completed_welcome: false,
        completed_welcome_v2: false,
        completed_chat: false,
        completed_stuff: false,
        seen_demo_notebook: false
      },
      selected_model: DEFAULT_AI_MODEL,
      model_settings: [],
      vision_image_tagging: false,
      turntable_favicons: true,
      auto_toggle_pip: false,
      open_links_in_glance: true,
      show_resource_contexts: true,
      disable_bookmark_shortcut: false,
      teletype_default_action: 'auto',
      completed_onboarding_examples: [],
      dismissed_onboarding_examples: false,
      acknowledged_editing_resource_files: false,

      /// Deprecated
      homescreen_link_cmdt: false,
      show_annotations_in_oasis: false,
      always_include_screenshot_in_chat: false,
      live_spaces: false,
      experimental_context_linking: false,
      experimental_context_linking_sidebar: false,
      experimental_notes_chat_sidebar: true,
      experimental_notes_chat_input: false,
      experimental_chat_web_search: true,
      experimental_note_inline_rewrite: false,
      auto_note_similarity_search: false,
      tab_bar_visible: true,
      enable_custom_prompts: true
    }
    setUserConfig(storedConfig as UserConfig, resolvedPath)
  }

  let changedConfig = false

  /*
    --- Migration for existing users to new config structure ---
  */
  if (storedConfig.settings.app_language === undefined) {
    storedConfig.settings.app_language = 'tr'
    changedConfig = true
  } else {
    const normalizedLang = normalizeAppLanguage(storedConfig.settings.app_language, 'tr')
    if (storedConfig.settings.app_language !== normalizedLang) {
      storedConfig.settings.app_language = normalizedLang
      changedConfig = true
    }
  }

  if (typeof storedConfig.settings.language_selected !== 'boolean') {
    storedConfig.settings.language_selected = true
    changedConfig = true
  }

  if (typeof storedConfig.settings.intro_completed !== 'boolean') {
    storedConfig.settings.intro_completed = true
    changedConfig = true
  }

  if (storedConfig.settings.app_style === undefined) {
    storedConfig.settings.app_style = 'light'
    changedConfig = true
  }

  if (typeof storedConfig.settings.app_theme !== 'string') {
    storedConfig.settings.app_theme = 'paper'
    changedConfig = true
  }

  if (typeof storedConfig.settings.custom_search_url !== 'string') {
    storedConfig.settings.custom_search_url = ''
    changedConfig = true
  }

  if (typeof storedConfig.settings.custom_search_name !== 'string') {
    storedConfig.settings.custom_search_name = ''
    changedConfig = true
  }

  if (
    storedConfig.settings.ai_provider !== 'default' &&
    storedConfig.settings.ai_provider !== 'gemini' &&
    storedConfig.settings.ai_provider !== 'openai-compatible'
  ) {
    storedConfig.settings.ai_provider = 'default'
    changedConfig = true
  }

  if (typeof storedConfig.settings.ai_openai_base_url !== 'string') {
    storedConfig.settings.ai_openai_base_url = ''
    changedConfig = true
  }

  if (typeof storedConfig.settings.ai_openai_model !== 'string') {
    storedConfig.settings.ai_openai_model = ''
    changedConfig = true
  }

  if (storedConfig.settings.onboarding === undefined) {
    storedConfig.settings.onboarding = {
      completed_welcome: false,
      completed_welcome_v2: false,
      completed_chat: false,
      completed_stuff: false,
      seen_demo_notebook: false
    }
    changedConfig = true
  }

  if (storedConfig.settings.adblockerEnabled === undefined) {
    storedConfig.settings.adblockerEnabled = true
    changedConfig = true
  }

  if (!Array.isArray(storedConfig.settings.adblock_allowlist)) {
    storedConfig.settings.adblock_allowlist = []
    changedConfig = true
  }

  if (storedConfig.settings.spellcheck_enabled === undefined) {
    storedConfig.settings.spellcheck_enabled = true
    changedConfig = true
  }

  if (storedConfig.settings.https_only_mode === undefined) {
    storedConfig.settings.https_only_mode = false
    changedConfig = true
  }

  for (const key of ['https_upgrade', 'phishing_protection', 'strip_tracking_params'] as const) {
    if (typeof storedConfig.settings[key] !== 'boolean') {
      storedConfig.settings[key] = true
      changedConfig = true
    }
  }

  if (typeof storedConfig.settings.use_system_proxy !== 'boolean') {
    storedConfig.settings.use_system_proxy = false
    changedConfig = true
  }

  if (!Array.isArray(storedConfig.settings.custom_search_bangs)) {
    storedConfig.settings.custom_search_bangs = []
    changedConfig = true
  }

  if (typeof storedConfig.settings.app_accent_color !== 'string') {
    storedConfig.settings.app_accent_color = ''
    changedConfig = true
  }

  if (
    typeof storedConfig.settings.app_font_preset !== 'string' ||
    !['default', 'serif', 'sans', 'mono'].includes(storedConfig.settings.app_font_preset)
  ) {
    storedConfig.settings.app_font_preset = 'default'
    changedConfig = true
  }

  if (
    typeof storedConfig.settings.reader_font_scale !== 'number' ||
    ![0.9, 1, 1.1, 1.25].includes(storedConfig.settings.reader_font_scale)
  ) {
    storedConfig.settings.reader_font_scale = 1
    changedConfig = true
  }

  if (!Array.isArray(storedConfig.settings.ai_profiles)) {
    storedConfig.settings.ai_profiles = []
    changedConfig = true
  }

  if (typeof storedConfig.settings.ai_active_profile_id !== 'string') {
    storedConfig.settings.ai_active_profile_id = ''
    changedConfig = true
  }

  // Search suggestions used to be always on (and fell back to Google for engines
  // without their own); they are opt-in now, for existing users too.
  if (typeof storedConfig.settings.search_suggestions !== 'boolean') {
    storedConfig.settings.search_suggestions = false
    changedConfig = true
  }

  if (typeof storedConfig.settings.memory_saver !== 'boolean') {
    storedConfig.settings.memory_saver = false
    changedConfig = true
  }

  if (
    typeof storedConfig.settings.tab_sleep_minutes !== 'number' ||
    ![0, 15, 30, 60].includes(storedConfig.settings.tab_sleep_minutes)
  ) {
    storedConfig.settings.tab_sleep_minutes = 30
    changedConfig = true
  }

  if (!Array.isArray(storedConfig.settings.tab_sleep_allowlist)) {
    storedConfig.settings.tab_sleep_allowlist = []
    changedConfig = true
  }

  if (storedConfig.settings.historySwipeGesture === undefined) {
    storedConfig.settings.historySwipeGesture = false
    changedConfig = true
  }

  // Migrate experimental_mode to individual feature flags
  if (storedConfig.settings.experimental_mode) {
    storedConfig.settings.annotations_sidebar = true
    storedConfig.settings.experimental_mode = undefined
    changedConfig = true
  }

  if (storedConfig.settings.annotations_sidebar === undefined) {
    storedConfig.settings.annotations_sidebar = false
    changedConfig = true
  }

  if (storedConfig.settings.automatic_chat_prompt_generation === undefined) {
    storedConfig.settings.automatic_chat_prompt_generation = true
    changedConfig = true
  }

  if (storedConfig.settings.save_to_user_downloads === undefined) {
    storedConfig.settings.save_to_user_downloads = true
    changedConfig = true
  }

  if (storedConfig.settings.selected_model === undefined) {
    storedConfig.settings.selected_model = DEFAULT_AI_MODEL
  }

  if (
    storedConfig.settings.model_settings === undefined ||
    !Array.isArray(storedConfig.settings.model_settings)
  ) {
    storedConfig.settings.model_settings = []
  }

  if (storedConfig.settings.vision_image_tagging === undefined) {
    storedConfig.settings.vision_image_tagging = false
    changedConfig = true
  }
  if (storedConfig.settings.has_seen_hero_screen === undefined) {
    storedConfig.settings.has_seen_hero_screen = false
    changedConfig = true
  }
  if (storedConfig.settings.skipped_hero_screen === undefined) {
    storedConfig.settings.skipped_hero_screen = false
    changedConfig = true
  }

  if (storedConfig.settings.turntable_favicons === undefined) {
    storedConfig.settings.turntable_favicons = true
    changedConfig = true
  }
  if (storedConfig.settings.auto_toggle_pip === undefined) {
    storedConfig.settings.auto_toggle_pip = false
    changedConfig = true
  }

  if (storedConfig.settings.open_links_in_glance === undefined) {
    storedConfig.settings.open_links_in_glance = true
    changedConfig = true
  }

  if (storedConfig.settings.cleanup_filenames === undefined) {
    storedConfig.settings.cleanup_filenames = false
    changedConfig = true
  }

  if (storedConfig.settings.save_to_active_context === undefined) {
    storedConfig.settings.save_to_active_context = true
    changedConfig = true
  }

  if (storedConfig.settings.enable_custom_prompts === undefined) {
    storedConfig.settings.enable_custom_prompts = true
    changedConfig = true
  }

  if (storedConfig.settings?.tab_bar_visible === undefined) {
    storedConfig.settings.tab_bar_visible = true
    changedConfig = true
  }

  if (
    !storedConfig.settings?.site_zoom_levels ||
    typeof storedConfig.settings.site_zoom_levels !== 'object' ||
    Array.isArray(storedConfig.settings.site_zoom_levels)
  ) {
    storedConfig.settings.site_zoom_levels = {}
    changedConfig = true
  }

  if (storedConfig.settings?.disable_bookmark_shortcut === undefined) {
    storedConfig.settings.disable_bookmark_shortcut = false
    changedConfig = true
  }

  if (storedConfig.settings?.teletype_default_action === undefined) {
    storedConfig.settings.teletype_default_action = 'auto'
    changedConfig = true
  }

  if (storedConfig.settings?.completed_onboarding_examples === undefined) {
    storedConfig.settings.completed_onboarding_examples = []
    changedConfig = true
  }

  if (storedConfig.settings?.dismissed_onboarding_examples === undefined) {
    storedConfig.settings.dismissed_onboarding_examples = false
    changedConfig = true
  }

  if (storedConfig.settings?.acknowledged_editing_resource_files === undefined) {
    storedConfig.settings.acknowledged_editing_resource_files = false
    changedConfig = true
  }

  // "Migration" for late april settings cleanup
  if (storedConfig.settings.show_annotations_in_oasis === undefined) {
    storedConfig.settings.show_annotations_in_oasis = false
    changedConfig = true
  }
  if (storedConfig.settings.show_annotations_in_oasis === true) {
    storedConfig.settings.show_annotations_in_oasis = false
    changedConfig = true
  }
  if (storedConfig.settings.show_resource_contexts === undefined) {
    storedConfig.settings.show_resource_contexts = true
    changedConfig = true
  }
  if (storedConfig.settings.show_resource_contexts === false) {
    storedConfig.settings.show_resource_contexts = true
    changedConfig = true
  }
  if (storedConfig.settings.always_include_screenshot_in_chat === undefined) {
    storedConfig.settings.always_include_screenshot_in_chat = false
    changedConfig = true
  }
  if (storedConfig.settings.always_include_screenshot_in_chat === true) {
    storedConfig.settings.always_include_screenshot_in_chat = false
    changedConfig = true
  }
  if (storedConfig.settings.live_spaces === undefined) {
    storedConfig.settings.live_spaces = false
    changedConfig = true
  }
  if (storedConfig.settings.experimental_context_linking === undefined) {
    storedConfig.settings.experimental_context_linking = false
    changedConfig = true
  }
  if (storedConfig.settings.experimental_context_linking_sidebar === undefined) {
    storedConfig.settings.experimental_context_linking_sidebar = false
    changedConfig = true
  }
  if (storedConfig.settings.experimental_notes_chat_sidebar === undefined) {
    storedConfig.settings.experimental_notes_chat_sidebar = true
    changedConfig = true
  }
  if (storedConfig.settings.experimental_chat_web_search === undefined) {
    storedConfig.settings.experimental_chat_web_search = true
    changedConfig = true
  }
  if (storedConfig.settings.experimental_chat_web_search === false) {
    storedConfig.settings.experimental_chat_web_search = true
    changedConfig = true
  }
  if (storedConfig.settings.experimental_note_inline_rewrite === undefined) {
    storedConfig.settings.experimental_note_inline_rewrite = false
    changedConfig = true
  }
  if (storedConfig.settings.auto_note_similarity_search === undefined) {
    storedConfig.settings.auto_note_similarity_search = false
    changedConfig = true
  }
  if (storedConfig.settings.auto_note_similarity_search === true) {
    storedConfig.settings.auto_note_similarity_search = false
    changedConfig = true
  }

  // Workaround to fix the vision flag for the ClaudeSonnet model for existing users who have the model configured
  if (storedConfig.settings.model_settings.length > 0) {
    const configuredModel = storedConfig.settings.model_settings.find(
      (model) => model.id === BuiltInModelIDs.ClaudeSonnet
    )
    if (configuredModel) {
      const builtInModel = BUILT_IN_MODELS.find(
        (model) => model.id === BuiltInModelIDs.ClaudeSonnet
      )
      if (builtInModel && builtInModel.vision !== configuredModel.vision) {
        configuredModel.vision = builtInModel.vision
        changedConfig = true
      }
    }
  }

  if (storedConfig.settings.experimental_notes_chat_input === undefined) {
    storedConfig.settings.experimental_notes_chat_input = false
    changedConfig = true
  }

  if (changedConfig) {
    setUserConfig(storedConfig as UserConfig, resolvedPath)
  }

  userConfig = storedConfig as UserConfig
  setAppLanguage(userConfig.settings.app_language)
  return userConfig
}

export const setUserConfig = (config: UserConfig, configPath?: string): void => {
  userConfig = config
  if (config.settings?.app_language) {
    setAppLanguage(config.settings.app_language)
  }
  const dir = configPath || app?.getPath?.('userData')
  if (dir) {
    setConfig(dir, config, USER_CONFIG_NAME)
  }
}

export const updateUserConfigSettings = (settings: Partial<UserConfig['settings']>) => {
  const currentConfig = getUserConfig()
  const newConfig = { ...currentConfig, settings: { ...currentConfig.settings, ...settings } }
  setUserConfig(newConfig)
  return newConfig.settings
}

export const updateUserConfig = (config: Partial<UserConfig>) => {
  const currentConfig = getUserConfig()
  const newConfig = { ...currentConfig, ...config }
  setUserConfig(newConfig)
  return newConfig
}

let inMemoryPermissionConfig: PermissionCache | null = null

export const getPermissionConfig = (): PermissionCache => {
  if (!inMemoryPermissionConfig)
    inMemoryPermissionConfig = getConfig<PermissionCache>(
      app.getPath('userData'),
      PERMISSION_CONFIG_NAME
    ) as PermissionCache
  return inMemoryPermissionConfig
}

export const setPermissionConfig = (config: PermissionCache): void => {
  inMemoryPermissionConfig = config
  setConfig(app.getPath('userData'), config, PERMISSION_CONFIG_NAME)
}

export const updatePermissionConfig = (
  sessionId: string,
  origin: string,
  permission: string,
  decision: boolean
): PermissionCache => {
  const currentConfig = getPermissionConfig()
  if (!currentConfig[sessionId]) currentConfig[sessionId] = {}
  if (!currentConfig[sessionId][origin]) currentConfig[sessionId][origin] = {}
  currentConfig[sessionId][origin][permission] = decision

  setPermissionConfig(currentConfig)
  return currentConfig
}

export const removePermission = (
  sessionId: string,
  origin: string,
  permission: string
): PermissionCache => {
  const currentConfig = getPermissionConfig()

  if (currentConfig[sessionId]?.[origin]?.[permission] !== undefined) {
    delete currentConfig[sessionId][origin][permission]
    if (Object.keys(currentConfig[sessionId][origin]).length === 0)
      delete currentConfig[sessionId][origin]
    if (Object.keys(currentConfig[sessionId]).length === 0) delete currentConfig[sessionId]

    setPermissionConfig(currentConfig)
  }

  return currentConfig
}

export const clearSessionPermissions = (sessionId: string): PermissionCache => {
  const config = getPermissionConfig()
  delete config[sessionId]
  setPermissionConfig(config)
  return config
}

export const clearAllPermissions = (): PermissionCache => {
  setPermissionConfig({})
  return {}
}
