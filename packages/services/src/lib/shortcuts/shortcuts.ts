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
    description: 'Hata Ayıklama Modunu Aç/Kapat',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.CLOSE_TAB]: {
    action: ShortcutActions.CLOSE_TAB,
    defaultCombo: 'CmdOrCtrl+W',
    description: 'Geçerli sekmeyi kapat',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.NEW_TAB]: {
    action: ShortcutActions.NEW_TAB,
    defaultCombo: 'CmdOrCtrl+T',
    description: 'Yeni sekme oluştur',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.EDIT_TAB_URL]: {
    action: ShortcutActions.EDIT_TAB_URL,
    defaultCombo: 'CmdOrCtrl+l',
    description: 'Sekme adresini düzenle',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.REOPEN_CLOSED_TAB]: {
    action: ShortcutActions.REOPEN_CLOSED_TAB,
    defaultCombo: 'CmdOrCtrl+Shift+T',
    description: 'Son kapatılan sekmeyi yeniden aç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.CLOSE_TELETYPE]: {
    action: ShortcutActions.CLOSE_TELETYPE,
    defaultCombo: 'Escape',
    description: 'Komut çubuğunu kapat',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.SWITCH_TO_TAB_1]: {
    action: ShortcutActions.SWITCH_TO_TAB_1,
    defaultCombo: 'CmdOrCtrl+1',
    description: '1. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_2]: {
    action: ShortcutActions.SWITCH_TO_TAB_2,
    defaultCombo: 'CmdOrCtrl+2',
    description: '2. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_3]: {
    action: ShortcutActions.SWITCH_TO_TAB_3,
    defaultCombo: 'CmdOrCtrl+3',
    description: '3. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_4]: {
    action: ShortcutActions.SWITCH_TO_TAB_4,
    defaultCombo: 'CmdOrCtrl+4',
    description: '4. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_5]: {
    action: ShortcutActions.SWITCH_TO_TAB_5,
    defaultCombo: 'CmdOrCtrl+5',
    description: '5. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_6]: {
    action: ShortcutActions.SWITCH_TO_TAB_6,
    defaultCombo: 'CmdOrCtrl+6',
    description: '6. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_7]: {
    action: ShortcutActions.SWITCH_TO_TAB_7,
    defaultCombo: 'CmdOrCtrl+7',
    description: '7. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_8]: {
    action: ShortcutActions.SWITCH_TO_TAB_8,
    defaultCombo: 'CmdOrCtrl+8',
    description: '8. sekmeye geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_TO_TAB_9]: {
    action: ShortcutActions.SWITCH_TO_TAB_9,
    defaultCombo: 'CmdOrCtrl+9',
    description: '9. sekmeye geç',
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
    description: 'Kenar Çubuğunu Aç/Kapat',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.TOGGLE_TAB_ORIENTATION]: {
    action: ShortcutActions.TOGGLE_TAB_ORIENTATION,
    defaultCombo: 'CmdOrCtrl+Shift+O',
    description: 'Sekme Yönünü Değiştir (Yatay/Dikey)',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.INCREASE_PAGE_ZOOM]: {
    action: ShortcutActions.INCREASE_PAGE_ZOOM,
    defaultCombo: 'CmdOrCtrl++',
    description: 'Sekmeyi Yakınlaştır',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.DECREASE_PAGE_ZOOM]: {
    action: ShortcutActions.DECREASE_PAGE_ZOOM,
    defaultCombo: 'CmdOrCtrl+-',
    description: 'Sekmeyi Uzaklaştır',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.RESET_PAGE_ZOOM]: {
    action: ShortcutActions.RESET_PAGE_ZOOM,
    defaultCombo: 'CmdOrCtrl+0',
    description: 'Sekme Yakınlaştırmasını Sıfırla',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_IN_PAGE]: {
    action: ShortcutActions.FIND_IN_PAGE,
    defaultCombo: 'CmdOrCtrl+F',
    description: 'Sayfada Bul',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.FIND_NEXT]: {
    action: ShortcutActions.FIND_NEXT,
    defaultCombo: 'CmdOrCtrl+G',
    description: 'Sonraki Eşleşme',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_PREVIOUS]: {
    action: ShortcutActions.FIND_PREVIOUS,
    defaultCombo: 'CmdOrCtrl+Shift+G',
    description: 'Önceki Eşleşme',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_NEXT_F3]: {
    action: ShortcutActions.FIND_NEXT_F3,
    defaultCombo: 'F3',
    description: 'Sonraki Eşleşme (F3)',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.FIND_PREVIOUS_F3]: {
    action: ShortcutActions.FIND_PREVIOUS_F3,
    defaultCombo: 'Shift+F3',
    description: 'Önceki Eşleşme (Shift+F3)',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.PRINT_PAGE]: {
    action: ShortcutActions.PRINT_PAGE,
    defaultCombo: 'CmdOrCtrl+P',
    description: 'Sayfayı Yazdır / PDF Kaydet',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.OPEN_HISTORY]: {
    action: ShortcutActions.OPEN_HISTORY,
    defaultCombo: 'CmdOrCtrl+Y',
    description: 'Tarama Geçmişi',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_DOWNLOADS]: {
    action: ShortcutActions.OPEN_DOWNLOADS,
    defaultCombo: 'CmdOrCtrl+J',
    description: 'İndirilenler',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_TAB_SEARCH]: {
    action: ShortcutActions.OPEN_TAB_SEARCH,
    defaultCombo: 'CmdOrCtrl+K',
    description: 'Sekmelerde ve Koleksiyonlarda Ara',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.NEW_INCOGNITO_WINDOW]: {
    action: ShortcutActions.NEW_INCOGNITO_WINDOW,
    defaultCombo: 'CmdOrCtrl+Shift+P',
    description: 'Yeni Gizli Pencere',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.TOGGLE_READER_MODE]: {
    action: ShortcutActions.TOGGLE_READER_MODE,
    defaultCombo: 'Alt+R',
    description: 'Okuyucu Modu',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_SCREENSHOT]: {
    action: ShortcutActions.OPEN_SCREENSHOT,
    defaultCombo: 'CmdOrCtrl+Shift+1',
    description: 'Ekran Görüntüsü Al',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_SHORTCUTS]: {
    action: ShortcutActions.OPEN_SHORTCUTS,
    defaultCombo: 'F1',
    description: 'Klavye Kısayolları',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_READING_LIST]: {
    action: ShortcutActions.OPEN_READING_LIST,
    defaultCombo: 'CmdOrCtrl+Shift+B',
    description: 'Okuma Listesi ve Kalıcı Vurgular',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.OPEN_COMMAND_PALETTE]: {
    action: ShortcutActions.OPEN_COMMAND_PALETTE,
    defaultCombo: 'CmdOrCtrl+Shift+K',
    description: 'Komut Paleti',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.TOGGLE_COMPACT_MODE]: {
    action: ShortcutActions.TOGGLE_COMPACT_MODE,
    defaultCombo: 'CmdOrCtrl+Alt+C',
    description: 'Kompakt / Odak Modu Aç/Kapat',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.TOGGLE_SPLIT_VIEW]: {
    action: ShortcutActions.TOGGLE_SPLIT_VIEW,
    defaultCombo: 'CmdOrCtrl+Alt+V',
    description: 'Yan Yana Böl (Split View) Aç/Kapat',
    priority: ShortcutPriority.High
  },
  [ShortcutActions.SWITCH_WORKSPACE_1]: {
    action: ShortcutActions.SWITCH_WORKSPACE_1,
    defaultCombo: 'CmdOrCtrl+Alt+1',
    description: '1. Çalışma Alanına Geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_WORKSPACE_2]: {
    action: ShortcutActions.SWITCH_WORKSPACE_2,
    defaultCombo: 'CmdOrCtrl+Alt+2',
    description: '2. Çalışma Alanına Geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_WORKSPACE_3]: {
    action: ShortcutActions.SWITCH_WORKSPACE_3,
    defaultCombo: 'CmdOrCtrl+Alt+3',
    description: '3. Çalışma Alanına Geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.SWITCH_WORKSPACE_4]: {
    action: ShortcutActions.SWITCH_WORKSPACE_4,
    defaultCombo: 'CmdOrCtrl+Alt+4',
    description: '4. Çalışma Alanına Geç',
    priority: ShortcutPriority.Normal
  },
  [ShortcutActions.AUTOFILL_PASSWORD]: {
    action: ShortcutActions.AUTOFILL_PASSWORD,
    defaultCombo: 'CmdOrCtrl+Shift+L',
    description: 'Şifre Doldur (Yerleşik Kasa)',
    priority: ShortcutPriority.High
  }
} as const
