import { useSyncExternalStore } from 'react'

export type KaroxStartTab = 'dl' | 'dash'

const STORAGE_KEY = 'karox:start-tab'
const listeners = new Set<() => void>()

export function getKaroxStartTab(): KaroxStartTab {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dash' ? 'dash' : 'dl'
  } catch {
    return 'dl'
  }
}

export function setKaroxStartTab(tab: KaroxStartTab): void {
  try {
    localStorage.setItem(STORAGE_KEY, tab)
  } catch {
    // ignore storage failures
  }
  for (const l of listeners) l()
}

export function useKaroxStartTab(): [
  KaroxStartTab,
  (tab: KaroxStartTab) => void,
] {
  const value = useSyncExternalStore<KaroxStartTab>(
    (cb) => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    getKaroxStartTab,
    () => 'dl'
  )
  return [value, setKaroxStartTab]
}
