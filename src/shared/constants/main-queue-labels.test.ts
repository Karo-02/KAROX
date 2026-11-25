import { I18N_RESOURCES } from '@shared/i18n-resources'
import { describe, expect, it } from 'vitest'
import { SUPPORTED_LOCALE_CODES } from './locales'
import { isMainQueueLabel, MAIN_QUEUE_LABELS } from './main-queue-labels'

describe('MAIN_QUEUE_LABELS', () => {
  it('matches queues.main in every shipped locale', () => {
    const fromLocales = Object.fromEntries(
      SUPPORTED_LOCALE_CODES.map((locale) => [
        locale,
        I18N_RESOURCES[locale].translation.queues.main,
      ])
    )
    expect(MAIN_QUEUE_LABELS).toEqual(fromLocales)
  })
})

describe('isMainQueueLabel', () => {
  it('matches every locale’s label regardless of case, padding, and width', () => {
    for (const label of Object.values(MAIN_QUEUE_LABELS)) {
      expect(isMainQueueLabel(label)).toBe(true)
      expect(isMainQueueLabel(`  ${label.toUpperCase()} `)).toBe(true)
    }
    expect(isMainQueueLabel('Ｍａｉｎ　Ｑｕｅｕｅ')).toBe(true)
    expect(isMainQueueLabel('Coada principală')).toBe(true)
  })

  it('leaves other names free', () => {
    for (const name of ['Main', 'Main queue 2', 'Queue', 'main-queue']) {
      expect(isMainQueueLabel(name)).toBe(false)
    }
  })
})
