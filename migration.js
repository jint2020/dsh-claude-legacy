import { rewriteArtifactLinks } from './documents.js'

// Standalone, deterministic projection. Do not use source data as DSH event
// names, instructions, providers, tools, URLs or attachment references.
const ROOT_IDS = new Set(['00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000000'])
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const sourceId = value => typeof value === 'string' && value.trim() !== '' ? value : null
const safeId = id => id !== null && /^[A-Za-z0-9_.:-]{1,128}$/u.test(id)

// Claude uses zoned ISO timestamps with fractional seconds. Never consult the
// machine timezone (interpret a zone-less ISO timestamp as UTC). Numeric input
// is epoch milliseconds. Reject invalid dates rather than Date.parse rollovers.
function epoch(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15 ? Math.abs(value) : null
  if (typeof value !== 'string') return null
  const m = /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?)?$/u.exec(value)
  if (!m) return null
  const day = Date.parse(m[1] + 'T00:00:00Z')
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== m[1]) return null
  const time = Date.parse(m[1] + 'T' + (m[2] ?? '00') + ':' + (m[3] ?? '00') + ':' + (m[4] ?? '00') + '.' + (m[5] ?? '').slice(0, 3).padEnd(3, '0') + (m[6] ?? 'Z'))
  return Number.isSafeInteger(time) && time >= 0 ? time : null
}

function nativeTitle(c) {
  const raw = (typeof c.name === 'string' ? c.name : typeof c.title === 'string' ? c.title : '')
    .replace(/[\u0000-\u001f\u007f\s]+/gu, ' ').trim()
  // The bundled session-title plugin defaults to 80 UTF-8 bytes.
  let bytes = 0, title = ''
  for (const char of raw) {
    const cp = char.codePointAt(0)
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
    if (bytes > 80) break
    title += char
  }
  return title.trimEnd() || '未命名 Claude 对话'
}

function readConversation(c) {
  if (!isRecord(c)) throw new TypeError('Expected a Claude conversation object')
  const key = Object.hasOwn(c, 'chat_messages') ? 'chat_messages' : 'messages'
  if (!Array.isArray(c[key])) throw new TypeError('Expected a Claude conversation message array')
  const rows = c[key]
  const byId = new Map()
  const diagnostics = { missingIds: 0, duplicateIdRows: 0, missingParentFields: 0, missingParents: 0, ambiguousParents: 0, cyclesBroken: 0, unknownMessageTimes: 0, unsupportedRoles: 0 }
  const nodes = rows.map((row, i) => {
    const id = sourceId(row?.uuid)
    if (id === null) diagnostics.missingIds++
    else if (byId.has(id)) { byId.set(id, -1); diagnostics.duplicateIdRows++ }
    else byId.set(id, i)
    const envelope = key === 'messages' && isRecord(row?.content) ? row.content : null
    const roleOf = role => role === 'user' || role === 'human' ? 'user' : role === 'assistant' ? 'assistant' : null
    const role = roleOf(row?.sender ?? row?.role)
    // Conflicting roles are not licensed to enter the model history either.
    const allowed = role && (row?.role == null || roleOf(row.role) === role) && (envelope?.role == null || roleOf(envelope.role) === role)
    if (!allowed) diagnostics.unsupportedRoles++
    const created = epoch(row?.created_at) ?? epoch(envelope?.timestamp)
    const updated = epoch(row?.updated_at)
    if (created === null && updated === null) diagnostics.unknownMessageTimes++
    return { i, id, row, envelope, role: allowed ? role : null, time: created ?? updated, updated, parent: -1 }
  })
  // Only a wholly flat export is chronological by array order. For a tree,
  // a missing edge must never silently join two unrelated roots/branches.
  const flat = !rows.some(row => isRecord(row) && Object.hasOwn(row, 'parent_message_uuid'))
  for (const n of nodes) {
    if (flat) { n.parent = n.i - 1; continue }
    if (!isRecord(n.row) || !Object.hasOwn(n.row, 'parent_message_uuid')) { diagnostics.missingParentFields++; continue }
    const p = n.row.parent_message_uuid
    if (p === null || p === '' || ROOT_IDS.has(p)) continue
    const parent = byId.get(p)
    if (parent === undefined) diagnostics.missingParents++
    else if (parent === -1) diagnostics.ambiguousParents++
    else n.parent = parent
  }
  // Iterative three-color traversal: one deterministic cut per cycle, at its
  // lowest source index. O(n) including arbitrarily deep/out-of-order chains.
  const state = new Uint8Array(nodes.length)
  for (const n of nodes) {
    if (state[n.i]) continue
    let i = n.i
    const visited = []
    while (i >= 0 && !state[i]) {
      visited.push(i); state[i] = 1; i = nodes[i].parent
    }
    if (i >= 0 && state[i] === 1) {
      let cut = i
      for (let j = nodes[i].parent; j !== i; j = nodes[j].parent) cut = Math.min(cut, j)
      nodes[cut].parent = -1
      diagnostics.cyclesBroken++
    }
    for (const j of visited) state[j] = 2
  }
  const hasChild = new Uint8Array(nodes.length)
  let roots = 0, firstTime = null, lastTime = 0
  for (const n of nodes) {
    if (n.parent >= 0) hasChild[n.parent] = 1
    else roots++
    if (n.time !== null) firstTime = firstTime === null ? n.time : Math.min(firstTime, n.time)
    lastTime = Math.max(lastTime, n.time ?? 0, n.updated ?? 0)
  }
  let leaf = -1, leaves = 0
  for (const n of nodes) if (!hasChild[n.i]) {
    leaves++
    // Source index breaks timestamp ties, including all-missing timestamps.
    if (leaf < 0 || (n.time ?? -1) >= (nodes[leaf].time ?? -1)) leaf = n.i
  }
  let branchRule = leaf < 0 ? 'empty' : flat ? 'source-order' : 'latest-leaf'
  for (const hint of [c.current_leaf_message_uuid, c.current_message_uuid, c.current_message_id]) {
    const ix = byId.get(hint)
    if (ix !== undefined && ix >= 0 && !hasChild[ix]) { leaf = ix; branchRule = 'explicit-leaf'; break }
  }
  const chain = []
  for (let i = leaf; i >= 0; i = nodes[i].parent) chain.push(nodes[i])
  chain.reverse()
  const updated = epoch(c.updated_at)
  const createdAt = epoch(c.created_at) ?? firstTime ?? updated ?? 0
  const summary = { title: nativeTitle(c), createdAt, updatedAt: Math.max(createdAt, updated ?? 0, lastTime), messageCount: rows.length, mainMessageCount: chain.length, leafCount: leaves, rootCount: roots, selectedLeafIndex: leaf < 0 ? null : leaf, selectedLeafId: nodes[leaf]?.id ?? null, branchRule, diagnostics }
  return { key, chain, byId, summary }
}

/** Cheap preview; time values are epoch ms, counts include unprojectable source
 * rows. leafCount/rootCount describe the repaired forest; mainMessageCount is
 * the number of rows on the selected ancestry path, not a count of turns. */
export function summarizeConversation(c) { return readConversation(c).summary }

const nonTextLabels = new Map([
  ['tool_use', '历史工具调用'], ['tool_call', '历史工具调用'], ['tool_result', '历史工具结果'],
  ['thinking', '思考块'], ['redacted_thinking', '思考块'], ['injected_prompt_block', '历史提示块'],
  ['image', '图片'], ['document', '文档'], ['token_budget', '非正文元数据'],
])

// A display name for an exported image/document/attachment, or null. The export
// carries only a file id and a name, never the file's bytes.
function fileNameOf(value) {
  const raw = [value?.title, value?.file_name, value?.name].find(v => typeof v === 'string' && v.trim())
  if (raw === undefined) return null
  const clean = raw.replace(/[\u0000-\u001f\u007f]+/gu, ' ').trim()
  return clean ? Array.from(clean).slice(0, 120).join('') : null
}
const isFileBlock = value => value?.type === 'image' || value?.type === 'document' || value?.type === 'file'

const NO_ARTIFACTS = new Map()
function messageContent(n, key, artifactIds) {
  const { row, envelope } = n
  // Only unwrap a design-chat message envelope, never a typed content block
  // (a tool_result can itself carry a string in its content property).
  const designMessage = envelope && !Object.hasOwn(envelope, 'type') && (envelope.kind == null || envelope.kind === 'chat')
    && (typeof envelope.content === 'string' || Array.isArray(envelope.contentBlocks))
  const blocks = designMessage ? envelope.contentBlocks : row.content
  const result = [], notes = new Map(), namedFiles = new Map()
  const note = (label, count = 1) => { if (count) notes.set(label, (notes.get(label) ?? 0) + count) }
  // Links to Claude online Artifacts would open a page that needs a Claude
  // login; name the local copy instead of keeping the remote address.
  const text = value => { if (typeof value === 'string' && value.length) result.push({ type: 'text', text: rewriteArtifactLinks(value, artifactIds) }) }
  if (Array.isArray(blocks) && blocks.length) {
    // The legacy flattened text can repeat text blocks AND contain serialized
    // tools/hidden prompts. NEVER append or fall back to it for nonempty blocks.
    for (const b of blocks) {
      if (b?.type === 'text' && typeof b.text === 'string' && !b.hidden && !b.hidden_in_chat) {
        text(b.text)
        if (Array.isArray(b.citations)) note('引用', b.citations.length)
      } else {
        const label = nonTextLabels.get(b?.type) ?? '非正文或隐藏块'
        const name = isFileBlock(b) ? fileNameOf(b) : null
        if (name) namedFiles.set(label + '「' + name + '」', 1)
        else note(label)
      }
    }
  } else if (blocks == null || Array.isArray(blocks)) text(envelope ? envelope.content : row.text)
  else if (typeof blocks === 'string' && !envelope) text(blocks)
  else note('未识别的内容结构')
  for (const [owner, field, label] of [[row, 'files', '文件'], [row, 'attachments', '附件'], [envelope, 'attachments', '附件']]) {
    const items = owner?.[field]
    if (!Array.isArray(items)) { note(label, items == null ? 0 : 1); continue }
    for (const item of items) {
      // Opaque ids (plain strings or id-only objects) stay a count; named files are listed.
      const name = fileNameOf(isFileBlock(item) ? item : {name:item?.file_name ?? item?.name})
      if (name) namedFiles.set((isFileBlock(item) ? nonTextLabels.get(item.type) ?? label : label) + '「' + name + '」', 1)
      else note(label)
    }
  }
  if (envelope?.turnChanges != null) note('设计更改记录')
  if (notes.size || namedFiles.size || result.length === 0) {
    const counted = [...notes].map(([label, count]) => label + ' ×' + count).join('、')
    const files = [...namedFiles.keys()].join('、')
    const listed = [counted, files && files + '（Claude 导出未包含这些文件的内容）'].filter(Boolean).join('、') || '无可投影正文'
    result.push({ type: 'text', text: '[Claude 导入：' + listed + '；见原始记录 ' + key + '[' + n.i + ']。]' })
  }
  return result
}

/** Produce a DSH v4 native log for a non-seeded header, without touching any
 * store. messageMap contains one {sourceIndex,sourceId,messageId,seq} per main
 * row. seq/messageId are null for privileged or unrecognized roles: their
 * original bytes remain archive-only. Off-branch rows stay archive-only too. */
export function projectConversation(c, options = {}) {
  const { key, chain, byId, summary } = readConversation(c)
  const events = [], messageMap = []
  let time = summary.createdAt, turn = 0, step = 0, open = false, replied = false
  const prefix = 'claude-archive@' + (safeId(sourceId(c.uuid)) ? c.uuid : 'local') + '/'
  function add(type, data, surface = false) {
    const seq = events.length
    events.push({ type, seq, time, data, ...(surface ? { surfaceOp: 'append' } : {}) })
    return seq
  }
  function finish() {
    if (!open) return
    add('step/end', { turn, step })
    const reason = replied ? { kind: 'completed' } : { kind: 'error', error: { code: 'CLAUDE_EXPORT_NO_REPLY', message: '原始主线中没有对应的助手回复。' } }
    add('turn/end', { turn, reason }); open = false
  }
  for (const n of chain) {
    const ref = { sourceIndex: n.i, sourceId: n.id, messageId: null, seq: null }
    messageMap.push(ref)
    if (n.role === null) continue
    if (n.role === 'user') finish()
    time = Math.max(time, n.time ?? time)
    if (!open) {
      open = true; replied = false; turn++; step = 1
      add('turn/start', { turn }); add('step/start', { turn, step })
      // Resuming DSH replaces surface node 0 with its OWN system prompt.
      if (turn === 1) add('system/message', { turn, step, message: { id: prefix + 'head', role: 'system', content: [], source: { kind: 'system-prompt' } } }, true)
    } else if (replied) {
      add('step/end', { turn, step }); step++; add('step/start', { turn, step })
    }
    const id = safeId(n.id) && byId.get(n.id) === n.i ? n.id : prefix + n.i
    const content = messageContent(n, key, options.artifactLinks ?? NO_ARTIFACTS)
    ref.messageId = id
    if (n.role === 'user') ref.seq = add('user/message', { id, role: 'user', content, source: { kind: 'user' } }, true)
    else {
      ref.seq = add('assistant/message', { turn, step, message: { id, role: 'assistant', content, source: { kind: 'model', provider: 'claude-export', model: 'claude-export' } }, stream: [] }, true)
      replied = true
    }
  }
  finish()
  if (turn === 0) {
    // Makes empty/archived-only sessions listable without forging any message.
    add('turn/start', { turn: 1 }); add('turn/end', { turn: 1, reason: { kind: 'completed' } })
  }
  time = summary.updatedAt
  add('session/title', { title: summary.title, messageSeqs: [], source: { kind: 'user' } })
  return { ...summary, events, messageMap }
}
