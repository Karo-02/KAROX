import { KaroxIcon } from '@renderer/components/karox/karox-icon'
import { Toaster, toast } from '@renderer/components/ui/toast'
import { useQueueDisplayName, useQueues } from '@renderer/hooks/use-queues'
import { transport } from '@renderer/lib/transport'
import { electronServices } from '@renderer/platform/electron-services'
import { classifyLink } from '@shared/lib/link-classify'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { MAIN_QUEUE_ID } from '@shared/schemas/download-queue'
import { formatBytes } from '@shared/utils/format-bytes'
import { useCallback, useEffect, useMemo, useState } from 'react'

export function AddTaskWindow() {
  const { queues } = useQueues()
  const displayName = useQueueDisplayName()

  const [urlsText, setUrlsText] = useState('')
  const [fromClipboard, setFromClipboard] = useState(false)
  const [queueId, setQueueId] = useState<string>(MAIN_QUEUE_ID)
  const [filename, setFilename] = useState('')
  const [saveDir, setSaveDir] = useState('D:\\Downloads')
  const [rememberFolder, setRememberFolder] = useState(true)
  const [description, setDescription] = useState('')
  const [connections, setConnections] = useState(8)
  const [speedLimit, setSpeedLimit] = useState('')
  const [referer, setReferer] = useState('')
  const [userAgent, setUserAgent] = useState('Karox default')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [extraHeaders, setExtraHeaders] = useState('')
  const [probedSize, setProbedSize] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Load default save directory from settings
  useEffect(() => {
    void transport
      .invoke(Queries.GetSettings)
      .then((res: unknown) => {
        const dir = (res as { app?: { defaultSaveDir?: string } })?.app
          ?.defaultSaveDir
        if (typeof dir === 'string' && dir) {
          setSaveDir(dir)
        }
      })
      .catch(() => {})
  }, [])

  const applyUrlInput = useCallback((rawUrl: string, isClipboard = false) => {
    const cleaned = rawUrl.trim()
    setUrlsText(cleaned)
    setFromClipboard(isClipboard)
    setProbedSize(null)
    const firstLine =
      cleaned
        .split(/\r?\n/)
        .find((l) => l.trim())
        ?.trim() ?? ''
    if (!firstLine) {
      setFilename('')
      return
    }
    const classified = classifyLink(firstLine)
    setFilename(classified.filename)

    if (/^https?:\/\//i.test(firstLine)) {
      void transport
        .invoke(Queries.ProbeDownloadUrl, { url: firstLine })
        .then((res: unknown) => {
          const probe = res as { sizeBytes?: number; filename?: string } | null
          if (probe?.sizeBytes && probe.sizeBytes > 0) {
            setProbedSize(probe.sizeBytes)
          }
          if (probe?.filename) {
            setFilename(probe.filename)
          }
        })
        .catch(() => {})
    }
  }, [])

  // Initial URL query params + live SetAddTaskMode updates
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const urlParam = params.get('url')
    const saveDirParam = params.get('saveDir')
    const filenameParam = params.get('filename')
    if (saveDirParam) setSaveDir(saveDirParam)
    if (urlParam) {
      applyUrlInput(urlParam, params.get('source') === 'clipboard')
    }
    if (filenameParam) setFilename(filenameParam)

    const onSetMode = (payload: unknown) => {
      const data = payload as {
        url?: string
        saveDir?: string
        filename?: string
        source?: string
        referer?: string
        queueId?: string
      } | null
      if (!data) return
      if (data.saveDir) setSaveDir(data.saveDir)
      if (data.queueId) setQueueId(data.queueId)
      if (data.referer) setReferer(data.referer)
      if (typeof data.url === 'string') {
        applyUrlInput(data.url, data.source === 'clipboard')
      }
      if (data.filename) setFilename(data.filename)
    }

    transport.on(Events.SetAddTaskMode, onSetMode)
    return () => {
      transport.off(Events.SetAddTaskMode, onSetMode)
    }
  }, [applyUrlInput])

  const parsedUrls = useMemo(
    () =>
      urlsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [urlsText]
  )

  const handleBrowse = async () => {
    try {
      const picked = await electronServices.pickSaveDir?.(saveDir)
      if (picked) setSaveDir(picked)
    } catch {
      // ignore cancel
    }
  }

  const handleSubmit = async (start: boolean) => {
    if (parsedUrls.length === 0 || submitting) return
    setSubmitting(true)

    const headers: Array<{ name: string; value: string }> = []
    if (referer.trim()) {
      headers.push({ name: 'Referer', value: referer.trim() })
    }
    if (userAgent === 'Chrome on Windows') {
      headers.push({
        name: 'User-Agent',
        value:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      })
    }
    if (username.trim() && password) {
      headers.push({
        name: 'Authorization',
        value: `Basic ${btoa(`${username.trim()}:${password}`)}`,
      })
    }
    for (const line of extraHeaders.split(/\r?\n/)) {
      const idx = line.indexOf(':')
      if (idx > 0) {
        const k = line.slice(0, idx).trim()
        const v = line.slice(idx + 1).trim()
        if (k && v) headers.push({ name: k, value: v })
      }
    }

    try {
      let lastTaskId = ''
      for (let i = 0; i < parsedUrls.length; i++) {
        const url = parsedUrls[i]
        const isMagnet = url.startsWith('magnet:?')
        const res = (await transport.invoke(
          Commands.CreateTask,
          isMagnet
            ? {
                type: 'bt',
                payload: { kind: 'magnet', uri: url },
                saveDir,
                queueId,
                start,
                description: description.trim() || undefined,
              }
            : {
                type: 'http',
                uris: [url],
                saveDir,
                filename:
                  parsedUrls.length === 1 && filename.trim()
                    ? filename.trim()
                    : undefined,
                connections: Math.max(1, Math.min(16, connections)),
                headers,
                queueId,
                start,
                description: description.trim() || undefined,
              }
        )) as { taskId?: string } | undefined
        if (res?.taskId) lastTaskId = res.taskId
      }

      void electronServices.closeHost({
        showMain: true,
        ...(lastTaskId
          ? {
              navigateMainTo: `/downloads/all?task=${encodeURIComponent(lastTaskId)}`,
            }
          : {}),
      })
    } catch (err) {
      toast.add({
        type: 'error',
        title: err instanceof Error ? err.message : 'Failed to create download',
      })
      setSubmitting(false)
    }
  }

  return (
    <div
      className="kx-root flex h-screen w-screen flex-col overflow-hidden select-none"
      style={{ background: 'var(--kx-panel)', color: 'var(--kx-text)' }}
    >
      {/* Titlebar */}
      <header className="kx-tbar app-drag">
        <h3 className="text-[14px] font-bold">Download file info</h3>
        <div className="ms-auto flex app-no-drag">
          <button
            type="button"
            className="kx-ib"
            aria-label="Minimize"
            onClick={() =>
              void transport.invoke(Commands.MinimizeCurrentWindow)
            }
          >
            <KaroxIcon name="min" size={16} />
          </button>
          <button
            type="button"
            className="kx-ib kx-x"
            aria-label="Close"
            onClick={() => void electronServices.closeHost({ showMain: false })}
          >
            <KaroxIcon name="x" size={16} />
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-5 pt-1 pb-5">
        {/* Source + Probed Size Row */}
        <div
          className="flex items-center gap-2 font-medium"
          style={{ color: 'var(--kx-text2)' }}
        >
          <KaroxIcon name={fromClipboard ? 'clip' : 'link'} size={16} />
          <span>{fromClipboard ? 'From clipboard' : 'Download address'}</span>
          <div className="flex-1" />
          <span style={{ color: 'var(--kx-muted)' }}>Size</span>
          <b className="kx-num font-bold" style={{ color: 'var(--kx-text)' }}>
            {probedSize ? formatBytes(probedSize) : 'Unknown'}
          </b>
          <span className="kx-tag kx-t-done ms-1.5">Can resume</span>
        </div>

        {/* Address Box */}
        <div
          className="rounded-[12px] px-3.5 py-3"
          style={{
            background: 'var(--kx-panel2)',
            boxShadow: 'inset 0 0 0 1px var(--kx-line2)',
          }}
        >
          <textarea
            className="kx-mono w-full resize-none border-0 bg-transparent leading-[1.6] outline-none"
            style={{ color: 'var(--kx-text)' }}
            dir="ltr"
            rows={2}
            aria-label="Download address"
            placeholder="https://example.com/file.zip"
            value={urlsText}
            onChange={(e) => {
              const val = e.target.value
              setUrlsText(val)
              const first = val
                .split(/\r?\n/)
                .find((l) => l.trim())
                ?.trim()
              if (first) setFilename(classifyLink(first).filename)
            }}
          />
          <div
            className="mt-1.5 text-[12px]"
            style={{ color: 'var(--kx-muted)' }}
          >
            {parsedUrls.length}{' '}
            {parsedUrls.length === 1 ? 'address' : 'addresses'}. Put one link on
            each line to add several
          </div>
        </div>

        {/* 2-Column Fields Grid */}
        <div className="grid grid-cols-2 gap-3.5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="kx-aqueue"
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-text2)' }}
            >
              Queue
            </label>
            <select
              id="kx-aqueue"
              className="kx-in"
              value={queueId}
              onChange={(e) => setQueueId(e.target.value)}
            >
              {queues.length > 0 ? (
                queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {displayName(q)}
                  </option>
                ))
              ) : (
                <option value={MAIN_QUEUE_ID}>Main queue</option>
              )}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="kx-aname"
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-text2)' }}
            >
              File name
            </label>
            <input
              id="kx-aname"
              className="kx-in kx-mono"
              dir="ltr"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
            />
          </div>

          <div className="col-span-2 flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="kx-adir"
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-text2)' }}
            >
              Save to
            </label>
            <div className="flex gap-2">
              <input
                id="kx-adir"
                className="kx-in kx-mono"
                dir="ltr"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
              />
              <button
                type="button"
                className="kx-btn"
                aria-label="Browse for a folder"
                onClick={() => void handleBrowse()}
              >
                <KaroxIcon name="folder" size={16} />
              </button>
              <button
                type="button"
                className="kx-btn"
                aria-label="Recent folders"
                onClick={() => void handleBrowse()}
              >
                <KaroxIcon name="history" size={16} />
              </button>
            </div>
          </div>

          <label
            className="col-span-2 flex cursor-pointer items-center gap-2.5"
            style={{ color: 'var(--kx-text2)' }}
          >
            <input
              type="checkbox"
              checked={rememberFolder}
              onChange={(e) => setRememberFolder(e.target.checked)}
              style={{
                accentColor: 'var(--kx-accent)',
                width: 16,
                height: 16,
                margin: 0,
              }}
            />
            Remember this folder for this queue
          </label>

          <div className="col-span-2 flex min-w-0 flex-col gap-1.5">
            <label
              htmlFor="kx-adesc"
              className="text-[12px] font-semibold"
              style={{ color: 'var(--kx-text2)' }}
            >
              Description
            </label>
            <textarea
              id="kx-adesc"
              className="kx-in"
              rows={2}
              placeholder="Optional note shown in the list"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        {/* Collapsible Advanced Options */}
        <details
          className="rounded-[12px] px-3.5"
          style={{ background: 'var(--kx-win)', boxShadow: 'var(--kx-hi)' }}
        >
          <summary
            className="flex h-[42px] cursor-pointer list-none items-center gap-2 font-semibold"
            style={{ color: 'var(--kx-text2)' }}
          >
            <KaroxIcon name="chevr" size={16} />
            Advanced
          </summary>
          <div className="grid grid-cols-2 gap-3 pb-3.5">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-aconn"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Connections
              </label>
              <input
                id="kx-aconn"
                type="number"
                min={1}
                max={16}
                className="kx-in kx-num"
                value={connections}
                onChange={(e) => setConnections(Number(e.target.value) || 8)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-alim"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Speed limit for this file
              </label>
              <input
                id="kx-alim"
                className="kx-in"
                placeholder="No limit"
                value={speedLimit}
                onChange={(e) => setSpeedLimit(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-aref"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Referer
              </label>
              <input
                id="kx-aref"
                className="kx-in kx-mono"
                dir="ltr"
                placeholder="https://"
                value={referer}
                onChange={(e) => setReferer(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-aua"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                User-Agent
              </label>
              <select
                id="kx-aua"
                className="kx-in"
                value={userAgent}
                onChange={(e) => setUserAgent(e.target.value)}
              >
                <option>Karox default</option>
                <option>Chrome on Windows</option>
                <option>Custom</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-auser"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Username
              </label>
              <input
                id="kx-auser"
                className="kx-in"
                placeholder="If the server asks"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="kx-apass"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Password
              </label>
              <input
                id="kx-apass"
                type="password"
                className="kx-in"
                placeholder="If the server asks"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="col-span-2 flex flex-col gap-1.5">
              <label
                htmlFor="kx-ahdr"
                className="text-[12px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                Extra headers
              </label>
              <textarea
                id="kx-ahdr"
                className="kx-in kx-mono"
                dir="ltr"
                rows={2}
                placeholder="Name: value, one per line"
                value={extraHeaders}
                onChange={(e) => setExtraHeaders(e.target.value)}
              />
            </div>
          </div>
        </details>
      </div>

      {/* Footer */}
      <div
        className="flex items-center gap-2 px-5 py-3.5"
        style={{ borderTop: '1px solid var(--kx-line)' }}
      >
        <button
          type="button"
          className="kx-btn kx-g"
          onClick={() => void electronServices.closeHost({ showMain: false })}
        >
          Cancel
        </button>
        <div className="flex-1" />
        <button
          type="button"
          className="kx-btn"
          disabled={parsedUrls.length === 0 || submitting}
          onClick={() => void handleSubmit(false)}
        >
          Download later
        </button>
        <button
          type="button"
          className="kx-btn kx-p"
          disabled={parsedUrls.length === 0 || submitting}
          onClick={() => void handleSubmit(true)}
        >
          <KaroxIcon name="dl" size={16} />
          Start download
        </button>
      </div>
      <Toaster />
    </div>
  )
}
