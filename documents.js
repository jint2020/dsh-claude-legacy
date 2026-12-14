// Rebuild text that Claude created during a conversation. The export stores
// Artifact edits and file writes as tool calls; replaying them recovers the
// final text without any network access. Nothing here executes or evaluates
// the stored content: it is treated as opaque text.

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const MAX_DOCUMENT_CHARS = 2 * 1024 * 1024

function toolCalls(conversations) {
  const calls = []
  conversations.forEach((conversation, conversationIndex) => {
    const messages = Array.isArray(conversation?.chat_messages) ? conversation.chat_messages : []
    messages.forEach((message, messageIndex) => {
      const blocks = Array.isArray(message?.content) ? message.content : []
      blocks.forEach((block, blockIndex) => {
        if (isRecord(block) && block.type === 'tool_use' && isRecord(block.input)) {
          calls.push({ name: block.name, input: block.input, conversationIndex, messageIndex, blockIndex,
            time: typeof message.created_at === 'string' ? message.created_at : '' })
        }
      })
    })
  })
  // Message arrays are not guaranteed to be chronological; order edits by time,
  // then by their stable position for calls that share one timestamp.
  return calls.sort((a, b) => a.time.localeCompare(b.time) || a.conversationIndex - b.conversationIndex
    || a.messageIndex - b.messageIndex || a.blockIndex - b.blockIndex)
}

const text = value => typeof value === 'string' ? value : null
const clipped = value => value !== null && value.length <= MAX_DOCUMENT_CHARS ? value : null

// Replay the Artifact tool calls into each Artifact's final text. Only Artifacts
// that ended with text are returned; complete is false when an edit could not be
// applied or content had to be dropped, so the reader knows the text may lag.
export function rebuildArtifacts(conversations) {
  const order = [], state = new Map()
  for (const call of toolCalls(conversations)) {
    const input = call.input
    if (call.name !== 'artifacts' || typeof input.id !== 'string' || !input.id) continue
    let item = state.get(input.id)
    if (item === undefined) {
      item = { id: input.id, title: null, type: null, language: null, content: null, complete: true,
        applied: 0, skipped: 0, createdAt: call.time, updatedAt: call.time, conversationIndex: call.conversationIndex }
      state.set(input.id, item); order.push(input.id)
    }
    item.updatedAt = call.time
    if (text(input.title) !== null) item.title = input.title
    if (text(input.type) !== null) item.type = input.type
    if (text(input.language) !== null) item.language = input.language
    if (input.command === 'create' || input.command === 'rewrite') {
      // A create or a full rewrite replaces the whole text.
      const whole = clipped(text(input.content) ?? text(input.new_str))
      if (whole === null) item.complete = false
      else { item.content = whole; item.applied++ }
      continue
    }
    if (input.command !== 'update') continue
    const before = text(input.old_str), after = clipped(text(input.new_str))
    if (item.content === null || before === null || after === null || !item.content.includes(before)) {
      // Keep the last consistent text rather than guessing where an edit belonged.
      item.skipped++; item.complete = false
      continue
    }
    item.content = item.content.replace(before, after)
    item.applied++
  }
  return order.map(id => state.get(id)).filter(item => item.content !== null && item.content.length > 0)
}

// Collect the final text of every file Claude wrote with a file-writing tool.
// The last write to one path inside one conversation wins.
export function collectWrittenFiles(conversations) {
  const files = new Map()
  for (const call of toolCalls(conversations)) {
    const input = call.input
    const isCreate = call.name === 'create_file', isWrite = call.name === 'Write'
    if (!isCreate && !isWrite) continue
    const rawPath = isCreate ? input.path : input.file_path
    const rawContent = isCreate ? input.file_text : input.content
    const path = text(rawPath), content = clipped(text(rawContent))
    if (path === null || content === null) continue
    const key = JSON.stringify([call.conversationIndex, path])
    let file = files.get(key)
    if (file === undefined) {
      const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1) || path
      file = { path, name, content, source: call.name, conversationIndex: call.conversationIndex,
        createdAt: call.time, updatedAt: call.time, writes: 0, truncated: false }
      files.set(key, file)
    }
    file.content = content
    file.updatedAt = call.time
    file.writes++
  }
  return [...files.values()]
}

// The export's ids for the images a single message carries, in source order.
export function imageFileIds(message) {
  const envelope = isRecord(message?.content) ? message.content : null
  const blocks = Array.isArray(message?.content) ? message.content : Array.isArray(envelope?.contentBlocks) ? envelope.contentBlocks : []
  const ids = blocks.filter(b => b?.type === 'image' && typeof b.file_uuid === 'string').map(b => b.file_uuid)
  for (const a of [...(Array.isArray(message?.files) ? message.files : []), ...(Array.isArray(envelope?.attachments) ? envelope.attachments : [])]) {
    const id = a?.file_uuid ?? a?.id
    if (typeof id === 'string' && (a?.type === 'image' || a?.file_name === 'image' || a?.type === undefined)) ids.push(id)
  }
  return ids
}

// A safe file name for one exported record: the name it had in the export, or
// the Artifact's title with an extension chosen from its type.
export function exportFileName(raw) {
  const base = typeof raw?.fileName === 'string' ? raw.fileName : typeof raw?.path === 'string' ? raw.path.slice(raw.path.lastIndexOf('/') + 1) : null
  const type = String(raw?.type ?? '')
  let name = base || String(raw?.name ?? raw?.title ?? 'document')
  if (!base && !/[.][A-Za-z0-9]{1,8}$/u.test(name)) name += type.includes('markdown') ? '.md' : type.includes('python') ? '.py' : '.txt'
  return name.replace(/[/\\:*?"<>|\u0000-\u001f]/gu, '_').trim().slice(0, 120) || 'document'
}

// Pair each short id used in a claude.ai Artifact link with the Artifact it
// names. Claude's own tool results record both ids side by side, for example
// {"slug":"<uuid>","url":"https://claude.ai/artifact/<short id>"}; an exported
// index pairs them as id and link. Text is only scanned, never executed.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const SHORT = '[A-Za-z0-9_-]{6,128}'
const LINK = 'claude[.](?:ai|com)/(?:public/)?artifacts?/'
export function artifactLinkMap(conversations, indexed = []) {
  const pairs = new Map()
  const near = new RegExp('(' + UUID + ')"[^{}]{0,240}?' + LINK + '(' + SHORT + ')', 'g')
  const nearReversed = new RegExp(LINK + '(' + SHORT + ')"[^{}]{0,240}?(' + UUID + ')"', 'g')
  const scan = value => {
    if (typeof value !== 'string' || !value.includes('claude.')) return
    for (const m of value.matchAll(near)) pairs.set(m[2], m[1])
    for (const m of value.matchAll(nearReversed)) pairs.set(m[1], m[2])
  }
  const walk = value => {
    if (typeof value === 'string') scan(value)
    else if (Array.isArray(value)) value.forEach(walk)
    else if (isRecord(value)) Object.values(value).forEach(walk)
  }
  conversations.forEach(walk)
  for (const item of indexed) {
    const id = typeof item?.id === 'string' ? item.id : null
    const link = typeof item?.link === 'string' ? item.link : ''
    const short = link.split('/').pop()
    if (id && new RegExp('^' + UUID + '$').test(id) && new RegExp('^' + SHORT + '$').test(short)) pairs.set(short, id)
  }
  return pairs
}

// Rewrite links to Claude online Artifacts. Where the export holds the Artifact's
// text as a local file, the link keeps its label and points at that file's
// absolute path, which DSH opens in its own preview; otherwise the remote
// address is replaced by text that says where to look.
export function rewriteArtifactLinks(value, localPaths = new Map()) {
  if (typeof value !== 'string' || !value.includes('claude.')) return value
  const localPath = id => {
    const path = localPaths.get(id)
    return path ? encodeURI(path).replace(/\(/g, '%28').replace(/\)/g, '%29') : null
  }
  const host = '(?:claude\\.ai|claude\\.com)'
  const id = '(' + SHORT + ')'
  const tail = '(?:[/?#][^)\\s<>"]*)?'
  const target = 'https?:\\/\\/' + host + '\\/(?:public\\/)?artifacts?\\/' + id + tail
  const linked = new RegExp('\\[([^\\]\\n]{1,300})\\]\\(' + target + '\\)', 'g')
  const bare = new RegExp(target, 'g')
  return value.replace(linked, (_m, label, key) => {
    const path = localPath(key)
    return path ? '[' + label.trim() + '](' + path + ')' : label.trim() + '（Claude 在线工件；全文请在原始档案的「工件」或「文档」中按标题查找）'
  }).replace(bare, (_m, key) => {
    const path = localPath(key)
    return path ? '[' + path + '](' + path + ')' : '【Claude 在线工件】'
  })
}

