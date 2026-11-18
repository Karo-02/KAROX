import {
  KaroxIcon,
  type KaroxIconName,
} from '@renderer/components/karox/karox-icon'
import { transport } from '@renderer/lib/transport'
import { electronServices } from '@renderer/platform/electron-services'
import { classifyLink, type LinkCategory } from '@shared/lib/link-classify'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import { formatBytes } from '@shared/utils/format-bytes'
import { useCallback, useEffect, useMemo, useState } from 'react'

export interface BatchItem {
  id: string
  url: string
  text?: string
  filename: string
  extension: string
  category: LinkCategory
  isWebPage: boolean
  sizeBytes?: number
  probed: boolean
  selected: boolean
  isDuplicate: boolean
}

function getFileTypeLabel(ext: string, category: LinkCategory): string {
  const e = ext.toLowerCase()
  if (['rar', 'zip', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(e))
    return `${e.toUpperCase()} archive`
  if (['iso', 'img', 'bin', 'vhd'].includes(e)) return 'Disk image'
  if (['exe', 'msi', 'bat', 'cmd'].includes(e)) return 'Program'
  if (['html', 'htm', 'php', 'asp', 'aspx', 'jsp'].includes(e))
    return 'Web page'
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'ico'].includes(e))
    return 'Image'
  if (['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'flv'].includes(e))
    return 'Video'
  if (['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a'].includes(e)) return 'Audio'
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(e))
    return 'Document'
  if (category === 'compressed') return 'Archive'
  if (category === 'video') return 'Video'
  if (category === 'music') return 'Audio'
  return e ? `${e.toUpperCase()} file` : 'File'
}

function getItemGlyph(category: LinkCategory, ext: string): KaroxIconName {
  const e = ext.toLowerCase()
  if (
    ['rar', 'zip', '7z', 'gz', 'tar'].includes(e) ||
    category === 'compressed'
  )
    return 'zip'
  if (['html', 'htm', 'php', 'asp'].includes(e)) return 'globe'
  if (category === 'video') return 'video'
  if (category === 'music') return 'music'
  if (
    category === 'images' ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(e)
  )
    return 'image'
  if (['exe', 'msi', 'iso', 'dmg', 'apk'].includes(e)) return 'app'
  return 'doc'
}

function categoryFolderName(category: LinkCategory): string {
  switch (category) {
    case 'compressed':
      return 'Compressed'
    case 'documents':
      return 'Documents'
    case 'music':
      return 'Music'
    case 'programs':
      return 'Programs'
    case 'video':
      return 'Video'
    case 'images':
      return 'Pictures'
    default:
      return 'General'
  }
}

export function BatchDownloadWindow() {
  const [items, setItems] = useState<BatchItem[]>([])
  const [defaultSaveDir, setDefaultSaveDir] = useState<string>('D:\\Downloads')
  const [customDir, setCustomDir] = useState<string>('D:\\Downloads')
  const [saveMode, setSaveMode] = useState<'type' | 'cat' | 'dir'>('type')
  const [singleCategory, setSingleCategory] = useState<string>('General')
  const [queuesList, setQueuesList] = useState<
    Array<{ id: string; name: string }>
  >([{ id: MAIN_QUEUE_ID, name: 'Main queue' }])

  // Filters
  const [hideHtml, setHideHtml] = useState<boolean>(true)
  const [hideImages, setHideImages] = useState<boolean>(false)
  const [hideDuplicates, setHideDuplicates] = useState<boolean>(true)
  const [useLinkTextAsDescription, setUseLinkTextAsDescription] =
    useState<boolean>(true)
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  // Queue Modal State
  const [isQueueModalOpen, setIsQueueModalOpen] = useState<boolean>(false)
  const [queueModalTarget, setQueueModalTarget] =
    useState<string>(MAIN_QUEUE_ID)
  const [queueModalAlwaysUse, setQueueModalAlwaysUse] = useState<boolean>(false)

  useEffect(() => {
    void transport
      .invoke(Queries.GetSettings)
      .then((res: unknown) => {
        const settings = res as { app?: { defaultSaveDir?: string } }
        if (typeof settings?.app?.defaultSaveDir === 'string') {
          setDefaultSaveDir(settings.app.defaultSaveDir)
          setCustomDir(settings.app.defaultSaveDir)
        }
      })
      .catch(() => {})

    void transport
      .invoke(Queries.ListQueues)
      .then((res: unknown) => {
        let rawList: Array<{
          id: string
          name?: string
          config?: { name?: string | null }
        }> = []
        if (Array.isArray(res)) {
          rawList = res
        } else if (
          res &&
          typeof res === 'object' &&
          'queues' in res &&
          Array.isArray((res as { queues: unknown[] }).queues)
        ) {
          rawList = (res as { queues: typeof rawList }).queues
        }
        if (rawList.length > 0) {
          const mapped = rawList.map((q) => ({
            id: q.id,
            name:
              q.config?.name ||
              q.name ||
              (q.id === MAIN_QUEUE_ID ? 'Main queue' : q.id),
          }))
          setQueuesList(mapped)
          setQueueModalTarget(mapped[0].id)
        }
      })
      .catch(() => {})
  }, [])

  const ingestUrls = useCallback(
    (rawUrls: Array<string | { url: string; text?: string }>) => {
      const seen = new Set<string>()
      const parsed: BatchItem[] = []

      for (let i = 0; i < rawUrls.length; i++) {
        const raw = rawUrls[i]
        const url = (typeof raw === 'string' ? raw : raw?.url || '').trim()
        const text = typeof raw === 'object' ? raw?.text : undefined
        if (!url) continue
        const isDuplicate = seen.has(url)
        seen.add(url)

        const classified = classifyLink(url)
        const isHtml =
          classified.isWebPage ||
          ['html', 'htm', 'php', 'asp'].includes(
            classified.extension.toLowerCase()
          )

        parsed.push({
          id: `batch-item-${i}-${Date.now()}`,
          url,
          text,
          filename: classified.filename,
          extension: classified.extension,
          category: classified.category,
          isWebPage: classified.isWebPage,
          probed: false,
          selected: !isHtml && !isDuplicate,
          isDuplicate,
        })
      }

      setItems(parsed)

      for (const item of parsed) {
        void transport
          .invoke(Queries.ProbeDownloadUrl, { url: item.url })
          .then((res: unknown) => {
            const probeRes = res as {
              sizeBytes?: number
              filename?: string
            } | null
            if (probeRes) {
              setItems((current) =>
                current.map((it) =>
                  it.id === item.id
                    ? {
                        ...it,
                        sizeBytes: probeRes.sizeBytes ?? it.sizeBytes,
                        filename: probeRes.filename ?? it.filename,
                        probed: true,
                      }
                    : it
                )
              )
            }
          })
          .catch(() => {
            setItems((current) =>
              current.map((it) =>
                it.id === item.id ? { ...it, probed: true } : it
              )
            )
          })
      }
    },
    []
  )

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const urlParam = params.get('url')
    if (urlParam) {
      ingestUrls(urlParam.split('\n'))
      return
    }

    void transport
      .invoke(Queries.GetAccumulatedLinks)
      .then((res: unknown) => {
        if (Array.isArray(res) && res.length > 0) {
          ingestUrls(res)
        }
      })
      .catch(() => {})

    const handleSetMode = (payload: unknown) => {
      const data = payload as { url?: string }
      if (typeof data?.url === 'string') {
        ingestUrls(data.url.split('\n'))
      }
    }

    transport.on(Events.SetAddTaskMode, handleSetMode)
    return () => {
      transport.off(Events.SetAddTaskMode, handleSetMode)
    }
  }, [ingestUrls])

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (hideDuplicates && item.isDuplicate) return false
      if (
        hideHtml &&
        (item.isWebPage ||
          ['html', 'htm', 'php', 'asp'].includes(item.extension.toLowerCase()))
      ) {
        return false
      }
      if (
        hideImages &&
        (item.category === 'images' ||
          ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'ico'].includes(
            item.extension.toLowerCase()
          ))
      ) {
        return false
      }
      return true
    })
  }, [items, hideDuplicates, hideHtml, hideImages])

  const selectedCount = useMemo(
    () => visibleItems.filter((i) => i.selected).length,
    [visibleItems]
  )

  const allSelected =
    visibleItems.length > 0 && selectedCount === visibleItems.length

  const toggleItem = (id: string) => {
    setItems((curr) =>
      curr.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it))
    )
  }

  const toggleSelectAll = (checked: boolean) => {
    const visibleIds = new Set(visibleItems.map((i) => i.id))
    setItems((curr) =>
      curr.map((it) =>
        visibleIds.has(it.id) ? { ...it, selected: checked } : it
      )
    )
  }

  const resolveItemSaveDir = (item: BatchItem): string => {
    if (saveMode === 'dir' && customDir.trim()) return customDir.trim()
    if (saveMode === 'cat') return `${defaultSaveDir}\\${singleCategory}`
    return `${defaultSaveDir}\\${categoryFolderName(item.category)}`
  }

  const handleBrowseDir = async () => {
    try {
      const res = await electronServices.pickSaveDir?.(
        customDir || defaultSaveDir
      )
      if (res) {
        setCustomDir(res)
        setSaveMode('dir')
      }
    } catch {
      // ignore cancel
    }
  }

  const executeDownloads = async (options: {
    start: boolean
    queueId?: string
    queueLabel?: string
  }) => {
    const toDownload = visibleItems.filter((i) => i.selected)
    if (toDownload.length === 0) return

    setIsSubmitting(true)
    try {
      for (const item of toDownload) {
        await transport.invoke(Commands.CreateTask, {
          type: 'http',
          uris: [item.url],
          saveDir: resolveItemSaveDir(item),
          filename: item.filename,
          queueId: options.queueId,
          start: options.start,
          description: useLinkTextAsDescription
            ? item.text || item.filename
            : undefined,
        })
      }

      if (!options.start && options.queueLabel) {
        setToastMsg(
          `Added ${toDownload.length} ${toDownload.length === 1 ? 'file' : 'files'} to ${options.queueLabel}`
        )
      }

      void transport.invoke(Commands.DismissLinkAccumulator)
      void electronServices.closeHost({ showMain: true })
    } catch (err) {
      console.error('Batch task creation failed:', err)
      setIsSubmitting(false)
    }
  }

  const handleStartDownloads = () => {
    void executeDownloads({ start: true })
  }

  const handleAddQueueClick = () => {
    const toDownload = visibleItems.filter((i) => i.selected)
    if (toDownload.length === 0) return

    const alwaysUse =
      localStorage.getItem('karox:batch:always-use-queue') === 'true'
    const savedQueueId = localStorage.getItem('karox:batch:preferred-queue-id')
    const matched = queuesList.find((q) => q.id === savedQueueId)

    if (alwaysUse && matched) {
      void executeDownloads({
        start: false,
        queueId: matched.id,
        queueLabel: matched.name,
      })
      return
    }

    setQueueModalTarget(queuesList[0]?.id || MAIN_QUEUE_ID)
    setQueueModalAlwaysUse(false)
    setIsQueueModalOpen(true)
  }

  const handleConfirmQueueModal = () => {
    if (queueModalAlwaysUse && queueModalTarget) {
      localStorage.setItem('karox:batch:always-use-queue', 'true')
      localStorage.setItem('karox:batch:preferred-queue-id', queueModalTarget)
    }
    const label =
      queuesList.find((q) => q.id === queueModalTarget)?.name ?? 'Main queue'
    setIsQueueModalOpen(false)
    void executeDownloads({
      start: false,
      queueId: queueModalTarget,
      queueLabel: label,
    })
  }

  const handleCancel = () => {
    void transport.invoke(Commands.DismissLinkAccumulator)
    void electronServices.closeHost({ showMain: true })
  }

  return (
    <div
      className="kx-root relative flex h-screen w-screen flex-col overflow-hidden select-none"
      style={{ background: 'var(--kx-panel)', color: 'var(--kx-text)' }}
    >
      {/* Titlebar */}
      <header className="kx-tbar app-drag">
        <h3 className="text-[14px] font-bold">Download all links with Karox</h3>
        <div className="ms-auto flex app-no-drag">
          <button
            type="button"
            className="kx-ib"
            aria-label="Maximize"
            onClick={() =>
              void transport.invoke(Commands.ToggleMaximizeCurrentWindow)
            }
          >
            <KaroxIcon name="max" size={16} />
          </button>
          <button
            type="button"
            className="kx-ib kx-x"
            aria-label="Close"
            onClick={handleCancel}
          >
            <KaroxIcon name="x" size={16} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 px-5 pb-4">
        <div
          className="flex items-center gap-3"
          style={{ color: 'var(--kx-text2)' }}
        >
          <span>Check the files to add, then press Start download.</span>
          <div className="flex-1" />
          <span className="kx-tag kx-t-run kx-num">
            {selectedCount} of {visibleItems.length} selected
          </span>
        </div>

        {/* Table Card */}
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px]"
          style={{ background: 'var(--kx-win)', boxShadow: 'var(--kx-hi)' }}
        >
          <div className="kx-btab kx-head">
            <input
              type="checkbox"
              aria-label="Select all"
              checked={allSelected}
              onChange={(e) => toggleSelectAll(e.target.checked)}
              style={{
                accentColor: 'var(--kx-accent)',
                width: 16,
                height: 16,
                margin: 0,
              }}
            />
            <span
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-muted)' }}
            >
              File name
            </span>
            <span
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-muted)' }}
            >
              Type
            </span>
            <span
              className="pe-[18px] text-right text-[12px] font-semibold"
              style={{ color: 'var(--kx-muted)' }}
            >
              Size
            </span>
            <span
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-muted)' }}
            >
              From
            </span>
            <span
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-muted)' }}
            >
              Save to
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {visibleItems.length === 0 ? (
              <div
                className="py-10 text-center text-[13px]"
                style={{ color: 'var(--kx-muted)' }}
              >
                No matching links found.
              </div>
            ) : (
              visibleItems.map((item) => (
                <label
                  key={item.id}
                  className="kx-btab cursor-pointer hover:bg-[var(--kx-panel2)]"
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.filename}`}
                    checked={item.selected}
                    onChange={() => toggleItem(item.id)}
                    style={{
                      accentColor: 'var(--kx-accent)',
                      width: 16,
                      height: 16,
                      margin: 0,
                    }}
                  />
                  <span className="flex min-w-0 items-center gap-2.5 pe-3 font-semibold">
                    <KaroxIcon
                      name={getItemGlyph(item.category, item.extension)}
                      size={16}
                      style={{ color: 'var(--kx-text2)' }}
                    />
                    <span className="truncate" title={item.filename}>
                      {item.filename}
                    </span>
                  </span>
                  <span style={{ color: 'var(--kx-text2)' }}>
                    {getFileTypeLabel(item.extension, item.category)}
                  </span>
                  <span
                    className="pe-[18px] text-right"
                    style={{ color: 'var(--kx-text2)' }}
                  >
                    {item.sizeBytes ? formatBytes(item.sizeBytes) : ''}
                  </span>
                  <span
                    className="kx-mono truncate pe-3"
                    style={{ color: 'var(--kx-muted)' }}
                    dir="ltr"
                    title={item.url}
                  >
                    {item.url.replace(/^https?:\/\//i, '')}
                  </span>
                  <span
                    className="kx-mono truncate"
                    style={{ color: 'var(--kx-muted)' }}
                    dir="ltr"
                    title={resolveItemSaveDir(item)}
                  >
                    {resolveItemSaveDir(item)}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>

        {/* Bottom 2-Card Controls */}
        <div className="flex shrink-0 flex-wrap gap-3.5">
          {/* Save To Card */}
          <div
            className="kx-card flex flex-col gap-3 p-4"
            style={{ flex: '1 1 420px', background: 'var(--kx-win)' }}
          >
            <b className="font-bold">Save to</b>

            <label
              className="flex cursor-pointer items-center gap-2.5"
              style={{ color: 'var(--kx-text2)' }}
            >
              <input
                type="radio"
                name="kx-bsave"
                checked={saveMode === 'type'}
                onChange={() => setSaveMode('type')}
                style={{
                  accentColor: 'var(--kx-accent)',
                  width: 16,
                  height: 16,
                  margin: 0,
                }}
              />
              Each file in its category folder, by file type
            </label>

            <div className="flex flex-wrap items-center gap-2.5">
              <label
                className="flex cursor-pointer items-center gap-2.5"
                style={{ color: 'var(--kx-text2)' }}
              >
                <input
                  type="radio"
                  name="kx-bsave"
                  checked={saveMode === 'cat'}
                  onChange={() => setSaveMode('cat')}
                  style={{
                    accentColor: 'var(--kx-accent)',
                    width: 16,
                    height: 16,
                    margin: 0,
                  }}
                />
                All files in one category
              </label>
              <select
                className="kx-in"
                style={{ width: 180 }}
                disabled={saveMode !== 'cat'}
                aria-label="Category"
                value={singleCategory}
                onChange={(e) => setSingleCategory(e.target.value)}
              >
                <option value="General">General</option>
                <option value="Compressed">Compressed</option>
                <option value="Programs">Programs</option>
                <option value="Documents">Documents</option>
                <option value="Music">Music</option>
                <option value="Video">Video</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label
                className="flex cursor-pointer items-center gap-2.5"
                style={{ color: 'var(--kx-text2)' }}
              >
                <input
                  type="radio"
                  name="kx-bsave"
                  checked={saveMode === 'dir'}
                  onChange={() => setSaveMode('dir')}
                  style={{
                    accentColor: 'var(--kx-accent)',
                    width: 16,
                    height: 16,
                    margin: 0,
                  }}
                />
                All files in one folder
              </label>
              <input
                className="kx-in kx-mono"
                style={{ width: 200 }}
                dir="ltr"
                disabled={saveMode !== 'dir'}
                aria-label="Folder"
                value={customDir}
                onChange={(e) => setCustomDir(e.target.value)}
              />
              <button
                type="button"
                className="kx-btn kx-sm"
                disabled={saveMode !== 'dir'}
                onClick={() => void handleBrowseDir()}
              >
                Browse
              </button>
            </div>
          </div>

          {/* Selection & Filters Card */}
          <div
            className="kx-card flex flex-col gap-3 p-4"
            style={{ flex: '1 1 360px', background: 'var(--kx-win)' }}
          >
            <div className="flex gap-2">
              <button
                type="button"
                className="kx-btn kx-sm"
                onClick={() => toggleSelectAll(true)}
              >
                Select all
              </button>
              <button
                type="button"
                className="kx-btn kx-sm"
                onClick={() => toggleSelectAll(false)}
              >
                Select none
              </button>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              <label
                className="flex cursor-pointer items-center gap-2.5"
                style={{ color: 'var(--kx-text2)' }}
              >
                <input
                  type="checkbox"
                  checked={useLinkTextAsDescription}
                  onChange={(e) =>
                    setUseLinkTextAsDescription(e.target.checked)
                  }
                  style={{
                    accentColor: 'var(--kx-accent)',
                    width: 16,
                    height: 16,
                    margin: 0,
                  }}
                />
                Use link text as description
              </label>

              <label
                className="flex cursor-pointer items-center gap-2.5"
                style={{ color: 'var(--kx-text2)' }}
              >
                <input
                  type="checkbox"
                  checked={hideHtml}
                  onChange={(e) => setHideHtml(e.target.checked)}
                  style={{
                    accentColor: 'var(--kx-accent)',
                    width: 16,
                    height: 16,
                    margin: 0,
                  }}
                />
                Hide HTML pages
              </label>

              <label
                className="flex cursor-pointer items-center gap-2.5"
                style={{ color: 'var(--kx-text2)' }}
              >
                <input
                  type="checkbox"
                  checked={hideImages}
                  onChange={(e) => setHideImages(e.target.checked)}
                  style={{
                    accentColor: 'var(--kx-accent)',
                    width: 16,
                    height: 16,
                    margin: 0,
                  }}
                />
                Hide images on the page
              </label>

              <label
                className="flex cursor-pointer items-center gap-2.5"
                style={{ color: 'var(--kx-text2)' }}
              >
                <input
                  type="checkbox"
                  checked={hideDuplicates}
                  onChange={(e) => setHideDuplicates(e.target.checked)}
                  style={{
                    accentColor: 'var(--kx-accent)',
                    width: 16,
                    height: 16,
                    margin: 0,
                  }}
                />
                Hide duplicates
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div
        className="flex items-center gap-2 px-5 py-3.5"
        style={{ borderTop: '1px solid var(--kx-line)' }}
      >
        <button type="button" className="kx-btn kx-g" onClick={handleCancel}>
          Cancel
        </button>

        {toastMsg && (
          <span
            className="flex items-center gap-2 font-semibold"
            style={{ color: 'var(--kx-ok)' }}
          >
            <KaroxIcon name="okc" size={16} />
            <span>{toastMsg}</span>
          </span>
        )}

        <div className="flex-1" />

        <button
          type="button"
          className="kx-btn"
          disabled={selectedCount === 0 || isSubmitting}
          onClick={handleAddQueueClick}
        >
          Add to queue
        </button>

        <button
          type="button"
          className="kx-btn kx-p"
          disabled={selectedCount === 0 || isSubmitting}
          onClick={handleStartDownloads}
        >
          <KaroxIcon name="dl" size={16} />
          <span>Start download ({selectedCount})</span>
        </button>
      </div>

      {/* Queue Selection Modal Overlay */}
      {isQueueModalOpen && (
        <div
          data-testid="queue-selection-modal"
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div
            role="dialog"
            aria-label="Choose a queue"
            className="flex w-[380px] max-w-full flex-col gap-3.5 rounded-[16px] p-5"
            style={{
              background: 'var(--kx-panel)',
              boxShadow: 'var(--kx-shadow), var(--kx-hi)',
            }}
          >
            <b className="text-[15px] font-bold">Add to which queue?</b>
            <p style={{ color: 'var(--kx-muted)' }}>
              The files wait in the queue until it starts.
            </p>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-bqsel"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Queue
              </label>
              <select
                id="kx-bqsel"
                className="kx-in"
                value={queueModalTarget}
                onChange={(e) => setQueueModalTarget(e.target.value)}
              >
                {queuesList.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </div>
            <label
              className="flex cursor-pointer items-center gap-2.5"
              style={{ color: 'var(--kx-text2)' }}
            >
              <input
                type="checkbox"
                checked={queueModalAlwaysUse}
                onChange={(e) => setQueueModalAlwaysUse(e.target.checked)}
                style={{
                  accentColor: 'var(--kx-accent)',
                  width: 16,
                  height: 16,
                  margin: 0,
                }}
              />
              Always add to this queue
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="kx-btn kx-g"
                onClick={() => setIsQueueModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="kx-btn kx-p"
                disabled={!queueModalTarget || isSubmitting}
                onClick={handleConfirmQueueModal}
              >
                Add to queue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
