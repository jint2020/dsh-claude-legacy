// Contract tests for the browser artifact, not a DOM or an installed-DSH end-to-end test.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const artifact = await readFile(new URL('../client.js', import.meta.url), 'utf8');
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const tr = (key,params) => params ? key + ' ' + Object.values(params).join(' ') : key;
const summary = Object.fromEntries('conversations messages mainMessages leaves newSessions existingSessions recoverable emptyConversations conflicts projects memories manifests artifacts files'.split(' ').map(k=>[k,2]));
const report = {...Object.fromEntries('created skipped recovered failed conflicts projects memories manifests artifacts files'.split(' ').map(k=>[k,0])),sessionIds:[],issues:[]};
const owner = {type:'baseline',owner:true};
function load({baseline=owner,send,carrier=true}={}) {
  let registration;
  const g = {URL,AbortController,document:{baseURI:'https://test.invalid/mounted/'},
    __DSH_REMOTE_ACCESS__:baseline,
    fetch: carrier ? ()=>assert.fail('The browser bypassed the DSH carrier') : send,
    __DSH_TRANSPORT__:carrier ? {fetch:send} : undefined,
    window:{__ModuleLoader__:{load:r=>{assert.equal(registration,undefined);registration=r;}}}};
  vm.runInNewContext(artifact,g,{filename:'client.js'});
  assert.equal(registration.id,manifest.name);
  const mod=registration.factory(spec=>{ assert.equal(spec,'react');return {}; });
  return mod;
}
function context() {
  const regs=[],ds=new Map(),clean=[],opened=[],languages={active:'zh'};
  let refreshes=0;
  const ctx={
    effect:fn=>{clean.push(fn());},
    locale:{register:(ns,d)=>{ds.set(ns,d);return ()=>ds.delete(ns);},bind:ns=>k=>ds.get(ns)[languages.active][k]},
    logger:{warn:()=>{}},sessions:{refresh:async()=>{refreshes++;}},uiWorkspace:{openSession:id=>opened.push(id)},
    slots:{inject:(slot,fn)=>{const off=fn();assert.equal(regs.at(-1).name,slot);clean.push(off);},
      register:(opt,component)=>{assert.equal(typeof component,'function');regs.push(opt);return ()=>regs.splice(regs.indexOf(opt),1);}},
  };
  return {ctx,regs,ds,languages,opened,refreshes:()=>refreshes,dispose:()=>clean.reverse().forEach(fn=>fn())};
}

test('actual DSH lazy module + owner-only primary Settings registration, localization, native navigation and teardown',async()=>{
  assert.equal(manifest.exports['./client'],'./client.js');
  for(const dep of ['dsh-client-locale','dsh-client-ui-renderer','dsh-client-ui-settings-general','dsh-api-session-controller','dsh-client-ui-session','dsh-client-ui-workspace','dsh-api-remote-access']) {
    assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/'+dep),dep);
  }
  for(const baseline of [null,{}, {type:'baseline',owner:false,grants:[{actions:['*']}]},{type:'baseline',owner:'true'}]) {
    const c=context();load({baseline}).apply(c.ctx); assert.equal(c.regs.length,0);assert.equal(c.ds.size,0);
  }
  const c=context();load().apply(c.ctx);
  assert.deepEqual(c.regs.map(e=>e.name),['settings.section','settings.section.icon']);
  const [section,icon]=c.regs;
  assert.equal(section.id,'claude-history-import');assert.equal(icon.id,section.id);
  assert.equal(section.label(),'Claude 历史导入');c.languages.active='en';assert.equal(section.label(),'Claude history import');
  const face=section.inject();face.openSession('native-id');await face.refreshSessions();
  assert.deepEqual(c.opened,['native-id']);assert.equal(c.refreshes(),1);
  const dict=c.ds.get(section.locale);assert.deepEqual(Object.keys(dict.en),Object.keys(dict.zh));
  c.dispose();assert.equal(c.regs.length,0);assert.equal(c.ds.size,0);
});

for(const carrier of [true,false]) test((carrier?'desktop carrier':'same-origin browser')+' stages one binary per file; preflight and confirm are separate',async()=>{
  const requests=[],files=[new File(['abc'],'conversations-000.zip'),new File(['{}'],'projects-001.zip')], ac=new AbortController();
  const send=async(url,init)=>{
    const parsed=new URL(url); assert.equal(parsed.origin,'https://test.invalid');
    assert.equal(init.credentials,'same-origin');assert.equal(init.signal,ac.signal);
    const name=parsed.pathname.split('/').at(-1);
    assert.equal(parsed.pathname,'/mounted/api/claude-history-import/'+name);
    requests.push(name);assert.equal(init.method,'POST');
    if(name==='upload') {
      const n=requests.length-1;
      assert.equal(init.body,files[n]);assert.equal(parsed.searchParams.get('workspaceId'),'w/1');
      assert.equal(parsed.searchParams.get('name'),files[n].name);assert.equal(init.headers['content-type'],'application/octet-stream');
      return Response.json({token:'token'+n});
    }
    assert.equal(init.headers['content-type'],'application/json');
    if(name==='preflight') {assert.deepEqual(JSON.parse(init.body),{workspaceId:'w/1',tokens:['token0','token1']});return Response.json({planId:'plan',summary,warnings:[]});}
    assert.equal(name,'import');assert.deepEqual(JSON.parse(init.body),{workspaceId:'w/1',planId:'plan'});return Response.json(report);
  };
  const m=load({send,carrier});const plan=await m.previewFiles(tr,'w/1',files,ac.signal,()=>{});
  assert.deepEqual(requests,['upload','upload','preflight']);
  const result=await m.commitPlan(tr,'w/1',plan.planId,ac.signal);assert.deepEqual(result.sessionIds,[]);
  assert.deepEqual(requests,['upload','upload','preflight','import']);
});

test('no request after cancellation or for oversized files; auth errors and invalid replies never commit',async()=>{
  const f=new File(['{}'],'conversations.json'),ac=new AbortController();
  let calls=0;
  const m=load({send:async()=>{calls++;ac.abort();return Response.json({token:'a'});}});
  await assert.rejects(m.previewFiles(tr,'w',[f,f],ac.signal,()=>{}),/abort/i);assert.equal(calls,1);
  await assert.rejects(m.previewFiles(tr,'w',[{size:64*1024*1024+1,name:'test'}],new AbortController().signal,()=>{}),/tooBig/);assert.equal(calls,1);
  for (const [res,reason] of [[new Response('forbidden',{status:403}),/forbidden/],[Response.json({}),/unavailable/],[new Response('<HTML>'),/unavailable/]]) {
    let called=0; const api=load({send:async()=>{called++;return res;}});
    await assert.rejects(api.previewFiles(tr,'w',[f],new AbortController().signal,()=>{}),reason);assert.equal(called,1);
  }
  const invalid=load({send:async()=>Response.json({sessionIds:[]})});await assert.rejects(invalid.commitPlan(tr,'w','p',new AbortController().signal),/badReport/);
});

test('file selection filters supported parts; original graph retains every branch, detached message, cycle and non-text payload',()=>{
  const {okFile,graphOf,branchPath}=load();
  for (const n of ['conversations.json','conversations-011.zip','projects-1.zip','design_chats-0.zip','memories-000.zip','manifest-test.json','frames-000.zip','00000000-0000-4000-8000-000000000000.json']) assert.ok(okFile(n),n);
  for (const n of ['light_metadata-000.zip','feedback-000.zip','image.png','backup.zip','evil.json.html']) assert.ok(!okFile(n),n);
  const msgs=[{uuid:'u',parent_message_uuid:'sentinel'}, {uuid:'a',parent_message_uuid:'u',content:[{type:'thinking',thinking:'note'}]},
    {uuid:'b',parent_message_uuid:'u',attachments:[{name:'report'}]}, {uuid:'c',parent_message_uuid:'c'},{uuid:'d'}];
  const g=graphOf({chat_messages:msgs});assert.equal(g.msgs,msgs);assert.deepEqual([...g.all],[0,1,2,3,4]);
  assert.deepEqual([...g.tips],[1,2,4]);assert.deepEqual([...branchPath(g,2)],[0,2]);assert.deepEqual([...branchPath(g,3)],[3]);
  const flat=graphOf({messages:msgs});assert.deepEqual([...flat.tips],[4]);assert.deepEqual([...branchPath(flat,4)],[0,1,2,3,4]);
});

test('file cards name every exported image, document and attachment and never claim to hold file contents',()=>{
  const {fileCardsOf}=load();
  // Shapes copied from a real export: ids and names only, no bytes anywhere.
  const chat={sender:'human',text:'x',content:[{type:'image',file_uuid:'i-1'},{type:'document',file_uuid:'d-1',title:'report.pdf'}],files:[{file_uuid:'f-1',file_name:'paste.txt'}]};
  // The artifact runs in another realm, so compare plain data rather than object identity.
  const plain=x=>JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(fileCardsOf(chat)),[
    {kind:'image',name:null,id:'i-1'},
    {kind:'document',name:'report.pdf',id:'d-1'},
    {kind:'file',name:'paste.txt',id:'f-1'},
  ]);
  const design={role:'user',content:{content:'x',contentBlocks:[],attachments:[{id:'a-1',name:'logo.png',type:'image',path:'uploads/logo.png'}]}};
  assert.deepEqual(plain(fileCardsOf(design)),[{kind:'image',name:'logo.png',id:'a-1'}]);
  // Opaque attachment ids (plain strings) and tool blocks are not files.
  assert.equal(fileCardsOf({content:[{type:'tool_use',name:'Bash',input:{}}],attachments:['raw-id']}).length,0);
  assert.equal(fileCardsOf(null).length,0);
});
