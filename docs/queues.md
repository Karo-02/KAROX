# Download queues

Motrix organizes downloads into named queues, each with independent schedules, speed limits, and completion actions. The builtin **Main queue** always exists and cannot be deleted.

## The Main queue

All downloads go to the Main queue unless you assign them elsewhere. Its name is localized to your language and appears throughout the interface. You cannot rename or delete the Main queue, but you can use it like any other queue—set its speed limits, retries, and completion actions.

## Creating and managing queues

Each Motrix installation supports up to 32 queues. To create a new queue, go to **Queues** and click **New queue**. Give it a name (up to 64 characters) and choose an icon for quick recognition:

- Default
- Scheduled
- Periodic
- Night
- Speed-limited
- Priority
- Archive

You can rename a queue or change its icon at any time by editing it. To delete a queue, select it and click **Delete**. All downloads in that queue move to the Main queue; no files are deleted.

## Per-queue settings

### Simultaneous downloads

Set how many files from a queue download at once. The global **Downloads** limit in **Settings** still applies, so if you have 3 queues each set to 4 simultaneous downloads, Motrix respects the lower global limit. By default, each queue allows 3 simultaneous downloads.

### Retries on failure

Choose how many times Motrix retries a file that fails before giving up (0–10 retries). The default is 0; each queue inherits this setting independently.

### Queue speed limit

Set a download speed limit for the entire queue. Leave it at 0 (unlimited) to apply no queue limit. This limit applies to all downloads in the queue together, split fairly among active files.

## Schedules

Each queue can run on a schedule or start manually. Choose a schedule mode under **Schedule** in the queue editor:

- **No schedule**: Queues run only when you explicitly start them.
- **Once**: Queue starts at a specific date and time, optionally stops at another time that same day.
- **Daily**: Queue starts at a specific time each day, choosing which days of the week. Optionally stops at a different time.

All times are in your device's local time zone. In Docker, the container's `TZ` environment variable controls the time zone for schedules. See [Docker Server deployment](docker-server.md#queue-schedules-and-time-zones) for configuration details.

### Starting when the app launches

When enabled, the queue starts when Motrix starts (or when the server starts for the web edition), without waiting for its scheduled time.

## When the queue finishes

After all downloads in a queue complete, Motrix can perform an action:

- **Do nothing** (default)
- **Open a file**: Opens a file or folder you select. On desktop only.
- **Exit the app**: Quits Motrix entirely. On desktop only.
- **Sleep**: Puts the system into sleep mode. On desktop only.
- **Shut down**: Performs a system shutdown. On desktop only.

Power actions (exit, sleep, shut down) appear only in the desktop app, not the web edition. When you choose a power action, Motrix displays a 60-second countdown you can cancel. If you manually select **Shut down when downloads complete** from the menu, that manual action takes precedence and the queue's configured power action is not applied.

The completion action runs only if at least one download actually completed in that queue. If the queue stopped before finishing, the action does not run.

## Pause All and Resume All

**Pause All** pauses every download and also stops every running queue, just like clicking **Stop** on it: the queue's completion action does not run. Downloads a queue was running go back to waiting and keep their place in the queue.

**Resume All** resumes the other paused downloads and restarts the queues that the last **Pause All** stopped; each continues with its downloads in order. If you start or stop one of those queues yourself in the meantime, **Resume All** leaves it alone. Motrix remembers these queues only while it is running, so after a restart **Resume All** does not restart them. A queue's next scheduled start still starts it as usual.

Pausing a single download is different: the queue keeps running and starts its next waiting download.

## Working with files in a queue

From the **Files** tab of a queue, you can:

- **Reorder**: Use Move up, Move down, Move to top, and Move to bottom to change the download order.
- **Move to another queue**: Select one or more files and move them to a different queue.
- **Remove**: Remove files from the queue, moving them to the Main queue. (Not available in the Main queue itself.)
- **Show completed**: Display files that finished downloading.

## "Download later" vs "Start download" in the add-task dialog

When you add a download:

- **Start download** adds it to the chosen queue and starts it immediately.
- **Download later** adds it to the chosen queue in a waiting state. It starts when the queue runs—either when you manually start it, when its schedule triggers, or when "Start when the app launches" applies—up to the queue's simultaneous-downloads limit, in queue order.

### Remember this folder for this queue

After you choose a save folder, check **Remember this folder for this queue** to make that the default download location for all future files in that queue.

## Download capture dialog

When a download link is captured—by clipboard on desktop, by pasting outside a text field in the web shell, or by the browser extension—Motrix opens a download file info dialog. This shows:

- The URL
- Queue selector (defaulting to your most-recently-used queue)
- Save folder and file name
- Optional task description
- File size, either from probing the server ("Checking…" while probing, or "Unknown" if probing fails) or from the source
- "Remember this folder for this queue" checkbox

You can edit the queue, folder, file name, and description before deciding. The buttons are:

- **Download later** - Add to the queue in waiting state
- **Start download** - Add to the queue and start immediately
- **Cancel** - Close without adding

You can edit a task's description later in the task details panel.

### Watch the clipboard for download links

On the desktop app, enable **Watch the clipboard for download links** in **Settings** > **Downloads** to automatically watch for links you copy. When you copy a link to a supported file type, Motrix shows the download file info dialog. You can customize which file types trigger this by editing the **File types to capture** list as space- or comma-separated extensions.

Default captured types include archives (zip, rar, 7z), installers (exe, msi, dmg, deb), video and audio formats (mp4, mkv, mp3), documents (pdf, epub), and torrents.

Clipboard monitoring is enabled by default on desktop and runs only after the app starts—links copied before launching Motrix are ignored. Links copied while the app window is in focus (your own "copy" actions) or while the add-task dialog is open are remembered and skipped.

### Web shell paste behavior

In the browser-based web shell, when **Watch the clipboard for download links** is enabled, you can paste outside any text field to trigger the download file info dialog. Pasting inside a text field lets you type normally without opening the dialog. No browser permission is needed for pasting.

In Chromium-based browsers, Motrix can also detect a copied link when you return to the Motrix tab, but only if the browser has already granted **clipboard-read** permission; Motrix never prompts for it.

### Browser extension downloads

When using a Motrix browser extension with **Ask before downloading from the browser** enabled in **Settings** > **Integration**, downloads sent from the extension show the download file info dialog so you can review them. You have 10 minutes to make a decision. If you don't act within that time, the download is added to the selected queue as "Download later" instead, and you can start it manually.

Single HTTP, HTTPS, or FTP deep links (links opened directly via `motrix://new-task?uri=…`) also show the download file info dialog for review. Magnet and torrent links open the normal add-task dialog as before.

## Limitations

- Streaming and media composition tasks (HLS playback, video/audio muxing) are queue members for reporting, but run independently of the queue's start/stop state.
- Magnet links still resolving metadata count toward the active count but are never paused by the queue. Once metadata is available, the queue treats them as normal downloads.
- The maximum number of queues is 32. Queue names can be up to 64 characters.
- No other queue can use the Main queue's name in any of Motrix's languages (for example, "Main queue" or "主队列"), regardless of letter case, so the Main queue is never confused with another queue.
- Each queue can limit downloads to a maximum of 32 simultaneous files.
