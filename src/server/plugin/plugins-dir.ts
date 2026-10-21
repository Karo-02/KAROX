import { mkdir, open, realpath, rm, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { RuntimeEnv, runtimeEnvName } from '@shared/constants/runtime-env'
import { resolveEnvAlias } from '@shared/lib/env-alias'

type ServerPluginDirectoryEnvironment = Readonly<
  Record<string, string | undefined>
>

function absolutePath(value: string, label: string): string {
  const trimmed = value.trim()
  if (!path.isAbsolute(trimmed)) {
    throw new Error(`${label} must be an absolute path`)
  }
  return path.resolve(trimmed)
}

async function requireWritableDirectory(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const probe = path.join(
    dir,
    `.motrix-plugin-write-test-${process.pid}-${Date.now()}`
  )
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(probe, 'wx', 0o600)
    await handle.close()
    handle = undefined
    await unlink(probe)
  } catch (cause) {
    await handle?.close().catch(() => undefined)
    await unlink(probe).catch(() => undefined)
    throw new Error(`Plugin directory is not writable: ${dir}`, {
      cause,
    })
  }
}

async function resolveImportRoots(raw: string | undefined): Promise<string[]> {
  if (!raw?.trim()) return []
  const roots: string[] = []
  for (const value of raw.split(path.delimiter)) {
    if (!value.trim()) continue
    const configured = absolutePath(
      value,
      `${runtimeEnvName(RuntimeEnv.PLUGIN_IMPORT_DIRS)} entry`
    )
    const info = await stat(configured).catch((cause) => {
      throw new Error(`Plugin import directory is unavailable: ${configured}`, {
        cause,
      })
    })
    if (!info.isDirectory()) {
      throw new Error(`Plugin import path is not a directory: ${configured}`)
    }
    roots.push(await realpath(configured))
  }
  return [...new Set(roots)]
}

export async function resolveServerPluginsDir(
  userDataDir: string,
  env: ServerPluginDirectoryEnvironment = process.env
): Promise<{
  pluginsDir: string
  builtinDir: string
  pluginImportRoots: readonly string[]
}> {
  const configuredPluginsDir = resolveEnvAlias(env, RuntimeEnv.PLUGIN_DIR).value
  const pluginsDir = absolutePath(
    configuredPluginsDir ?? path.join(userDataDir, 'plugins'),
    configuredPluginsDir
      ? runtimeEnvName(RuntimeEnv.PLUGIN_DIR)
      : 'Server plugin directory'
  )
  await requireWritableDirectory(pluginsDir)
  await Promise.all(
    ['_downloads', '_staging', '_uploads'].map(async (name) => {
      const transientDir = path.join(pluginsDir, name)
      await rm(transientDir, { recursive: true, force: true })
      await requireWritableDirectory(transientDir)
    })
  )
  await requireWritableDirectory(path.join(pluginsDir, '_logs'))
  const configuredBuiltinDir = resolveEnvAlias(
    env,
    RuntimeEnv.BUILTIN_PLUGIN_DIR
  ).value
  const builtinDir = absolutePath(
    configuredBuiltinDir ?? path.join(userDataDir, 'builtin-plugins'),
    configuredBuiltinDir
      ? runtimeEnvName(RuntimeEnv.BUILTIN_PLUGIN_DIR)
      : 'Server builtin plugin directory'
  )
  const pluginImportRoots = await resolveImportRoots(
    resolveEnvAlias(env, RuntimeEnv.PLUGIN_IMPORT_DIRS).value
  )
  return { pluginsDir, builtinDir, pluginImportRoots }
}
