import { pickLang } from '@deta/utils/i18n'
import { type ShortcutDefinition, ShortcutPriority } from './shortcutsManager'

// Define all available shortcuts in the app
export enum ShortcutActions {
  TOGGLE_DEBUG_MODE = 'TOGGLE_DEBUG_MODE',
  CLOSE_TAB = 'CLOSE_TAB',
  NEW_TAB = 'NEW_TAB',
  EDIT_TAB_URL = 'EDIT_TAB_URL',
  REOPEN_CLOSED_TAB = 'REOPEN_CLOSED_TAB',
  CLOSE_TELETYPE = 'CLOSE_TELETYPE',
  SWITCH_TO_TAB_1 = 'SWITCH_TO_TAB_1',
  SWITCH_TO_TAB_2 = 'SWITCH_TO_TAB_2',
  SWITCH_TO_TAB_3 = 'SWITCH_TO_TAB_3',
  SWITCH_TO_TAB_4 = 'SWITCH_TO_TAB_4',
  SWITCH_TO_TAB_5 = 'SWITCH_TO_TAB_5',
  SWITCH_TO_TAB_6 = 'SWITCH_TO_TAB_6',
  SWITCH_TO_TAB_7 = 'SWITCH_TO_TAB_7',
  SWITCH_TO_TAB_8 = 'SWITCH_TO_TAB_8',
  SWITCH_TO_TAB_9 = 'SWITCH_TO_TAB_9',
  //SWITCH_TO_LAST_TAB = 'SWITCH_TO_LAST_TAB',
  TOGGLE_SIDEBAR = 'TOGGLE_SIDEBAR',
  TOGGLE_TAB_ORIENTATION = 'TOGGLE_TAB_ORIENTATION',
  INCREASE_PAGE_ZOOM = 'INCREASE_PAGE_ZOOM',
  DECREASE_PAGE_ZOOM = 'DECREASE_PAGE_ZOOM',
  RESET_PAGE_ZOOM = 'RESET_PAGE_ZOOM',
  FIND_IN_PAGE = 'FIND_IN_PAGE',
  FIND_NEXT = 'FIND_NEXT',
  FIND_PREVIOUS = 'FIND_PREVIOUS',
  FIND_NEXT_F3 = 'FIND_NEXT_F3',
  FIND_PREVIOUS_F3 = 'FIND_PREVIOUS_F3',
  PRINT_PAGE = 'PRINT_PAGE',
  OPEN_HISTORY = 'OPEN_HISTORY',
  OPEN_DOWNLOADS = 'OPEN_DOWNLOADS',
  OPEN_TAB_SEARCH = 'OPEN_TAB_SEARCH',
  NEW_INCOGNITO_WINDOW = 'NEW_INCOGNITO_WINDOW',
  TOGGLE_READER_MODE = 'TOGGLE_READER_MODE',
  OPEN_SCREENSHOT = 'OPEN_SCREENSHOT',
  OPEN_SHORTCUTS = 'OPEN_SHORTCUTS',
  OPEN_READING_LIST = 'OPEN_READING_LIST',
  OPEN_COMMAND_PALETTE = 'OPEN_COMMAND_PALETTE',
  TOGGLE_COMPACT_MODE = 'TOGGLE_COMPACT_MODE',
  TOGGLE_SPLIT_VIEW = 'TOGGLE_SPLIT_VIEW',
  SWITCH_WORKSPACE_1 = 'SWITCH_WORKSPACE_1',
  SWITCH_WORKSPACE_2 = 'SWITCH_WORKSPACE_2',
  SWITCH_WORKSPACE_3 = 'SWITCH_WORKSPACE_3',
  SWITCH_WORKSPACE_4 = 'SWITCH_WORKSPACE_4',
  AUTOFILL_PASSWORD = 'AUTOFILL_PASSWORD'
}

// Default shortcut definitions
export const defaultShortcuts: Record<ShortcutActions, ShortcutDefinition<ShortcutActions>> = {
  [ShortcutActions.TOGGLE_DEBUG_MODE]: {
    action: ShortcutActions.TOGGLE_DEBUG_MODE,
    defaultCombo: 'CmdOrCtrl+Alt+Shift+D',
    get description(): string {
      return pickLang('Hata Ayıklama Modunu Aç/Kapat', 'Toggle Debug Mode')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.CLOSE_TAB]: {
    action: ShortcutActions.CLOSE_TAB,
    defaultCombo: 'CmdOrCtrl+W',
    get description(): string {
      return pickLang('Geçerli sekmeyi kapat', 'Close current tab')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.NEW_TAB]: {
    action: ShortcutActions.NEW_TAB,
    defaultCombo: 'CmdOrCtrl+T',
    get description(): string {
      return pickLang('Yeni sekme oluştur', 'Create new tab')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.EDIT_TAB_URL]: {
    action: ShortcutActions.EDIT_TAB_URL,
    defaultCombo: 'CmdOrCtrl+l',
    get description(): string {
      return pickLang('Sekme adresini düzenle', 'Edit tab URL')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.REOPEN_CLOSED_TAB]: {
    action: ShortcutActions.REOPEN_CLOSED_TAB,
    defaultCombo: 'CmdOrCtrl+Shift+T',
    get description(): string {
      return pickLang('Son kapatılan sekmeyi yeniden aç', 'Reopen last closed tab')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.CLOSE_TELETYPE]: {
    action: ShortcutActions.CLOSE_TELETYPE,
    defaultCombo: 'Escape',
    get description(): string {
      return pickLang('Komut çubuğunu kapat', 'Close command bar')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.SWITCH_TO_TAB_1]: {
    action: ShortcutActions.SWITCH_TO_TAB_1,
    defaultCombo: 'CmdOrCtrl+1',
    get description(): string {
      return pickLang('1. sekmeye geç', 'Switch to tab 1')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_2]: {
    action: ShortcutActions.SWITCH_TO_TAB_2,
    defaultCombo: 'CmdOrCtrl+2',
    get description(): string {
      return pickLang('2. sekmeye geç', 'Switch to tab 2')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_3]: {
    action: ShortcutActions.SWITCH_TO_TAB_3,
    defaultCombo: 'CmdOrCtrl+3',
    get description(): string {
      return pickLang('3. sekmeye geç', 'Switch to tab 3')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_4]: {
    action: ShortcutActions.SWITCH_TO_TAB_4,
    defaultCombo: 'CmdOrCtrl+4',
    get description(): string {
      return pickLang('4. sekmeye geç', 'Switch to tab 4')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_5]: {
    action: ShortcutActions.SWITCH_TO_TAB_5,
    defaultCombo: 'CmdOrCtrl+5',
    get description(): string {
      return pickLang('5. sekmeye geç', 'Switch to tab 5')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_6]: {
    action: ShortcutActions.SWITCH_TO_TAB_6,
    defaultCombo: 'CmdOrCtrl+6',
    get description(): string {
      return pickLang('6. sekmeye geç', 'Switch to tab 6')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_7]: {
    action: ShortcutActions.SWITCH_TO_TAB_7,
    defaultCombo: 'CmdOrCtrl+7',
    get description(): string {
      return pickLang('7. sekmeye geç', 'Switch to tab 7')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_8]: {
    action: ShortcutActions.SWITCH_TO_TAB_8,
    defaultCombo: 'CmdOrCtrl+8',
    get description(): string {
      return pickLang('8. sekmeye geç', 'Switch to tab 8')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_9]: {
    action: ShortcutActions.SWITCH_TO_TAB_9,
    defaultCombo: 'CmdOrCtrl+9',
    get description(): string {
      return pickLang('9. sekmeye geç', 'Switch to tab 9')
    },
    priority: ShortcutPriority.Normal
  },
  //[ShortcutActions.SWITCH_TO_LAST_TAB]: {
  //  action: ShortcutActions.SWITCH_TO_LAST_TAB,
  //  defaultCombo: 'CmdOrCtrl+0',
  //  description: 'Switch to last tab',
  //  priority: ShortcutPriority.Normal
  //},
  [ShortcutActions.TOGGLE_SIDEBAR]: {
    action: ShortcutActions.TOGGLE_SIDEBAR,
    defaultCombo: 'CmdOrCtrl+E',
    get description(): string {
      return pickLang('Kenar Çubuğunu Aç/Kapat', 'Toggle Sidebar')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.TOGGLE_TAB_ORIENTATION]: {
    action: ShortcutActions.TOGGLE_TAB_ORIENTATION,
    defaultCombo: 'CmdOrCtrl+Shift+O',
    get description(): string {
      return pickLang(
        'Sekme Yönünü Değiştir (Yatay/Dikey)',
        'Toggle Tab Orientation (Horizontal/Vertical)'
      )
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.INCREASE_PAGE_ZOOM]: {
    action: ShortcutActions.INCREASE_PAGE_ZOOM,
    defaultCombo: 'CmdOrCtrl++',
    get description(): string {
      return pickLang('Sekmeyi Yakınlaştır', 'Zoom In')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.DECREASE_PAGE_ZOOM]: {
    action: ShortcutActions.DECREASE_PAGE_ZOOM,
    defaultCombo: 'CmdOrCtrl+-',
    get description(): string {
      return pickLang('Sekmeyi Uzaklaştır', 'Zoom Out')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.RESET_PAGE_ZOOM]: {
    action: ShortcutActions.RESET_PAGE_ZOOM,
    defaultCombo: 'CmdOrCtrl+0',
    get description(): string {
      return pickLang('Sekme Yakınlaştırmasını Sıfırla', 'Reset Page Zoom')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_IN_PAGE]: {
    action: ShortcutActions.FIND_IN_PAGE,
    defaultCombo: 'CmdOrCtrl+F',
    get description(): string {
      return pickLang('Sayfada Bul', 'Find in Page')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.FIND_NEXT]: {
    action: ShortcutActions.FIND_NEXT,
    defaultCombo: 'CmdOrCtrl+G',
    get description(): string {
      return pickLang('Sonraki Eşleşme', 'Next Match')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_PREVIOUS]: {
    action: ShortcutActions.FIND_PREVIOUS,
    defaultCombo: 'CmdOrCtrl+Shift+G',
    get description(): string {
      return pickLang('Önceki Eşleşme', 'Previous Match')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_NEXT_F3]: {
    action: ShortcutActions.FIND_NEXT_F3,
    defaultCombo: 'F3',
    get description(): string {
      return pickLang('Sonraki Eşleşme (F3)', 'Next Match (F3)')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_PREVIOUS_F3]: {
    action: ShortcutActions.FIND_PREVIOUS_F3,
    defaultCombo: 'Shift+F3',
    get description(): string {
      return pickLang('Önceki Eşleşme (Shift+F3)', 'Previous Match (Shift+F3)')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.PRINT_PAGE]: {
    action: ShortcutActions.PRINT_PAGE,
    defaultCombo: 'CmdOrCtrl+P',
    get description(): string {
      return pickLang('Sayfayı Yazdır / PDF Kaydet', 'Print Page / Save as PDF')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.OPEN_HISTORY]: {
    action: ShortcutActions.OPEN_HISTORY,
    defaultCombo: 'CmdOrCtrl+Y',
    get description(): string {
      return pickLang('Tarama Geçmişi', 'Browsing History')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_DOWNLOADS]: {
    action: ShortcutActions.OPEN_DOWNLOADS,
    defaultCombo: 'CmdOrCtrl+J',
    get description(): string {
      return pickLang('İndirilenler', 'Downloads')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_TAB_SEARCH]: {
    action: ShortcutActions.OPEN_TAB_SEARCH,
    defaultCombo: 'CmdOrCtrl+K',
    get description(): string {
      return pickLang('Sekmelerde ve Koleksiyonlarda Ara', 'Search Tabs and Collections')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.NEW_INCOGNITO_WINDOW]: {
    action: ShortcutActions.NEW_INCOGNITO_WINDOW,
    defaultCombo: 'CmdOrCtrl+Shift+P',
    get description(): string {
      return pickLang('Yeni Gizli Pencere', 'New Incognito Window')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.TOGGLE_READER_MODE]: {
    action: ShortcutActions.TOGGLE_READER_MODE,
    defaultCombo: 'Alt+R',
    get description(): string {
      return pickLang('Okuyucu Modu', 'Reader Mode')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_SCREENSHOT]: {
    action: ShortcutActions.OPEN_SCREENSHOT,
    defaultCombo: 'CmdOrCtrl+Shift+1',
    get description(): string {
      return pickLang('Ekran Görüntüsü Al', 'Take Screenshot')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_SHORTCUTS]: {
    action: ShortcutActions.OPEN_SHORTCUTS,
    defaultCombo: 'F1',
    get description(): string {
      return pickLang('Klavye Kısayolları', 'Keyboard Shortcuts')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_READING_LIST]: {
    action: ShortcutActions.OPEN_READING_LIST,
    defaultCombo: 'CmdOrCtrl+Shift+B',
    get description(): string {
      return pickLang('Okuma Listesi ve Kalıcı Vurgular', 'Reading List & Saved Highlights')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_COMMAND_PALETTE]: {
    action: ShortcutActions.OPEN_COMMAND_PALETTE,
    defaultCombo: 'CmdOrCtrl+Shift+K',
    get description(): string {
      return pickLang('Komut Paleti', 'Command Palette')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.TOGGLE_COMPACT_MODE]: {
    action: ShortcutActions.TOGGLE_COMPACT_MODE,
    defaultCombo: 'CmdOrCtrl+Alt+C',
    get description(): string {
      return pickLang('Kompakt / Odak Modu Aç/Kapat', 'Toggle Compact / Focus Mode')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.TOGGLE_SPLIT_VIEW]: {
    action: ShortcutActions.TOGGLE_SPLIT_VIEW,
    defaultCombo: 'CmdOrCtrl+Alt+V',
    get description(): string {
      return pickLang('Yan Yana Böl (Split View) Aç/Kapat', 'Toggle Split View')
    },
    priority: ShortcutPriority.High
  },
  [ShortcutActions.SWITCH_WORKSPACE_1]: {
    action: ShortcutActions.SWITCH_WORKSPACE_1,
    defaultCombo: 'CmdOrCtrl+Alt+1',
    get description(): string {
      return pickLang('1. Çalışma Alanına Geç', 'Switch to Workspace 1')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_WORKSPACE_2]: {
    action: ShortcutActions.SWITCH_WORKSPACE_2,
    defaultCombo: 'CmdOrCtrl+Alt+2',
    get description(): string {
      return pickLang('2. Çalışma Alanına Geç', 'Switch to Workspace 2')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_WORKSPACE_3]: {
    action: ShortcutActions.SWITCH_WORKSPACE_3,
    defaultCombo: 'CmdOrCtrl+Alt+3',
    get description(): string {
      return pickLang('3. Çalışma Alanına Geç', 'Switch to Workspace 3')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_WORKSPACE_4]: {
    action: ShortcutActions.SWITCH_WORKSPACE_4,
    defaultCombo: 'CmdOrCtrl+Alt+4',
    get description(): string {
      return pickLang('4. Çalışma Alanına Geç', 'Switch to Workspace 4')
    },
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.AUTOFILL_PASSWORD]: {
    action: ShortcutActions.AUTOFILL_PASSWORD,
    defaultCombo: 'CmdOrCtrl+Shift+L',
    get description(): string {
      return pickLang('Şifre Doldur (Yerleşik Kasa)', 'Autofill Password (Built-in Vault)')
    },
    priority: ShortcutPriority.High
  }
}
