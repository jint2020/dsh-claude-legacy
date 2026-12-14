import assert from 'node:assert/strict'
import { test } from 'node:test'
import { artifactLinkMap, collectWrittenFiles, exportFileName, imageFileIds, rebuildArtifacts, rewriteArtifactLinks } from '../documents.js'

const conv = (...messages) => ({chat_messages: messages})
const call = (name, input, created_at = '2025-01-01T00:00:00Z') => ({created_at, content: [{type: 'tool_use', name, input}]})

test('an Artifact is replayed in time order through edits and a full rewrite', () => {
  const c = conv(
    call('artifacts', {id: 'a1', command: 'update', old_str: 'never written', new_str: 'THREE'}, '2025-01-01T00:00:09Z'),
    call('artifacts', {id: 'a1', command: 'create', title: 'Notes', type: 'text/markdown', content: 'one two'}, '2025-01-01T00:00:01Z'),
    call('artifacts', {id: 'a1', command: 'update', old_str: 'one', new_str: 'ONE'}, '2025-01-01T00:00:05Z'),
  )
  // The 00:09 edit names text that was never written, so it is skipped and reported.
  const later = conv(call('artifacts', {id: 'a1', command: 'rewrite', new_str: 'fresh body'}, '2025-01-01T00:00:20Z'))
  const [a] = rebuildArtifacts([c, later])
  assert.equal(a.content, 'fresh body'); assert.equal(a.title, 'Notes'); assert.equal(a.applied, 3); assert.equal(a.skipped, 1)
  assert.equal(a.complete, false); assert.equal(a.createdAt, '2025-01-01T00:00:01Z'); assert.equal(a.updatedAt, '2025-01-01T00:00:20Z')
})

test('edits that match are applied and an Artifact without text is not reported', () => {
  const c = conv(
    call('artifacts', {id: 'b', command: 'create', content: 'x=1\n'}),
    call('artifacts', {id: 'b', command: 'update', old_str: 'x=1', new_str: 'x=2'}, '2025-01-01T00:00:02Z'),
    call('artifacts', {id: 'empty', command: 'create', content: ''}),
    call('Write', {file_path: '/tmp/other.txt', content: 'not an artifact'}),
  )
  const [b] = rebuildArtifacts([c])
  assert.equal(b.content, 'x=2\n'); assert.equal(b.complete, true); assert.equal(b.skipped, 0)
})

test('the last write to a path wins and the same path in another conversation is kept apart', () => {
  const first = conv(call('create_file', {path: '/home/user/report.md', file_text: 'first'}), call('Write', {file_path: '/home/user/report.md', content: 'second'}, '2025-01-01T00:00:02Z'))
  const other = conv(call('create_file', {path: '/home/user/report.md', file_text: 'elsewhere'}))
  const files = collectWrittenFiles([first, other])
  assert.deepEqual(files.map(f => [f.conversationIndex, f.name, f.content, f.writes]), [[0, 'report.md', 'second', 2], [1, 'report.md', 'elsewhere', 1]])
  assert.deepEqual(collectWrittenFiles([conv(call('create_file', {path: '/a.png', file_text: 'x'}) )]).map(f => f.name), ['a.png'])
})

test('a link to an exported Artifact points at the local file; others become text; other sites are untouched', () => {
  const local = new Map([['abc123XYZ_-', '/Users/me/归档 files/说明 (1).md']])
  const encoded = '/Users/me/%E5%BD%92%E6%A1%A3%20files/%E8%AF%B4%E6%98%8E%20%281%29.md'
  const md = '见 [师带徒 PRD](https://claude.ai/artifact/abc123XYZ_-) 与 [未知](https://claude.ai/public/artifacts/0400-ffff) 及 [GitHub](https://github.com/a/b)。'
  assert.equal(rewriteArtifactLinks(md, local), '见 [师带徒 PRD](' + encoded + ') 与 未知（Claude 在线工件；全文请在原始档案的「工件」或「文档」中按标题查找） 及 [GitHub](https://github.com/a/b)。')
  assert.equal(rewriteArtifactLinks('打开 https://claude.ai/artifact/abc123XYZ_-?x=1 看看', local), '打开 [' + encoded + '](' + encoded + ') 看看')
  // Without an exported file nothing claims to be a local copy.
  assert.equal(rewriteArtifactLinks('打开 https://claude.ai/artifact/abc123XYZ_-?x=1 看看'), '打开 【Claude 在线工件】 看看')
  assert.equal(rewriteArtifactLinks('没有链接的文字', local), '没有链接的文字')
  assert.equal(rewriteArtifactLinks(undefined, local), undefined)
})

test('short link ids are paired with Artifact ids from tool results and from an exported index', () => {
  const uuid = 'b54bf575-9632-457b-8940-461a298caad4'
  const toolResult = {content: [{type: 'tool_result', content: [{type: 'text', text: '{"created":{"minted":"' + uuid + '"},"frame":{"slug":"' + uuid + '","url":"https://claude.ai/artifact/PPTrA2KAGceUeXffTqrB15"}}'}]}]}
  const pairs = artifactLinkMap([conv(toolResult)], [{id: '11111111-2222-4333-8444-555555555555', link: 'https://claude.ai/public/artifacts/Abc123xyz_-'}])
  assert.equal(pairs.get('PPTrA2KAGceUeXffTqrB15'), uuid)
  assert.equal(pairs.get('Abc123xyz_-'), '11111111-2222-4333-8444-555555555555')
  // A link that names no Artifact on the same record is not paired.
  assert.equal(artifactLinkMap([conv({content: [{type: 'text', text: 'see https://claude.ai/artifact/zzzzzz999999 and ' + uuid}]})]).size, 0)
})

test('an exported file keeps its export name, or takes the Artifact title with an extension from its type', () => {
  assert.equal(exportFileName({fileName: 'page.md'}), 'page.md')
  assert.equal(exportFileName({path: 'artifacts/a/versions/v2/index.html'}), 'index.html')
  assert.equal(exportFileName({title: '师带徒 PRD', type: 'text/markdown', rebuilt: true}), '师带徒 PRD.md')
  assert.equal(exportFileName({title: 'app', type: 'application/vnd.ant.code/python', rebuilt: true}), 'app.py')
  assert.equal(exportFileName({title: 'a/b:c?d', type: 'text/html', rebuilt: true}), 'a_b_c_d.txt')
  assert.equal(exportFileName({}), 'document.txt')
})

test('image ids are collected from blocks, file entries and Design attachments', () => {
  assert.deepEqual(imageFileIds({content: [{type: 'image', file_uuid: 'i-1'}, {type: 'document', file_uuid: 'd-1'}], files: [{file_uuid: 'f-1', file_name: 'image'}]}), ['i-1', 'f-1'])
  assert.deepEqual(imageFileIds({role: 'user', content: {contentBlocks: [], attachments: [{id: 'a-1', type: 'image'}]}}), ['a-1'])
  assert.deepEqual(imageFileIds({content: [{type: 'text', text: 'x'}], attachments: ['raw-id']}), [])
  assert.deepEqual(imageFileIds(null), [])
})
