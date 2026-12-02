/** The sections of Settings, each a tab. */
export const SETTINGS_TABS = ['details', 'links', 'account', 'emails'] as const

export type SettingsTab = (typeof SETTINGS_TABS)[number]

/**
 * What the Settings address says: the tab to open on. A summary email's
 * "Email settings" link names `emails`; with none, Settings opens on the
 * profile.
 */
export type SettingsAddress = {
  tab?: SettingsTab
}

const isTab = (value: string | null): value is SettingsTab =>
  (SETTINGS_TABS as readonly (string | null)[]).includes(value)

export const readSettingsAddress = (
  search: URLSearchParams,
): SettingsAddress => {
  const tab = search.get('tab')

  return isTab(tab) ? { tab } : {}
}

export const writeSettingsAddress = (address: SettingsAddress = {}) => {
  const search = new URLSearchParams()

  if (address.tab) {
    search.set('tab', address.tab)
  }

  return search
}
