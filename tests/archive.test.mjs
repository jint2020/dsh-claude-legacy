import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { parseUpload } from '../archive.js'

// Make a single-member ZIP fixture without shell or filesystem dependencies.
function zip(name, object, {stored=false, incorrectSize=false, zip64Local=false}={}) {
  const n=Buffer.from(name), content=Buffer.from(JSON.stringify(object))
  const payload=stored?content:deflateRawSync(content)
  const localExtra=Buffer.alloc(zip64Local?20:0)
  if (zip64Local) {
    localExtra.writeUInt16LE(1); localExtra.writeUInt16LE(16,2)
    localExtra.writeBigUInt64LE(BigInt(content.length),4)
    localExtra.writeBigUInt64LE(BigInt(payload.length),12)
  }
  const local=Buffer.alloc(30), cd=Buffer.alloc(46), end=Buffer.alloc(22)
  const checksum=crc32(content), expansion=incorrectSize?1:content.length
  local.writeUInt32LE(0x04034b50);local.writeUInt16LE(zip64Local?45:20,4)
  local.writeUInt16LE(stored?0:8,8);local.writeUInt32LE(checksum,14)
  local.writeUInt32LE(zip64Local?0xffffffff:payload.length,18)
  local.writeUInt32LE(zip64Local?0xffffffff:expansion,22)
  local.writeUInt16LE(n.length,26);local.writeUInt16LE(localExtra.length,28)
  cd.writeUInt32LE(0x02014b50);cd.writeUInt16LE(20,4);cd.writeUInt16LE(zip64Local?45:20,6)
  cd.writeUInt16LE(stored?0:8,10);cd.writeUInt32LE(checksum,16)
  cd.writeUInt32LE(payload.length,20);cd.writeUInt32LE(expansion,24);cd.writeUInt16LE(n.length,28)
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10)
  end.writeUInt32LE(cd.length+n.length,12);end.writeUInt32LE(local.length+n.length+localExtra.length+payload.length,16)
  return Buffer.concat([local,n,localExtra,payload,cd,n,end])
}
const buffer = object => Buffer.from(JSON.stringify(object))
// A stored (uncompressed) ZIP with any number of members, for shards with directories.
function zipMany(entries) {
  const locals=[], centrals=[]; let offset=0
  for (const [name,body] of entries) {
    const n=Buffer.from(name), content=Buffer.isBuffer(body)?body:Buffer.from(String(body)), checksum=crc32(content)
    const local=Buffer.alloc(30); local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4)
    local.writeUInt32LE(checksum,14);local.writeUInt32LE(content.length,18);local.writeUInt32LE(content.length,22);local.writeUInt16LE(n.length,26)
    const cd=Buffer.alloc(46); cd.writeUInt32LE(0x02014b50);cd.writeUInt16LE(20,4);cd.writeUInt16LE(20,6)
    cd.writeUInt32LE(checksum,16);cd.writeUInt32LE(content.length,20);cd.writeUInt32LE(content.length,24);cd.writeUInt16LE(n.length,28);cd.writeUInt32LE(offset,42)
    locals.push(local,n,content); centrals.push(cd,n); offset+=local.length+n.length+content.length
  }
  const central=Buffer.concat(centrals), end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...locals,central,end])
}

test('reads official-style ZIP with ZIP64 local header without rewriting records',()=>{
  const source=[{uuid:'c',name:'标题',chat_messages:[{content:[{nonstandard:true}]}]}]
  const x=parseUpload(zip('conversations.json',source,{zip64Local:true}),'conversations-000.zip')
  assert.deepEqual(x.conversations,source)
  assert.equal(x.sizeBytes,buffer(source).length)
})
test('design records retain their source-only fields and shape',()=>{
  const source={uuid:'d',title:'设计',messages:[{role:'assistant',content:{content:'hello'}}],project:{type:'sample'}}
  assert.deepEqual(parseUpload(zip('design_chats/d.json',source,{stored:true}),'design_chats-000.zip').conversations,[source])
})
test('manifest is an offline index and never retains download links',()=>{
  const source={version:'1.0',created_at:'2026-01-01',total_files:1,instructions:'not needed',data_files:[{filename:'conversations-000.zip',category:'conversations',part:0,batch_index:1,export_url:'https://example.test/token'}]}
  const value=parseUpload(buffer(source),'manifest.json').manifests[0]
  assert.deepEqual(value.data_files,[{filename:'conversations-000.zip',category:'conversations',part:0,batch_index:1}])
  assert.equal(JSON.stringify(value).includes('https://'),false)
  assert.equal(Object.hasOwn(value,'instructions'),false)
})
test('project and memory JSON retain values as data',()=>{
  const p={uuid:'p',docs:[],prompt_template:'text only'},m={account_uuid:'a',memory_files:[{path:'../../outside'}]}
  assert.deepEqual(parseUpload(buffer(p),'project-uuid.json').projects,[p])
  assert.deepEqual(parseUpload(buffer(m),'memory-uuid.json').memories,[m])
})
test('the frames shard yields Artifact records and keeps only absolute web links',()=>{
  const good = {id:'a1',title:'招聘管理 Dashboard',description:'d',type:'code',link:'https://claude.ai/public/artifacts/a1',created_at:'2026-07-26T08:41:50+00:00',view_count:3}
  const bad = {id:'a2',title:'Broken link',type:'code',link:'javascript:alert(1)'}
  const value=parseUpload(zip('artifacts/artifacts.json',{artifacts:[good,bad]},{stored:true}),'frames-000.zip')
  assert.deepEqual(value.artifacts,[good,{...bad,link:null}])
  assert.deepEqual([value.conversations,value.projects,value.memories,value.manifests],[[],[],[],[]])
  assert.throws(()=>parseUpload(zip('artifacts/artifacts.json',{artifacts:[{id:'x'}]}),'frames-000.zip'),/工件/)
})
test('rejects unrelated formats, corrupt ZIPs, traversal and dishonest size declarations',()=>{
  assert.throws(()=>parseUpload(buffer([{title:'ChatGPT',mapping:{}}]),'conversations.json'),/UUID|chat_messages/)
  assert.throws(()=>parseUpload(Buffer.alloc(12),'conversations-000.zip'),/ZIP/)
  assert.throws(()=>parseUpload(zip('../conversations.json',[]),'conversations.zip'),/路径/)
  assert.throws(()=>parseUpload(zip('conversations.json',[{uuid:'c',chat_messages:[]}],{incorrectSize:true}),'conversations.zip'))
  const valid=zip('conversations.json',[{uuid:'c',chat_messages:[]}],{stored:true})
  valid[48]^=1
  assert.throws(()=>parseUpload(valid,'conversations.zip'),/校验失败/)
  assert.throws(()=>parseUpload(Buffer.alloc(0),'light_metadata-000.zip'),{code:'unsupported-file'})
  assert.throws(()=>parseUpload(Buffer.alloc(0),'feedback-000.zip'),{code:'unsupported-file'})
})

test('a frames shard with Artifact directories yields each Artifact with its text and one record per text file',()=>{
  const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222'
  const value=parseUpload(zipMany([
    ['artifacts/'+a+'/artifact.json',JSON.stringify({id:a,active_version:'v1',versions:[{id:'v1',title:'操作说明',created_at:'2026-11-04T00:00:00Z'}]})],
    ['artifacts/'+a+'/page.md','# 操作说明\n\n正文'],
    ['artifacts/'+a+'/comments.json','[]'],
    ['artifacts/'+b+'/artifact.json',JSON.stringify({id:b,active_version:'v2',versions:[{id:'v1',title:'应用',created_at:'2026-07-01T00:00:00Z'},{id:'v2',title:'应用',created_at:'2026-07-02T00:00:00Z'}]})],
    ['artifacts/'+b+'/versions/v1.html','<p>one</p>'],
    ['artifacts/'+b+'/versions/v2/index.html','<p>two</p>'],
    ['artifacts/'+b+'/versions/v2/fonts/a.woff2',Buffer.from([0,1,2])],
  ]),'frames-000.zip')
  // The document-style Artifact shows page.md; the app-style one shows the only text
  // file of its active version, because its font is not a text file.
  assert.deepEqual(value.artifacts.map(x=>[x.title,x.type,x.content]),[['操作说明','text/markdown','# 操作说明\n\n正文'],['应用','text/html','<p>two</p>']])
  assert.deepEqual(value.artifacts[1].versions.map(v=>[v.id,v.files]),[['v1',1],['v2',1]])
  assert.deepEqual(value.files.map(f=>f.path),['artifacts/'+a+'/comments.json','artifacts/'+b+'/versions/v1.html','artifacts/'+b+'/versions/v2/index.html'])
  assert.deepEqual(value.warnings,['工件「应用」有 1 个非文本文件（如字体、缩略图）未保存'])
})
