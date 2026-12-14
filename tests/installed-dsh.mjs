// Exercise the installed Cordis services in an isolated tmp tree. Runs with
// the desktop's ELECTRON_RUN_AS_NODE launcher to resolve dependencies in ASAR.
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { mkdtemp, mkdir, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { parseUpload } from '../archive.js'
import { projectConversation } from '../migration.js'
import { rebuildArtifacts, collectWrittenFiles } from '../documents.js'
import * as plugin from '../host.js'

const cliPackages = process.env.DSH_TEST_ASAR ?? '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai'
const load = name => import(pathToFileURL(join(cliPackages, name, 'lib/index.js')).href)
const [cordis, storage, storageJson, storageDomain, persistence, workspacePlugin, sessions, query, connection, attachments, sessionDataPlugin, projections] = await Promise.all([
  'cordis','dsh-storage','dsh-storage-json','dsh-storage-domain',
  'dsh-session-persistence-jsonl','dsh-workspace','dsh-session-store','dsh-session-query-sqlite','dsh-client-connection','dsh-attachment-local','dsh-session-data-persisted','dsh-session-projection',
].map(load))
const exportPath = process.argv[2] && resolve(process.argv[2])
const root = await realpath(await mkdtemp(join(tmpdir(), 'dsh-claude-integration-')))
const wp = join(root,'workspace'), archiveRoot=join(root,'archive')
await mkdir(wp)

async function boot() {
  const ctx = new cordis.Context(), fibers = []
  let bridge
  const use = async (p,c) => {
    const f=ctx.plugin(p,c); fibers.push(f); await f.await(); return f
  }
  const close = async () => {for (const f of fibers.reverse()) await f.dispose()}
  try {
    await use(storage.default)
    await use(storageJson,{root:join(root,'domain')})
    await use(storageDomain,{backend:'json'})
    await use(persistence,{root:join(root,'sessions')})
    await use(workspacePlugin.default)
    // DSH 0.3 creates sessions through a session data service beside the session store.
    await use(sessions.default)
    await use(sessionDataPlugin.default ?? sessionDataPlugin)
    await use(projections.default ?? projections)
    await use(query.default,{path:':memory:',openAt:'never'})
    // Real image storage, pointed at the isolated test home so no user attachment is touched.
    await use(attachments.default ?? attachments,{dshHome:join(root,'home')})
    // Exercise the actual owner gate without binding a listener or accessing
    // any credentials. HTTP admission still belongs to the desktop carrier.
    // DSH 0.3 splits request authentication into its own service; each piece is
    // mounted once, as the desktop composition does.
    await use({name:'isolated-authentication',apply(owner) { new connection.ConnectionAuthentication(owner) }})
    await use({name:'isolated-connection',inject:['connection.authentication'],apply(owner) {
      bridge=new connection.HostConnectionService(owner,[]).createSharedFetchHandler('/api')
    }})
    const pluginFiber=await use(plugin,{archiveRoot})
  } catch(e) { await close(); throw e }
  // raw:true returns the Response itself, for routes that answer with bytes.
  async function invoke(name,{q={},json,bytes,raw=false}={}) {
    const uri = new URL('http://localhost/api/claude-history-import/'+name)
    uri.search=new URLSearchParams(q).toString()
    const body=bytes ?? (json && JSON.stringify(json))
    const method=body===undefined?'GET':'POST'
    const headers=body===undefined?{}:{'content-type':bytes?'application/octet-stream':'application/json'}
    assert.equal(bridge.requestBodyMode({method,url:uri}),body===undefined?'buffered':'streaming')
    const response=await bridge.fetch(new Request(uri,{method,body,headers}),{principal:{kind:'owner'}})
    assert(response.ok,'Route '+name+' returned HTTP '+response.status)
    return raw ? response : response.json()
  }
  for (const [route,method] of [['workspaces','GET'],['upload','POST'],['preflight','POST'],['import','POST'],['conversations','GET'],['conversation','GET'],['original','GET'],['supplement','POST'],['supplementFile','GET'],['manage','POST']]) {
    const denied=await bridge.fetch(new Request('http://localhost/api/claude-history-import/'+route,{method}),{principal:{kind:'guest'}})
    assert.equal(denied.status,403)
  }
  return {ctx,invoke,close}
}

const fixtures = [{uuid:'fixture-a',name:'Claude test',created_at:1699999999000,chat_messages:[
  {uuid:'root',sender:'human',text:'Synthetic question',created_at:1700000000000,parent_message_uuid:null},
  {uuid:'a',sender:'assistant',text:'Synthetic alternative answer',created_at:1700000010000,parent_message_uuid:'root'},
  {uuid:'b',sender:'assistant',text:'Synthetic chosen answer',created_at:1700000020000,parent_message_uuid:'root'},
]},{uuid:'fixture-empty',created_at:1700000000000,name:'Empty',chat_messages:[]},{uuid:'fixture-c',created_at:1700000005000,name:'Third',chat_messages:[
  {uuid:'cu',sender:'human',text:'Third question',created_at:1700000005000,parent_message_uuid:null},
  {uuid:'ca',sender:'assistant',text:'Third answer',created_at:1700000006000,parent_message_uuid:'cu'},
]}]
const shards = exportPath ? (await readdir(exportPath)).filter(n=>/^(conversations|design_chats|memories|projects|manifest|frames)-/u.test(n)).sort() : ['conversations.json']
const locals = await Promise.all(shards.map(async name => {
  const bytes=exportPath?await readFile(join(exportPath,name)):Buffer.from(JSON.stringify(fixtures))
  return {name,bytes,source:parseUpload(bytes,name)}
}))
const countMessages = c => (c.chat_messages ?? c.messages).length
const chats = locals.flatMap(l=>l.source.conversations)
const totals = {conversations:chats.length,messages:chats.reduce((n,c)=>n+countMessages(c),0)}
assert(chats.length>0,'Export contains no conversations')
if (process.env.DSH_ASSERT_LOCAL_EXPORT==='1') assert.deepEqual(totals,{conversations:131,messages:1286})

let app
try {
  app=await boot()
  const workspaceId=(await app.ctx.workspaceRegistry.create(wp,'Isolated test workspace')).id
  const stage=async () => {
    const tokens=[]
    for (const {name,bytes} of locals) tokens.push((await app.invoke('upload',{q:{workspaceId,name},bytes})).token)
    return app.invoke('preflight',{json:{workspaceId,tokens}})
  }
  const plan=await stage(), p=plan.summary
  assert.equal(p.conversations,totals.conversations)
  assert.equal(p.messages,totals.messages)
  assert.equal(p.newSessions,totals.conversations)
  assert.equal((await app.ctx.sessionQuery.listSessions()).length,0)
  await assert.rejects(readdir(archiveRoot),{code:'ENOENT'})
  const first=await app.invoke('import',{json:{workspaceId,planId:plan.planId}})
  assert.deepEqual([first.created,first.failed,first.conflicts],[totals.conversations,0,0])
  assert.equal(first.projects,locals.flatMap(l=>l.source.projects).length)
  assert.equal(first.memories,locals.flatMap(l=>l.source.memories).length)
  const rebuilt=rebuildArtifacts(chats).length, written=collectWrittenFiles(chats).length
  // Artifact rows are the frames-shard index plus Artifacts rebuilt from the conversations.
  assert.equal(p.artifacts,locals.flatMap(l=>l.source.artifacts).length+rebuilt)
  // Written files come from tool calls; version and document files come from the frames shard.
  const shardFiles=locals.flatMap(l=>l.source.files).length
  assert.equal(p.files,written+shardFiles)
  assert.equal(first.artifacts,p.artifacts)
  await app.close(); app=null

  app=await boot()
  const cold=await app.ctx.sessionQuery.listSessions()
  assert.equal(cold.length,totals.conversations)
  const ws=app.ctx.workspaceRegistry.get(workspaceId)
  assert.equal(ws.sessionIds.length,totals.conversations)
  const catalog=await app.invoke('conversations',{q:{workspaceId}})
  assert.equal(catalog.conversations.length,totals.conversations)
  assert.equal(catalog.artifacts.length,p.artifacts)
  // Artifact records round-trip unchanged and every retained link is an absolute web address.
  for (const row of catalog.artifacts) {
    const {original}=await app.invoke('original',{q:{workspaceId,kind:'artifacts',id:row.id}})
    const source=locals.flatMap(l=>l.source.artifacts).find(a=>a.id===original.id)
    if (source) assert(isDeepStrictEqual(original,source))
    else { assert.equal(original.rebuilt,true); assert.equal(typeof original.content,'string'); assert(original.content.length>0); assert.equal(row.hasText,true) }
    if (original.link!==null) assert.match(original.link,/^https?:\/\//)}
  assert.equal(catalog.files.length,written+shardFiles)
  for (const row of catalog.files) {
    const {original}=await app.invoke('original',{q:{workspaceId,kind:'files',id:row.id}})
    assert.equal(typeof original.content,'string'); assert(original.path); assert.equal(row.hasText,true)
  }
  // Every Artifact that arrived with text is readable, and each one is stored verbatim.
  const readable=catalog.artifacts.filter(r=>r.hasText).length
  assert.equal(readable,rebuilt+locals.flatMap(l=>l.source.artifacts).filter(a=>typeof a.content==='string').length)
  assert.equal(catalog.conversations.reduce((s,r)=>s+r.messageCount,0),totals.messages)
  const byId=new Map(chats.map(x=>[x.uuid,x]))
  const existingIds=new Set(cold.map(x=>x.header.id))
  // Rebuild the same link map the import used: every exported Artifact by its id, and each
  // claude.ai short id that names one of them.
  const {artifactLinkMap}=await import('../documents.js')
  const {sha:shaOf}=await import('../host/store.js')
  const links=new Map()
  for (const row of catalog.artifacts) {
    const o=await app.invoke('original',{q:{workspaceId,kind:'artifacts',id:row.id}})
    if (o.localPath) links.set(o.original.id,o.localPath)
  }
  for (const [short,uuid] of artifactLinkMap(chats,locals.flatMap(l=>l.source.artifacts))) if (links.has(uuid)) links.set(short,links.get(uuid))
  let checked=0
  for (const {sessionId,id} of catalog.conversations) {
    assert(existingIds.has(sessionId),'Catalog entry missing usable native session')
    const {conversation}=await app.invoke('conversation',{q:{workspaceId,id}})
    assert(isDeepStrictEqual(conversation,byId.get(conversation.uuid)),'Stored original record differed from source')
    const {createdAt,events}=projectConversation(conversation,{artifactLinks:links})
    const {session,events:observed}=await app.ctx.sessionQuery.readSession(sessionId)
    assert(session.createdAt===createdAt && isDeepStrictEqual(events,observed),'Native replay did not match projection')
    checked+=countMessages(conversation)
  }
  assert.equal(checked,totals.messages)
  const next=await stage()
  assert.equal(next.summary.existingSessions,totals.conversations)
  const rerun=await app.invoke('import',{json:{workspaceId,planId:next.planId}})
  assert.deepEqual([rerun.created,rerun.skipped,rerun.failed,rerun.conflicts],[0,totals.conversations,0,0])
  assert.equal((await app.ctx.sessionQuery.listSessions()).length,totals.conversations)
  // A file the user adds for an image the export only names appears on a newly
  // imported session, and importing the same export again stays a clean skip.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64')
  const stamped=1700000000000
  const imageChat={uuid:'fixture-image',name:'Image',created_at:stamped,chat_messages:[
    {uuid:'iu',sender:'human',text:'See this',created_at:new Date(stamped).toISOString(),parent_message_uuid:null,content:[{type:'text',text:'See this'},{type:'image',file_uuid:'img-1'},{type:'image',file_uuid:'img-2'}]},
    {uuid:'ia',sender:'assistant',text:'ok',created_at:new Date(stamped+1).toISOString(),parent_message_uuid:'iu'}]}
  await mkdir(join(root,'workspace-2'))
  const ws2=await app.ctx.workspaceRegistry.create(join(root,'workspace-2'),'Images')
  const added=await app.invoke('supplement',{q:{workspaceId:ws2.id,fileUuid:'img-1',name:'shot.png'},bytes:png})
  assert.equal(added.mediaType,'image/png')
  const bytes=Buffer.from(JSON.stringify([imageChat]))
  const imagePlan=async()=>app.invoke('preflight',{json:{workspaceId:ws2.id,tokens:[(await app.invoke('upload',{q:{workspaceId:ws2.id,name:'conversations.json'},bytes})).token]}})
  const imageImport=await app.invoke('import',{json:{workspaceId:ws2.id,planId:(await imagePlan()).planId}})
  assert.deepEqual([imageImport.created,imageImport.failed,imageImport.conflicts],[1,0,0],JSON.stringify(imageImport.issues))
  const shown=await app.invoke('supplementFile',{q:{workspaceId:ws2.id,fileUuid:'img-1'},raw:true})
  assert.equal(shown.headers.get('content-type'),'image/png'); assert.deepEqual(Buffer.from(await shown.arrayBuffer()),png)
  const {events:imageEvents}=await app.ctx.sessionQuery.readSession(imageImport.sessionIds[0])
  const userEvent=imageEvents.find(e=>e.type==='user/message')
  const images=userEvent.data.content.filter(b=>b.type==='image')
  assert.equal(images.length,1); assert(images[0].attachment?.attachmentId)
  assert.equal((await imagePlan()).summary.existingSessions,1)
  const again=await app.invoke('import',{json:{workspaceId:ws2.id,planId:(await imagePlan()).planId}})
  assert.deepEqual([again.created,again.skipped,again.conflicts,again.failed],[0,1,0,0])
  let managed
  // Managing imported sessions: archive, remove to the plugin's trash, and rebuild in place.
  const listed=()=>app.ctx.sessionQuery.listSessions(), registry=app.ctx.workspaceRegistry
  const countBefore=(await listed()).length
  const inspect=async ids=>(await app.invoke('manage',{json:{workspaceId,action:'inspect',...(ids?{ids}: {})}})).sessions
  const all=await inspect()
  assert.equal(all.length,totals.conversations)
  assert(all.every(s=>s.state==='pristine'),JSON.stringify(all.filter(s=>s.state!=='pristine')))
  // Three different sessions, whichever export is under test.
  const [arch,renamedRow,removedRow]=all
  assert(arch && renamedRow && removedRow,'the export needs at least three conversations')
  // Archiving is DSH's own reversible hiding.
  await app.invoke('manage',{json:{workspaceId,action:'archive',ids:[arch.id]}})
  assert(registry.archivedSessionIds.includes(arch.sessionId))
  assert.equal((await inspect([arch.id]))[0].state,'archived')
  await app.invoke('manage',{json:{workspaceId,action:'unarchive',ids:[arch.id]}})
  assert(!registry.archivedSessionIds.includes(arch.sessionId))
  // A session the user renamed in DSH is never removed.
  { const h=await app.ctx.sessionPersistence.open(renamedRow.sessionId,'write')
    try { const {events}=await h.read(); const last=events.at(-1)
      await h.append([{type:'session/title',seq:last.seq+1,time:last.time,data:{title:'renamed by the user',messageSeqs:[],source:{kind:'user'}}}]); await h.flush() }
    finally { await h.close() } }
  assert.equal((await inspect([renamedRow.id]))[0].state,'continued')
  const kept=await app.invoke('manage',{json:{workspaceId,action:'remove',ids:[renamedRow.id]}})
  assert.deepEqual([kept.removed,kept.skipped],[0,1]); assert.match(kept.issues[0].reason,/续聊或改名/)
  // Removing an imported session takes it out of DSH's own list and keeps a restorable copy.
  const removed=await app.invoke('manage',{json:{workspaceId,action:'remove',ids:[removedRow.id]}})
  assert.deepEqual([removed.removed,removed.issues.length],[1,0],JSON.stringify(removed.issues))
  assert.equal((await listed()).length,countBefore-1)
  assert.equal(registry.get(workspaceId).sessionIds.length,totals.conversations-1)
  assert.equal((await inspect([removedRow.id]))[0].state,'missing')
  const {sha}=await import('../host/store.js')
  assert.equal((await readdir(join(archiveRoot,sha(wp),'trash'))).length,1)
  // A removed record imports again as a new session with the same id, so links to it stay valid.
  const back=await app.invoke('import',{json:{workspaceId,planId:(await stage()).planId}})
  assert.equal(back.created,1); assert.equal((await listed()).length,countBefore)
  // Rebuilding a session that is still in place applies the current version in the same workspace.
  const rebuiltOne=await app.invoke('manage',{json:{workspaceId,action:'rebuild',ids:[arch.id]}})
  assert.deepEqual([rebuiltOne.removed,rebuiltOne.rebuilt,rebuiltOne.issues.length],[1,1,0],JSON.stringify(rebuiltOne.issues))
  assert.equal((await listed()).length,countBefore)
  assert.equal((await inspect([arch.id]))[0].state,'pristine')
  // Each readable Artifact and document is a real file, and session links point at those files.
  const {access, readFile: readFileText}=await import('node:fs/promises')
  const docRow=catalog.artifacts.find(r=>r.hasText)
  if (docRow) {
  const docOriginal=await app.invoke('original',{q:{workspaceId,kind:'artifacts',id:docRow.id}})
  assert(docOriginal.localPath && docOriginal.localPath.startsWith(archiveRoot))
  assert.equal(await readFileText(docOriginal.localPath,'utf8'),docOriginal.original.content)
  const exportedIndex=JSON.parse(await readFileText(join(archiveRoot,sha(wp),'exports','index.json'),'utf8'))
  const readableArtifacts=catalog.artifacts.filter(r=>r.hasText).length
  assert.equal(Object.keys(exportedIndex).length,readableArtifacts+catalog.files.length)
  // Every claude.ai Artifact link that names an exported file now points at that file.
  let localLinks=0; const remoteLeft=new Set(); const screenshotDoc={links:0,remote:0}
  for (const s of all) {
    const ev=(await app.ctx.sessionQuery.readSession(s.sessionId)).events
    for (const e of ev) {
      const blocks=e.type==='assistant/message'?e.data.message.content:e.type==='user/message'?e.data.content:[]
      for (const b of blocks) {
        if (b.type!=='text') continue
        const isDoc=b.text.includes('招聘系统操作说明')
        for (const m of b.text.matchAll(/\]\(([^)\s]+)\)/g)) if (m[1].startsWith(archiveRoot)) { localLinks++; if (isDoc) screenshotDoc.links++ }
        for (const m of b.text.matchAll(/claude\.(?:ai|com)\/(?:public\/)?artifacts?\/([A-Za-z0-9_-]{6,128})/g)) { remoteLeft.add(m[1]); if (isDoc) screenshotDoc.remote++ }
      }
    }
  }
  assert(localLinks>0,'no session links a local file')
  // A link is left as text only when its Artifact has no exported file.
  for (const short of remoteLeft) assert(!links.has(short),'link not rewritten although its file was exported: '+short)
  assert(screenshotDoc.links>0 && screenshotDoc.remote===0,JSON.stringify(screenshotDoc))
  const exportedPaths=new Set(Object.values(exportedIndex).map(v=>v.path))
  for (const path of exportedPaths) assert.equal(await readFileText(path,'utf8') !== '', true)
  managed={removed:removed.removed,rebuilt:rebuiltOne.rebuilt,protected:kept.skipped,exportedFiles:Object.keys(exportedIndex).length,localLinks,remoteLeft:remoteLeft.size,screenshotDoc}
  } else managed={removed:removed.removed,rebuilt:rebuiltOne.rebuilt,protected:kept.skipped,exportedFiles:0,localLinks:0}

  console.log(JSON.stringify({...totals,mainMessages:p.mainMessages,emptyConversations:p.emptyConversations,projects:p.projects,memories:p.memories,leaves:p.leaves,artifacts:p.artifacts,rebuiltArtifacts:rebuilt,writtenFiles:written,suppliedImageShown:true,reimportSkipped:rerun.skipped,managed}))
} finally {
  try { await app?.close() } finally { await rm(root,{recursive:true,force:true}) }
}
