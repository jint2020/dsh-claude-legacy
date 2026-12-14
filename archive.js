// Local-only reader for Claude's JSON files and single-disk ZIP shards. Members
// never become paths on disk. Apply byte limits to the inflater itself, not just
// to user-controlled central-directory sizes. No dependencies or network I/O.
import { crc32, inflateRawSync } from 'node:zlib'

export const MAX_FILE_BYTES = 128 * 1024 * 1024
export const MAX_EXPANDED_BYTES = 256 * 1024 * 1024
const MAX_MEMBERS = 4096
const decoder = new TextDecoder('utf-8', { fatal: true })
const issue = (message) => { throw new Error(message) }
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const flat = /^(conversations|projects|memories|design_chats)(?:-[0-9]+)?[.]json$/i
const nested = /^(conversations|projects|memories|design_chats)[/][^/]+[.]json$/i
const manifest = /^manifest(?:-[a-zA-Z0-9_-]+)?[.]json$/i
// Claude ships Artifacts (formerly "frames") as one index document; the files themselves are not exported.
const artifactIndex = /^(?:artifacts[/])?artifacts(?:-[0-9]+)?[.]json$/i
// A newer frames shard carries one directory per Artifact: its version list and the files themselves.
const artifactMeta = /^artifacts\/([A-Za-z0-9_-]{1,128})\/artifact[.]json$/i
// A document-style Artifact keeps its text beside its metadata as page.md.
const artifactPage = /^artifacts\/([A-Za-z0-9_-]{1,128})\/(page[.]md|comments[.]json)$/i
// A version is either one file "<version id>.<ext>" or a directory of files.
const artifactVersion = /^artifacts\/([A-Za-z0-9_-]{1,128})\/versions\/(.+)$/i
// Only text formats are stored; fonts and other binary resources are counted and skipped.
const TEXT_FILE = /[.](md|markdown|html|htm|css|js|mjs|jsx|ts|tsx|json|txt|svg|xml|csv|puml|mmd|drawio|yml|yaml|sh|py)$/i
function artifactTextType(name) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return ext === 'md' || ext === 'markdown' ? 'text/markdown' : ext === 'html' || ext === 'htm' ? 'text/html' : 'application/vnd.ant.code'
}
// Turn one Artifact directory into a readable record plus one record per text
// file of every version. Fonts, thumbnails and other binaries are counted.
function assembleArtifact(metas, versionFiles, pages, output) {
  for (const [dir, meta] of metas) {
    if (!record(meta) || typeof meta.id !== 'string' || !Array.isArray(meta.versions)) issue('工件目录缺少版本列表。')
    const versions = meta.versions.filter(v => record(v) && typeof v.id === 'string')
    const byId = new Map(versions.map(v => [v.id, v]))
    const groups = new Map()
    for (const [file, data] of versionFiles.get(dir) ?? []) {
      const slash = file.indexOf('/'), single = slash < 0, dot = file.lastIndexOf('.')
      const versionId = single ? (dot > 0 ? file.slice(0, dot) : file) : file.slice(0, slash)
      const list = groups.get(versionId) ?? []
      // rel is shown to the reader; full keeps the version directory so same-named files in different versions never collide.
      list.push({rel: single ? file : file.slice(slash + 1), full: file, data}); groups.set(versionId, list)
    }
    const described = [], skipped = {n: 0}
    for (const [versionId, list] of groups) {
      const info = byId.get(versionId), title = typeof info?.title === 'string' && info.title.trim() ? info.title.trim() : ''
      const kept = []
      for (const item of list) {
        const name = item.rel.slice(item.rel.lastIndexOf('/') + 1)
        if (!TEXT_FILE.test(name)) { skipped.n++; continue }
        if (item.data.length > 8 * 1024 * 1024) { skipped.n++; output.warnings.push('工件文件过大，未保存：' + item.rel); continue }
        kept.push({...item, name, content: new TextDecoder('utf-8').decode(item.data)})
      }
      described.push({versionId, info, title, kept})
    }
    // Oldest version first, so an unknown active version falls back to the latest.
    described.sort((a, b) => String(a.info?.created_at ?? '').localeCompare(String(b.info?.created_at ?? '')))
    const active = described.find(v => v.versionId === meta.active_version) ?? described[described.length - 1]
    const first = versions.map(v => v.created_at).filter(t => typeof t === 'string').sort()[0]
    const single = active?.kept.length === 1 ? active.kept[0] : null
    // A page.md is the Artifact's own document and is preferred over a version file.
    const page = (pages.get(dir) ?? []).find(([name]) => /page[.]md$/i.test(name))
    const pageText = page && page[1].length <= 8 * 1024 * 1024 ? new TextDecoder('utf-8').decode(page[1]) : null
    for (const [name, data] of pages.get(dir) ?? []) if (!/page[.]md$/i.test(name)) {
      if (data.length <= 2 * 1024 * 1024) output.files.push({name: (active?.title || meta.id) + ' · ' + name, path: 'artifacts/' + dir + '/' + name,
        content: new TextDecoder('utf-8').decode(data), source: 'frames', artifactTitle: active?.title || null, versionId: null, writes: 1})
    }
    output.artifacts.push({id: meta.id, kind: 'artifact', title: active?.title || versions.at(-1)?.title || meta.id,
      description: typeof active?.info?.description === 'string' ? active.info.description : '',
      type: pageText !== null ? 'text/markdown' : single ? artifactTextType(single.name) : null, link: null, created_at: first ?? null, updated_at: meta.updated_at ?? null,
      activeVersion: meta.active_version ?? null, fileName: pageText !== null ? 'page.md' : single?.rel ?? null, content: pageText ?? single?.content ?? null, fromFrames: true,
      versions: described.map(v => ({id: v.versionId, title: v.title || null, created_at: v.info?.created_at ?? null, files: v.kept.length}))})
    for (const v of described) for (const item of v.kept) {
      output.files.push({name: (v.title || meta.id) + ' · ' + item.name, path: 'artifacts/' + dir + '/versions/' + item.full,
        content: item.content, source: 'frames', created_at: v.info?.created_at ?? null, artifactTitle: v.title || null, versionId: v.versionId, writes: 1})
    }
    if (skipped.n) output.warnings.push('工件「' + (active?.title || meta.id) + '」有 ' + skipped.n + ' 个非文本文件（如字体、缩略图）未保存')
  }
}

function category(name) {
  return (flat.exec(name) ?? nested.exec(name))?.[1]?.toLowerCase() ?? (manifest.test(name) ? 'manifests' : artifactIndex.test(name) ? 'artifacts' : null)
}
// Only absolute web links are kept; they are shown to the user, never fetched by the plugin.
function webLink(value) {
  if (typeof value !== 'string' || value.length > 2048) return false
  try { return /^https?:$/.test(new URL(value).protocol) } catch { return false }
}
function safePath(name) {
  const leaf = name.endsWith('/') ? name.slice(0,-1) : name
  if (!leaf || name.length>1024 || name.includes(String.fromCharCode(92)) || [...name].some(c => c.charCodeAt(0)<32 || c.charCodeAt(0)===127 || c===':') || leaf.split('/').some(s => !s || s==='.' || s==='..')) issue('压缩包含有无效路径。')
}
function* zipMembers(bytes) {
  // Locate a complete end record; ZIP64 local headers for small members are
  // supported because the central directory still contains their actual sizes.
  let end = bytes.length - 22
  const floor = Math.max(0, end - 65535)
  while (end >= floor && !(bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length)) end--
  if (end < floor) issue('ZIP 文件不完整或无法识别。')
  const u16 = i => bytes.readUInt16LE(i), u32 = i => bytes.readUInt32LE(i)
  const count = u16(end + 10), start = u32(end + 16)
  if (u16(end+4) || u16(end+6) || count !== u16(end+8) || count > MAX_MEMBERS || start + u32(end+12) !== end) issue('不支持此 ZIP 布局、跨盘文件或过多条目。')
  let at = start, expanded = 0
  const names = new Set()
  for (let i=0; i<count; i++) {
    if (at+46>end || u32(at)!==0x02014b50) issue('ZIP 目录损坏。')
    const flags=u16(at+8), method=u16(at+10), checksum=u32(at+16), compressed=u32(at+20), length=u32(at+24)
    const nameLen=u16(at+28), next=at+46+nameLen+u16(at+30)+u16(at+32), offset=u32(at+42)
    if (next>end || u16(at+34) || flags & ~0x080e || ![0,8].includes(method)) issue('不支持加密或非标准 ZIP 条目。')
    const encoded=bytes.subarray(at+46,at+46+nameLen), name=decoder.decode(encoded)
    safePath(name)
    if (names.has(name)) issue('ZIP 目录含重复文件。')
    names.add(name); expanded += length
    if (expanded>MAX_EXPANDED_BYTES) issue('ZIP 解压后超过 256 MiB 限额。')
    if (offset+30>start || u32(offset)!==0x04034b50 || u16(offset+6)!==flags || u16(offset+8)!==method || u16(offset+26)!==nameLen || !bytes.subarray(offset+30,offset+30+nameLen).equals(encoded)) issue('ZIP 条目头不匹配。')
    const body = offset + 30 + nameLen + u16(offset+28)
    if (body+compressed>start) issue('ZIP 条目越界。')
    at=next
    if (name.endsWith('/')) { if(length) issue('无效的 ZIP 目录条目。'); continue }
    if (!category(name) && !artifactMeta.test(name) && !artifactVersion.test(name) && !artifactPage.test(name)) issue('未支持的分包内容；请选择会话、设计会话、项目、记忆或工件分包。')
    const input=bytes.subarray(body,body+compressed)
    const data=method===0 ? input : inflateRawSync(input,{maxOutputLength:Math.max(1,length)})
    if (data.length!==length || crc32(data)!==checksum) issue('ZIP 校验失败，请重新选择完整导出。')
    yield [name, data]
  }
  if (at!==end) issue('ZIP 目录长度不匹配。')
}
function manifestIndex(raw) {
  if (!Array.isArray(raw.data_files)) issue('Claude manifest 缺少 data_files。')
  // Download URLs are bearer-like secrets, not offline history. Never fetch
  // or store them. Treat all filenames as labels, never as paths to follow.
  return {version:raw.version,created_at:raw.created_at,total_files:raw.total_files,data_files:raw.data_files.map(f => {
    if (!record(f) || typeof f.filename!=='string' || typeof f.category!=='string') issue('manifest 分包索引无效。')
    return {category:f.category,filename:f.filename,part:f.part,batch_index:f.batch_index}
  })}
}
export function parseUpload(input, filename) {
  if (!(input instanceof Uint8Array) || input.length>MAX_FILE_BYTES) issue('输入必须是 64 MiB 以内的文件。')
  if (typeof filename!=='string' || filename.includes('/') || filename.includes(String.fromCharCode(92))) issue('无效的文件名称。')
  if (/^(feedback|light_metadata)(?:-[0-9]+)?[.](?:zip|json)$/i.test(filename)) throw Object.assign(new Error('本版不导入反馈或账户登录信息。'),{code:'unsupported-file'})
  const bytes=Buffer.from(input.buffer,input.byteOffset,input.byteLength)
  const isZip=/[.]zip$/i.test(filename)
  if (!isZip && !/[.]json$/i.test(filename)) issue('请选择 Claude 导出的 ZIP 或 JSON。')
  const output = {conversations:[], projects:[], memories:[], manifests:[], artifacts:[], files:[], warnings:[], sizeBytes:0}
  let files=0
  const artifactMetas = new Map(), artifactFiles = new Map(), artifactPages = new Map()
  for (const [name, data] of isZip ? zipMembers(bytes) : [[filename, bytes]]) {
    files++; output.sizeBytes+=data.length
    const page = artifactPage.exec(name)
    if (page) {
      const list = artifactPages.get(page[1]) ?? []
      list.push([page[2], data]); artifactPages.set(page[1], list)
      continue
    }
    const version = artifactVersion.exec(name)
    if (version) {
      const list = artifactFiles.get(version[1]) ?? []
      list.push([version[2].replace(/\/$/, ''), data]); artifactFiles.set(version[1], list)
      continue
    }
    let doc
    try { doc=JSON.parse(decoder.decode(data)) } catch { issue('导出条目不是有效的 UTF-8 JSON。') }
    let kind = category(name)
    if (!isZip && !kind && record(doc)) { // Also accept a single exported object by its UUID name.
      if (Array.isArray(doc.chat_messages)) kind='conversations'
      else if (Array.isArray(doc.memory_files) && typeof doc.account_uuid==='string') kind='memories'
      else if (Array.isArray(doc.docs) && typeof doc.uuid==='string') kind='projects'
      else if (Array.isArray(doc.messages) && typeof doc.title==='string') kind='design_chats'
      else if (record(doc) && Array.isArray(doc.artifacts)) kind='artifacts'
    }
    const metaOf = artifactMeta.exec(name)
    if (metaOf) { artifactMetas.set(metaOf[1], doc); continue }
    if (!kind) issue('未识别为 Claude 会话、项目、记忆或 manifest。')
    if (kind==='manifests') { if (!record(doc)) issue('manifest 格式错误。');output.manifests.push(manifestIndex(doc));continue }
    if (kind==='artifacts') {
      if (!record(doc) || !Array.isArray(doc.artifacts)) issue('工件清单缺少 artifacts。')
      for (const item of doc.artifacts) {
        if (!record(item) || typeof item.id!=='string' || !item.id || typeof item.title!=='string') issue('工件记录无效。')
        // A link that is not an absolute web address is dropped rather than rendered.
        output.artifacts.push(webLink(item.link) ? item : {...item, link:null})
      }
      continue
    }
    const rows=Array.isArray(doc)?doc:[doc]
    for (const row of rows) {
      if (!record(row)) issue('导出记录格式错误。')
      if (kind==='conversations' || kind==='design_chats') {
        if (typeof row.uuid!=='string' || !row.uuid) issue('会话缺少 UUID。')
        if (kind==='conversations' && !Array.isArray(row.chat_messages)) issue('会话缺少 chat_messages；此插件不接受 ChatGPT 或 DeepSeek ZIP。')
        if (kind==='design_chats' && !Array.isArray(row.messages)) issue('设计会话缺少 messages。')
        output.conversations.push(row)
      } else if (kind==='projects') {
        if (typeof row.uuid!=='string' || !Array.isArray(row.docs)) issue('项目记录无效。')
        output.projects.push(row)
      } else {
        if (typeof row.account_uuid!=='string' || !('memory_files' in row || 'project_memories' in row || 'conversations_memory' in row)) issue('记忆记录无效。')
        output.memories.push(row)
      }
    }
  }
  assembleArtifact(artifactMetas, artifactFiles, artifactPages, output)
  if (!files) issue('ZIP 里没有可导入的文件。')
  return output
}
