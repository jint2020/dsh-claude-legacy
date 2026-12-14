import assert from 'node:assert/strict'
import test from 'node:test'
import { projectConversation, summarizeConversation } from '../migration.js'

const conv = (rows, extra = {}) => ({ uuid: 'synthetic', name: 'Test session', chat_messages: rows, ...extra })
const msg = (uuid, sender, parent, time, text = uuid) => ({ uuid, sender, parent_message_uuid: parent, text, created_at: time })
const head = '00000000-0000-4000-8000-000000000000'
const messages = p => p.events.filter(e => e.type === 'user/message' || e.type === 'assistant/message').map(e => e.data.message ?? e.data)
const ids = p => messages(p).map(m => m.id)

test('native v4 envelopes: seq, title, empty system head, role and time', () => {
  const c = conv([msg('u', 'human', head, '2023-08-01T08:00:00.123456+08:00'), msg('a', 'assistant', 'u', '2023-08-01T00:00:02Z')], { created_at: '2023-08-01', updated_at: '2023-08-02', name: '  test\n session  ' })
  const p = projectConversation(c)
  const { events, messageMap, ...summary } = p
  assert.deepEqual(summarizeConversation(c), summary)
  assert.equal(p.title, 'test session'); assert.equal(p.createdAt, Date.UTC(2023, 7, 1))
  assert.deepEqual(events.map(e => e.type), ['turn/start', 'step/start', 'system/message', 'user/message', 'assistant/message', 'step/end', 'turn/end', 'session/title'])
  assert.equal(events[3].time, Date.UTC(2023, 7, 1, 0, 0, 0, 123)); assert.equal(events[4].time, Date.UTC(2023, 7, 1, 0, 0, 2))
  assert.deepEqual(events[2].data.message.content, []); assert.deepEqual(events[4].data.stream, [])
  assert.equal(events.at(-1).time, Date.UTC(2023, 7, 2)); assert.deepEqual(events.at(-1).data, { title: p.title, messageSeqs: [], source: { kind: 'user' } })
  assert.deepEqual(events.map(e => e.seq), events.map((_, i) => i))
  assert.deepEqual(events.filter(e => e.surfaceOp === 'append').map(e => e.type), ['system/message', 'user/message', 'assistant/message'])
  assert.deepEqual(ids(p), ['u', 'a']); assert.deepEqual(messageMap.map(r => r.seq), [3, 4])
})

test('out-of-order tree: latest leaf, index tie, optional valid leaf, orphan roots', () => {
  const c = conv([msg('old', 'assistant', 'first', 3), msg('late', 'assistant', 'first', 4), msg('first', 'human', null, 1), msg('tied', 'assistant', 'orphan', 4), msg('orphan', 'human', 'not-in-export', 2), { uuid: 'noedge', sender: 'human' }])
  const p = projectConversation(c)
  assert.deepEqual([p.messageCount, p.mainMessageCount, p.leafCount, p.rootCount], [6, 2, 4, 3])
  assert.equal(p.diagnostics.missingParents, 1); assert.equal(p.diagnostics.missingParentFields, 1)
  assert.deepEqual(ids(p), ['orphan', 'tied']); assert.equal(p.selectedLeafIndex, 3)
  assert.deepEqual(ids(projectConversation({ ...c, current_leaf_message_uuid: 'old' })), ['first', 'old'])
  assert.deepEqual(ids(projectConversation({ ...c, current_leaf_message_uuid: 'first' })), ids(p))
})

test('cycle cuts are deterministic and linear even with forward edges and self-loops', () => {
  const c = conv([msg('tip', 'assistant', 'c', 8), msg('a', 'human', 'c', 1), msg('b', 'assistant', 'a', 2), msg('c', 'assistant', 'b', 3), msg('odd', 'human', 'odd', 7)])
  const p = projectConversation(c)
  assert.deepEqual([p.diagnostics.cyclesBroken, p.rootCount, p.leafCount], [2, 2, 2]); assert.deepEqual(ids(p), ['a', 'b', 'c', 'tip'])
  const length = 16000
  const deep = conv(Array.from({ length }, (_, i) => msg(String(i), 'human', i + 1 === length ? head : String(i + 1), 1)))
  assert.equal(summarizeConversation(deep).mainMessageCount, length)
})

test('consecutive roles, assistant-first and unanswered turns never forge a reply or a question', () => {
  const c = conv(['assistant', 'assistant', 'human', 'human'].map((sender, i) => ({ sender, uuid: 'm' + i, text: 't' + i })))
  const p = projectConversation(c)
  assert.deepEqual(ids(p), ['m0', 'm1', 'm2', 'm3']); assert.deepEqual(messages(p).map(m => m.role), ['assistant', 'assistant', 'user', 'user'])
  assert.deepEqual(p.events.filter(e => e.type === 'step/start').map(e => [e.data.turn, e.data.step]), [[1, 1], [1, 2], [2, 1], [3, 1]])
  assert.deepEqual(p.events.filter(e => e.type === 'turn/end').map(e => e.data.reason.kind), ['completed', 'error', 'error'])
})

test('structured text is authoritative; mixed/hidden/non-text payloads become inert source locators', () => {
  const visible = '  visible\nbody  '
  const secret = 'SYNTHETIC_DO_NOT_PROJECT'
  const c = conv([
    { uuid: 'u', sender: 'human', text: visible, content: [{ type: 'text', text: visible, citations: [{ body: secret }] }], files: [{ file_name: 'notes.txt', extracted_content: secret }], attachments: [{ extracted_content: secret }] },
    { uuid: 'a', sender: 'assistant', text: secret, content: [{ type: 'tool_use', input: secret }, { type: 'tool_result', content: [{ type: 'text', text: secret }] }, { type: 'text', hidden_in_chat: true, text: secret }, { type: 'thinking', text: secret }, { type: 'injected_prompt_block', prompt: secret }, { type: secret }] },
    { uuid: 'bad', sender: 'system', text: secret }, { uuid: 'bad2', sender: 'tool', text: secret },
    { uuid: 'bad3', sender: 'human', role: 'developer', text: secret }, { uuid: 'empty', sender: 'assistant', content: [], text: '' },
  ])
  const p = projectConversation(c)
  const serialized = JSON.stringify(p.events)
  assert.ok(!serialized.includes(secret)); assert.ok(!p.events.some(e => e.type.startsWith('tool/')))
  assert.equal(messages(p).flatMap(m => m.content).filter(b => b.text === visible).length, 1)
  assert.deepEqual(ids(p), ['u', 'a', 'empty']); assert.equal(p.diagnostics.unsupportedRoles, 3)
  for (const m of messages(p)) assert.ok(m.content.every(b => b.type === 'text'))
  // File NAMES are shown so a reader knows what was attached; no other attachment field is.
  const placeholders = messages(p).flatMap(m => m.content).map(b => b.text).filter(t => t.startsWith('[Claude 导入：'))
  assert.ok(placeholders.some(t => t.includes('文件「notes.txt」') && t.includes('未包含这些文件的内容')))
  assert.ok(!placeholders.join(' ').includes('附件「'))
  assert.match(messages(p)[1].content[0].text, /chat_messages\[1\]/); assert.match(messages(p)[2].content[0].text, /chat_messages\[5\]/)
  assert.deepEqual(p.messageMap.filter(r => r.messageId === null).map(r => r.sourceIndex), [2, 3, 4])
})

test('an online Artifact link in source text is replaced by a pointer to the local copy', () => {
  const link = '见 [PRD](https://claude.ai/artifact/abc12345) 与 https://claude.ai/public/artifacts/0400-ffff。'
  const p = projectConversation(conv([{ uuid: 'u', sender: 'human', text: link, content: [{ type: 'text', text: link }] }]))
  const shown = messages(p).flatMap(m => m.content).map(b => b.text).join(' ')
  assert.ok(!shown.includes('claude.ai'))
  assert.ok(shown.includes('PRD（Claude 在线工件；全文请在原始档案'))
  // With an exported file the same link keeps its label and points at that file.
  const q = projectConversation(conv([{ uuid: 'u', sender: 'human', text: link }]), { artifactLinks: new Map([['abc12345', '/archive/PRD.md']]) })
  assert.ok(messages(q).flatMap(m => m.content).some(b => b.text.includes('[PRD](/archive/PRD.md)')))
  assert.ok(!messages(q).flatMap(m => m.content).some(b => b.text.includes('claude.ai/artifact/abc12345')))
})

test('design chat reads nested author text and blocks in array order; no tool result unwrapping', () => {
  const c = { title: 'Design', messages: [
    { uuid: 'u', role: 'user', content: { role: 'user', content: 'question', attachments: [{ content: 'SECRET' }] } },
    { uuid: 'a', role: 'assistant', content: { role: 'assistant', content: 'SECRET', contentBlocks: [{ type: 'text', text: 'answer' }, { type: 'tool_call', toolCall: 'SECRET' }, { type: 'thinking', text: 'SECRET' }] } },
    { uuid: 'b', role: 'user', content: { type: 'tool_result', content: 'SECRET' } },
    { uuid: 'c', role: 'user', content: { role: 'system', content: 'SECRET' } },
    { uuid: 'd', role: 'assistant', content: { kind: 'tool_result', content: 'SECRET' } },
    { uuid: 'e', role: 'user', content: { content: 'plain design body' } },
  ] }
  const p = projectConversation(c)
  assert.deepEqual([p.branchRule, p.rootCount, p.leafCount, p.mainMessageCount], ['source-order', 1, 1, 6]); assert.deepEqual(ids(p), ['u', 'a', 'b', 'd', 'e'])
  assert.equal(messages(p).at(-1).content[0].text, 'plain design body')
  assert.deepEqual(messages(p).slice(0, 2).map(m => m.content[0].text), ['question', 'answer']); assert.ok(!JSON.stringify(p.events).includes('SECRET'))
  assert.ok(messages(p)[0].content[1].text.includes('messages[0]'))
})

test('isolated empty sessions remain listable without any invented messages', () => {
  for (const rows of [[], [null], [{ sender: 'developer', text: 'SECRET' }]]) {
    const p = projectConversation(conv(rows, { name: '' }))
    assert.deepEqual(p.events.map(e => e.type), ['turn/start', 'turn/end', 'session/title']); assert.equal(p.createdAt, 0)
    assert.deepEqual(ids(p), []); assert.equal(p.title, '未命名 Claude 对话'); assert.ok(!JSON.stringify(p.events).includes('SECRET'))
  }
  assert.throws(() => projectConversation({ messages: 'bad' }), /message array/)
  const long = projectConversation(conv([], { name: '🙂'.repeat(27) })).title
  assert.equal(long, '🙂'.repeat(20))
})

test('duplicate/missing IDs: no ambiguous edge, unique deterministic IDs, unmangled source map', () => {
  const c = conv([{ uuid: 'dup', sender: 'human' }, { uuid: 'dup', sender: 'assistant' }, { sender: 'human' }, { uuid: 'bad\nid', sender: 'assistant' }])
  const source = structuredClone(c)
  const p = projectConversation(c)
  assert.deepEqual(c, source); assert.deepEqual(p, projectConversation(JSON.parse(JSON.stringify(c))))
  assert.equal(new Set(ids(p)).size, 4); assert.deepEqual(p.messageMap.map(r => r.sourceId), ['dup', 'dup', null, 'bad\nid'])
  assert.deepEqual(p.messageMap.map(r => r.sourceIndex), [0, 1, 2, 3]); assert.ok(!JSON.stringify(p.events).includes('bad\\nid'))
  const orphan = projectConversation(conv([...c.chat_messages, msg('tip', 'assistant', 'dup', 100)]))
  assert.equal(orphan.diagnostics.ambiguousParents, 1); assert.deepEqual(ids(orphan), ['tip'])
})

test('invalid/missing times fall back deterministically; event times never decrease', () => {
  const c = conv([msg('u', 'human', null, '2025-02-29'), msg('a', 'assistant', 'u', '2024-02-29T08:15:30'), msg('b', 'assistant', 'a', '2020-03-01')], { created_at: -3, updated_at: 'garbage' })
  const p = projectConversation(c)
  assert.equal(p.createdAt, Date.UTC(2020, 2, 1)); assert.equal(p.diagnostics.unknownMessageTimes, 1)
  assert.deepEqual(p.events.filter(e => e.type === 'assistant/message').map(e => e.time), [Date.UTC(2024, 1, 29, 8, 15, 30), Date.UTC(2024, 1, 29, 8, 15, 30)])
  assert.ok(p.events.every((e, i, es) => !i || es[i - 1].time <= e.time))
})

// The projected log is checked against the real installed DSH by tests/installed-dsh.mjs,
// which writes it through DSH's own session data service and reads it back.
