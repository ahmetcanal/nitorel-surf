import type { Model } from './ai.types'

export type DeskCustomShortcut = {
  id: string
  name: string
  url: string
  target: 'sidebar' | 'tab'
}

export type BookmarksBarMode = 'horizontal' | 'always' | 'off'

export type AppThemeId = 'paper' | 'snow' | 'sepia' | 'forest' | 'ocean' | 'nord' | 'midnight'

export type AppFontPreset = 'default' | 'serif' | 'sans' | 'mono'

export type AiProviderMode = 'default' | 'gemini' | 'openai-compatible'

export type AiCustomProfile = {
  id: string
  name: string
  baseUrl: string
  model: string
}

export type DeskCustomizationSettings = {
  show_greeting?: boolean
  show_nitorel_apps?: boolean
  visible_nitorel_apps?: {
    dump?: boolean
    marks?: boolean
    day?: boolean
  }
  show_capture?: boolean
  show_bookmarks?: boolean
  show_media?: boolean
  bookmarks_bar_mode?: BookmarksBarMode
  toolbar_reader_mode?: boolean
  toolbar_screenshot?: boolean
  toolbar_password_vault?: boolean
  toolbar_bookmarks_save?: boolean
  toolbar_extensions?: boolean
  toolbar_nito?: boolean
  toolbar_github?: boolean
  toolbar_feedcrumb?: boolean
  toolbar_marks_writings?: boolean
  toolbar_agenda?: boolean
  custom_shortcuts?: DeskCustomShortcut[]
}

export type UserConfig = {
  defaultBrowser: boolean
  initialized_tabs: boolean
  settings: UserSettings
  show_changelog: boolean
}

export type AppLanguage = 'tr' | 'en'

export type UserSettings = {
  app_language?: AppLanguage
  language_selected?: boolean
  intro_completed?: boolean
  embedding_model: 'english_small' | 'english_large' | 'multilingual_small' | 'multilingual_large'
  tabs_orientation: 'vertical' | 'horizontal'
  app_style: 'light' | 'dark' // Note intentionally used app_style as "app_theme" would be themes in the future?
  app_theme?: AppThemeId
  app_accent_color?: string
  app_font_preset?: AppFontPreset
  reader_font_scale?: number
  ai_provider?: AiProviderMode
  ai_openai_base_url?: string
  ai_openai_model?: string
  ai_profiles?: AiCustomProfile[]
  ai_active_profile_id?: string
  custom_search_url?: string
  custom_search_name?: string
  use_semantic_search: boolean
  save_to_user_downloads: boolean
  automatic_chat_prompt_generation: boolean
  adblockerEnabled: boolean
  adblock_allowlist?: string[]
  site_customizations?: Record<
    string,
    { css: string; js: string; cssEnabled: boolean; jsEnabled: boolean }
  >
  site_customizations_enabled?: boolean
  force_dark_enabled?: boolean
  force_dark_sites?: Record<string, boolean>
  shortcut_overrides?: Record<string, string>
  spellcheck_enabled?: boolean
  https_only_mode?: boolean
  /** Try http:// pages over HTTPS first, falling back to HTTP when HTTPS cannot load. */
  https_upgrade?: boolean
  /** Warn before opening pages and downloads on known phishing and malware hosts. */
  phishing_protection?: boolean
  /** Remove click and campaign tracking parameters (utm_*, fbclid…) from links. */
  strip_tracking_params?: boolean
  /** Linux: use the system proxy instead of connecting directly (applies after a restart). */
  use_system_proxy?: boolean
  password_autofill_enabled?: boolean
  external_password_cli?: 'off' | 'bw' | 'op'
  custom_search_bangs?: { shortcut: string; name: string; template: string }[]
  desk_customization?: DeskCustomizationSettings
  memory_saver?: boolean
  tab_sleep_minutes?: number
  tab_sleep_allowlist?: string[]
  historySwipeGesture: boolean
  has_seen_hero_screen: boolean
  skipped_hero_screen: boolean
  disable_bookmark_shortcut: boolean
  acknowledged_editing_resource_files: boolean

  // Experiments
  annotations_sidebar: boolean
  homescreen_link_cmdt: boolean
  cleanup_filenames: boolean
  save_to_active_context: boolean
  search_engine: string
  /**
   * Ask the search engine for suggestions while typing in the address bar. Off by
   * default: every keystroke would otherwise be sent to the search engine.
   */
  search_suggestions: boolean
  onboarding: {
    completed_welcome: boolean
    completed_welcome_v2: boolean
    completed_chat: boolean
    completed_stuff: boolean
    seen_demo_notebook: boolean
  }
  sync_base_url?: string
  sync_auth_token?: string
  selected_model: string
  model_settings: Model[]
  vision_image_tagging: boolean
  turntable_favicons: boolean
  auto_toggle_pip: boolean
  open_links_in_glance?: boolean
  enable_custom_prompts: boolean
  tab_bar_visible: boolean
  /** Per-origin persistent page zoom factors (e.g. { "https://example.com": 1.25 }). */
  site_zoom_levels?: Record<string, number>
  teletype_default_action: 'auto' | 'always_ask' | 'always_search'
  completed_onboarding_examples: string[]
  dismissed_onboarding_examples: boolean

  /**
   * @deprecated use individual feature flags instead
   * these only remain for typescript LSP
   */
  show_annotations_in_oasis: boolean
  /** @deprecated */
  show_resource_contexts: boolean
  /** @deprecated */
  always_include_screenshot_in_chat: boolean
  /** @deprecated */
  live_spaces: boolean
  /** @deprecated */
  experimental_context_linking: boolean
  /** @deprecated */
  experimental_context_linking_sidebar: boolean
  /** @deprecated */
  experimental_notes_chat_sidebar: boolean
  experimental_notes_chat_input: boolean
  /** @deprecated */
  experimental_chat_web_search: boolean
  /** @deprecated */
  experimental_note_inline_rewrite: boolean
  /** @deprecated */
  auto_note_similarity_search: boolean

  experimental_mode?: boolean
}

export const EXPERIMENTAL_NOTES_CHAT_SIDEBAR_PROBABILITY_EXISTING_USERS = 1
export const EXPERIMENTAL_NOTES_CHAT_SIDEBAR_PROBABILITY_NEW_USERS = 0.5
