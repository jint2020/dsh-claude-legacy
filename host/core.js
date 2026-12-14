import { randomUUID } from 'node:crypto'
import { cp, realpath, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { canonical, fail, ImportError, isRecordId, isSessionId, mappedId, openArchive, sha } from './store.js'
import { headerMatches, importNative, nativeStatus } from './native.js'
import { rebuildArtifacts, collectWrittenFiles, artifactLinkMap, exportFileName } from '../documents.js'

const kinds = ['conversations','projects','memories','manifests','artifacts','files']
export const limits = Object.freeze({ fileBytes:128*1024*1024, stageBytes:512*1024*1024, files:64, plans:16, records:4096, ttlMs:15*60*1000 })
const stringId = value => typeof value === 'string' && value.length > 0 && value.length <= 512 ? value : null
const label = value => typeof value === 'string' && value.trim() ? value.trim().slice(0,180) : null
const emptyCatalog = () => Object.fromEntries(kinds.map(k => [k, []]))

function metadata(kind, raw, path, summarize) {
  const digest = sha(canonical(raw)), id = sha(JSON.stringify([kind, digest]))
  const row = { id, kind, digest }
  if (kind === 'conversations') {
    const source = stringId(raw.uuid ?? raw.id)
    const account = raw.account?.uuid ?? raw.account_uuid ?? raw.account_id ?? null
    // null is a separate namespace, not the string "unscoped" from an export.
    const candidate = source && (account === null || stringId(account)) ? mappedId(path, account, source) : null
    const { title, createdAt, messageCount, mainMessageCount, leafCount } = summarize(raw)
    return {...row, candidate, title:label(title) ?? 'Claude', createdAt, messageCount, mainMessageCount, leafCount}
  }
  const fallback = { projects:'Claude project', memories:'Claude memory', manifests:'Export manifest', artifacts:'Claude artifact', files:'Claude document' }
  // An Artifact keeps its type and dates so the list can describe it without loading the record.
  if (kind === 'artifacts') return {...row, title:label(raw.title) ?? fallback[kind], artifactType:label(raw.type), createdAt:raw.created_at ?? null}
  return {...row, title:label(raw.name ?? raw.title) ?? fallback[kind]}
}

/** Private host API. Never mount these methods on a raw webServer or on a
 * guest-capable Remote; only exact owner-gated connection.fetch routes call it. */
export function createImporter({ctx, archiveRoot, parseUpload, projectConversation, summarizeConversation, now=Date.now}) {
  const uploads = new Map(), plans = new Map()
  let stagedBytes = 0
  function purge() {
    for (const [key, entry] of uploads) if (entry.expires <= now()) {
      stagedBytes -= entry.bytes; uploads.delete(key)
    }
    for (const [key, p] of plans) if (p.expires <= now() || p.tokens.some(t => !uploads.has(t))) plans.delete(key)
  }
  const timer = setInterval(purge, 30_000); timer.unref?.()
  const dispose = () => { clearInterval(timer); uploads.clear(); plans.clear(); stagedBytes=0 }
  async function target(id) {
    if (typeof id !== 'string' || !id || id.length > 256 || id.trim() !== id) fail(400,'A registered workspaceId is required')
    const w = ctx.workspaceRegistry.get(id)
    if (!w || w.id !== id || !w.path || await realpath(w.path).catch(()=>null) !== w.path || !(await stat(w.path).catch(()=>null))?.isDirectory()) fail(404,'Workspace not found')
    return w
  }
  const bound = (value, w) => value && value.workspaceId === w.id && value.path === w.path
  function tokensOf(w, keys) {
    if (!Array.isArray(keys) || !keys.length || keys.length > limits.files || keys.some(t=>!isSessionId(t)) || new Set(keys).size !== keys.length) fail(400,'Invalid upload token list')
    return keys.map(k => {
      const value = uploads.get(k)
      if (!bound(value,w)) fail(404,'Upload expired or not found in this workspace')
      return value
    })
  }
  async function upload(workspaceId, name, bytes) {
    purge()
    const w = await target(workspaceId)
    if (typeof name !== 'string' || !name || name.length > 255 || /[\\/:\x00-\x1f\x7f]/u.test(name) || name === '.' || name === '..') fail(400,'Invalid upload filename')
    if (bytes.byteLength > limits.fileBytes) fail(413,'Upload too large')
    // The UI may upload again before every preflight. Reuse byte-identical
    // inputs only inside this workspace and with the same parser filename.
    const hash = sha(bytes)
    for (const [token, prior] of uploads) if (bound(prior,w) && prior.name === name && prior.hash === hash) {
      prior.expires = now()+limits.ttlMs; return {token}
    }
    if (uploads.size >= limits.files || bytes.byteLength + stagedBytes > limits.stageBytes) fail(413,'Staging budget exceeded; select fewer or smaller files')
    let value
    try { value = await parseUpload(bytes, name) } catch (e) {
      if (e?.code !== 'unsupported-file') fail(400,'Invalid, unsupported or oversized Claude archive / JSON file: '+name)
      value = {...emptyCatalog(), sizeBytes:0, warnings:['Unsupported shard; skipped: '+name]}
    }
    const size = Math.max(value.sizeBytes ?? bytes.byteLength, bytes.byteLength)
    if (!Number.isSafeInteger(size) || size + stagedBytes > limits.stageBytes || uploads.size >= limits.files) fail(413,'Expanded staging budget exceeded')
    const token = randomUUID()
    stagedBytes+=size; uploads.set(token,{workspaceId,path:w.path,name,hash,value,bytes:size,expires:now()+limits.ttlMs})
    return {token}
  }
  // Artifacts and files Claude wrote exist only as tool calls inside the
  // conversations. Replay them into readable records and report which Artifact
  // ids ended up with text, so native sessions can point at the local copy.
  function deriveDocuments(rows) {
    const conversations = rows.filter(r => r.row.kind === 'conversations').map(r => r.raw)
    const titleAt = i => label(conversations[i]?.name ?? conversations[i]?.title)
    const artifactIds = new Set()
    // Artifacts that arrived with their text (a frames shard) are already readable.
    for (const r of rows) if ((r.row.kind === 'artifacts' || r.row.kind === 'files') && typeof r.raw.content === 'string') r.row.hasText = true
    const put = (kind, raw) => {
      const row = metadata(kind, raw, '', summarizeConversation)
      row.hasText = true
      rows.push({row, raw})
      return row
    }
    for (const a of rebuildArtifacts(conversations)) {
      artifactIds.add(a.id)
      const content = {content:a.content, complete:a.complete, applied:a.applied, skipped:a.skipped, rebuilt:true,
        conversationTitle:titleAt(a.conversationIndex)}
      // A frames-shard index row for the same Artifact is merged, not duplicated.
      const at = rows.findIndex(r => r.row.kind === 'artifacts' && typeof r.raw.link === 'string' && r.raw.link.split('/').pop() === a.id)
      if (at >= 0) { const merged = {...rows[at].raw, ...content}; rows[at] = {row:{...metadata('artifacts', merged, '', summarizeConversation), hasText:true}, raw:merged} }
      else put('artifacts', {id:a.id, title:a.title ?? a.id, type:a.type, link:'https://claude.ai/artifact/' + a.id,
        created_at:a.createdAt, updated_at:a.updatedAt, ...content})
    }
    for (const f of collectWrittenFiles(conversations)) {
      put('files', {path:f.path, name:f.name, content:f.content, source:f.source, created_at:f.createdAt, updated_at:f.updatedAt,
        writes:f.writes, conversationTitle:titleAt(f.conversationIndex)})
    }
    return artifactIds
  }
  function collect(w, files) {
    const rows = new Map(), byNative = new Map(), ambiguous = new Set(), warnings = new Set()
    const names = new Set(files.map(f=>f.name)); let duplicates=0
    for (const f of files) {
      for (const warning of f.value.warnings ?? []) warnings.add(warning)
      for (const kind of kinds) for (const raw of f.value[kind]) {
        let row
        try { row = metadata(kind,raw,w.path,summarizeConversation) }
        catch { fail(400,'Could not project a source record in: '+f.name) }
        if (rows.has(row.id)) {duplicates++;continue}
        if (rows.size >= limits.records) fail(413,'Too many source records; split this batch')
        rows.set(row.id,{row,raw})
        if (row.candidate) {
          if (byNative.has(row.candidate)) ambiguous.add(row.candidate)
          byNative.set(row.candidate, row.id)
        }
        if (kind === 'manifests' && Array.isArray(raw.data_files)) {
          for (const part of raw.data_files) {
            const filename = part?.filename
            if (typeof filename === 'string' && /^(conversations|design_chats|memories|projects)(?:-\d+)?\.zip$/iu.test(filename) && !names.has(filename)) warnings.add('Manifest shard not selected: '+filename)
          }
        }
      }
    }
    if (duplicates) warnings.add('Identical duplicate records ignored: '+duplicates)
    const list = [...rows.values()]
    const artifactIds = deriveDocuments(list)
    if (list.length > limits.records) fail(413,'Too many source records; split this batch')
    return {rows:list,ambiguous,warnings:[...warnings],artifactIds}
  }
  async function preflight({workspaceId,tokens}, signal) {
    purge(); const w = await target(workspaceId)
    const files = tokensOf(w,tokens), archive = await openArchive(archiveRoot,w.path)
    const {rows,ambiguous,warnings,artifactIds} = collect(w,files)
    const summary={conversations:0,messages:0,mainMessages:0,leaves:0,projects:0,memories:0,manifests:0,artifacts:0,files:0,newSessions:0,existingSessions:0,conflicts:0,recoverable:0,emptyConversations:0}
    for (const {row} of rows) {
      signal?.throwIfAborted(); summary[row.kind]++
      if (row.kind !== 'conversations') continue
      summary.messages+=row.messageCount; summary.mainMessages+=row.mainMessageCount; summary.leaves+=row.leafCount
      if (!row.messageCount) summary.emptyConversations++
      const s = ambiguous.has(row.candidate) ? 'conflict' : await nativeStatus(ctx,archive,w,row)
      summary[{new:'newSessions',existing:'existingSessions',conflict:'conflicts',recover:'recoverable'}[s]]++
    }
    if (!rows.length) warnings.push('No supported records selected')
    const old = [...plans].find(([,p])=>bound(p,w) && JSON.stringify(p.tokens)===JSON.stringify(tokens))
    if (!old && plans.size>=limits.plans) plans.delete(plans.keys().next().value)
    const planId = old?.[0] ?? randomUUID()
    plans.set(planId,{workspaceId,path:w.path,tokens:[...tokens],expires:Math.min(...files.map(f=>f.expires))})
    return {planId,summary,warnings}
  }
  async function commit({workspaceId,planId}, signal) {
    purge(); const w = await target(workspaceId), plan = plans.get(planId)
    if (!bound(plan,w)) fail(404,'Plan expired or not found in this workspace')
    const {rows,ambiguous,artifactIds}=collect(w,tokensOf(w,plan.tokens))
    if (!rows.length) fail(400,'No supported records to import')
    const archive=await openArchive(archiveRoot,w.path,true)
    const artifactLinks=await withLocalLinks(archive, rows)
    const result={created:0,skipped:0,recovered:0,conflicts:0,failed:0,projects:0,memories:0,manifests:0,artifacts:0,files:0,sessionIds:[],issues:[]}
    const guard=async()=>{
      signal?.throwIfAborted()
      const current = await target(w.id)
      if (current.path !== w.path) fail(404,'Workspace changed during import')
    }
    for (const {row,raw} of rows) {
      await guard()
      let archived=false
      try {
        await archive.save(row,raw); archived=true
        if (row.kind!=='conversations') { result[row.kind]++; continue }
        if (ambiguous.has(row.candidate)) fail(409,'Conflicting revisions in the same batch; both originals retained')
        const status=await importNative({ctx,archive,workspace:w,row,raw,
          projectConversation:source=>projectConversation(source,{artifactLinks}),guard})
        result[status]++;result.sessionIds.push(row.candidate)
      } catch(e) {
        signal?.throwIfAborted(); if (e instanceof ImportError && e.status === 404) throw e
        const conflict=e instanceof ImportError && e.status===409
        result[conflict?'conflicts':'failed']++
        result.issues.push({id:row.id,kind:row.kind,title:row.title,originalId:archived?row.id:null,reason:conflict?e.message:'Record not completed; repeat this import to retry'})
      }
    }
    return result
  }
  async function catalog(workspaceId) {
    const w=await target(workspaceId), archive=await openArchive(archiveRoot,w.path), result=emptyCatalog()
    for (const row of await archive.list()) {
      const {candidate,digest,kind,...meta}=row
      if (!kinds.includes(kind)) fail(500,'Invalid archive index')
      if (kind==='conversations') meta.sessionId=candidate && (await archive.state(candidate,'done'))?.key===row.id ? candidate : null
      result[kind].push(meta)
    }
    result.conversations.sort((a,b)=>b.createdAt-a.createdAt || a.id.localeCompare(b.id))
    return result
  }
  // The type is read from the bytes themselves; a caller's declared type is never trusted.
  function sniff(data) {
    const at = i => data[i] ?? -1, ascii = (i, s) => [...s].every((c, n) => at(i + n) === c.charCodeAt(0))
    if (ascii(0, '\x89PNG\r\n\x1a\n')) return 'image/png'
    if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
    if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'image/gif'
    if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
    if (ascii(0, '%PDF-')) return 'application/pdf'
    return null
  }
  async function addSupplement(workspaceId, id, name, bytes) {
    purge(); const w = await target(workspaceId)
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(id)) fail(400,'Invalid file id')
    if (!(bytes.byteLength > 0) || bytes.byteLength > 20 * 1024 * 1024) fail(413,'A supplement must be between 1 byte and 20 MiB')
    const mediaType = sniff(bytes)
    if (mediaType === null) fail(415,'Only PNG, JPEG, GIF and WebP images or PDF files can be added')
    const clean = typeof name === 'string' ? Array.from(name.replace(/[\u0000-\u001f\u007f/\\]+/gu, ' ').trim()).slice(0, 120).join('') : ''
    const meta = await (await openArchive(archiveRoot, w.path, true)).putSupplement(id, {name: clean || 'file', mediaType, addedAt: new Date().toISOString()}, bytes)
    return {fileUuid: id, ...meta}
  }
  async function supplementFile(workspaceId, id) {
    const w = await target(workspaceId), found = await (await openArchive(archiveRoot, w.path)).supplement(id)
    if (!found) fail(404,'Supplement not found')
    return new Response(found.data, {headers: {'content-type': found.meta.mediaType, 'content-length': String(found.data.byteLength),
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline'}})
  }
  async function original(workspaceId,kind,id) {
    const w=await target(workspaceId), archive=await openArchive(archiveRoot,w.path)
    if (!kinds.includes(kind)) fail(404,'Original not found')
    const native=kind==='conversations' && isSessionId(id)
    const recordId=native ? (await archive.state(id,'done'))?.key : id
    if (!isRecordId(recordId)) fail(404,'Original not found')
    const row=await archive.record(recordId)
    if (row?.id!==recordId || row.kind!==kind || (native && row.candidate!==id)) fail(404,'Original not found')
    const value=await archive.original(row)
    return kind==='conversations'
      ? {conversation:value,sessionId:row.candidate && (await archive.state(row.candidate,'done'))?.key===row.id?row.candidate:null, supplements:await archive.supplements()}
      : {original:value, localPath: await archive.exportPath(row.id)}
  }
  // Write each readable Artifact and document as a file once, then map every
  // claude.ai Artifact link in the conversations to the file it names.
  // `entries` are {row, raw} pairs. An import holds every record in memory and
  // has not saved it yet; session management passes records already in the archive.
  async function withLocalLinks(archive, entries) {
    const exported = new Map(), texts = new Map()
    const record = async entry => entry.raw ?? archive.original(entry.row)
    for (const entry of entries) {
      const row = entry.row
      if ((row.kind !== 'artifacts' && row.kind !== 'files') || typeof row.id !== 'string') continue
      try {
        const raw = await record(entry)
        if (typeof raw?.content !== 'string' || !raw.content.length) continue
        texts.set(row.id, raw)
        exported.set(row.id, await archive.ensureExport(row, exportFileName(raw), raw.content))
      } catch { /* A file that could not be written stays readable in the archive only. */ }
    }
    const artifacts = entries.map(e => e.row).filter(r => r.kind === 'artifacts' && exported.has(r.id))
    const pairs = artifactLinkMap(
      await Promise.all(entries.filter(e => e.row.kind === 'conversations').map(record)),
      artifacts.map(r => texts.get(r.id)))
    const artifactLinks = new Map()
    for (const row of artifacts) if (typeof texts.get(row.id)?.id === 'string') artifactLinks.set(texts.get(row.id).id, exported.get(row.id))
    for (const [short, uuid] of pairs) {
      const hit = artifacts.find(r => texts.get(r.id)?.id === uuid)
      if (hit) artifactLinks.set(short, exported.get(hit.id))
    }
    return artifactLinks
  }
  // ---- Managing sessions this plugin imported ------------------------------------
  // pristine     imported and never continued, renamed or otherwise changed
  // archived     the same, but hidden by DSH's own archive
  // continued    the user kept chatting or renamed it; never removed automatically
  // open / missing
  const WHY = {
    continued: '已在 DSH 中续聊或改名，删除会丢失这些内容；未处理。',
    open: '此会话正在 DSH 中打开，请先关闭它再试。',
    missing: '找不到对应的原生会话，或它已不属于本插件的导入记录。',
  }
  async function sessionState(archive, w, row, expectedTitle) {
    const id = row.candidate, persistence = ctx.sessionPersistence
    if (!id || (await archive.state(id, 'done'))?.key !== row.id) return 'missing'
    if (ctx.sessions.get(id)) return 'open'
    const stat = await persistence.stat(id)
    if (!stat || !headerMatches(stat.header, row, w)) return 'missing'
    const handle = await persistence.open(id, 'read')
    try {
      // An import always ends with its own title event; any later turn or rename adds events after it.
      const { events } = await handle.read()
      const last = events.at(-1)
      if (!(events.length > 1 && last?.type === 'session/title' && last.data?.title === expectedTitle)) return 'continued'
      return ctx.workspaceRegistry.archivedSessionIds.includes(id) ? 'archived' : 'pristine'
    } finally { await handle.close() }
  }
  // The session directory of the jsonl backend, checked to sit inside the configured store.
  async function sessionDirectory(persistence, header) {
    if (typeof persistence.locate !== 'function' || typeof persistence.config?.root !== 'string') fail(501, '当前会话存储后端不支持移除会话')
    const location = await persistence.locate.call(persistence, header)
    const root = resolve(persistence.config.root), dir = dirname(String(location?.path))
    if (location?.kind !== 'jsonl' || !(dir + sep).startsWith(root + sep) || dir === root) fail(500, 'Refusing to move a session outside the session store')
    return dir
  }
  async function manage({ workspaceId, action, ids }, signal) {
    purge(); const w = await target(workspaceId), archive = await openArchive(archiveRoot, w.path, true)
    const every = await archive.list()
    const artifactLinks = await withLocalLinks(archive, every.map(row => ({row})))
    const all = every.filter(r => r.kind === 'conversations' && r.candidate)
    const chosen = Array.isArray(ids) && ids.length ? all.filter(r => ids.includes(r.id)) : all
    if (action === 'inspect') {
      const sessions = []
      for (const row of chosen) {
        signal?.throwIfAborted()
        sessions.push({ id: row.id, sessionId: row.candidate, title: row.title, state: await sessionState(archive, w, row, summarizeConversation(await archive.original(row)).title) })
      }
      return { sessions }
    }
    if (!['archive', 'unarchive', 'remove', 'rebuild'].includes(action)) fail(400, 'Unknown management action')
    const result = { archived: 0, unarchived: 0, removed: 0, rebuilt: 0, skipped: 0, issues: [] }
    const registry = ctx.workspaceRegistry
    for (const row of chosen) {
      await guard0(signal, w)
      try {
        const id = row.candidate, archived = registry.archivedSessionIds.includes(id)
        if (action === 'archive' || action === 'unarchive') {
          if (action === 'archive' && !archived) await registry.archiveSession(id)
          if (action === 'unarchive' && archived) await registry.unarchiveSession(id)
          result[action === 'archive' ? 'archived' : 'unarchived']++
          continue
        }
        const raw = await archive.original(row), expected = summarizeConversation(raw).title
        const state = await sessionState(archive, w, row, expected)
        if (state !== 'pristine' && state !== 'archived') { result.skipped++; result.issues.push({ id: row.id, title: row.title, reason: WHY[state] ?? '未处理。' }); continue }
        const stat = await ctx.sessionPersistence.stat(id)
        const dir = await sessionDirectory(ctx.sessionPersistence, stat.header)
        if (archived) await registry.unarchiveSession(id)
        // detachSession belongs to the Workspace entity, not to the registry.
        await ctx.workspaceRegistry.get(w.id)?.detachSession(id)
        // Move first, then forget the markers: an interruption leaves a restorable session, never a half-deleted one.
        const trash = await archive.trashDir(), dest = join(trash, Date.now() + '-' + basename(dir))
        try { await rename(dir, dest) } catch (e) {
          if (e.code !== 'EXDEV') throw e
          await cp(dir, dest, { recursive: true }); await rm(dir, { recursive: true, force: true })
        }
        for (const stage of ['done', 'owned', 'binding']) await archive.unmark(id, stage)
        result.removed++
        if (action !== 'rebuild') continue
        const outcome = await importNative({ ctx, archive, workspace: w, row, raw, projectConversation: source => projectConversation(source, { artifactLinks }), guard: () => guard0(signal, w) })
        if (outcome !== 'created') { result.issues.push({ id: row.id, title: row.title, reason: '旧会话已移入回收站，但重新导入未完成；再次导入即可恢复。' }); continue }
        result.rebuilt++
      } catch (e) {
        signal?.throwIfAborted()
        result.issues.push({ id: row.id, title: row.title, reason: e instanceof ImportError ? e.message : '操作未完成；该会话未被改动或可从回收站恢复。' })
      }
    }
    return result
  }
  const guard0 = async (signal, w) => {
    signal?.throwIfAborted()
    if ((await target(w.id)).path !== w.path) fail(404, 'Workspace changed during the operation')
  }
  return {upload,preflight,commit,catalog,original,addSupplement,supplementFile,manage,dispose,workspaces:()=>({workspaces:ctx.workspaceRegistry.list().map(({id,title,path})=>({id,title,path}))})}
}
