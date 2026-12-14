import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, lstat, mkdir, mkdtemp, realpath, readdir, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createImporter, limits } from '../host/core.js'
import { mappedId } from '../host/store.js'
import { basePath, registerRoutes } from '../host/routes.js'
import { parseUpload } from '../archive.js'

const msg={uuid:'old-user',sender:'human',text:'private example',created_at:'2025-03-04T05:06:07Z'}
const conversation={uuid:'../../session-a',account:{uuid:'account-A'},name:'title',created_at:'2025-03-04T05:06:07Z',chat_messages:[msg,{...msg,uuid:'branch',text:'side branch'}]}
const memory={account_uuid:'account-A',memory_files:[{path:'../../not-a-path',content:'notes'}]}
const project={uuid:'../project-x',name:'Private project',docs:[]}
const stamp=Date.parse(conversation.created_at)
const summarize = raw=>({title:raw.name,createdAt:stamp,messageCount:raw.chat_messages.length,mainMessageCount:raw.chat_messages.length?1:0,leafCount:raw.chat_messages.length})
const projectConversation = raw=>({...summarize(raw),events:[{seq:0,type:'turn/start'},{seq:1,type:'user/message',data:raw.chat_messages[0]?.text ?? ''},{seq:2,type:'turn/end'}]})
async function setup(t) {
  const tmp=await realpath(await mkdtemp(join(tmpdir(),'claude-import-host-test-')))
  t.after(()=>rm(tmp,{recursive:true,force:true}))
  const archiveRoot=join(tmp,'archive'), spaces=new Map(), stored=new Map(), switches={}, snapshots=[], active=new Set()
  for (const id of ['one','two']) {
    const path=join(tmp,id);await mkdir(path)
    const members=new Set()
    spaces.set(id,{id,title:id,path,members,async attachSession(s){if (switches.attach){delete switches.attach;throw Error('network')} members.add(s)}})
  }
  let creates=0, writes=0, now=0
  const handle=(slot,access)=>({
    header:slot.header,
    async append(events){assert.equal(access,'write');assert.equal(events[0].seq,slot.events.length);writes++
      if (switches.append) { delete switches.append;slot.events.push(events[0]);throw Error('write failed with private log') }
      slot.events.push(...structuredClone(events))
    }, async read(from,length){return {events:structuredClone(slot.events.slice(from,from+length))}},async flush(){},async close(){},
  })
  const ctx={
    sessions:{get:id=>active.has(id)?{}:undefined},
    // DSH 0.3 creates a session through its session data service, which owns the store handle until flushed.
    sessionData:{async create(id,meta,{seed}={}){assert.ok(seed.length);if(active.has(id))throw Error('active');const h=await ctx.sessionPersistence.create({id,version:4,...meta});
      return {header:h.header,flush:async()=>{await h.append(seed);await h.flush()},close:()=>h.close()}}},
    sessionPersistence:{stat:async id=>stored.has(id)?{header:stored.get(id).header}:undefined,
      create:async header=>{if (stored.has(header.id))throw Object.assign(new Error(),{name:'SessionAlreadyExistsError'});creates++;const slot={header,events:[]};stored.set(header.id,slot);return handle(slot,'write')},
      open:async(id,mode)=>{assert.ok(stored.has(id));if(mode==='write')assert.ok(!active.has(id));return handle(stored.get(id),mode)}},
    workspaceRegistry:{list:()=>[...spaces.values()],get:id=>spaces.get(id)},
    get:key=>undefined
  }
  const boot=()=>{const importer=createImporter({ctx,archiveRoot,parseUpload,projectConversation,summarizeConversation:summarize,now:()=>now});t.after(importer.dispose);return importer}
  const api=boot(), upload=async(name,raw,w='one',client=api)=>(await client.upload(w,name,Buffer.from(JSON.stringify(raw)))).token
  const plan=async(raw=conversation,w='one',client=api)=>client.preflight({workspaceId:w,tokens:[await upload('conversations.json',[raw],w,client)]})
  const commit=(p,w='one',client=api)=>client.commit({planId:p.planId,workspaceId:w})
  return {tmp,api,ctx,archiveRoot,spaces,stored,switches,snapshots,active,boot,upload,plan,commit,creates:()=>creates,writes:()=>writes,advance:ms=>{now+=ms}}
}

test('multi-file binding, dry run, private originals, native writes and continuation-safe repeat',async t=>{
  const f=await setup(t),{api}=f
  const tokens=await Promise.all([f.upload('conversations.json',[conversation]),f.upload('projects.json',[project]),f.upload('memories.json',[memory]),f.upload('feedback-000.zip',{}),f.upload('manifest.json',{version:1,total_files:1,data_files:[{filename:'projects-001.zip',category:'projects',export_url:'secret'}]})])
  const q={workspaceId:'one',tokens},p=await api.preflight(q);assert.equal((await api.preflight(q)).planId,p.planId)
  assert.deepEqual([p.summary.conversations,p.summary.messages,p.summary.mainMessages,p.summary.leaves,p.summary.projects,p.summary.memories,p.summary.manifests,p.summary.newSessions],[1,2,1,2,1,1,1,1]); assert.ok(p.warnings.some(x=>x.includes('Unsupported')));assert.ok(p.warnings.some(x=>x.includes('projects-001')))
  assert.equal(f.creates(),0);await assert.rejects(access(f.archiveRoot),{code:'ENOENT'})
  await assert.rejects(api.preflight({...q,workspaceId:'two'}),{status:404});await assert.rejects(f.commit(p,'two'),{status:404})
  const r=await f.commit(p);assert.equal(r.created,1);assert.deepEqual(r.issues,[])
  const id=r.sessionIds[0], row=(await api.catalog('one')).conversations[0]
  assert.equal(id,mappedId(f.spaces.get('one').path,'account-A',conversation.uuid));assert.ok(f.spaces.get('one').members.has(id))
  assert.deepEqual((await api.original('one','conversations',id)).conversation,conversation);assert.deepEqual((await api.original('one','conversations',row.id)).conversation,conversation)
  const catalog=await api.catalog('one');for(const [kind,expected]of [['projects',project],['memories',memory]])assert.deepEqual((await api.original('one',kind,catalog[kind][0].id)).original,expected)
  assert.ok(!JSON.stringify(await api.original('one','manifests',catalog.manifests[0].id)).includes('secret'))
  await assert.rejects(api.original('two','conversations',id),{status:404});await assert.rejects(api.original('two','memories',catalog.memories[0].id),{status:404});await assert.rejects(api.original('one','conversations','../'+row.id),{status:404});assert.equal((await api.catalog('two')).conversations.length,0)
  if(process.platform!=='win32') {assert.equal((await lstat(f.archiveRoot)).mode&0o777,0o700);const [ns]=await readdir(f.archiveRoot);const dir=join(f.archiveRoot,ns,'objects');for(const n of await readdir(dir))assert.equal((await lstat(join(dir,n))).mode&0o777,0o600)}
  const events=f.stored.get(id).events;events.push({seq:3,type:'later user input'});f.active.add(id)
  api.dispose();const restarted=f.boot();const p2=await f.plan(conversation,'one',restarted);assert.equal(p2.summary.existingSessions,1);assert.equal((await f.commit(p2,'one',restarted)).skipped,1);assert.equal(f.creates(),1);assert.equal(f.writes(),1);assert.equal(events.length,4)
})

test('partial append and interrupted attach recover on restart; a divergent prefix never reopens a writer',async t=>{
  const f=await setup(t),p=await f.plan();f.switches.append=true
  const first=await f.commit(p);assert.equal(first.failed,1);assert.ok(!JSON.stringify(first).includes('private log'));assert.equal((await f.api.catalog('one')).conversations[0].sessionId,null)
  const id=[...f.stored.keys()][0], events=f.stored.get(id).events;assert.equal(events.length,1)
  const client=f.boot(), again=await f.plan(conversation,'one',client);assert.equal(again.summary.recoverable,1)
  const bound=events[0];events[0]={seq:0,type:'alien'};assert.equal((await f.commit(again,'one',client)).conflicts,1);assert.equal(f.writes(),1);events[0]=bound
  f.switches.attach=true;assert.equal((await f.commit(again,'one',client)).failed,1);assert.equal(f.writes(),2);assert.equal(events.length,3)
  events.push({seq:3,type:'continued'});assert.equal((await f.commit(again,'one',client)).recovered,1);assert.equal(f.creates(),1);assert.equal(f.writes(),2);assert.equal(events.length,4);assert.ok(f.spaces.get('one').members.has(id))
})

test('colliding native slot never adopted; source divergence archives both revisions; account and workspace separate IDs',async t=>{
  const f=await setup(t),w=f.spaces.get('one'),id=mappedId(w.path,'account-A',conversation.uuid)
  const foreign={header:{id,version:4,cwd:w.path,createdAt:stamp,isSeeded:false},events:projectConversation(conversation).events}
  f.stored.set(id,foreign);const p=await f.plan();assert.equal(p.summary.conflicts,1);assert.equal((await f.commit(p)).conflicts,1);assert.equal(f.creates(),0);assert.equal(f.writes(),0);assert.equal(w.members.size,0);await assert.rejects(f.api.original('one','conversations',id),{status:404})
  const different={...conversation,name:'changed'}
  const dual=await f.upload('conversations.json',[conversation,different]);const pair=await f.api.preflight({workspaceId:'one',tokens:[dual]});assert.equal(pair.summary.conflicts,2);assert.equal((await f.commit(pair)).conflicts,2);assert.equal((await f.api.catalog('one')).conversations.length,2)
  const p2=await f.plan({...conversation,account:{uuid:'account-B'}});const r=await f.commit(p2);assert.equal(r.created,1);assert.notEqual(r.sessionIds[0],id)
  const p3=await f.plan(conversation,'two');const r3=await f.commit(p3,'two');assert.equal(r3.created,1);assert.notEqual(r3.sessionIds[0],id);assert.notEqual(r3.sessionIds[0],r.sessionIds[0]);assert.equal(f.stored.get(id),foreign)
})

test('stage expiration, removed workspace and symlinked roots fail closed',async t=>{
  const f=await setup(t),p=await f.plan();f.advance(limits.ttlMs+1);await assert.rejects(f.commit(p),{status:404})
  await assert.rejects(f.upload('../a.json',{}),{status:400});const p2=await f.plan();await symlink(f.spaces.get('two').path,f.archiveRoot,'dir');await assert.rejects(f.commit(p2),{status:500});assert.deepEqual(await readdir(f.spaces.get('two').path),[])
  f.spaces.delete('one');await assert.rejects(f.commit(p2),{status:404});assert.equal(f.creates(),0)
})

test('registers only exact authenticated connection.fetch routes; bounds and sanitizes bodies',async t=>{
  const f=await setup(t), routes=new Map(),dispose=[]
  const ctx={connection:{fetch:{register:r=>{routes.set(r.path,r);return async()=>routes.delete(r.path)}}}, effect:setup=>dispose.push(setup())}
  registerRoutes(ctx,f.api);t.after(async()=>{for(const close of dispose.reverse())await close()})
  assert.equal(routes.size,10);const send=(last,method,opts={})=>{const [name]=last.split('?');const r=routes.get(basePath+'/'+name);assert.ok(r);return r.fetch(new Request('http://example.test'+basePath+'/'+last,{method,...opts}))}
  // A supplement's type comes from its bytes, never from the name or header the caller supplies.
  const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]),bin={'content-type':'application/octet-stream'}
  assert.equal((await send('supplement?workspaceId=one&fileUuid=bad%20id&name=a.png','POST',{body:png,headers:bin})).status,400)
  assert.equal((await send('supplement?workspaceId=one&fileUuid=f-1&name=a.png','POST',{body:Buffer.from('not an image'),headers:bin})).status,415)
  assert.equal((await send('supplement?workspaceId=one&fileUuid=f-1&name=a.pdf','POST',{body:png,headers:bin})).status,200)
  const shown=await send('supplementFile?workspaceId=one&fileUuid=f-1','GET');assert.equal(shown.status,200)
  assert.equal(shown.headers.get('content-type'),'image/png');assert.equal(shown.headers.get('x-content-type-options'),'nosniff')
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()),png)
  assert.equal((await send('supplementFile?workspaceId=one&fileUuid=none','GET')).status,404)
  assert.equal((await send('supplementFile?workspaceId=missing&fileUuid=f-1','GET')).status,404)
  assert.equal(routes.get(basePath+'/upload').requestBody,'streaming');assert.equal((await send('workspaces','GET')).status,200)
  assert.equal((await send('upload?workspaceId=one&name=a.json','POST',{body:'{}'})).status,415)
  assert.equal((await send('upload?workspaceId=one&name=a.json','POST',{body:'abc',headers:{'content-type':'application/octet-stream','content-length':String(limits.fileBytes+1)}})).status,413)
  const bad=await send('preflight','POST',{body:'private text',headers:{'content-type':'application/json'}});assert.equal(bad.status,400);assert.ok(!(await bad.text()).includes('private text'))
  const over=await send('import','POST',{body:'a'.repeat(16385),headers:{'content-type':'application/json'}});assert.equal(over.status,413)
  const reply=await send('conversation?workspaceId=one&id=missing','GET');assert.equal(reply.status,404);assert.equal(reply.headers.get('cache-control'),'no-store')
})
