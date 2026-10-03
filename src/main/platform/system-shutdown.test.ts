import { describe, expect, it, vi } from 'vitest'
import { createSystemShutdown } from './system-shutdown'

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
  it('suspends Windows through a fixed PowerShell argv', async () => {
    const run = vi.fn(async () => '')
    const system = createSystemShutdown('win32', { SystemRoot: 'D:\\Win' }, run)
    await system.probe('sleep')
    expect(run).not.toHaveBeenCalled()
    await system.requestSleep()
    expect(run).toHaveBeenCalledExactlyOnceWith(
      'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms; if (-not [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)) { exit 1 }",
      ]
    )
  })

  it('defaults SystemRoot and reports a refused Windows suspend as failure', async () => {
    const run = vi.fn(async () => {
      throw new Error('Command failed: exit code 1')
    })
    await expect(
      createSystemShutdown('win32', {}, run).requestSleep()
    ).rejects.toThrow('exit code 1')
    expect(run).toHaveBeenCalledWith(
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      expect.any(Array)
    )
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
