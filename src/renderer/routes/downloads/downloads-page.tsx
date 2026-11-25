import {
  KaroxIcon,
  type KaroxIconName,
} from '@renderer/components/karox/karox-icon'
import {
  SegmentedBar,
  statusToTone,
} from '@renderer/components/karox/segmented-bar'
import {
  useQueueDisplayName,
  useQueueEntryMap,
  useQueues,
} from '@renderer/hooks/use-queues'
import { useTaskList } from '@renderer/hooks/use-task-list'
import { openAddTaskDialog } from '@renderer/lib/open-add-task-dialog'
import { invokeQueueCommand } from '@renderer/lib/queue-commands'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { Commands } from '@shared/protocol/commands'
import { Queries } from '@shared/protocol/queries'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import { type DownloadTask, TaskStatus, TaskType } from '@shared/types/task'
import { formatBytes, formatSpeed } from '@shared/utils/format-bytes'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { TaskStatusDialog } from './task-status-dialog'

type CategoryKey =
  | 'all'
  | 'unf'
  | 'fin'
  | 'compressed'
  | 'documents'
  | 'music'
  | 'programs'
  | 'video'
  | 'torrents'
  | `queue:${string}`

const EXT_GROUPS: Record<
  'compressed' | 'documents' | 'music' | 'programs' | 'video',
  Set<string>
> = {
  compressed: new Set(['zip', 'rar', '7z', 'gz', 'tar', 'bz2', 'xz', 'tgz']),
  documents: new Set([
    'pdf',
    'doc',
    'docx',
    'xls',
    'xlsx',
    'ppt',
    'pptx',
    'epub',
    'txt',
    'md',
    'csv',
  ]),
  music: new Set(['mp3', 'flac', 'm4a', 'wav', 'ogg', 'aac', 'wma', 'opus']),
  programs: new Set([
    'exe',
    'msi',
    'iso',
    'dmg',
    'apk',
    'deb',
    'rpm',
    'appimage',
    'pkg',
    'img',
  ]),
  video: new Set(['mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'm4v']),
}

function getFileExtension(task: DownloadTask): string {
  if (task.type === TaskType.Bt || task.type === TaskType.Magnet) return 'BT'
  const name = task.finalName || task.filename || task.name || ''
  const dot = name.lastIndexOf('.')
  if (dot > 0 && dot < name.length - 1) {
    return name.slice(dot + 1, dot + 5).toUpperCase()
  }
  return task.type.toUpperCase().slice(0, 4)
}

function getTaskFileCategory(
  task: DownloadTask
):
  | 'compressed'
  | 'documents'
  | 'music'
  | 'programs'
  | 'video'
  | 'torrents'
  | null {
  if (task.type === TaskType.Bt || task.type === TaskType.Magnet) {
    return 'torrents'
  }
  const name = (
    task.finalName ||
    task.filename ||
    task.name ||
    ''
  ).toLowerCase()
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1) : ''
  for (const [key, set] of Object.entries(EXT_GROUPS) as Array<
    ['compressed' | 'documents' | 'music' | 'programs' | 'video', Set<string>]
  >) {
    if (set.has(ext)) return key
  }
  return null
}

function formatEta(remainingBytes: number, speed: number): string {
  if (speed <= 0 || remainingBytes <= 0) return ''
  const sec = Math.ceil(remainingBytes / speed)
  if (sec < 60) return `${sec} s`
  const min = Math.floor(sec / 60)
  const rem = sec % 60
  if (min < 60) return rem > 0 ? `${min} min ${rem} s` : `${min} min`
  const hr = Math.floor(min / 60)
  const remMin = min % 60
  return `${hr} h ${remMin} min`
}

function statusTagClass(status: TaskStatus, isQueueWaiting: boolean): string {
  if (isQueueWaiting) return 'kx-t-queued'
  switch (status) {
    case TaskStatus.Downloading:
    case TaskStatus.FetchingMetadata:
    case TaskStatus.Finalizing:
      return 'kx-t-run'
    case TaskStatus.Completed:
      return 'kx-t-done'
    case TaskStatus.Seeding:
      return 'kx-t-seed'
    case TaskStatus.Error:
      return 'kx-t-error'
    case TaskStatus.Queued:
      return 'kx-t-queued'
    default:
      return ''
  }
}

function statusLabelText(
  task: DownloadTask,
  queueName: string,
  isQueueWaiting: boolean
): string {
  if (isQueueWaiting) return `Waiting in ${queueName}`
  switch (task.status) {
    case TaskStatus.Downloading:
      return 'Downloading'
    case TaskStatus.Paused:
      return 'Paused'
    case TaskStatus.Error:
      return task.errorMessage ? task.errorMessage.slice(0, 28) : 'Failed'
    case TaskStatus.Queued:
      return `Waiting in ${queueName}`
    case TaskStatus.Seeding:
      return 'Seeding'
    case TaskStatus.Completed:
      return 'Complete'
    case TaskStatus.FetchingMetadata:
      return 'Fetching metadata'
    case TaskStatus.Finalizing:
      return 'Finalizing'
    default:
      return task.status
  }
}

function hashSeed(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0
  }
  return Math.abs(h % 97) + 1
}

function queueIconForId(id: string, icon?: string): KaroxIconName {
  if (icon === 'moon' || id.toLowerCase().includes('night')) return 'moon'
  if (icon === 'bolt' || id === MAIN_QUEUE_ID) return 'bolt'
  if (icon === 'calendar') return 'cal'
  if (icon === 'archive') return 'archive'
  if (icon === 'gauge') return 'gauge'
  return 'inbox'
}

function shortQueueLabel(name: string): string {
  const trimmed = name.trim()
  if (trimmed.toLowerCase().endsWith(' queue') && trimmed.length > 6) {
    return trimmed.slice(0, -6).trim()
  }
  return trimmed || 'Main'
}

export function DownloadsPage() {
  const { tasks } = useTaskList()
  const { queues, refresh: refreshQueues } = useQueues()
  const entryMap = useQueueEntryMap()
  const displayName = useQueueDisplayName()
  const [searchParams] = useSearchParams()

  const [category, setCategory] = useState<CategoryKey>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [statusDialogOpen, setStatusDialogOpen] = useState(false)
  const [defaultDrive, setDefaultDrive] = useState('D:')
  const [queuePending, setQueuePending] = useState(false)
  const [clearingCompleted, setClearingCompleted] = useState(false)
  const [openQueueMenu, setOpenQueueMenu] = useState<'start' | 'pause' | null>(
    null
  )
  const [menuAlign, setMenuAlign] = useState<'left' | 'right'>('right')
  const queueMenuContainerRef = useRef<HTMLDivElement | null>(null)

  const handleToggleQueueMenu = (
    type: 'start' | 'pause',
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (openQueueMenu === type) {
      setOpenQueueMenu(null)
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.left < 360) {
      setMenuAlign('left')
    } else {
      setMenuAlign('right')
    }
    setOpenQueueMenu(type)
  }

  useEffect(() => {
    if (!openQueueMenu) return
    const handlePointerDown = (event: MouseEvent) => {
      if (
        queueMenuContainerRef.current &&
        !queueMenuContainerRef.current.contains(event.target as Node)
      ) {
        setOpenQueueMenu(null)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenQueueMenu(null)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [openQueueMenu])

  const searchQuery = (searchParams.get('q') ?? '').trim().toLowerCase()
  const deepTaskId = searchParams.get('task')

  useEffect(() => {
    if (deepTaskId) {
      setSelectedId(deepTaskId)
      setStatusDialogOpen(true)
    }
  }, [deepTaskId])

  useEffect(() => {
    void transport
      .invoke(Queries.GetSettings)
      .then((res: unknown) => {
        const dir = (res as { app?: { defaultSaveDir?: string } })?.app
          ?.defaultSaveDir
        if (typeof dir === 'string' && /^[A-Za-z]:/.test(dir)) {
          setDefaultDrive(dir.slice(0, 2).toUpperCase())
        }
      })
      .catch(() => {})
  }, [])

  const queueNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const q of queues) {
      map.set(q.id, displayName(q))
    }
    return map
  }, [queues, displayName])

  const getTaskQueueId = useCallback(
    (task: DownloadTask): string => {
      return entryMap.get(task.id)?.queueId ?? MAIN_QUEUE_ID
    },
    [entryMap]
  )

  const getTaskQueueName = (task: DownloadTask): string => {
    const qid = getTaskQueueId(task)
    return queueNameById.get(qid) ?? 'Main queue'
  }

  const matchesCategory = useCallback(
    (task: DownloadTask, cat: CategoryKey): boolean => {
      if (cat === 'all') return true
      if (cat === 'unf') {
        return (
          task.status === TaskStatus.Downloading ||
          task.status === TaskStatus.Paused ||
          task.status === TaskStatus.Error ||
          task.status === TaskStatus.Queued ||
          task.status === TaskStatus.FetchingMetadata ||
          task.status === TaskStatus.Finalizing
        )
      }
      if (cat === 'fin') {
        return (
          task.status === TaskStatus.Completed ||
          task.status === TaskStatus.Seeding
        )
      }
      if (cat.startsWith('queue:')) {
        return getTaskQueueId(task) === cat.slice('queue:'.length)
      }
      return getTaskFileCategory(task) === cat
    },
    [getTaskQueueId]
  )

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (!matchesCategory(task, category)) return false
      if (!searchQuery) return true
      return (
        task.name.toLowerCase().includes(searchQuery) ||
        (task.finalName ?? '').toLowerCase().includes(searchQuery)
      )
    })
  }, [tasks, category, searchQuery, matchesCategory])

  const selectedTask = useMemo(() => {
    if (selectedId) {
      const found = tasks.find((t) => t.id === selectedId)
      if (found) return found
    }
    return filteredTasks[0] ?? null
  }, [selectedId, tasks, filteredTasks])

  const activeCategoryTitle = useMemo(() => {
    const labels: Record<string, string> = {
      all: 'All downloads',
      unf: 'Unfinished',
      fin: 'Finished',
      compressed: 'Compressed',
      documents: 'Documents',
      music: 'Music',
      programs: 'Programs',
      video: 'Video',
      torrents: 'Torrents',
    }
    if (category.startsWith('queue:')) {
      const qid = category.slice('queue:'.length)
      return queueNameById.get(qid) ?? 'Queue'
    }
    return labels[category] ?? 'All downloads'
  }, [category, queueNameById])

  const activeQueueView = useMemo(() => {
    if (category.startsWith('queue:')) {
      const qid = category.slice('queue:'.length)
      return queues.find((q) => q.id === qid) ?? queues[0]
    }
    return queues.find((q) => q.id === MAIN_QUEUE_ID) ?? queues[0]
  }, [category, queues])

  const queueRunning = activeQueueView?.runtime.running === true
  const activeQueueLabel = activeQueueView
    ? displayName(activeQueueView)
    : 'Main queue'

  const completedTaskIds = useMemo(
    () =>
      tasks
        .filter((task) => task.status === TaskStatus.Completed)
        .map((task) => task.id),
    [tasks]
  )

  const canResumeSelected =
    selectedTask != null &&
    (selectedTask.status === TaskStatus.Paused ||
      selectedTask.status === TaskStatus.Queued ||
      selectedTask.status === TaskStatus.Error)

  const canPauseSelected =
    selectedTask != null && selectedTask.status === TaskStatus.Downloading

  const handleStartQueue = async (queueId: string | 'all') => {
    if (queuePending) return
    setOpenQueueMenu(null)
    setQueuePending(true)
    try {
      const targets =
        queueId === 'all' ? queues.map((q) => q.id) : [queueId]
      for (const id of targets) {
        await invokeQueueCommand(Commands.StartQueue, { queueId: id })
      }
    } finally {
      setQueuePending(false)
    }
  }

  const handlePauseQueue = async (queueId: string | 'all') => {
    if (queuePending) return
    setOpenQueueMenu(null)
    setQueuePending(true)
    try {
      const targets =
        queueId === 'all' ? queues.map((q) => q.id) : [queueId]
      for (const id of targets) {
        await invokeQueueCommand(Commands.StopQueue, { queueId: id })
      }
    } finally {
      setQueuePending(false)
    }
  }

  const handleDeleteAllCompleted = async () => {
    if (clearingCompleted || completedTaskIds.length === 0) return
    setClearingCompleted(true)
    try {
      await transport.invoke(Commands.ClearStoppedTasks, completedTaskIds)
      await refreshQueues()
    } finally {
      setClearingCompleted(false)
    }
  }

  const isGeneralCategory =
    category === 'all' || category === 'unf' || category === 'fin'

  const selectedQueueId = category.startsWith('queue:')
    ? category.slice('queue:'.length)
    : null
  const selectedQueue = selectedQueueId
    ? (queues.find((q) => q.id === selectedQueueId) ?? null)
    : null

  const isFileTypeCategory = !isGeneralCategory && !selectedQueueId
  const matchingFileCategoryQueue = isFileTypeCategory
    ? (queues.find(
        (q) =>
          q.config.name?.toLowerCase() === category.toLowerCase() ||
          q.id.toLowerCase() === category.toLowerCase()
      ) ?? null)
    : null

  const fileCategoryResumable = useMemo(() => {
    if (!isFileTypeCategory) return []
    return filteredTasks.filter(
      (t) =>
        t.status === TaskStatus.Paused ||
        t.status === TaskStatus.Queued ||
        t.status === TaskStatus.Error
    )
  }, [isFileTypeCategory, filteredTasks])

  const fileCategoryPausable = useMemo(() => {
    if (!isFileTypeCategory) return []
    return filteredTasks.filter(
      (t) =>
        t.status === TaskStatus.Downloading ||
        t.status === TaskStatus.FetchingMetadata
    )
  }, [isFileTypeCategory, filteredTasks])

  const specificActionContext = useMemo(() => {
    if (isGeneralCategory) return null

    if (selectedQueue) {
      const rawName = displayName(selectedQueue)
      const cleanName = shortQueueLabel(rawName)
      const label = cleanName.toLowerCase().endsWith('queue')
        ? cleanName
        : `${cleanName} queue`
      const isRunning = selectedQueue.runtime.running === true
      return {
        startLabel: `Start ${label}`,
        stopLabel: `Stop ${label}`,
        canStart: !isRunning && !queuePending,
        canStop: isRunning && !queuePending,
        onStart: () => void handleStartQueue(selectedQueue.id),
        onStop: () => void handlePauseQueue(selectedQueue.id),
      }
    }

    if (isFileTypeCategory) {
      const cleanName = activeCategoryTitle
      const label = `${cleanName} queue`
      if (matchingFileCategoryQueue) {
        const isRunning = matchingFileCategoryQueue.runtime.running === true
        return {
          startLabel: `Start ${label}`,
          stopLabel: `Stop ${label}`,
          canStart: !isRunning && !queuePending,
          canStop: isRunning && !queuePending,
          onStart: () => void handleStartQueue(matchingFileCategoryQueue.id),
          onStop: () => void handlePauseQueue(matchingFileCategoryQueue.id),
        }
      }

      return {
        startLabel: `Start ${label}`,
        stopLabel: `Stop ${label}`,
        canStart: fileCategoryResumable.length > 0 && !queuePending,
        canStop: fileCategoryPausable.length > 0 && !queuePending,
        onStart: async () => {
          if (queuePending) return
          setQueuePending(true)
          try {
            for (const t of fileCategoryResumable) {
              await transport.invoke(Commands.ResumeTask, t.id)
            }
          } finally {
            setQueuePending(false)
          }
        },
        onStop: async () => {
          if (queuePending) return
          setQueuePending(true)
          try {
            for (const t of fileCategoryPausable) {
              await transport.invoke(Commands.PauseTask, t.id)
            }
          } finally {
            setQueuePending(false)
          }
        },
      }
    }

    return null
  }, [
    isGeneralCategory,
    selectedQueue,
    isFileTypeCategory,
    matchingFileCategoryQueue,
    activeCategoryTitle,
    fileCategoryResumable,
    fileCategoryPausable,
    queuePending,
    displayName,
  ])

  const primaryCats: Array<{
    key: CategoryKey
    label: string
    icon: KaroxIconName
  }> = [
    { key: 'all', label: 'All downloads', icon: 'inbox' },
    { key: 'unf', label: 'Unfinished', icon: 'partial' },
    { key: 'fin', label: 'Finished', icon: 'okc' },
  ]

  const fileTypeCats: Array<{
    key: CategoryKey
    label: string
    icon: KaroxIconName
  }> = [
    { key: 'compressed', label: 'Compressed', icon: 'zip' },
    { key: 'documents', label: 'Documents', icon: 'doc' },
    { key: 'music', label: 'Music', icon: 'music' },
    { key: 'programs', label: 'Programs', icon: 'app' },
    { key: 'video', label: 'Video', icon: 'video' },
    { key: 'torrents', label: 'Torrents', icon: 'magnet' },
  ]

  return (
    <>
      {/* Left Categories Rail (228px) */}
      <aside
        aria-label="Categories"
        className="flex w-[228px] shrink-0 flex-col gap-[2px] overflow-y-auto px-[2px] pt-1 pb-3"
      >
        {primaryCats.map((c) => (
          <button
            key={c.key}
            type="button"
            className={cn('kx-cat', category === c.key && 'kx-on')}
            onClick={() => setCategory(c.key)}
          >
            <KaroxIcon name={c.icon} size={16} />
            <span>{c.label}</span>
            <span className="kx-n">
              {tasks.filter((t) => matchesCategory(t, c.key)).length}
            </span>
          </button>
        ))}

        <div className="kx-sh">File types</div>
        {fileTypeCats.map((c) => (
          <button
            key={c.key}
            type="button"
            className={cn('kx-cat', category === c.key && 'kx-on')}
            onClick={() => setCategory(c.key)}
          >
            <KaroxIcon name={c.icon} size={16} />
            <span>{c.label}</span>
            <span className="kx-n">
              {tasks.filter((t) => matchesCategory(t, c.key)).length}
            </span>
          </button>
        ))}

        <div className="kx-sh">Queues</div>
        {queues.map((q) => {
          const key: CategoryKey = `queue:${q.id}`
          return (
            <button
              key={q.id}
              type="button"
              className={cn('kx-cat', category === key && 'kx-on')}
              onClick={() => setCategory(key)}
            >
              <KaroxIcon name={queueIconForId(q.id, q.config.icon)} size={16} />
              <span className="truncate">{displayName(q)}</span>
              <span className="kx-n">
                {tasks.filter((t) => matchesCategory(t, key)).length}
              </span>
            </button>
          )
        })}

        <div className="min-h-5 flex-1" />

        {/* Disk Usage Card */}
        <div className="kx-card p-[14px]">
          <div className="flex justify-between text-[12px]">
            <b style={{ fontWeight: 600 }}>Disk {defaultDrive}</b>
            <span className="kx-num" style={{ color: 'var(--kx-muted)' }}>
              Ready
            </span>
          </div>
          <div
            className="mt-2.5 h-[6px] overflow-hidden rounded-[3px]"
            style={{ background: 'var(--kx-track)' }}
          >
            <div
              className="h-full"
              style={{ width: '42%', background: 'var(--kx-text2)' }}
            />
          </div>
          <div
            className="kx-num mt-2 text-[12px]"
            style={{ color: 'var(--kx-muted)' }}
          >
            {tasks.length} tracked {tasks.length === 1 ? 'file' : 'files'}
          </div>
        </div>
      </aside>

      {/* Main Downloads Content Card */}
      <section
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[16px]"
        style={{ background: 'var(--kx-panel)', boxShadow: 'var(--kx-hi)' }}
      >
        {/* Header Row */}
        <div className="flex flex-wrap items-center gap-3 px-[18px] pt-[18px] pb-3">
          <h3
            style={{
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: '-0.01em',
            }}
          >
            {activeCategoryTitle}
          </h3>
          <span
            className="kx-num font-medium"
            style={{ color: 'var(--kx-muted)' }}
          >
            {filteredTasks.length}{' '}
            {filteredTasks.length === 1 ? 'file' : 'files'}
          </span>
          <div className="flex-1" />
          <button
            type="button"
            className="kx-btn"
            onClick={() => void transport.invoke(Commands.OpenBatchDownload)}
          >
            <KaroxIcon name="links" size={16} />
            Add several links
          </button>
          <button
            type="button"
            className="kx-btn kx-p"
            onClick={() => openAddTaskDialog()}
          >
            <KaroxIcon name="plus" size={16} />
            Add download
          </button>
        </div>

        {/* Action Toolbar */}
        <div
          className="flex flex-wrap items-center justify-between gap-y-2 gap-x-1.5 px-[14px] pb-3 min-h-[44px]"
          style={{ borderBottom: '1px solid var(--kx-line)' }}
        >
          {/* Left: Task Controls */}
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              className="kx-btn kx-g shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
              disabled={!canResumeSelected}
              onClick={() =>
                selectedTask &&
                void transport.invoke(Commands.ResumeTask, selectedTask.id)
              }
            >
              <KaroxIcon name="play" size={15} />
              Resume
            </button>
            <button
              type="button"
              className="kx-btn kx-g shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
              disabled={!canPauseSelected}
              onClick={() =>
                selectedTask &&
                void transport.invoke(Commands.PauseTask, selectedTask.id)
              }
            >
              <KaroxIcon name="pause" size={15} />
              Pause
            </button>
            <button
              type="button"
              className="kx-btn kx-g shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
              onClick={() => void transport.invoke(Commands.PauseAllTasks)}
            >
              <KaroxIcon name="stop" size={15} />
              Stop all
            </button>
            <button
              type="button"
              className="kx-btn kx-g shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
              disabled={!selectedTask}
              onClick={() => {
                if (!selectedTask) return
                void transport.invoke(Commands.RemoveTask, {
                  taskId: selectedTask.id,
                  deleteWithFiles: false,
                })
              }}
            >
              <KaroxIcon name="trash" size={15} />
              Delete
            </button>
            <button
              type="button"
              className="kx-btn kx-g shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
              disabled={completedTaskIds.length === 0 || clearingCompleted}
              title="Remove all finished downloads from queues (keeps files on disk)"
              onClick={() => void handleDeleteAllCompleted()}
            >
              <KaroxIcon name="okc" size={15} />
              Delete All Completed
            </button>

            <span
              className="mx-1 inline-block h-4 w-px shrink-0"
              style={{ background: 'var(--kx-line2)' }}
            />

            <button
              type="button"
              className="kx-btn kx-g shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
              disabled={!selectedTask}
              onClick={() => setStatusDialogOpen(true)}
            >
              <KaroxIcon name="status" size={15} />
              File status
            </button>
          </div>

          {/* Right: Queue Controls and Status */}
          <div
            ref={queueMenuContainerRef}
            className="flex items-center gap-1.5 ms-auto shrink-0"
          >
            <span
              className="hidden 2xl:inline me-1 text-[12px] font-medium shrink-0"
              style={{ color: 'var(--kx-muted)' }}
            >
              {activeQueueLabel} is {queueRunning ? 'running' : 'stopped'}
            </span>

            {isGeneralCategory || !specificActionContext ? (
              <>
                {/* Start Queue Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    className="kx-btn shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
                    aria-haspopup="menu"
                    aria-expanded={openQueueMenu === 'start'}
                    disabled={queues.length === 0 || queuePending}
                    onClick={(e) => handleToggleQueueMenu('start', e)}
                  >
                    <KaroxIcon name="play" size={14} />
                    <span>Start Queue</span>
                    <KaroxIcon
                      name="chev"
                      size={13}
                      style={{
                        transform:
                          openQueueMenu === 'start'
                            ? 'rotate(180deg)'
                            : undefined,
                        transition: 'transform 120ms ease',
                      }}
                    />
                  </button>
                  {openQueueMenu === 'start' && (
                    <div
                      role="menu"
                      aria-label="Start queue options"
                      className={cn(
                        'absolute top-[calc(100%+6px)] z-50 min-w-[196px] overflow-hidden rounded-[10px] p-1 shadow-lg',
                        menuAlign === 'left'
                          ? 'start-0 origin-top-left'
                          : 'end-0 origin-top-right'
                      )}
                      style={{
                        background: 'var(--kx-panel2)',
                        border: '1px solid var(--kx-line2)',
                        boxShadow: 'var(--kx-sh)',
                      }}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-start text-[12.5px] font-semibold transition-colors hover:bg-[var(--kx-hover)]"
                        style={{ color: 'var(--kx-text)' }}
                        onClick={() => void handleStartQueue('all')}
                      >
                        <KaroxIcon name="play" size={13} />
                        <span>Start All</span>
                      </button>
                      <div
                        className="my-1 h-px"
                        style={{ background: 'var(--kx-line)' }}
                      />
                      {queues.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-start text-[12.5px] font-medium transition-colors hover:bg-[var(--kx-hover)]"
                          style={{ color: 'var(--kx-text2)' }}
                          onClick={() => void handleStartQueue(q.id)}
                        >
                          <KaroxIcon
                            name={queueIconForId(q.id, q.config.icon)}
                            size={14}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            Start {shortQueueLabel(displayName(q))}
                          </span>
                          {q.runtime.running && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ background: 'var(--kx-ok)' }}
                              title="Running"
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Pause Queue Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    className="kx-btn shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
                    aria-haspopup="menu"
                    aria-expanded={openQueueMenu === 'pause'}
                    disabled={queues.length === 0 || queuePending}
                    onClick={(e) => handleToggleQueueMenu('pause', e)}
                  >
                    <KaroxIcon name="pause" size={14} />
                    <span>Pause Queue</span>
                    <KaroxIcon
                      name="chev"
                      size={13}
                      style={{
                        transform:
                          openQueueMenu === 'pause'
                            ? 'rotate(180deg)'
                            : undefined,
                        transition: 'transform 120ms ease',
                      }}
                    />
                  </button>
                  {openQueueMenu === 'pause' && (
                    <div
                      role="menu"
                      aria-label="Pause queue options"
                      className={cn(
                        'absolute top-[calc(100%+6px)] z-50 min-w-[196px] overflow-hidden rounded-[10px] p-1 shadow-lg',
                        menuAlign === 'left'
                          ? 'start-0 origin-top-left'
                          : 'end-0 origin-top-right'
                      )}
                      style={{
                        background: 'var(--kx-panel2)',
                        border: '1px solid var(--kx-line2)',
                        boxShadow: 'var(--kx-sh)',
                      }}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-start text-[12.5px] font-semibold transition-colors hover:bg-[var(--kx-hover)]"
                        style={{ color: 'var(--kx-text)' }}
                        onClick={() => void handlePauseQueue('all')}
                      >
                        <KaroxIcon name="pause" size={13} />
                        <span>Pause All</span>
                      </button>
                      <div
                        className="my-1 h-px"
                        style={{ background: 'var(--kx-line)' }}
                      />
                      {queues.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-start text-[12.5px] font-medium transition-colors hover:bg-[var(--kx-hover)]"
                          style={{ color: 'var(--kx-text2)' }}
                          onClick={() => void handlePauseQueue(q.id)}
                        >
                          <KaroxIcon
                            name={queueIconForId(q.id, q.config.icon)}
                            size={14}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            Pause {shortQueueLabel(displayName(q))}
                          </span>
                          {q.runtime.running && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ background: 'var(--kx-ok)' }}
                              title="Running"
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="kx-btn shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
                  disabled={!specificActionContext.canStart}
                  onClick={() => void specificActionContext.onStart()}
                >
                  <KaroxIcon name="play" size={14} />
                  <span>{specificActionContext.startLabel}</span>
                </button>
                <button
                  type="button"
                  className="kx-btn shrink-0 h-[30px] md:h-[32px] px-2 md:px-2.5 text-[12px] md:text-[12.5px] gap-1 md:gap-1.5"
                  disabled={!specificActionContext.canStop}
                  onClick={() => void specificActionContext.onStop()}
                >
                  <KaroxIcon name="stop" size={14} />
                  <span>{specificActionContext.stopLabel}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* File Table */}
        <div className="kx-table-wrap min-h-0 flex-1 w-full min-w-0">
          <div className="w-full min-w-0">
            <div className="kx-row kx-head">
              <span className="kx-col-ext" />
              <span
                className="kx-col-name text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Name
              </span>
              <span
                className="kx-col-size pe-[18px] text-right text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Size
              </span>
              <span
                className="kx-col-prog text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Progress
              </span>
              <span
                className="kx-col-speed pe-[18px] text-right text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Speed
              </span>
              <span
                className="kx-col-eta text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Time left
              </span>
              <span
                className="kx-col-status text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Status
              </span>
              <span
                className="kx-col-queue text-[12px] font-semibold"
                style={{ color: 'var(--kx-muted)' }}
              >
                Queue
              </span>
            </div>

            {filteredTasks.length === 0 ? (
              <div
                className="px-5 py-14 text-center"
                style={{ color: 'var(--kx-text2)' }}
              >
                <b
                  className="mb-1 block text-[15px]"
                  style={{ color: 'var(--kx-text)' }}
                >
                  Nothing here yet
                </b>
                Files show up here when they match this category or search.
              </div>
            ) : (
              filteredTasks.map((task) => {
                const isSelected = selectedTask?.id === task.id
                const total = task.totalBytes || 0
                const done = task.downloadedBytes || 0
                const pct =
                  task.status === TaskStatus.Completed ||
                  task.status === TaskStatus.Seeding
                    ? 100
                    : total > 0
                      ? Math.min(100, Math.round((done / total) * 100))
                      : 0
                const isDownloading = task.status === TaskStatus.Downloading
                const entry = entryMap.get(task.id)
                const isQueueWaiting =
                  entry?.state === 'waiting' &&
                  task.status === TaskStatus.Paused
                const qName = getTaskQueueName(task)
                const tone = isQueueWaiting
                  ? 'queued'
                  : statusToTone(task.status)
                const ext = getFileExtension(task)
                const remaining = Math.max(0, total - done)

                return (
                  <button
                    key={task.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={cn('kx-row', isSelected && 'kx-on')}
                    onClick={() => setSelectedId(task.id)}
                    onDoubleClick={() => {
                      setSelectedId(task.id)
                      setStatusDialogOpen(true)
                    }}
                  >
                    <span className="kx-col-ext">
                      <span className="kx-ext">{ext}</span>
                    </span>
                    <span
                      className="kx-col-name truncate pe-4 font-semibold"
                      title={task.name}
                    >
                      {task.name}
                    </span>
                    <span
                      className="kx-col-size pe-[18px] text-right"
                      style={{ color: 'var(--kx-text2)' }}
                    >
                      {total > 0 ? formatBytes(total) : '—'}
                    </span>
                    <span className="kx-col-prog flex items-center gap-2.5 pe-[18px]">
                      <SegmentedBar
                        percent={pct}
                        tone={tone}
                        lanes={8}
                        seed={hashSeed(task.id)}
                      />
                      <span
                        className="w-[34px] text-right text-[12px]"
                        style={{ color: 'var(--kx-text2)' }}
                      >
                        {pct}%
                      </span>
                    </span>
                    <span
                      className="kx-col-speed pe-[18px] text-right"
                      style={{ color: 'var(--kx-text2)' }}
                    >
                      {isDownloading && task.downloadSpeed > 0
                        ? formatSpeed(task.downloadSpeed)
                        : ''}
                    </span>
                    <span className="kx-col-eta" style={{ color: 'var(--kx-text2)' }}>
                      {isDownloading
                        ? formatEta(remaining, task.downloadSpeed)
                        : ''}
                    </span>
                    <span className="kx-col-status">
                      <span
                        className={cn(
                          'kx-tag kx-dot',
                          statusTagClass(task.status, isQueueWaiting)
                        )}
                      >
                        {statusLabelText(task, qName, isQueueWaiting)}
                      </span>
                    </span>
                    <span
                      className="kx-col-queue truncate"
                      style={{ color: 'var(--kx-text2)' }}
                    >
                      {qName}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      </section>

      <TaskStatusDialog
        task={selectedTask}
        open={Boolean(statusDialogOpen && selectedTask)}
        onOpenChange={setStatusDialogOpen}
      />
    </>
  )
}
