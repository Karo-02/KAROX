import {
  KaroxIcon,
  type KaroxIconName,
} from '@renderer/components/karox/karox-icon'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@renderer/components/ui/alert-dialog'
import { toast } from '@renderer/components/ui/toast'
import { useQueueDisplayName, useQueues } from '@renderer/hooks/use-queues'
import { useTaskList } from '@renderer/hooks/use-task-list'
import { invokeQueueCommand, queueErrorKey } from '@renderer/lib/queue-commands'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { Commands } from '@shared/protocol/commands'
import {
  type DownloadQueueView,
  MAIN_QUEUE_ID,
  MAX_QUEUE_CONCURRENT,
  MAX_QUEUE_RETRIES,
  pickOpenPathResultSchema,
  type QueueIcon,
  type QueuePowerAction,
} from '@shared/schemas/download-queue'
import { TaskStatus } from '@shared/types/task'
import { formatBytes } from '@shared/utils/format-bytes'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { NewQueueDialog } from './new-queue-dialog'
import { QueuesErrorBoundary } from './queues-error-boundary'

type QueueTab = 'schedule' | 'files'
type ScheduleMode = 'none' | 'once' | 'daily'

const ICON_OPTIONS: ReadonlyArray<{
  key: QueueIcon
  glyph: KaroxIconName
  label: string
}> = [
  { key: 'default', glyph: 'inbox', label: 'Default' },
  { key: 'scheduled', glyph: 'cal', label: 'Scheduled' },
  { key: 'periodic', glyph: 'refresh', label: 'Periodic' },
  { key: 'night', glyph: 'moon', label: 'Night' },
  { key: 'limited', glyph: 'gauge', label: 'Speed-limited' },
  { key: 'priority', glyph: 'bolt', label: 'Priority' },
  { key: 'archive', glyph: 'archive', label: 'Archive' },
]

// Mon=1 .. Sat=6, Sun=0 (matches Date.getDay() & redesign Mon..Sun order)
const DAYS_ORDER: ReadonlyArray<{ day: number; label: string }> = [
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
  { day: 6, label: 'Sat' },
  { day: 0, label: 'Sun' },
]

function glyphForQueueIcon(icon: QueueIcon, isMain: boolean): KaroxIconName {
  if (isMain && icon === 'default') return 'bolt'
  return ICON_OPTIONS.find((o) => o.key === icon)?.glyph ?? 'inbox'
}

function scheduleSummary(queue: DownloadQueueView): string {
  const s = queue.config.schedule
  if (s.mode === 'none') return queue.builtin ? 'Always on' : 'Manual'
  if (s.mode === 'daily') {
    return s.stopTime
      ? `Daily ${s.startTime} to ${s.stopTime}`
      : `Daily at ${s.startTime}`
  }
  return `Once, ${s.date} at ${s.startTime}`
}

function parseSpeedLimitInput(raw: string): number {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return 0
  const m = trimmed.match(/^(\d+(?:\.\d+)?)\s*(b|kb|k|mb|m|gb|g)?(?:\/s)?$/)
  if (!m) return 0
  const num = Number(m[1])
  if (!Number.isFinite(num) || num <= 0) return 0
  const unit = m[2] ?? 'mb'
  if (unit === 'b') return Math.round(num)
  if (unit === 'k' || unit === 'kb') return Math.round(num * 1024)
  if (unit === 'g' || unit === 'gb') return Math.round(num * 1024 * 1024 * 1024)
  return Math.round(num * 1024 * 1024)
}

function formatSpeedLimitInput(bps: number): string {
  if (!bps || bps <= 0) return ''
  if (bps >= 1024 * 1024) {
    const mb = bps / (1024 * 1024)
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB/s`
  }
  if (bps >= 1024) return `${Math.round(bps / 1024)} KB/s`
  return `${bps} B/s`
}

export function QueuesPage() {
  return (
    <QueuesErrorBoundary>
      <QueuesPageContent />
    </QueuesErrorBoundary>
  )
}

function QueuesPageContent() {
  const { t } = useTranslation()
  const displayName = useQueueDisplayName()
  const { queues, snapshot } = useQueues()
  const { tasks } = useTaskList()
  const [searchParams, setSearchParams] = useSearchParams()

  const [tab, setTab] = useState<QueueTab>('schedule')
  const [newOpen, setNewOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DownloadQueueView | null>(
    null
  )
  const [pending, setPending] = useState(false)
  const [showCompleted, setShowCompleted] = useState(false)
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null)

  const requested = searchParams.get('queue')
  const selected =
    queues.find((q) => q.id === requested) ??
    queues.find((q) => q.id === MAIN_QUEUE_ID) ??
    queues[0]

  const selectQueue = useCallback(
    (queueId: string) => {
      const next = new URLSearchParams(searchParams)
      next.set('queue', queueId)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams]
  )

  // Local editable form state synced when selected queue changes
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<QueueIcon>('default')
  const [maxConcurrent, setMaxConcurrent] = useState(3)
  const [retries, setRetries] = useState(3)
  const [limitInput, setLimitInput] = useState('')
  const [mode, setMode] = useState<ScheduleMode>('none')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [startTime, setStartTime] = useState('01:00')
  const [stopTime, setStopTime] = useState('06:00')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  const [startOnStartup, setStartOnStartup] = useState(false)
  const [openPath, setOpenPath] = useState('')
  const [power, setPower] = useState<QueuePowerAction>('none')
  const [saving, setSaving] = useState(false)

  const resetFormFromQueue = useCallback(
    (q: DownloadQueueView | undefined) => {
      if (!q) return
      setName(displayName(q))
      setIcon(q.config.icon)
      setMaxConcurrent(q.config.maxConcurrent)
      setRetries(q.config.retries)
      setLimitInput(formatSpeedLimitInput(q.config.speedLimit))
      setMode(q.config.schedule.mode)
      if (q.config.schedule.mode === 'once') {
        setDate(q.config.schedule.date)
        setStartTime(q.config.schedule.startTime)
        setStopTime(q.config.schedule.stopTime ?? '')
      } else if (q.config.schedule.mode === 'daily') {
        setStartTime(q.config.schedule.startTime)
        setStopTime(q.config.schedule.stopTime ?? '')
        setDays([...q.config.schedule.days])
      }
      setStartOnStartup(q.config.startOnAppStartup)
      setOpenPath(q.config.postActions.openPath ?? '')
      setPower(q.config.postActions.power)
    },
    [displayName]
  )

  useEffect(() => {
    resetFormFromQueue(selected)
  }, [selected, resetFormFromQueue])

  const taskById = useMemo(() => {
    const m = new Map(tasks.map((tk) => [tk.id, tk]))
    return m
  }, [tasks])

  const queueEntries = useMemo(() => {
    if (!selected || !snapshot) return []
    return snapshot.entries
      .filter((e) => e.queueId === selected.id)
      .sort((a, b) => a.position - b.position)
      .map((entry) => ({ entry, task: taskById.get(entry.taskId) }))
      .filter(
        (
          item
        ): item is {
          entry: typeof item.entry
          task: NonNullable<typeof item.task>
        } => Boolean(item.task)
      )
  }, [selected, snapshot, taskById])

  const visibleEntries = useMemo(() => {
    if (showCompleted) return queueEntries
    return queueEntries.filter(
      ({ task }) => task.status !== TaskStatus.Completed
    )
  }, [queueEntries, showCompleted])

  const report = (code: string) =>
    toast.add({ type: 'error', title: t(queueErrorKey(code)) })

  const runQueueCommand = async (
    channel: typeof Commands.StartQueue | typeof Commands.StopQueue,
    queue: DownloadQueueView
  ) => {
    if (pending) return
    setPending(true)
    const result = await invokeQueueCommand(channel, { queueId: queue.id })
    setPending(false)
    if (!result.ok) report(result.error.code)
  }

  const handleApply = async () => {
    if (!selected || saving) return
    setSaving(true)
    const schedule =
      mode === 'none'
        ? ({ mode: 'none' } as const)
        : mode === 'once'
          ? ({
              mode: 'once',
              date: date || new Date().toISOString().slice(0, 10),
              startTime: startTime || '01:00',
              stopTime: stopTime.trim() ? stopTime : null,
            } as const)
          : ({
              mode: 'daily',
              days: days.length > 0 ? days : [1, 2, 3, 4, 5],
              startTime: startTime || '01:00',
              stopTime: stopTime.trim() ? stopTime : null,
            } as const)

    const patch: Record<string, unknown> = {
      icon,
      maxConcurrent,
      retries,
      speedLimit: parseSpeedLimitInput(limitInput),
      schedule,
      startOnAppStartup: startOnStartup,
      postActions: {
        openPath: openPath.trim() ? openPath.trim() : null,
        power,
      },
    }
    if (!selected.builtin && name.trim()) {
      patch.name = name.trim()
    }

    const result = await invokeQueueCommand(Commands.UpdateQueue, {
      queueId: selected.id,
      patch,
    })
    setSaving(false)
    if (!result.ok) {
      report(result.error.code)
    } else {
      toast.add({ type: 'success', title: 'Queue settings saved' })
    }
  }

  const handleBrowseOpenFile = async () => {
    try {
      const raw = await transport.invoke(Commands.PickOpenPath, {
        defaultPath: openPath || undefined,
      })
      const parsed = pickOpenPathResultSchema.safeParse(raw)
      if (parsed.success && typeof parsed.data === 'string' && parsed.data) {
        setOpenPath(parsed.data)
      }
    } catch {
      // ignore cancel
    }
  }

  const handleReorder = async (
    taskId: string,
    dir: 'top' | 'up' | 'down' | 'bottom'
  ) => {
    if (!selected) return
    await invokeQueueCommand(Commands.MoveQueueEntries, {
      taskIds: [taskId],
      direction: dir,
    })
  }

  const confirmDelete = async () => {
    const target = deleteTarget
    if (!target) return
    setDeleteTarget(null)
    const result = await invokeQueueCommand(Commands.DeleteQueue, {
      queueId: target.id,
    })
    if (!result.ok) {
      report(result.error.code)
      return
    }
    if (selected?.id === target.id) selectQueue(MAIN_QUEUE_ID)
  }

  const running = selected?.runtime.running === true

  return (
    <>
      <section
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[16px]"
        style={{ background: 'var(--kx-panel)', boxShadow: 'var(--kx-hi)' }}
      >
        {/* Top Header */}
        <div
          className="flex flex-wrap items-center gap-2 px-[18px] pt-[18px] pb-3.5"
          style={{ borderBottom: '1px solid var(--kx-line)' }}
        >
          <h3
            style={{
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: '-0.01em',
            }}
          >
            Queues
          </h3>
          <div className="flex-1" />
          <button
            type="button"
            className="kx-btn"
            onClick={() => setNewOpen(true)}
          >
            <KaroxIcon name="plus" size={16} />
            New queue
          </button>
          <button
            type="button"
            className="kx-btn kx-g"
            disabled={!selected || selected.builtin}
            onClick={() => selected && setDeleteTarget(selected)}
          >
            <KaroxIcon name="trash" size={16} />
            Delete
          </button>
          <button
            type="button"
            className="kx-btn"
            disabled={!selected || !running || pending}
            onClick={() =>
              selected && void runQueueCommand(Commands.StopQueue, selected)
            }
          >
            <KaroxIcon name="stop" size={16} />
            Stop
          </button>
          <button
            type="button"
            className="kx-btn kx-p"
            disabled={!selected || running || pending}
            onClick={() =>
              selected && void runQueueCommand(Commands.StartQueue, selected)
            }
          >
            <KaroxIcon name="play" size={16} />
            Start now
          </button>
        </div>

        {/* Split: Queue List + Config/Files */}
        <div className="flex min-h-0 flex-1">
          {/* Left Queue List (250px) */}
          <div
            className="flex w-[250px] shrink-0 flex-col gap-1 overflow-y-auto p-3"
            style={{ borderInlineEnd: '1px solid var(--kx-line)' }}
          >
            {queues.map((q) => {
              const isSelected = q.id === selected?.id
              const count =
                snapshot?.entries.filter((e) => e.queueId === q.id).length ?? 0
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => selectQueue(q.id)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-[12px] border-0 px-3 py-2.5 text-left transition-colors"
                  style={{
                    background: isSelected ? 'var(--kx-panel2)' : 'transparent',
                    boxShadow: isSelected ? 'var(--kx-hi)' : 'none',
                  }}
                >
                  <span
                    className="grid size-[34px] shrink-0 place-items-center rounded-[10px]"
                    style={{
                      background: isSelected
                        ? 'var(--kx-p-bg)'
                        : 'var(--kx-panel3)',
                      color: isSelected ? '#ffffff' : 'var(--kx-text2)',
                    }}
                  >
                    <KaroxIcon
                      name={glyphForQueueIcon(q.config.icon, q.builtin)}
                      size={16}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate font-semibold">
                      {displayName(q)}
                    </b>
                    <span
                      className="block truncate text-[12px]"
                      style={{ color: 'var(--kx-muted)' }}
                    >
                      {scheduleSummary(q)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'kx-tag',
                      q.runtime.running && 'kx-t-run kx-dot'
                    )}
                  >
                    {q.runtime.running
                      ? 'Running'
                      : `${count} ${count === 1 ? 'file' : 'files'}`}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Right Detail Panel */}
          {selected && (
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Sub-header Pill Tabs */}
              <div className="flex items-center gap-3 px-5 pt-3.5">
                <div className="kx-pill" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'schedule'}
                    className={cn(tab === 'schedule' && 'kx-on')}
                    onClick={() => setTab('schedule')}
                  >
                    Schedule
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'files'}
                    className={cn(tab === 'files' && 'kx-on')}
                    onClick={() => setTab('files')}
                  >
                    Files
                  </button>
                </div>
                {selected.runtime.scheduledStopAt && (
                  <span
                    className="ms-auto text-[12px] font-medium"
                    style={{ color: 'var(--kx-muted)' }}
                  >
                    Scheduled stop:{' '}
                    {new Date(
                      selected.runtime.scheduledStopAt
                    ).toLocaleString()}
                  </span>
                )}
              </div>

              {/* Tab 1: Schedule */}
              {tab === 'schedule' && (
                <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-5 py-3.5">
                  {/* Card 1: General Queue Settings */}
                  <div
                    className="kx-card px-[18px] py-1"
                    style={{ background: 'var(--kx-win)' }}
                  >
                    <div className="kx-frow">
                      <div className="kx-t">
                        <b>Name</b>
                        {selected.builtin && (
                          <span>The Main queue can&apos;t be renamed</span>
                        )}
                      </div>
                      <input
                        className="kx-in"
                        style={{ width: 260 }}
                        aria-label="Queue name"
                        value={name}
                        disabled={selected.builtin}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>

                    <div className="kx-frow">
                      <div className="kx-t">
                        <b>Icon</b>
                      </div>
                      <fieldset
                        className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
                        aria-label="Queue icon"
                      >
                        {ICON_OPTIONS.map((opt) => {
                          const on = icon === opt.key
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              aria-pressed={on}
                              aria-label={opt.label}
                              title={opt.label}
                              onClick={() => setIcon(opt.key)}
                              className="grid size-[38px] cursor-pointer place-items-center rounded-[10px] border-0"
                              style={{
                                background: on
                                  ? 'var(--kx-sel-bg)'
                                  : 'var(--kx-panel2)',
                                color: on
                                  ? 'var(--kx-sel-ink)'
                                  : 'var(--kx-text2)',
                                boxShadow: on
                                  ? '0 0 0 2px var(--kx-accent)'
                                  : 'inset 0 0 0 1px var(--kx-line2)',
                              }}
                            >
                              <KaroxIcon name={opt.glyph} size={16} />
                            </button>
                          )
                        })}
                      </fieldset>
                    </div>

                    <div className="kx-frow">
                      <div className="kx-t">
                        <b>Simultaneous downloads</b>
                        <span>
                          How many files from this queue download at once. The
                          global limit in Settings still applies
                        </span>
                      </div>
                      <div className="kx-step">
                        <button
                          type="button"
                          aria-label="Fewer"
                          onClick={() =>
                            setMaxConcurrent((v) => Math.max(1, v - 1))
                          }
                        >
                          <KaroxIcon name="min" size={16} />
                        </button>
                        <output>{maxConcurrent}</output>
                        <button
                          type="button"
                          aria-label="More"
                          onClick={() =>
                            setMaxConcurrent((v) =>
                              Math.min(MAX_QUEUE_CONCURRENT, v + 1)
                            )
                          }
                        >
                          <KaroxIcon name="plus" size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="kx-frow">
                      <div className="kx-t">
                        <b>Retries per file on failure</b>
                      </div>
                      <div className="kx-step">
                        <button
                          type="button"
                          aria-label="Fewer"
                          onClick={() => setRetries((v) => Math.max(0, v - 1))}
                        >
                          <KaroxIcon name="min" size={16} />
                        </button>
                        <output>{retries}</output>
                        <button
                          type="button"
                          aria-label="More"
                          onClick={() =>
                            setRetries((v) =>
                              Math.min(MAX_QUEUE_RETRIES, v + 1)
                            )
                          }
                        >
                          <KaroxIcon name="plus" size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="kx-frow">
                      <div className="kx-t">
                        <b>Queue speed limit</b>
                        <span>Leave empty for no limit</span>
                      </div>
                      <input
                        className="kx-in"
                        style={{ width: 160 }}
                        placeholder="Unlimited"
                        aria-label="Queue speed limit"
                        value={limitInput}
                        onChange={(e) => setLimitInput(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Card 2: Schedule Mode */}
                  <div
                    className="kx-card flex flex-col gap-3.5 px-[18px] py-4"
                    style={{ background: 'var(--kx-win)' }}
                  >
                    <b className="font-bold">Schedule</b>
                    <div
                      className="flex flex-wrap gap-[18px]"
                      role="radiogroup"
                      aria-label="Schedule mode"
                    >
                      {(
                        [
                          ['none', 'No schedule'],
                          ['once', 'Once'],
                          ['daily', 'Daily'],
                        ] as const
                      ).map(([val, label]) => (
                        <label
                          key={val}
                          className="flex cursor-pointer items-center gap-2 font-medium"
                        >
                          <input
                            type="radio"
                            name="kx-smode"
                            value={val}
                            checked={mode === val}
                            onChange={() => setMode(val)}
                            style={{
                              accentColor: 'var(--kx-accent)',
                              width: 16,
                              height: 16,
                              margin: 0,
                            }}
                          />
                          {label}
                        </label>
                      ))}
                    </div>

                    {mode !== 'none' && (
                      <div className="flex flex-col gap-3.5">
                        <div className="flex flex-wrap gap-3.5">
                          {mode === 'once' && (
                            <div className="flex w-[180px] flex-col gap-1.5">
                              <label
                                htmlFor="kx-qdate"
                                className="text-[12px] font-semibold"
                                style={{ color: 'var(--kx-text2)' }}
                              >
                                Date
                              </label>
                              <input
                                id="kx-qdate"
                                type="date"
                                className="kx-in"
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                              />
                            </div>
                          )}
                          <div className="flex w-[150px] flex-col gap-1.5">
                            <label
                              htmlFor="kx-qstart"
                              className="text-[12px] font-semibold"
                              style={{ color: 'var(--kx-text2)' }}
                            >
                              Start download at
                            </label>
                            <input
                              id="kx-qstart"
                              type="time"
                              className="kx-in"
                              value={startTime}
                              onChange={(e) => setStartTime(e.target.value)}
                            />
                          </div>
                          <div className="flex w-[150px] flex-col gap-1.5">
                            <label
                              htmlFor="kx-qstop"
                              className="text-[12px] font-semibold"
                              style={{ color: 'var(--kx-text2)' }}
                            >
                              Stop download at
                            </label>
                            <input
                              id="kx-qstop"
                              type="time"
                              className="kx-in"
                              value={stopTime}
                              onChange={(e) => setStopTime(e.target.value)}
                            />
                          </div>
                        </div>

                        {mode === 'daily' && (
                          <div className="flex flex-col gap-1.5">
                            <span
                              className="text-[12px] font-semibold"
                              style={{ color: 'var(--kx-text2)' }}
                            >
                              Days
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {DAYS_ORDER.map((d) => {
                                const on = days.includes(d.day)
                                return (
                                  <button
                                    key={d.day}
                                    type="button"
                                    aria-pressed={on}
                                    className={cn('kx-day', on && 'kx-on')}
                                    onClick={() =>
                                      setDays((prev) =>
                                        prev.includes(d.day)
                                          ? prev.length > 1
                                            ? prev.filter((x) => x !== d.day)
                                            : prev
                                          : [...prev, d.day]
                                      )
                                    }
                                  >
                                    {d.label}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="kx-frow" style={{ padding: '4px 0 0' }}>
                      <div className="kx-t">
                        <b>Start when the app launches</b>
                      </div>
                      <input
                        type="checkbox"
                        className="kx-sw"
                        aria-label="Start when the app launches"
                        checked={startOnStartup}
                        onChange={(e) => setStartOnStartup(e.target.checked)}
                      />
                    </div>
                  </div>

                  {/* Card 3: When Queue Finishes */}
                  <div
                    className="kx-card flex flex-col gap-3 px-[18px] py-4"
                    style={{ background: 'var(--kx-win)' }}
                  >
                    <b className="font-bold">When the queue finishes</b>
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="kx-qopen"
                        className="text-[12px] font-semibold"
                        style={{ color: 'var(--kx-text2)' }}
                      >
                        Open this file
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="kx-qopen"
                          className="kx-in kx-mono"
                          placeholder="No file"
                          value={openPath}
                          onChange={(e) => setOpenPath(e.target.value)}
                        />
                        <button
                          type="button"
                          className="kx-btn"
                          onClick={() => void handleBrowseOpenFile()}
                        >
                          <KaroxIcon name="folder" size={16} />
                          Browse
                        </button>
                      </div>
                    </div>
                    <div className="flex w-[240px] flex-col gap-1.5">
                      <label
                        htmlFor="kx-qpower"
                        className="text-[12px] font-semibold"
                        style={{ color: 'var(--kx-text2)' }}
                      >
                        Power action
                      </label>
                      <select
                        id="kx-qpower"
                        className="kx-in"
                        value={power}
                        onChange={(e) =>
                          setPower(e.target.value as QueuePowerAction)
                        }
                      >
                        <option value="none">Do nothing</option>
                        <option value="quit">Exit the app</option>
                        <option value="sleep">Sleep</option>
                        <option value="shutdown">Shut down</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Files */}
              {tab === 'files' && (
                <div className="flex min-h-0 flex-1 flex-col overflow-auto px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2 pb-2.5">
                    <button
                      type="button"
                      className="kx-btn kx-sm kx-g"
                      disabled={!selectedFileId}
                      onClick={() => {
                        if (!selectedFileId || selected.builtin) return
                        void invokeQueueCommand(Commands.AssignTasksToQueue, {
                          taskIds: [selectedFileId],
                          queueId: MAIN_QUEUE_ID,
                        })
                        setSelectedFileId(null)
                      }}
                    >
                      <KaroxIcon name="x" size={14} />
                      Remove from queue
                    </button>
                    <div className="flex-1" />
                    <label
                      className="flex cursor-pointer items-center gap-2.5 font-medium"
                      style={{ color: 'var(--kx-text2)' }}
                    >
                      <input
                        type="checkbox"
                        className="kx-sw"
                        checked={showCompleted}
                        onChange={(e) => setShowCompleted(e.target.checked)}
                      />
                      Show completed
                    </label>
                  </div>

                  <div
                    className="kx-ftab text-[12px] font-semibold"
                    style={{ minHeight: 32, color: 'var(--kx-muted)' }}
                  >
                    <span>#</span>
                    <span>File</span>
                    <span className="pe-[18px] text-right">Size</span>
                    <span>Status</span>
                    <span>Attempts</span>
                    <span>Order</span>
                  </div>

                  {visibleEntries.length === 0 ? (
                    <div
                      className="px-2 py-10"
                      style={{ color: 'var(--kx-text2)' }}
                    >
                      <b className="block" style={{ color: 'var(--kx-text)' }}>
                        No files in this queue yet
                      </b>
                      In the downloads list, add or assign files to this queue.
                    </div>
                  ) : (
                    visibleEntries.map(({ entry, task }, idx) => {
                      const isDone = task.status === TaskStatus.Completed
                      const isSel = selectedFileId === task.id
                      const tagCls =
                        task.status === TaskStatus.Downloading
                          ? 'kx-t-run'
                          : task.status === TaskStatus.Error
                            ? 'kx-t-error'
                            : isDone
                              ? 'kx-t-done'
                              : entry.state === 'waiting'
                                ? 'kx-t-queued'
                                : ''
                      const statusTxt =
                        task.status === TaskStatus.Downloading
                          ? 'Downloading'
                          : task.status === TaskStatus.Error
                            ? 'Failed'
                            : isDone
                              ? 'Complete'
                              : entry.state === 'waiting'
                                ? 'Waiting'
                                : 'Paused'
                      return (
                        <div
                          key={task.id}
                          className={cn('kx-ftab', isDone && 'opacity-60')}
                          style={{
                            background: isSel
                              ? 'var(--kx-accent-soft)'
                              : 'transparent',
                          }}
                        >
                          <span style={{ color: 'var(--kx-muted)' }}>
                            {isDone ? '–' : idx + 1}
                          </span>
                          <button
                            type="button"
                            className="cursor-pointer truncate border-0 bg-transparent pe-3 text-left font-semibold"
                            style={{ color: 'var(--kx-text)' }}
                            onClick={() => setSelectedFileId(task.id)}
                          >
                            {task.name}
                          </button>
                          <span
                            className="pe-[18px] text-right"
                            style={{ color: 'var(--kx-text2)' }}
                          >
                            {formatBytes(task.totalBytes || 0)}
                          </span>
                          <span>
                            <span className={cn('kx-tag kx-dot', tagCls)}>
                              {statusTxt}
                            </span>
                          </span>
                          <span
                            className="kx-num"
                            style={{ color: 'var(--kx-text2)' }}
                          >
                            {entry.attempts}
                          </span>
                          <span className="flex gap-0.5">
                            {!isDone && (
                              <>
                                <button
                                  type="button"
                                  className="kx-ib"
                                  style={{ width: 30, height: 30 }}
                                  aria-label="Move to top"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleReorder(task.id, 'top')
                                  }}
                                >
                                  <KaroxIcon name="top" size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="kx-ib"
                                  style={{ width: 30, height: 30 }}
                                  aria-label="Move up"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleReorder(task.id, 'up')
                                  }}
                                >
                                  <KaroxIcon name="up" size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="kx-ib"
                                  style={{ width: 30, height: 30 }}
                                  aria-label="Move down"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleReorder(task.id, 'down')
                                  }}
                                >
                                  <KaroxIcon name="down" size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="kx-ib"
                                  style={{ width: 30, height: 30 }}
                                  aria-label="Move to bottom"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleReorder(task.id, 'bottom')
                                  }}
                                >
                                  <KaroxIcon name="bottom" size={15} />
                                </button>
                              </>
                            )}
                          </span>
                        </div>
                      )
                    })
                  )}
                </div>
              )}

              {/* Bottom Apply / Cancel Footer */}
              <div
                className="flex justify-end gap-2 px-5 py-3"
                style={{ borderTop: '1px solid var(--kx-line)' }}
              >
                <button
                  type="button"
                  className="kx-btn kx-g"
                  onClick={() => resetFormFromQueue(selected)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="kx-btn kx-p"
                  disabled={saving}
                  onClick={() => void handleApply()}
                >
                  Apply
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <NewQueueDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={(id) => {
          if (id) selectQueue(id)
        }}
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete queue?</AlertDialogTitle>
            <AlertDialogDescription>
              Tasks in this queue will be moved back to Main queue.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
