import type { SupportedLocale } from './locales'

/**
 * The Main queue's label (`queues.main`) in every shipped locale. The Main
 * queue stores no name and the renderer shows this label, so no other queue
 * may take it: two queues would look the same in a list. Kept as data here
 * so core can validate names without loading locale resources;
 * `main-queue-labels.test.ts` fails when a locale's label changes without
 * this table.
 */
export const MAIN_QUEUE_LABELS = {
  ar: 'قائمة الانتظار الرئيسية',
  bg: 'Основна опашка',
  ca: 'Cua principal',
  de: 'Hauptwarteschlange',
  el: 'Κύρια ουρά',
  'en-US': 'Main queue',
  es: 'Cola principal',
  fa: 'صف اصلی',
  fr: 'File principale',
  hu: 'Fő sor',
  id: 'Antrean utama',
  it: 'Coda principale',
  ja: 'メインキュー',
  ko: '기본 대기열',
  nb: 'Hovedkø',
  nl: 'Hoofdwachtrij',
  pl: 'Kolejka główna',
  'pt-BR': 'Fila principal',
  ro: 'Coada principală',
  ru: 'Основная очередь',
  th: 'คิวหลัก',
  tr: 'Ana kuyruk',
  uk: 'Основна черга',
  vi: 'Hàng đợi chính',
  'zh-CN': '主队列',
  'zh-TW': '主佇列',
} as const satisfies Record<SupportedLocale, string>

/**
 * Compares queue names: NFKC-normalized, trimmed, and case-folded without a
 * locale, so full-width, composed, and differently cased spellings match.
 */
export function queueNameKey(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase().normalize('NFKC')
}

const RESERVED_KEYS: ReadonlySet<string> = new Set(
  Object.values(MAIN_QUEUE_LABELS).map(queueNameKey)
)

/** Whether `name` is the Main queue's label in any shipped locale. */
export function isMainQueueLabel(name: string): boolean {
  return RESERVED_KEYS.has(queueNameKey(name))
}
