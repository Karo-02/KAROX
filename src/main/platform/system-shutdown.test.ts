import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSystemShutdown, launchUntimedCommand } from './system-shutdown'

describe('system shutdown adapter', () => {
  it('never schedules or forces Windows shutdown', async () => {
    const run = vi.fn(async () => '')
    await createSystemShutdown(
      'win32',
      { SystemRoot: 'C:\\Windows' },
      run
    ).requestShutdown()
    expect(run).toHaveBeenCalledWith('C:\\Windows\\System32\\shutdown.exe', [
      '/s',
      '/t',
      '0',
    ])
  })

  it('probes Automation without performing a power action', async () => {
    const run = vi.fn(async () => 'System Events')
    const system = createSystemShutdown('darwin', {}, run)
    await system.probe()
    expect(run).toHaveBeenCalledWith('/usr/bin/osascript', [
      '-e',
      'tell application "System Events" to get name',
    ])
    await system.requestShutdown()
    expect(run).toHaveBeenLastCalledWith('/usr/bin/osascript', [
      '-e',
      'tell application "System Events" to shut down',
    ])
  })

  it.each(['s "challenge"', 's "no"', 's "na"', 's "inhibited"', 'unexpected'])(
    'rejects unattended Linux poweroff for %s',
    async (result) => {
      const run = vi.fn(async () => result)
      await expect(
        createSystemShutdown('linux', {}, run).probe()
      ).rejects.toThrow('not authorized')
      expect(run.mock.calls).toHaveLength(1)
    }
  )

  it('uses noninteractive logind poweroff', async () => {
    const run = vi.fn(async () => 's "yes"\n')
    const system = createSystemShutdown('linux', {}, run)
    await system.probe()
    await system.requestShutdown()
    expect(run.mock.calls[1]).toEqual([
      '/usr/bin/busctl',
      [
        '--system',
        'call',
        'org.freedesktop.login1',
        '/org/freedesktop/login1',
        'org.freedesktop.login1.Manager',
        'PowerOff',
        'b',
        'false',
      ],
    ])
  })

  it.each([{ SNAP: '/snap/motrix' }, { FLATPAK_ID: 'app.motrix.native' }])(
    'does not attempt to escape confined distributions',
    async (env) => {
      const run = vi.fn(async () => '')
      const system = createSystemShutdown('linux', env, run)
      expect(system.supported).toBe(false)
      await expect(system.probe()).rejects.toThrow('unavailable')
      await expect(system.requestShutdown()).rejects.toThrow('unavailable')
      expect(run).not.toHaveBeenCalled()
    }
  )
})

describe('system sleep adapter', () => {
  const powershell =
    'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

  function windowsSleep(
    exit: Promise<void>,
    env: NodeJS.ProcessEnv = { SystemRoot: 'D:\\Win' }
  ) {
    const run = vi.fn(async () => '')
    const launch = vi.fn(() => exit)
    const log = { debug: vi.fn() }
    const system = createSystemShutdown('win32', env, run, {
      launch,
      observeMs: 15_000,
      log,
    })
    return { system, run, launch, log }
  }

  it('suspends Windows through a fixed PowerShell argv', async () => {
    const f = windowsSleep(Promise.resolve())
    await f.system.probe('sleep')
    expect(f.launch).not.toHaveBeenCalled()
    await f.system.requestSleep()
    expect(f.launch).toHaveBeenCalledExactlyOnceWith(powershell, [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      "Add-Type -AssemblyName System.Windows.Forms; if (-not [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)) { exit 1 }",
    ])
    expect(f.run).not.toHaveBeenCalled()
  })

  describe('Windows sleep observation window', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('reports a non-zero exit before the deadline as failure', async () => {
      const exit = Promise.withResolvers<void>()
      const f = windowsSleep(exit.promise, {})
      const sleeping = f.system.requestSleep()
      const failure = expect(sleeping).rejects.toThrow('exit code 1')
      await vi.advanceTimersByTimeAsync(5_000)
      exit.reject(new Error('Command failed: exit code 1'))
      await failure
      expect(f.launch).toHaveBeenCalledWith(
        'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
        expect.any(Array)
      )
      expect(vi.getTimerCount()).toBe(0)
    })

    it('treats a command still running at the deadline as requested', async () => {
      const exit = Promise.withResolvers<void>()
      const f = windowsSleep(exit.promise)
      let settled = false
      const sleeping = f.system.requestSleep().then(() => {
        settled = true
      })
      await vi.advanceTimersByTimeAsync(14_999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await sleeping
      expect(settled).toBe(true)
      expect(f.log.debug).not.toHaveBeenCalled()
      // A late non-zero exit (after resume) is only logged.
      exit.reject(new Error('Command failed: exit code 1'))
      await vi.advanceTimersByTimeAsync(0)
      expect(f.log.debug).toHaveBeenCalledExactlyOnceWith(
        { err: expect.any(Error) },
        'sleep command failed after its deadline'
      )
    })
  })

  it('never kills a sleep command that outlives the window', async () => {
    const log = { debug: vi.fn() }
    const exited = Promise.withResolvers<void>()
    log.debug.mockImplementation(() => exited.resolve())
    const system = createSystemShutdown('win32', {}, vi.fn(), {
      // A real child that outlives the window stands in for PowerShell.
      launch: () =>
        launchUntimedCommand(process.execPath, [
          '-e',
          'setTimeout(() => {}, 400)',
        ]),
      observeMs: 50,
      log,
    })
    await system.requestSleep()
    expect(log.debug).not.toHaveBeenCalled()
    await exited.promise
    // A killed child would reject and log the failure message instead.
    expect(log.debug).toHaveBeenCalledExactlyOnceWith(
      {},
      'sleep command exited after resume'
    )
  })

  it('reports a real non-zero exit inside the window as failure', async () => {
    const system = createSystemShutdown('win32', {}, vi.fn(), {
      launch: () =>
        launchUntimedCommand(process.execPath, ['-e', 'process.exit(1)']),
      observeMs: 10_000,
      log: { debug: vi.fn() },
    })
    await expect(system.requestSleep()).rejects.toThrow()
  })

  it('sleeps macOS with pmset and needs no Automation probe', async () => {
    const run = vi.fn(async () => '')
    const system = createSystemShutdown('darwin', {}, run)
    await system.probe('sleep')
    expect(run).not.toHaveBeenCalled()
    await system.requestSleep()
    expect(run).toHaveBeenCalledExactlyOnceWith('/usr/bin/pmset', ['sleepnow'])
  })

  it('probes and requests noninteractive logind suspend on Linux', async () => {
    const run = vi.fn(async () => 's "yes"\n')
    const system = createSystemShutdown('linux', {}, run)
    await system.probe('sleep')
    await system.requestSleep()
    const logind = [
      '--system',
      'call',
      'org.freedesktop.login1',
      '/org/freedesktop/login1',
      'org.freedesktop.login1.Manager',
    ]
    expect(run.mock.calls).toEqual([
      ['/usr/bin/busctl', [...logind, 'CanSuspend']],
      ['/usr/bin/busctl', [...logind, 'Suspend', 'b', 'false']],
    ])
  })

  it.each(['s "challenge"', 's "no"', 's "na"', 'unexpected'])(
    'rejects unattended Linux suspend for %s',
    async (result) => {
      const run = vi.fn(async () => result)
      await expect(
        createSystemShutdown('linux', {}, run).probe('sleep')
      ).rejects.toThrow('not authorized')
      expect(run.mock.calls).toHaveLength(1)
    }
  )

  it.each([
    { platform: 'linux' as const, env: { SNAP: '/snap/motrix' } },
    { platform: 'linux' as const, env: { FLATPAK_ID: 'app.motrix.native' } },
    { platform: 'freebsd' as const, env: {} },
  ])(
    'reports sleep unsupported for $platform $env',
    async ({ platform, env }) => {
      const run = vi.fn(async () => '')
      const system = createSystemShutdown(platform, env, run)
      expect(system.supported).toBe(false)
      await expect(system.probe('sleep')).rejects.toThrow('unavailable')
      await expect(system.requestSleep()).rejects.toThrow('unavailable')
      expect(run).not.toHaveBeenCalled()
    }
  )
})
