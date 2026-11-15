import {
  AudioIcon,
  DocumentIcon,
  FilesReadyIcon,
  ImageIcon,
  VideoIcon,
} from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { WindowChrome } from '@renderer/components/window-chrome/window-chrome'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { electronServices } from '@renderer/platform/electron-services'
import { classifyLink, type LinkCategory } from '@shared/lib/link-classify'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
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
    return 'WinRAR / Archive'
  if (['iso', 'img', 'bin', 'vhd'].includes(e)) return 'Disk Image (ISO)'
  if (['exe', 'msi', 'bat', 'cmd'].includes(e))
    return 'Application / Executable'
  if (['html', 'htm', 'php', 'asp', 'aspx', 'jsp'].includes(e))
    return 'HTML Web Document'
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'ico'].includes(e))
    return 'Web Image'
  if (['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'flv'].includes(e))
    return 'Video Clip'
  if (['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a'].includes(e))
    return 'Audio Track'
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(e))
    return 'Document'
  if (category === 'compressed') return 'Compressed Archive'
  if (category === 'video') return 'Video File'
  if (category === 'music') return 'Audio File'
  return e ? `${e.toUpperCase()} File` : 'Generic File'
}

function getItemIcon(category: LinkCategory, ext: string) {
  const e = ext.toLowerCase()
  if (['rar', 'zip', '7z', 'iso'].includes(e) || category === 'compressed') {
    return <FilesReadyIcon className="size-4 text-amber-400 shrink-0" />
  }
  if (category === 'video') {
    return <VideoIcon className="size-4 text-rose-400 shrink-0" />
  }
  if (category === 'music') {
    return <AudioIcon className="size-4 text-emerald-400 shrink-0" />
  }
  if (category === 'images' || ['jpg', 'png', 'webp', 'gif'].includes(e)) {
    return <ImageIcon className="size-4 text-violet-400 shrink-0" />
  }
  return <DocumentIcon className="size-4 text-sky-400 shrink-0" />
}

export function BatchDownloadWindow() {
  const [items, setItems] = useState<BatchItem[]>([])
  const [defaultSaveDir, setDefaultSaveDir] = useState<string>('D:\\Downloads')
  const [customDir, setCustomDir] = useState<string>('')
  const [destinationMode, setDestinationMode] = useState<
    'type_group' | 'single_queue' | 'custom_dir'
  >('type_group')
  const [selectedQueue, setSelectedQueue] = useState<string>('default')
  const [queuesList, setQueuesList] = useState<
    Array<{ id: string; name: string }>
  >([{ id: 'default', name: 'عمومی (General)' }])

  // Filters
  const [hideHtml, setHideHtml] = useState<boolean>(false)
  const [hideImages, setHideImages] = useState<boolean>(false)
  const [hideDuplicates, setHideDuplicates] = useState<boolean>(true)
  const [useLinkTextAsDescription, setUseLinkTextAsDescription] =
    useState<boolean>(true)
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  // Queue Modal State
  const [isQueueModalOpen, setIsQueueModalOpen] = useState<boolean>(false)
  const [queueModalTarget, setQueueModalTarget] = useState<string>('')
  const [queueModalAlwaysUse, setQueueModalAlwaysUse] = useState<boolean>(false)

  // Load queues and default save dir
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
          config?: { name?: string }
        }> = []
        if (Array.isArray(res)) {
          rawList = res
        } else if (
          res &&
          typeof res === 'object' &&
          'queues' in res &&
          Array.isArray((res as { queues: unknown[] }).queues)
        ) {
          rawList = (
            res as {
              queues: Array<{
                id: string
                name?: string
                config?: { name?: string }
              }>
            }
          ).queues
        }
        if (rawList.length > 0) {
          setQueuesList(
            rawList.map((q) => ({
              id: q.id,
              name:
                q.config?.name ||
                q.name ||
                (q.id === 'main' ? 'عمومی (Main)' : q.id),
            }))
          )
        }
      })
      .catch(() => {})
  }, [])

  // Ingest URLs from accumulator, query, or SetAddTaskMode event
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
          selected: !isHtml, // HTML unchecked by default like IDM
          isDuplicate,
        })
      }

      setItems(parsed)

      // Probe file sizes and real names in background
      for (const item of parsed) {
        void transport
          .invoke(Queries.ProbeDownloadUrl, { url: item.url })
          .then((res: unknown) => {
            const probeRes = res as {
              sizeBytes?: number
              filename?: string
              mimeType?: string
            }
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
    // Check initial search params or query accumulator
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

  // Filtered visible items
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
          ['jpg', 'png', 'webp', 'gif'].includes(item.extension.toLowerCase()))
      ) {
        return false
      }
      return true
    })
  }, [items, hideDuplicates, hideHtml, hideImages])

  const selectedCount = visibleItems.filter((i) => i.selected).length
  const totalCount = visibleItems.length
  const allSelected = totalCount > 0 && selectedCount === totalCount

  const toggleSelectAll = (checked: boolean) => {
    const visibleIds = new Set(visibleItems.map((i) => i.id))
    setItems((current) =>
      current.map((i) =>
        visibleIds.has(i.id) ? { ...i, selected: checked } : i
      )
    )
  }

  const toggleItemSelect = (id: string) => {
    setItems((current) =>
      current.map((i) => (i.id === id ? { ...i, selected: !i.selected } : i))
    )
  }

  const handleBrowseDir = async () => {
    try {
      const res = await electronServices.pickSaveDir?.(
        customDir || defaultSaveDir
      )
      if (res) {
        setCustomDir(res)
        setDestinationMode('custom_dir')
      }
    } catch {}
  }

  const executeDownloads = async (options: {
    start: boolean
    queueId?: string
  }) => {
    const toDownload = visibleItems.filter((i) => i.selected)
    if (toDownload.length === 0) return

    setIsSubmitting(true)
    try {
      for (const item of toDownload) {
        let saveDir = defaultSaveDir
        if (destinationMode === 'custom_dir' && customDir) {
          saveDir = customDir
        } else if (destinationMode === 'type_group') {
          saveDir = `${defaultSaveDir}\\${item.category}`
        }

        await transport.invoke(Commands.CreateTask, {
          type: 'http',
          uris: [item.url],
          saveDir,
          filename: item.filename,
          queueId: options.queueId,
          start: options.start,
          description: useLinkTextAsDescription
            ? item.text || item.filename
            : undefined,
        })
      }

      // Reset accumulator and close
      void transport.invoke(Commands.DismissLinkAccumulator)
      void electronServices.closeHost({ showMain: true })
    } catch (err) {
      console.error('Batch task creation failed:', err)
      setIsSubmitting(false)
    }
  }

  const handleStartDownloads = () => {
    void executeDownloads({
      start: true,
      queueId: destinationMode === 'single_queue' ? selectedQueue : undefined,
    })
  }

  const handleAddQueueClick = () => {
    const toDownload = visibleItems.filter((i) => i.selected)
    if (toDownload.length === 0) return

    const alwaysUse =
      localStorage.getItem('karox:batch:always-use-queue') === 'true'
    const savedQueueId = localStorage.getItem('karox:batch:preferred-queue-id')

    if (
      alwaysUse &&
      savedQueueId &&
      queuesList.some((q) => q.id === savedQueueId)
    ) {
      void executeDownloads({
        start: false,
        queueId: savedQueueId,
      })
      return
    }

    setQueueModalTarget(queuesList[0]?.id || 'main')
    setQueueModalAlwaysUse(false)
    setIsQueueModalOpen(true)
  }

  const handleConfirmQueueModal = () => {
    if (queueModalAlwaysUse && queueModalTarget) {
      localStorage.setItem('karox:batch:always-use-queue', 'true')
      localStorage.setItem('karox:batch:preferred-queue-id', queueModalTarget)
    }
    setIsQueueModalOpen(false)
    void executeDownloads({
      start: false,
      queueId: queueModalTarget,
    })
  }

  const handleCancel = () => {
    void transport.invoke(Commands.DismissLinkAccumulator)
    void electronServices.closeHost({ showMain: true })
  }

  return (
    <div className="flex h-screen flex-col bg-[#111215] text-foreground select-none font-sans">
      <WindowChrome
        variant="titled"
        compact
        maximizable={true}
        title="دانلود همه لینکها توسط KAROX"
      />

      <div className="flex flex-1 flex-col p-4 gap-3 overflow-hidden">
        {/* Top Info Banner (IDM-style) */}
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-zinc-900/80 border border-border/70 text-xs shadow-inner">
          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-sky-500" />
            </span>
            <span className="text-foreground/90 font-medium">
              میتوانید صبر کنید تا KAROX نوع فایل‌ها را بررسی کند / لطفاً لینک‌هایی
              را که می‌خواهید به لیست دانلود اضافه گردند را بررسی و بر روی تأیید
              کلیک کنید.
            </span>
          </div>
          <div className="text-[11px] font-mono text-muted-foreground shrink-0 ps-3">
            {selectedCount} از {totalCount} انتخاب شده
          </div>
        </div>

        {/* Main Links Data Table */}
        <div className="flex-1 min-h-0 border border-border/70 rounded-lg bg-zinc-950/70 overflow-hidden flex flex-col shadow-inner">
          {/* Table Header */}
          <div className="flex items-center h-8 bg-zinc-900/90 border-b border-border/60 text-[11px] font-semibold text-muted-foreground px-2">
            <div className="w-8 flex items-center justify-center">
              <Checkbox
                checked={allSelected}
                onCheckedChange={(checked) => toggleSelectAll(Boolean(checked))}
                aria-label="Select all"
              />
            </div>
            <div className="w-1/4 px-2 truncate">نام فایل</div>
            <div className="w-32 px-2 truncate">نوع فایل</div>
            <div className="w-24 px-2 text-end truncate">سایز</div>
            <div className="w-1/3 px-2 truncate">دانلود از</div>
            <div className="flex-1 px-2 truncate">ذخیره در</div>
          </div>

          {/* Table Rows ScrollArea */}
          <div className="flex-1 overflow-y-auto divide-y divide-border/20 text-xs">
            {visibleItems.length === 0 ? (
              <div className="flex h-full items-center justify-center text-muted-foreground text-xs">
                لینکی برای نمایش وجود ندارد
              </div>
            ) : (
              visibleItems.map((item) => {
                const itemSaveDir =
                  destinationMode === 'custom_dir' && customDir
                    ? `${customDir}\\${item.filename}`
                    : destinationMode === 'type_group'
                      ? `${defaultSaveDir}\\${item.category}\\${item.filename}`
                      : `${defaultSaveDir}\\${item.filename}`

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleItemSelect(item.id)}
                    className={cn(
                      'flex items-center h-8 w-full px-2 text-start transition-colors cursor-pointer hover:bg-zinc-800/50 outline-none',
                      item.selected ? 'bg-sky-950/20' : 'opacity-75'
                    )}
                  >
                    <div className="w-8 flex items-center justify-center shrink-0">
                      <Checkbox
                        checked={item.selected}
                        onCheckedChange={() => toggleItemSelect(item.id)}
                      />
                    </div>
                    <div className="w-1/4 px-2 flex items-center gap-2 min-w-0">
                      {getItemIcon(item.category, item.extension)}
                      <span
                        className="truncate font-mono text-[11px] text-foreground"
                        title={item.filename}
                      >
                        {item.filename}
                      </span>
                    </div>
                    <div className="w-32 px-2 text-muted-foreground text-[11px] truncate">
                      {getFileTypeLabel(item.extension, item.category)}
                    </div>
                    <div className="w-24 px-2 text-end font-mono text-[11px] text-foreground/80 shrink-0">
                      {item.sizeBytes
                        ? formatBytes(item.sizeBytes)
                        : item.probed
                          ? '--'
                          : '...'}
                    </div>
                    <div
                      className="w-1/3 px-2 text-muted-foreground/80 font-mono text-[11px] truncate"
                      dir="ltr"
                      title={item.url}
                    >
                      {item.url}
                    </div>
                    <div
                      className="flex-1 px-2 text-muted-foreground/60 font-mono text-[11px] truncate"
                      dir="ltr"
                      title={itemSaveDir}
                    >
                      {itemSaveDir}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Bottom Options Panels */}
        <div className="grid grid-cols-2 gap-3 shrink-0">
          {/* Destination Box (ذخیره در) */}
          <div className="flex flex-col gap-2 p-3 rounded-lg border border-border/60 bg-zinc-900/60 text-xs">
            <span className="font-semibold text-foreground/90 pb-1 border-b border-border/40">
              ذخیره در:
            </span>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="dest"
                checked={destinationMode === 'type_group'}
                onChange={() => setDestinationMode('type_group')}
                className="text-sky-500"
              />
              <span>هر فایل در گروه مربوط به خود با توجه به نوع فایل</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="dest"
                checked={destinationMode === 'single_queue'}
                onChange={() => setDestinationMode('single_queue')}
                className="text-sky-500"
              />
              <span className="shrink-0">همه فایل‌ها در یک گروه:</span>
              <select
                value={selectedQueue}
                onChange={(e) => {
                  setSelectedQueue(e.target.value)
                  setDestinationMode('single_queue')
                }}
                className="h-6 px-2 text-xs rounded bg-zinc-800 border border-border/60 text-foreground"
              >
                {queuesList.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="radio"
                name="dest"
                id="dest-custom-radio"
                checked={destinationMode === 'custom_dir'}
                onChange={() => setDestinationMode('custom_dir')}
                className="text-sky-500"
              />
              <label
                htmlFor="dest-custom-radio"
                className="shrink-0 cursor-pointer"
              >
                همه فایل‌ها در یک مسیر:
              </label>
              <input
                type="text"
                value={customDir || defaultSaveDir}
                onChange={(e) => {
                  setCustomDir(e.target.value)
                  setDestinationMode('custom_dir')
                }}
                className="flex-1 h-6 px-2 font-mono text-[11px] rounded bg-zinc-800 border border-border/60 text-foreground truncate"
                dir="ltr"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={handleBrowseDir}
                className="h-6 px-2 text-[11px]"
              >
                جستجو...
              </Button>
            </div>
          </div>

          {/* Filters & Selection Controls */}
          <div className="flex flex-col justify-between p-3 rounded-lg border border-border/60 bg-zinc-900/60 text-xs">
            {/* Action Buttons Row */}
            <div className="flex items-center gap-2 pb-2 border-b border-border/40">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => toggleSelectAll(true)}
                className="h-6 px-2.5 text-[11px]"
              >
                علامت گذاری همه
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => toggleSelectAll(false)}
                className="h-6 px-2.5 text-[11px]"
              >
                برداشتن علامت همه
              </Button>
            </div>

            {/* Filter Checkboxes */}
            <div className="grid grid-cols-2 gap-y-1.5 pt-1 text-[11px]">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="filter-desc"
                  checked={useLinkTextAsDescription}
                  onCheckedChange={(c) =>
                    setUseLinkTextAsDescription(Boolean(c))
                  }
                />
                <label htmlFor="filter-desc" className="cursor-pointer">
                  استفاده از متن لینک به عنوان توضیحات
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="filter-html"
                  checked={hideHtml}
                  onCheckedChange={(c) => setHideHtml(Boolean(c))}
                />
                <label htmlFor="filter-html" className="cursor-pointer">
                  عدم نمایش فایلهای HTML
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="filter-images"
                  checked={hideImages}
                  onCheckedChange={(c) => setHideImages(Boolean(c))}
                />
                <label htmlFor="filter-images" className="cursor-pointer">
                  عکسهای موجود در صفحه پنهان شوند
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="filter-dupes"
                  checked={hideDuplicates}
                  onCheckedChange={(c) => setHideDuplicates(Boolean(c))}
                />
                <label htmlFor="filter-dupes" className="cursor-pointer">
                  عدم نمایش فایلهای تکراری
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40 shrink-0">
          <Button
            variant="default"
            size="sm"
            disabled={selectedCount === 0 || isSubmitting}
            onClick={handleStartDownloads}
            className="px-5 bg-sky-600 hover:bg-sky-500 text-white font-semibold"
          >
            Start Download ({selectedCount})
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={selectedCount === 0 || isSubmitting}
            onClick={handleAddQueueClick}
            className="px-4 font-medium"
          >
            Add to Queue
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleCancel}
            className="px-4"
          >
            انصراف
          </Button>
        </div>
      </div>

      {/* Add to Queue Selection Modal */}
      {isQueueModalOpen && (
        <div
          data-testid="queue-selection-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-border/80 bg-[#16171b] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.8)] text-foreground flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-border/40 pb-3">
              <h3 className="font-semibold text-sm">افزودن به صف دانلود</h3>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setIsQueueModalOpen(false)}
                className="text-muted-foreground hover:text-foreground size-6"
              >
                ✕
              </Button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              صف مورد نظر را برای افزودن فایل‌ها انتخاب کنید. دانلودها شروع
              نمی‌شوند و در حالت توقف درون صف قرار می‌گیرند:
            </p>

            <div className="flex flex-col gap-2 max-h-48 overflow-y-auto pr-1">
              {queuesList.map((q) => (
                <label
                  key={q.id}
                  className={cn(
                    'flex items-center justify-between p-2.5 rounded-lg border text-xs cursor-pointer transition-colors',
                    queueModalTarget === q.id
                      ? 'border-sky-500 bg-sky-500/10 text-foreground font-medium'
                      : 'border-border/60 hover:bg-muted/20 text-muted-foreground'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="queue-select"
                      value={q.id}
                      checked={queueModalTarget === q.id}
                      onChange={() => setQueueModalTarget(q.id)}
                      className="accent-sky-500"
                    />
                    <span>{q.name}</span>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1 border-t border-border/30">
              <Checkbox
                id="always-use-queue-chk"
                checked={queueModalAlwaysUse}
                onCheckedChange={(c) => setQueueModalAlwaysUse(Boolean(c))}
              />
              <label
                htmlFor="always-use-queue-chk"
                className="text-xs text-muted-foreground cursor-pointer select-none"
              >
                همیشه به این صف اضافه شود (عدم نمایش مجدد)
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsQueueModalOpen(false)}
                className="h-8 px-4 text-xs"
              >
                انصراف
              </Button>
              <Button
                variant="default"
                size="sm"
                disabled={!queueModalTarget || isSubmitting}
                onClick={handleConfirmQueueModal}
                className="h-8 px-4 text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                افزودن به صف
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
