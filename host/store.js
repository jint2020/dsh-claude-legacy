import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export const sha = text => createHash('sha256').update(text).digest('hex')
// Publish immutable bytes next to the JSON objects without replacing a competing writer.
async function writeBytes(path, data) {
  const temp = join(dirname(path), '.pending-' + randomUUID())
  const f = await open(temp, 'wx', 0o600)
  try {
    try { await f.writeFile(data); await f.sync() } finally { await f.close() }
    try { await link(temp, path) } catch (e) { if (e.code !== 'EEXIST') throw e }
    await syncDirectory(dirname(path))
  } finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e }) }
}
// Canonical JSON, not a JSON.stringify replacer key list (which can drop nested keys).
export function canonical(value) {
  return JSON.stringify(value, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x)
}
export function mappedId(path, account, source) {
  const hash = sha(JSON.stringify(['dsh/claude-history/v1', path, account, source])).split('')
  hash[12] = '8' // UUIDv8 application-defined deterministic identifier
  hash[16] = ((parseInt(hash[16], 16) & 3) | 8).toString(16)
  return [hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].map(x=>x.join('')).join('-')
}
export const isRecordId = id => typeof id === 'string' && /^[a-f0-9]{64}$/u.test(id)
const isFileId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(id)
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const isSessionId = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(id)
export class ImportError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
export function fail(status, message) { throw new ImportError(status, message) }
function ownPrivate(stat) {
  return process.platform === 'win32' || (stat.uid === process.getuid() && (stat.mode & 0o077) === 0)
}
async function directory(path, write) {
  if (write) await mkdir(path, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e })
  let s
  try { s = await lstat(path) } catch (e) { if (!write && e.code === 'ENOENT') return false; throw e }
  if (!s.isDirectory() || !ownPrivate(s)) fail(500, 'Archive directory is not a private directory')
  return true
}
async function syncDirectory(path) {
  if (process.platform === 'win32') return // opening directory handles is unsupported on Windows
  const d = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try { await d.sync() } finally { await d.close() }
}
async function readJson(path) {
  let f
  try { f = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0)) }
  catch (e) { if (e.code === 'ENOENT') return undefined; throw e }
  try {
    const s = await f.stat()
    if (!s.isFile() || !ownPrivate(s) || s.size > 128 * 1024 * 1024) fail(500, 'Invalid archive object')
    return JSON.parse(await f.readFile('utf8'))
  } finally { await f.close() }
}
// Publish a complete fsynced file without replacing a competing writer. Compare
// immutable content rather than silently adopting an existing pathname.
async function publish(path, value) {
  const temp = join(dirname(path), '.pending-' + randomUUID())
  const f = await open(temp, 'wx', 0o600)
  try {
    try { await f.writeFile(JSON.stringify(value)); await f.sync() } finally { await f.close() }
    try { await link(temp, path) }
    catch (e) {
      if (e.code !== 'EEXIST') throw e
      if (canonical(await readJson(path)) !== canonical(value)) fail(409, 'Immutable archive record conflicts')
    }
    await syncDirectory(dirname(path))
  } finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e }) }
}

// Neither upload filenames, Claude IDs nor caller-provided paths become filesystem paths.
// archiveRoot is trusted operator configuration; its parent is provisioned on first commit.
export async function openArchive(archiveRoot, workspacePath, write = false) {
  if (!isAbsolute(archiveRoot) || resolve(archiveRoot) === dirname(resolve(archiveRoot))) fail(500, 'Set an absolute private archiveRoot directory')
  const root = resolve(archiveRoot), ws = join(root, sha(workspacePath))
  if (write) await mkdir(dirname(root), { recursive: true, mode: 0o700 })
  let ready = await directory(root, write) && await directory(ws, write)
  const folders = ['objects','records','mapping']
  if (ready) {
    for (const sub of folders) {
      if (!await directory(join(ws, sub), write)) { ready = false; break }
    }
  }
  const maps = (id, state) => {
    if (!isSessionId(id) || !['binding','owned','done'].includes(state)) fail(500, 'Invalid archive mapping')
    return join(ws, 'mapping', id + '.' + state + '.json')
  }
  const file = (folder, id) => {
    if (!isRecordId(id)) fail(404, 'Original not found')
    return join(ws, folder, id + '.json')
  }
  const exportRoot = join(ws, 'exports')
  const exportIndex = async () => {
    if (!ready || !await directory(exportRoot, false)) return {}
    const index = await readJson(join(exportRoot, 'index.json'))
    return isRecord(index) ? index : {}
  }
  const supplementsOf = async () => {
    if (!ready || !await directory(join(ws, 'supplements'), false)) return {}
    const index = await readJson(join(ws, 'supplements', 'index.json'))
    if (index === undefined || !isRecord(index)) return {}
    return Object.fromEntries(Object.entries(index).filter(([id, m]) => isFileId(id) && isRecord(m) && typeof m.sha === 'string'))
  }
  return {
    async list() {
      if (!ready) return []
      const result = []
      for (const n of await readdir(join(ws, 'records'))) {
        if (!/^[a-f0-9]{64}\.json$/u.test(n)) continue
        const row = await readJson(join(ws, 'records', n))
        if (row.id + '.json' !== n) fail(500, 'Invalid archive index')
        result.push(row)
      }
      return result
    },
    record: id => ready ? readJson(file('records', id)) : undefined,
    async original(row) {
      const value = await readJson(file('objects', row.digest))
      if (value === undefined || sha(canonical(value)) !== row.digest) fail(500, 'Original integrity check failed')
      return value
    },
    async save(row, raw) {
      if (!write) throw new Error('Read-only archive')
      await publish(file('objects', row.digest), raw)
      await publish(file('records', row.id), row)
    },
    state: (id, stage) => ready ? readJson(maps(id, stage)) : undefined,
    mark: (id, stage, key) => {
      if (!write) throw new Error('Read-only archive')
      return publish(maps(id, stage), { key })
    },
    // Forget one import marker after the session it described has been removed.
    unmark: async (id, stage) => {
      if (!write) throw new Error('Read-only archive')
      if (!isSessionId(id) || !['binding','owned','done'].includes(stage)) fail(400, 'Invalid import marker')
      await unlink(maps(id, stage)).catch(e => { if (e.code !== 'ENOENT') throw e })
    },
    // Every readable Artifact and document is also written once as a real file, so
    // a session can link to a path that DSH's own preview can open.
    ensureExport: async (row, name, content) => {
      if (!write) throw new Error('Read-only archive')
      if (!isRecordId(row.id) || typeof content !== 'string' || !content.length) fail(500, 'Invalid export record')
      const index = await exportIndex(), known = index[row.id]
      if (isRecord(known) && typeof known.path === 'string') {
        try { if ((await lstat(known.path)).isFile()) return known.path } catch { /* rewritten below */ }
      }
      const dir = join(exportRoot, row.kind, row.id)
      for (const step of [exportRoot, join(exportRoot, row.kind), dir]) await directory(step, true)
      const path = join(dir, name)
      await writeBytes(path, Buffer.from(content, 'utf8'))
      index[row.id] = {path}
      // The index changes with every export, so it is replaced atomically instead of published once.
      const pending = join(exportRoot, '.pending-' + randomUUID())
      const f = await open(pending, 'wx', 0o600)
      try { await f.writeFile(JSON.stringify(index)); await f.sync() } finally { await f.close() }
      await rename(pending, join(exportRoot, 'index.json'))
      await syncDirectory(exportRoot)
      return path
    },
    exportPath: async id => {
      const known = (await exportIndex())[id]
      return isRecord(known) && typeof known.path === 'string' ? known.path : null
    },
    // Removed native sessions are moved here, not erased, so a mistake can be undone by hand.
    trashDir: async () => { await directory(join(ws, 'trash'), true); return join(ws, 'trash') },
    // A file the user supplies for an attachment Claude's export only names.
    // Bytes are stored by content hash; the index maps the export's file id to them.
    supplements: supplementsOf,
    putSupplement: async (id, meta, data) => {
      if (!write) throw new Error('Read-only archive')
      if (!isFileId(id)) fail(400, 'Invalid file id')
      const digest = sha(data)
      await directory(join(ws, 'supplements'), true)
      await writeBytes(join(ws, 'supplements', digest), data)
      const index = {...await supplementsOf(), [id]: {...meta, sha:digest, size:data.byteLength}}
      await publish(join(ws, 'supplements', 'index.json'), index)
      return index[id]
    },
    supplement: async id => {
      if (!ready || !isFileId(id)) return undefined
      const meta = (await supplementsOf())[id]
      if (meta === undefined) return undefined
      const path = join(ws, 'supplements', meta.sha)
      if (!isRecordId(meta.sha)) return undefined
      let f
      try { f = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0)) }
      catch (e) { if (e.code === 'ENOENT') return undefined; throw e }
      try {
        const s = await f.stat()
        if (!s.isFile() || s.size > 32 * 1024 * 1024) return undefined
        const data = new Uint8Array(await f.readFile())
        return sha(data) === meta.sha ? {meta, data} : undefined
      } finally { await f.close() }
    },
  }
}
