import { ImportError, fail } from './store.js'
import { limits } from './core.js'

export const basePath='/api/claude-history-import'
const routes={workspaces:'GET',upload:'POST',preflight:'POST',import:'POST',conversations:'GET',conversation:'GET',original:'GET',supplement:'POST',supplementFile:'GET',manage:'POST'}
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}})

async function bounded(request, limit, signal) {
  const body=request.body
  if (!body) fail(400,'Request body required')
  const reader=body.getReader(), chunks=[]
  const stop=()=>{ void reader.cancel().catch(()=>{}) }
  let bytes=0
  try {
    if (Number(request.headers.get('content-length'))>limit) {stop();fail(413,'Request too large')}
    signal.addEventListener('abort',stop,{once:true});signal.throwIfAborted()
    for (;;) {
      const {value,done}=await reader.read();signal.throwIfAborted()
      if (done) break
      bytes+=value.byteLength
      if (bytes>limit) {stop();fail(413,'Request too large')}
      chunks.push(Buffer.from(value.buffer,value.byteOffset,value.byteLength))
    }
  } finally {signal.removeEventListener('abort',stop);reader.releaseLock()}
  return Buffer.concat(chunks,bytes)
}
async function jsonBody(request,signal) {
  const bytes=await bounded(request,16384,signal)
  let parsed
  try { parsed=JSON.parse(bytes.toString('utf8')) } catch {fail(400,'Invalid JSON')}
  if (!parsed || typeof parsed!=='object' || Array.isArray(parsed)) fail(400,'JSON object required')
  return parsed
}

/** DSH admission is enforced BEFORE an exact connection.fetch handler is
 * dispatched (rpc-host.ts createSharedFetchHandler). No direct webServer
 * mount; in particular, never trust localhost, Origin or a caller header. */
export function registerRoutes(ctx, api) {
  const lifetime=new AbortController(), active=new Set();let writing=false
  const dispose=async()=>{
    lifetime.abort();await Promise.allSettled([...active]);api.dispose()
  }
  ctx.effect(()=>dispose,'claude-history-import: in-flight requests')
  async function dispatch(action,method,request) {
    const signal=AbortSignal.any([request.signal,lifetime.signal])
    const url=new URL(request.url), get=k=>url.searchParams.get(k)
    if (request.method!==method) return reply({error:'Method not allowed'},405)
    if (method==='POST' && writing) {await request.body?.cancel();return reply({error:'Another operation is in progress'},409)}
    if (method==='POST') writing=true
    try {
      signal.throwIfAborted()
      if (method==='POST') {
        const type=(request.headers.get('content-type')??'').split(';')[0].trim().toLowerCase()
        if (type!==((action==='upload'||action==='supplement')?'application/octet-stream':'application/json')) fail(415,'Unsupported content type')
      }
      switch (action) {
        case 'workspaces':return reply(api.workspaces())
        case 'upload':return reply(await api.upload(get('workspaceId'),get('name'),await bounded(request,limits.fileBytes,signal)))
        case 'preflight':return reply(await api.preflight(await jsonBody(request,signal),signal))
        case 'import':return reply(await api.commit(await jsonBody(request,signal),signal))
        case 'conversations':return reply(await api.catalog(get('workspaceId')))
        case 'conversation':return reply(await api.original(get('workspaceId'),'conversations',get('id')))
        case 'original':return reply(await api.original(get('workspaceId'),get('kind'),get('id')))
        case 'supplement':return reply(await api.addSupplement(get('workspaceId'),get('fileUuid'),get('name'),await bounded(request,20*1024*1024,signal)))
        case 'supplementFile':return await api.supplementFile(get('workspaceId'),get('fileUuid'))
        case 'manage':return reply(await api.manage(await jsonBody(request,signal),signal))
      }
    } catch(e) {
      // Never return arbitrary exceptions or log request/response bodies. JSON
      // & storage validation messages may quote private content or credentials.
      if (signal.aborted) return reply({error:'Operation cancelled; retry to reconcile'},409)
      return e instanceof ImportError ? reply({error:e.message},e.status) : reply({error:'Local archive or host service unavailable'},500)
    } finally {if(method==='POST') writing=false}
  }
  for (const [action,method] of Object.entries(routes)) {
    ctx.effect(()=>ctx.connection.fetch.register({
      path:basePath+'/'+action, methods:[method],requestBody:method==='POST'?'streaming':'buffered',
      fetch:request=>{
        const operation=dispatch(action,method,request);active.add(operation)
        return operation.finally(()=>active.delete(operation))
      }
    }), 'claude-history-import: '+action)
  }
}
