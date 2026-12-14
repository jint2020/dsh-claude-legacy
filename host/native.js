import { isDeepStrictEqual } from 'node:util'
import { rename } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fail } from './store.js'
import { imageFileIds } from '../documents.js'

function conflict() { fail(409, 'Native session or source identity conflicts; original retained') }
// Move a just-written session that failed to open into the archive's trash and
// forget its markers, so nothing half-usable is left in DSH or in the archive.
async function discard(ctx, archive, id, header) {
  try {
    const persistence = ctx.sessionPersistence
    const location = typeof persistence.locate === 'function' ? await persistence.locate.call(persistence, header) : undefined
    if (typeof location?.path === 'string') await rename(dirname(location.path), join(await archive.trashDir(), Date.now() + '-' + basename(dirname(location.path))))
  } catch { /* The markers are forgotten either way; the file can be removed by hand. */ }
  for (const stage of ['owned', 'binding']) await archive.unmark(id, stage).catch(() => {})
}

// A service the plugin did not declare as a dependency cannot be read with
// ctx.get(); treat that case exactly like an absent optional service.
function optionalService(ctx, name) {
  if (typeof ctx.get !== 'function') return undefined
  try { return ctx.get(name) } catch { return undefined }
}
export function headerMatches(header, row, workspace) {
  return header?.id === row.candidate && header.cwd === workspace.path && header.createdAt === row.createdAt && header.isSeeded === false && !header.parentSession && !header.origin
}

/** Read enough of the append-only log to prove the complete imported prefix,
 * plus one following event to distinguish a continuation. Never replay over it. */
async function prefix(handle, events) {
  const { events: observed } = await handle.read(0, events.length + 1)
  const matched = Math.min(events.length, observed.length)
  for (let i = 0; i < matched; i++) if (!isDeepStrictEqual(observed[i], events[i])) conflict()
  return { matched, continued: observed.length > events.length }
}

export async function nativeStatus(ctx, archive, workspace, row) {
  const key = row.candidate
  if (!key) return 'conflict'
  const [binding, stat] = await Promise.all([archive.state(key, 'binding'), ctx.sessionPersistence.stat(key)])
  if (binding && binding.key !== row.id) return 'conflict'
  if (!stat) {
    if (ctx.sessions.get(key) || await archive.state(key, 'done')) return 'conflict'
    return binding ? 'recover' : 'new'
  }
  if (!binding || !headerMatches(stat.header, row, workspace) || (await archive.state(key, 'owned'))?.key !== row.id) return 'conflict'
  const done = await archive.state(key, 'done')
  if (done && done.key !== row.id) return 'conflict'
  return done ? 'existing' : 'recover'
}

export async function importNative({ctx, archive, workspace, row, raw, projectConversation, guard}) {
  const state = await nativeStatus(ctx, archive, workspace, row)
  if (state === 'conflict') conflict()
  const id = row.candidate
  const persistence = ctx.sessionPersistence
  const seal = () => archive.mark(id, 'done', row.id)
  const attach = async () => { await guard(); await workspace.attachSession(id) }
  // A finished import is never rewritten, so adding a file afterwards and
  // importing the same export again is a no-op rather than a conflict.
  if (state === 'existing') { await attach(); return 'skipped' }
  const projected = projectConversation(raw)
  let events = projected.events
  // Images the user supplied for this export become real image attachments on
  // the user messages that named them. Assistant messages keep their text note.
  // Reading a service the plugin did not declare as a dependency throws in
  // DSH, so look it up defensively: no image store simply means no images.
  const attachments = typeof ctx.get === 'function' ? (() => { try { return ctx.get('attachments') } catch { return undefined } })() : undefined
  const supplied = attachments ? await archive.supplements() : {}
  if (Object.keys(supplied).length && Array.isArray(projected.messageMap)) {
    const messages = Array.isArray(raw.chat_messages) ? raw.chat_messages : []
    for (const ref of projected.messageMap) {
      const event = ref.seq === null ? undefined : events[ref.seq]
      if (event?.type !== 'user/message') continue
      for (const fileUuid of imageFileIds(messages[ref.sourceIndex])) {
        const meta = supplied[fileUuid]
        if (meta === undefined || !String(meta.mediaType).startsWith('image/')) continue
        const stored = await archive.supplement(fileUuid)
        if (stored === undefined) continue
        await guard()
        const image = await attachments.saveImage({data: stored.data, mediaType: stored.meta.mediaType, name: stored.meta.name || fileUuid})
        const block = {type: 'image', attachment: image}
        events = events.map((e, i) => i === ref.seq ? {...e, data: {...e.data, content: [...e.data.content, block]}} : e)
      }
    }
  }
  let stat = await persistence.stat(id)
  if (!stat) {
    // Create through DSH's session data service, as DSH's own importer does. It
    // builds the header with this installation's format version and checks the
    // seed before any byte is stored. The Session is never entered or announced,
    // so no Agent starts and nothing becomes live.
    let data
    try { data = await ctx.sessionData.create(id, {createdAt: row.createdAt, cwd: workspace.path, isSeeded: false}, {seed: events}) }
    catch (e) {
      if (e?.name === 'SessionAlreadyExistsError' || e?.name === 'SessionAlreadyOwnedError') conflict()
      throw e
    }
    const header = data.header
    try {
      await archive.mark(id, 'binding', row.id)
      await guard()
      // Proof of ownership precedes the first durable byte, so a crash right
      // after it never leaves a written session the archive does not claim.
      await archive.mark(id, 'owned', row.id)
      await data.flush()
    } finally { await data.close() }
    // DSH replays a Session's surface when it is opened, not when the log is
    // created. Check that now, exactly as a later resume would, so a log that
    // could not be opened never stays in the history.
    try { await optionalService(ctx, 'sessionQuery')?.readSession(id) }
    catch (error) { await discard(ctx, archive, id, header); throw error }
    await attach(); await seal()
    return state === 'new' ? 'created' : 'recovered'
  }

  // Another writer could have appeared after the initial status check. Never
  // adopt a coincidentally matching header or write without our durable claim.
  if ((await archive.state(id, 'owned'))?.key !== row.id || !headerMatches(stat.header, row, workspace)) conflict()
  const read = await persistence.open(id, 'read')
  let cut
  try {
    if (!headerMatches(read.header, row, workspace)) conflict()
    cut = await prefix(read, events)
  } finally { await read.close() }
  if (cut.matched < events.length) {
    // An attached/resumed Session may be open even without an active storage
    // write. A sealed import missing its prefix is corruption, not a retry.
    if (ctx.sessions.get(id) || state === 'existing') conflict()
    const handle = await persistence.open(id, 'write')
    try {
      if (!headerMatches(handle.header, row, workspace)) conflict()
      cut = await prefix(handle, events) // recheck under the native writer lease
      if (cut.matched < events.length) await handle.append(events.slice(cut.matched))
      await handle.flush()
    } finally { await handle.close() }
  }
  if (state !== 'existing' && !cut.continued) await optionalService(ctx, 'sessionQuery')?.readSession(id)
  // Always verify membership; attaching twice is an idempotent native operation.
  await attach()
  if (state === 'existing') return 'skipped'
  await seal()
  return 'recovered'
}
