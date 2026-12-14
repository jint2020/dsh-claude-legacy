// Classic browser artifact for DSH's client module table. No npm install, JSX transform, or separate React runtime.
window.__ModuleLoader__.load({
  id: '@local/dsh-claude-legacy',
  factory(require) {
    'use strict';
    const React = require('react');
    const { createElement: h, useState, useEffect, useMemo, useRef } = React;
    // Stable section id and API prefix are kept so existing archives and routes still resolve.
    const ID = 'claude-history-import';
    const NS = 'claudeHistoryImport';
    // Tuple values are [Chinese, English]. Other locales use DSH's English fallback.
    const copy = {
      title: ["Claude 历史导入","Claude history import"],
      intro: ["将 Claude 导出中的对话迁入 DSH。先预检文件，再决定是否写入工作区。","Bring your Claude conversations into DSH. Review the files before writing to a workspace."],
      workspace: ["目标工作区","Destination workspace"],
      chooseWorkspace: ["请选择已注册的工作区","Select a registered workspace"],
      noWorkspaces: ["还没有已注册的工作区。请先在 DSH 中添加工作区，再刷新。","No registered workspaces. Add one in DSH, then refresh."],
      refresh: ["刷新","Refresh"],
      loading: ["正在读取…","Loading…"],
      importTab: ["导入文件","Import files"],
      libraryTab: ["原始档案","Original records"],
      fileTitle: ["选择导出文件","Choose export files"],
      fileHint: ["可多选，或分次添加 ZIP 分包与 JSON。会话、设计对话、项目、记忆、清单和工件（frames 包）可一起预检；不需要反馈或登录记录。","Select multiple ZIP parts or JSON files together or add them in batches. Include conversations, design chats, projects, memories, the manifest and Artifacts (the frames shard). Feedback and login records are not needed."],
      add: ["添加文件…","Add files…"],
      clear: ["清空选择","Clear selection"],
      remove: ["移除 {name}","Remove {name}"],
      selected: ["待预检 {count} 个文件","{count} files to review"],
      notSent: ["不支持 · 不会上传","Unsupported · not sent"],
      preview: ["预检文件","Review files"],
      uploading: ["正在上传 {i}/{n}：{name}","Uploading {i}/{n}: {name}"],
      checking: ["正在核对分包与已有会话…","Checking export parts against existing sessions…"],
      review: ["预检结果","Import preview"],
      reviewHint: ["核对下方数量及提示。确认后才会写入「{name}」。","Check the counts and notices below. No records are written to “{name}” until you confirm."],
      confirm: ["确认导入","Confirm import"],
      recheck: ["重新预检","Review again"],
      cancel: ["取消预检","Cancel review"],
      importing: ["正在写入，请保持页面打开。","Writing records. Keep this page open."],
      uncertain: ["未收到完整导入结果。部分记录可能已写入，请查看原始档案并重新预检后再试。","The final report was not received. Some records may have been written. Check the original records and run a new review before retrying."],
      finished: ["导入对账","Import report"],
      newBatch: ["选择下一批文件","Start another batch"],
      issues: ["需核对的记录","Records to check"],
      warnings: ["预检提示","Review notes"],
      conversations: ["会话","Conversations"],
      messages: ["全部消息","All messages"],
      mainMessages: ["主路径消息","Main-path messages"],
      leaves: ["分支末端","Branch tips"],
      projects: ["项目","Projects"],
      memories: ["记忆","Memories"],
      manifests: ["清单","Manifests"],
      artifacts: ["工件","Artifacts"],
      files: ["文档","Documents"],
      docSource: ["全文由导出中的工具调用记录重建，不是文件原件。","Rebuilt from tool calls in the export; this is not the original file."],
      docFromFrames: ["全文来自导出包中的工件文件。","Full text taken from the Artifact file in the export."],
      versions: ["历史版本（{n} 个）","Version history ({n})"],
      versionFiles: ["{n} 个文件","{n} files"],
      docIncomplete: ["有 {n} 处修改未能对应上，下面的内容可能不是最终版。","{n} edits could not be matched, so this text may not be the final version."],
      download: ["下载","Download"],
      docPath: ["路径：{path}","Path: {path}"],
      docWrites: ["写入 {n} 次","Written {n} times"],
      conversation: ["来自会话：{name}","From conversation: {name}"],
      addFile: ["补充文件…","Add file…"],
      replaceFile: ["替换文件…","Replace file…"],
      supplied: ["已补充本地文件","Local file added"],
      openFile: ["打开","Open"],
      unsupportedFile: ["没有保存：只支持 PNG、JPEG、GIF、WebP 图片或 PDF。","Not saved: only PNG, JPEG, GIF and WebP images or PDF files are supported."],
      suppliedHint: ["这是你补充的本地文件。重新导入到新工作区后，它会作为图片出现在对应的用户消息里。","This is a file you added. After importing into a new workspace it appears as an image on the matching user message."],
      hasText: ["含全文","Full text"],
      manage: ["管理已导入会话","Manage imported sessions"],
      openLocal: ["在侧栏预览中打开","Open in the sidebar preview"],
      localFile: ["本地文件：{path}","Local file: {path}"],
      manageHint: ["删除不会直接销毁文件：DSH 中的会话会移到插件的回收站，原始档案保持不变，之后可以重新导入。","Removing does not erase files right away: the sessions in DSH move to the plugin's trash, the original records stay, and you can import them again later."],
      check: ["检查状态","Check status"],
      statePristine: ["未改动","Unchanged"],
      stateArchived: ["已归档","Archived"],
      stateContinued: ["续聊或改名过","Continued or renamed"],
      stateOpen: ["正在打开","Open"],
      stateMissing: ["找不到原生会话","No native session"],
      stateSummary: ["未改动 {pristine} 个，已归档 {archived} 个，续聊或改名过 {continued} 个，其它 {other} 个。","{pristine} unchanged, {archived} archived, {continued} continued or renamed, {other} other."],
      rebuildAll: ["用当前版本重新导入","Re-import with the current version"],
      rebuildHint: ["会先删除、再用当前版本重新写入未改动的会话，会话 ID 保持不变。续聊或改名过的会话不会被处理。","Unchanged sessions are deleted and written again with the current version, keeping their IDs. Continued or renamed sessions are left alone."],
      removeAll: ["删除未改动的会话","Remove unchanged sessions"],
      removeHint: ["这些会话会从 DSH 的历史中消失，文件移入回收站。续聊或改名过的会话不会被处理。","These sessions disappear from DSH history and their files move to the trash. Continued or renamed sessions are left alone."],
      archiveAll: ["归档未改动的会话","Archive unchanged sessions"],
      unarchiveAll: ["取消归档","Unarchive"],
      rebuildOne: ["用当前版本重新导入此会话","Re-import this session with the current version"],
      removeOne: ["删除此会话","Remove this session"],
      confirmRun: ["确认执行","Confirm"],
      manageReport: ["已删除 {removed} 个，重新导入 {rebuilt} 个，归档 {archived} 个，取消归档 {unarchived} 个，跳过 {skipped} 个。","Removed {removed}, re-imported {rebuilt}, archived {archived}, unarchived {unarchived}, skipped {skipped}."],
      imageFile: ["图片","Image"],
      documentFile: ["文档","Document"],
      fileCard: ["文件","File"],
      unnamedFile: ["未命名文件","Unnamed file"],
      fileMissing: ["Claude 导出未包含此文件的内容，这里只保留文件名和文件 ID。","Claude's export does not include this file's contents; only its name and file ID were kept."],
      fileId: ["文件 ID：{id}","File ID: {id}"],
      artifactHint: ["工件清单只包含标题、描述和链接，不包含工件内容。打开链接会跳转到 Claude 网站。","The Artifact index holds titles, descriptions and links, not Artifact contents. Opening a link goes to the Claude website."],
      openLink: ["在 Claude 中打开","Open in Claude"],
      noLink: ["此工件没有可用的网页链接。","This Artifact has no usable web link."],
      artifactType: ["类型","Type"],
      artifactCreated: ["创建时间","Created"],
      artifactUpdated: ["更新时间","Updated"],
      artifactViews: ["查看次数","Views"],
      noDescription: ["（无描述）","(no description)"],
      newSessions: ["待新建会话","New sessions"],
      existingSessions: ["已存在会话","Existing sessions"],
      conflicts: ["冲突","Conflicts"],
      emptyConversations: ["空会话","Empty conversations"],
      created: ["已新建","Created"],
      skipped: ["已跳过","Skipped"],
      recoverable: ['可恢复会话','Recoverable sessions'],
      recovered: ["已恢复","Recovered"],
      failed: ["失败","Failed"],
      sessionIds: ["原生会话 ID","Native session IDs"],
      browseHint: ["这里保留导出中的所有消息，不限于原生会话的主路径。非文本内容按原始数据查看，不会执行。","These records include every exported message, not just the native session’s main path. Non-text content is displayed as data, never executed."],
      current: ["查看当前会话的原始记录","View original of current session"],
      noCurrent: ["所选工作区没有当前会话的导入记录。","No import record for the current session in this workspace."],
      empty: ["此分类暂无记录。","No records in this category."],
      kind: ["档案类型","Record type"],
      search: ["按标题或 ID 筛选","Filter by title or ID"],
      nothing: ["没有匹配的记录。","No matching records."],
      page: ["第 {page} / {total} 页","Page {page} of {total}"],
      prev: ["上一页","Previous"],
      next: ["下一页","Next"],
      untitled: ["未命名","Untitled"],
      counts: ["{count} 条消息 · {leaves} 个末端","{count} messages · {leaves} tips"],
      back: ["返回档案列表","Back to records"],
      all: ["全部消息 · 原始顺序","All messages · export order"],
      branch: ["查看路径","Show path"],
      tip: ["末端 #{n} · {label}","Tip #{n} · {label}"],
      pathCount: ["显示 {n} / {total} 条消息","Showing {n} of {total} messages"],
      parent: ["父节点 #{n}","Parent #{n}"],
      fork: ["此处分出 {n} 条路径","{n} paths from here"],
      sourceMsg: ["完整消息 JSON","Full message JSON"],
      sourceConv: ["完整会话 JSON","Full conversation JSON"],
      raw: ["原始 JSON","Original JSON"],
      rawPage: ["原始数据，第 {page} / {total} 段","Source data, chunk {page} of {total}"],
      missing: ["原始记录没有消息；可展开完整 JSON 核对。","No messages in this record. Open the full JSON to inspect it."],
      unknownRole: ["未知角色","Unknown role"],
      human: ["用户","User"],
      assistant: ["助手","Assistant"],
      otherContent: ["非文本内容或附加字段，请查看原始数据。","For non-text content and additional fields, see the source data."],
      unavailable: ["服务返回的数据格式不匹配，请检查插件版本。","Unexpected response format. Check the plugin version."],
      forbidden: ["此操作仅限工作区所有者。","Only the owner can use this action."],
      netFail: ["连接失败，请重试。","Connection failed. Please retry."],
      badReport: ["缺少完整的预检或导入结果。","The preview or report is incomplete."],
      listRetry: ["重新读取","Retry"],
      meta: ["其他字段、工具记录和附件均可在完整 JSON 中查看。","Other fields, tool records and attachments are available in the full JSON."],
      originId: ["原生会话 ID：{id}","Native session ID: {id}"],
      openNative: ['打开 DSH 会话','Open DSH session'],
      noSession: ["仅保存原始记录，无关联的原生会话。","Original record only; no linked native session."],
      allCount: ["共 {count} 项","{count} items"],
      tooBig: ['{name} 超过单个文件 64 MiB 的上限。','{name} exceeds the 64 MiB per-file limit.'],
      workspaceHint: ["首次导入建议选择专用工作区。","For a first import, consider choosing a dedicated workspace."],
    };

    const css = `
.chi {max-width:720px; min-width:0; color:var(--dsw-alias-label-primary); font-size:14px; line-height:1.5; overflow-wrap:anywhere}
.chi *, .chi {box-sizing:border-box}
.chi [hidden]{display:none!important}
.chi h2,.chi h3,.chi p,.chi ol,.chi ul,.chi dl,.chi dd,.chi pre {margin:0}
.chi h2 {font-size:16px; font-weight:550; line-height:24px}
.chi h3 {font-size:14px; font-weight:600}
.chi :is(button,input,select) {min-width:0; max-width:100%; font:inherit; color:inherit}
.chi :is(button,select,input[type=search]) {min-height:32px; padding:4px 10px; border:1px solid var(--dsw-alias-border-l3); border-radius:8px; background:var(--dsw-alias-settings-card-fill)}
.chi :is(button,summary,select) {cursor:pointer}
.chi button:disabled {opacity:.45;cursor:default}
.chi :is(button,select,input,summary):focus-visible {outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.chi button.chi-primary,.chi button[aria-pressed=true] {background:var(--dsw-alias-button-primary-fill); color:var(--dsw-alias-label-primary-foreground);border-color:transparent}
@media (hover:hover) {.chi button:not(:disabled):hover {background:var(--dsw-alias-interactive-bg-hover)} .chi button.chi-primary:not(:disabled):hover,.chi button[aria-pressed=true]:hover {background:var(--dsw-alias-button-primary-hover)}}
.chi-stack,.chi-card,.chi-list {display:flex;flex-direction:column;gap:10px;min-width:0}
.chi-stack {gap:16px}
.chi-card {border:1px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:12px;padding:14px}
.chi-row {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.chi-row.spread {justify-content:space-between}
.chi-muted,.chi-stat dt {font-size:12px;color:var(--dsw-alias-label-secondary)}
.chi-alert {color:var(--dsw-alias-state-warn-label)}
.chi .chi-picker {width:100%}
.chi .chi-list {list-style:none; padding:0;gap:4px}
.chi .chi-list>li {display:flex;align-items:center;gap:8px;justify-content:space-between;border-bottom:1px solid var(--dsw-alias-settings-card-stroke);padding:4px 0}
.chi-stat {display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:8px}
.chi-stat>div {border-inline-start:2px solid var(--dsw-alias-settings-card-stroke);padding-inline-start:9px}
.chi-stat dd {font-variant-numeric:tabular-nums;font-size:16px}
.chi .chi-record {display:grid;gap:2px;text-align:start;width:100%;padding:8px 10px}
.chi details {min-width:0}
.chi summary {font-size:13px;color:var(--dsw-alias-label-secondary)}
.chi pre {font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;padding:6px 0}
.chi pre.chi-json {font:12px/1.6 ui-monospace,monospace;max-height:50vh;overflow:auto;user-select:text;background:var(--dsw-alias-bg-module-platform);padding:8px;border-radius:6px}
.chi .chi-msg {border-top:1px solid var(--dsw-alias-settings-card-stroke);padding-top:8px}
.chi .chi-files {display:flex;flex-direction:column;gap:6px;margin:6px 0}
.chi .chi-file {display:grid;gap:2px;border:1px solid var(--dsw-alias-border-l3);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-module-platform)}
.chi a {color:var(--dsw-alias-state-business-primary)}
.chi .chi-image {max-width:100%;height:auto;border:1px solid var(--dsw-alias-border-l3);border-radius:8px}
.chi .chi-manage {border:1px solid var(--dsw-alias-settings-card-stroke);border-radius:8px;padding:8px 10px}
.chi .chi-manage>summary {font-size:14px;color:var(--dsw-alias-label-primary)}
.chi .chi-doc {white-space:pre-wrap;overflow-wrap:anywhere;padding:10px;border:1px solid var(--dsw-alias-settings-card-stroke);border-radius:8px;background:var(--dsw-alias-bg-module-platform)}
`;
    const kinds = ['conversations', 'projects', 'memories', 'manifests', 'artifacts', 'files'];
    const preKeys = ['conversations','messages','mainMessages','leaves','newSessions','existingSessions','recoverable','emptyConversations','conflicts','projects','memories','manifests','artifacts','files'];
    const resultKeys = ['created','skipped','recovered','failed','conflicts','projects','memories','artifacts','files'];
    const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    const text = v => typeof v === 'string' ? v : '';
    const positiveCounts = (v, keys) => isRecord(v) && keys.every(k => Number.isSafeInteger(v[k]) && v[k] >= 0);
    const okFile = name => /^(?:(?:conversations|design_chats|projects|memories)(?:-\d+)?\.(?:json|zip)|manifest(?:-[^/\\]+)?\.json|frames(?:-\d+)?\.(?:zip|json)|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.json)$/i.test(name);
    const btn = (label, onClick, opts = {}) => h('button', {type:'button', onClick, ...opts}, label);
    const muted = msg => h('p', {className:'chi-muted'}, msg);
    const status = msg => h('p', {role:'status'}, msg);
    const alert = msg => h('p', {role:'alert',className:'chi-alert'}, msg);
    function sizeText(size) { return size < 1048576 ? Math.ceil(size/1024) + ' KiB' : (size/1048576).toFixed(1) + ' MiB'; }

    // Exact owner routes on connection.fetch, relative to the document mount (also supports proxied pages).
    // The DSH desktop carrier or the browser's same-origin session supplies authentication; never read credentials.
    async function request(t, endpoint, {query = {}, json, file, signal, asBlob = false} = {}) {
      const url = new URL('api/claude-history-import/' + endpoint, document.baseURI);
      for (const [k,v] of Object.entries(query)) url.searchParams.set(k, v);
      const send = globalThis.__DSH_TRANSPORT__?.fetch ?? globalThis.fetch.bind(globalThis);
      const init = {method: file || json ? 'POST' : 'GET', credentials:'same-origin', cache:'no-store', signal};
      if (file || json) {
        init.headers = {'content-type': file ? 'application/octet-stream' : 'application/json'};
        init.body = file || JSON.stringify(json);
      }
      const res = await send(url.href, init);
      if (res.ok && asBlob) return await res.blob();
      let value;
      try { value = await res.json(); } catch { /* An auth/proxy error need not be JSON. */ }
      if (!res.ok) {
        const error = new Error(res.status === 403 || res.status === 401 ? t('forbidden') : text(value?.error) || ('HTTP ' + res.status));
        error.status = res.status; throw error;
      }
      if (!isRecord(value)) throw new Error(t('unavailable'));
      return value;
    }
    const explain = (t,e) => e?.message || t('netFail');
    function useRead(load, deps) {
      const [attempt, setAttempt] = useState(0);
      const [state, set] = useState({});
      useEffect(() => {
        const ac = new AbortController();
        set({});
        load(ac.signal).then(value => { if (!ac.signal.aborted) set({value}); }, error => { if (!ac.signal.aborted) set({error}); });
        return () => ac.abort();
      }, [...deps, attempt]);
      return [state, () => setAttempt(i => i+1)];
    }
    function ReadState({state, retry, t}) {
      return state.error ? h('div', {className:'chi-stack'}, alert(explain(t,state.error)), btn(t('listRetry'),retry)) : status(t('loading'));
    }
    function Stats({data, keys, t}) {
      return h('dl',{className:'chi-stat'},keys.map(k=>h('div',{key:k}, h('dt',null,t(k)),h('dd',null,data[k]))));
    }
    function Pages({page, count, go, t, chunk=false}) {
      return count > 1 && h('div',{className:'chi-row'}, btn(t('prev'),()=>go(page-1),{disabled:page<=0}),
        h('span',{'aria-live':'polite',className:'chi-muted'},t(chunk?'rawPage':'page',{page:page+1,total:count})),
        btn(t('next'),()=>go(page+1),{disabled:page>=count-1}));
    }
    function RawJSON({value,t}) {
      const str = useMemo(()=>JSON.stringify(value,null,2) ?? 'null',[value]);
      const [part, setPart] = useState(0);
      const length = 32768, count = Math.ceil(str.length/length);
      return h('div',null,h(Pages,{page:part,count,go:setPart,t,chunk:true}),h('pre',{className:'chi-json',dir:'auto'},str.slice(part*length,(part+1)*length)));
    }
    function Disclosure({title,children}) {
      // Large JSON strings and DOM are only materialized while expanded.
      const [open,setOpen] = useState(false);
      return h('details',{onToggle:e=>setOpen(e.currentTarget.open)},h('summary',null,title),open ? children : null);
    }
    function Raw({title,value,t}) { return h(Disclosure,{title},h(RawJSON,{value,t})); }

    async function previewFiles(t,workspaceId,files,signal,progress) {
      const oversized=files.find(file=>file.size>64*1024*1024);
      if (oversized) throw new Error(t('tooBig',{name:oversized.name}));
      const tokens=[];
      for (const file of files) {
        signal.throwIfAborted();
        progress(t('uploading',{i:tokens.length+1,n:files.length,name:file.name}));
        const {token}=await request(t,'upload',{query:{workspaceId,name:file.name},file,signal});
        if (!text(token)) throw new Error(t('unavailable'));
        tokens.push(token);
      }
      signal.throwIfAborted();
      progress(t('checking'));
      const plan=await request(t,'preflight',{json:{workspaceId,tokens},signal});
      if (!text(plan.planId) || !positiveCounts(plan.summary,preKeys) || !Array.isArray(plan.warnings)) throw new Error(t('badReport'));
      return plan;
    }
    async function commitPlan(t,workspaceId,planId,signal) {
      const result=await request(t,'import',{json:{workspaceId,planId},signal});
      if (!positiveCounts(result,resultKeys) || !Array.isArray(result.issues) || !Array.isArray(result.sessionIds)) throw new Error(t('badReport'));
      return result;
    }
    function Importer({t,workspace,lock,onDone,openLibrary,refreshSessions}) {
      const [files,setFiles] = useState([]), [review,setReview] = useState(null), [report,setReport] = useState(null);
      const [busy,setBusy] = useState(''), [message,setMessage] = useState(''), [error,setError] = useState('');
      const picker = useRef(null), action = useRef(null);
      const accepted = files.filter(f=>okFile(f.name));
      const reset = next => { setFiles(next); setReview(null); setReport(null); setError(''); };
      useEffect(()=>()=>{ action.current?.abort(); },[]);
      function start(kind) {
        if (action.current) return;
        const ac = new AbortController(); action.current=ac; lock(true); setBusy(kind); setError(''); return ac;
      }
      function finish(ac) {
        if (action.current !== ac) return;
        action.current=null;
        if (!ac.signal.aborted) { setBusy(''); setMessage(''); lock(false); }
      }
      function cancelPreview() {
        if (busy !== 'preview') return;
        action.current?.abort(); action.current=null; setBusy(''); setMessage(''); lock(false);
      }
      async function preflight() {
        if (!accepted.length) return;
        const ac=start('preview'); if (!ac) return;
        setReview(null); setReport(null);
        try {
          const plan=await previewFiles(t,workspace.id,accepted,ac.signal,setMessage);
          if (!ac.signal.aborted) setReview(plan);
        } catch(e) { if (!ac.signal.aborted) setError(explain(t,e)); }
        finally { finish(ac); }
      }
      async function commit() {
        if (!review) return;
        const ac=start('import'); if (!ac) return;
        setMessage(t('importing'));
        try {
          const result=await commitPlan(t,workspace.id,review.planId,ac.signal);
          if (!ac.signal.aborted) { setReport(result); setFiles([]); }
        } catch(e) { if (!ac.signal.aborted) setError(t('uncertain')+' '+explain(t,e)); }
        finally {
          // A write may have succeeded even when the browser never got the receipt. Never replay it automatically.
          if (!ac.signal.aborted) { setReview(null); onDone(); }
          finish(ac); void refreshSessions();
        }
      }
      if (report) return h('div',{className:'chi-card'}, h('h3',{role:'status'},t('finished')),h(Stats,{t,data:report,keys:resultKeys}),
        report.issues.length>0 && h('div',null,h('h3',null,t('issues')),h('ul',null,report.issues.map((i,n)=>h('li',{key:n},text(i.id),': ',text(i.reason))))),
        report.sessionIds.length>0 && h(Raw,{title:t('sessionIds'),value:report.sessionIds,t}),
        h('div',{className:'chi-row'},btn(t('libraryTab'),openLibrary,{className:'chi-primary'}),btn(t('newBatch'),()=>reset([]))));
      return h('div',{className:'chi-stack'},
        h('section',{className:'chi-card'}, h('h3',null,t('fileTitle')),muted(t('fileHint')),
          h('input',{ref:picker,type:'file',multiple:true,accept:'.zip,.json',hidden:true,'aria-label':t('fileTitle'),onChange:e=>{
            const selected=Array.from(e.currentTarget.files ?? []); e.currentTarget.value='';
            if (selected.length && !action.current) reset([...files,...selected]);
          }}),
          h('div',{className:'chi-row'},btn(t('add'),()=>picker.current?.click(),{disabled:!!busy}),
            files.length>0 && btn(t('clear'),()=>reset([]),{disabled:!!busy})),
          files.length>0 && h(React.Fragment,null,muted(t('selected',{count:accepted.length})), h('ul',{className:'chi-list'},files.map((f,n)=>h('li',{key:n},
            h('span',null,f.name,' · ',h('small',null,sizeText(f.size)),!okFile(f.name) && h('strong',{className:'chi-alert'},' · '+t('notSent'))),
            btn('×',()=>reset(files.filter((_,i)=>i!==n)),{'aria-label':t('remove',{name:f.name}),disabled:!!busy}))))),
          busy && status(message), error && alert(error),
          h('div',{className:'chi-row'},btn(t(review?'recheck':'preview'),preflight,{className:review?'':'chi-primary',disabled:!accepted.length||!!busy}),
            busy==='preview' && btn(t('cancel'),cancelPreview))),
        review && h('section',{className:'chi-card'},h('h3',null,t('review')),muted(t('reviewHint',{name:workspace.title || workspace.path})),
          h(Stats,{t,data:review.summary,keys:preKeys}), review.warnings.length>0 && h('div',null,h('strong',null,t('warnings')),
            h('ul',null,review.warnings.map((w,n)=>h('li',{key:n},String(w))))),
          h('div',null,btn(t('confirm'),commit,{className:'chi-primary',disabled:!!busy}))));
    }

    // Keep export order (including detached/cyclic messages); optional root-to-tip filters never delete evidence.
    function graphOf(conv) {
      const flat=!Array.isArray(conv?.chat_messages) && Array.isArray(conv?.messages);
      const msgs=flat?conv.messages:Array.isArray(conv?.chat_messages)?conv.chat_messages:[];
      const index=new Map();
      msgs.forEach((m,i)=>{ if (text(m?.uuid)) index.set(m.uuid,i); });
      const children=msgs.map(()=>0);
      const parent=msgs.map((m,i)=>{
        const p=flat?(i?i-1:undefined):index.get(m?.parent_message_uuid);
        if (p!==undefined) children[p]++;
        return p;
      });
      const all=msgs.map((_,i)=>i), tips=all.filter(i=>children[i]===0);
      return {msgs,parent,children,tips,all};
    }
    function branchPath(graph, tip) {
      const seen=new Set(), path=[];
      for (let i=tip;i!==undefined && !seen.has(i);i=graph.parent[i]) { seen.add(i); path.push(i); }
      return path.reverse();
    }
    function messagePreview(msg) {
      if (!isRecord(msg)) return '';
      const blocks=Array.isArray(msg.content)?msg.content:msg.content?.contentBlocks;
      const parts=Array.isArray(blocks)?blocks.filter(b=>b?.type==='text'&&typeof b.text==='string').map(b=>b.text):[];
      return text(msg.text) || text(msg.content) || text(msg.content?.content) || parts.join('\n\n');
    }
    // Every exported image, document and attachment as a card. Claude's export
    // names these files but never includes their bytes, so nothing here is a preview.
    function fileCardsOf(m) {
      if (!isRecord(m)) return []
      const envelope=isRecord(m.content)?m.content:null
      const blocks=Array.isArray(m.content)?m.content:Array.isArray(envelope?.contentBlocks)?envelope.contentBlocks:[]
      const cards=[], add=(kind,item,name,id)=>{ if(kind&&item) cards.push({kind,name:text(name)||null,id:text(id)||null}) }
      for (const b of blocks) {
        if (b?.type==='image'||b?.type==='document') add(b.type,b,b.title??b.file_name??b.name,b.file_uuid??b.id)
      }
      for (const f of Array.isArray(m.files)?m.files:[]) add('file',f,f.file_name,f.file_uuid)
      for (const a of [...(Array.isArray(m.attachments)?m.attachments:[]),...(Array.isArray(envelope?.attachments)?envelope.attachments:[])]) {
        if (isRecord(a)&&text(a.type)) add(a.type==='image'?'image':'file',a,a.name,a.id)
      }
      return cards
    }
    // A file the user supplied for an attachment the export only names.
    function SuppliedFile({t,workspaceId,fileUuid,meta}) {
      const [url,setUrl]=useState(null),[error,setError]=useState('');
      useEffect(()=>{
        const ac=new AbortController(); let object=null;
        request(t,'supplementFile',{query:{workspaceId,fileUuid},signal:ac.signal,asBlob:true}).then(blob=>{
          if (ac.signal.aborted) return; object=URL.createObjectURL(blob); setUrl(object);
        },e=>{ if(!ac.signal.aborted) setError(explain(t,e)) });
        return ()=>{ ac.abort(); if (object) URL.revokeObjectURL(object) };
      },[workspaceId,fileUuid,meta.sha]);
      return h('div',{className:'chi-stack'},error && alert(error),
        url && String(meta.mediaType).startsWith('image/') && h('img',{className:'chi-image',src:url,alt:meta.name||'',loading:'lazy'}))
    }
    function FileCard({t,card,workspaceId,supplements,onAdded}) {
      const picker=useRef(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
      const meta=card.id && isRecord(supplements) ? supplements[card.id] : null;
      async function add(file) {
        setBusy(true); setError('');
        try {
          const answer=await request(t,'supplement',{query:{workspaceId,fileUuid:card.id,name:file.name},file:new Uint8Array(await file.arrayBuffer())});
          if (!isRecord(answer)) throw new Error(t('unavailable'));
          await onAdded?.();
        } catch(e) { setError(explain(t,e)+' '+t('unsupportedFile')); }
        finally { setBusy(false) }
      }
      function open() {
        request(t,'supplementFile',{query:{workspaceId,fileUuid:card.id},asBlob:true}).then(blob=>{
          const url=URL.createObjectURL(blob); globalThis.open(url,'_blank','noopener'); setTimeout(()=>URL.revokeObjectURL(url),60000);
        },e=>setError(explain(t,e)));
      }
      return h('div',{className:'chi-file',role:'group'},
        h('strong',{dir:'auto'},(card.kind==='image'?t('imageFile'):card.kind==='document'?t('documentFile'):t('fileCard'))+' · '+(card.name||t('unnamedFile'))),
        h('small',{className:'chi-muted'},[card.id?t('fileId',{id:card.id}):'',meta?t('supplied')+' · '+(meta.name||''):t('fileMissing')].filter(Boolean).join(' · ')),
        meta && h(SuppliedFile,{t,workspaceId,fileUuid:card.id,meta}),
        meta && String(meta.mediaType)==='application/pdf' && btn(t('openFile'),open),
        meta && muted(t('suppliedHint')),
        card.id && h('div',{className:'chi-row'},btn(t(meta?'replaceFile':'addFile'),()=>picker.current?.click(),{disabled:busy}),
          h('input',{ref:picker,type:'file',hidden:true,'aria-label':t('addFile'),accept:'.png,.jpg,.jpeg,.gif,.webp,.pdf,image/png,image/jpeg,image/gif,image/webp,application/pdf',
            onChange:e=>{ const f=e.currentTarget.files?.[0]; e.currentTarget.value=''; if (f) add(f); }})),
        error && alert(error))
    }
    // Claude's export names images and documents but never includes their bytes,
    // so a card is a label, not a preview, unless the user adds the file.
    function FileCards({t,cards,workspaceId,supplements,onAdded}) {
      return h('div',{className:'chi-files'},cards.map((c,i)=>h(FileCard,{key:i,t,card:c,workspaceId,supplements,onAdded})))
    }
    function Message({t,g,index,workspaceId,supplements,onAdded}) {
      const m=g.msgs[index], role=text(m?.sender)||text(m?.role), preview=messagePreview(m), cards=fileCardsOf(m);
      const roleLabel=['human','user','assistant'].includes(role)?t(role==='user'?'human':role):role || t('unknownRole');
      const blockTypes = (Array.isArray(m?.content)?m.content:Array.isArray(m?.content?.contentBlocks)?m.content.contentBlocks:[])
        .map(b=>text(b?.type)).filter(Boolean);
      return h('article',{className:'chi-msg'},h('div',{className:'chi-row'},h('strong',null,'#'+(index+1)+' · '+roleLabel),
        h('small',{className:'chi-muted'},[text(m?.created_at),g.parent[index]!==undefined?t('parent',{n:g.parent[index]+1}):'',g.children[index]>1?t('fork',{n:g.children[index]}):''].filter(Boolean).join(' · '))),
        preview && h('pre',{dir:'auto'},preview.length>1600?preview.slice(0,1600)+'…':preview),
        cards.length>0 && h(FileCards,{t,cards,workspaceId,supplements,onAdded}),
        blockTypes.length>0 && muted([...new Set(blockTypes)].join(' · ')),!preview && !cards.length && muted(t('otherContent')),
        h(Raw,{title:t('sourceMsg'),t,value:m}));
    }
    function downloadText(value,name) {
      const url=URL.createObjectURL(new Blob([value],{type:'text/plain;charset=utf-8'}));
      const a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    function PagedText({t,value}) {
      const [page,setPage]=useState(0); const size=12000, count=Math.ceil(value.length/size);
      return h('div',{className:'chi-stack'},count>1 && h(Pages,{t,page,count,go:setPage}),
        h('pre',{className:'chi-doc',dir:'auto'},value.slice(page*size,(page+1)*size)))
    }
    // A rebuilt Artifact, or a file Claude wrote: its full text, recovered from the export.
    // DSH's own file address for an absolute path; its Sidebar decides how to preview it.
    function fileAddress(path) {
      return 'dsh-resource://file/absolute/' + path.split('/').map(encodeURIComponent).join('/').replace(/^\//, '')
    }
    function DocumentView({t,value,localPath,openFile}) {
      const v=isRecord(value)?value:{}, content=text(v.content);
      const link=/^https?:\/\//i.test(text(v.link))?text(v.link):null;
      const facts=[['artifactType',v.type],['artifactCreated',v.created_at],['artifactUpdated',v.updated_at]].filter(([,x])=>text(x));
      const type=String(v.type), ext=type.includes('markdown')?'.md':type.includes('python')?'.py':'.txt';
      const name=v.rebuilt?(text(v.title)||'artifact')+ext:(text(v.name)||'document');
      return h('div',{className:'chi-stack'},h('h3',{dir:'auto'},text(v.title)||text(v.name)||t('untitled')),
        v.rebuilt ? muted(t('docSource')) : v.fromFrames && content ? muted(t('docFromFrames')) : link && muted(t('artifactHint')),
        v.skipped>0 && alert(t('docIncomplete',{n:v.skipped})),
        text(v.path) && muted(t('docPath',{path:v.path})),
        text(v.conversationTitle) && muted(t('conversation',{name:v.conversationTitle})),
        Number.isSafeInteger(v.writes) && v.writes>1 && muted(t('docWrites',{n:v.writes})),
        text(v.description) && h('p',{dir:'auto'},text(v.description)),
        facts.length>0 && h('dl',{className:'chi-stat'},facts.map(([k,x])=>h('div',{key:k},h('dt',null,t(k)),h('dd',{dir:'auto'},text(x))))),
        Number.isSafeInteger(v.view_count) && muted(t('artifactViews')+': '+v.view_count),
        Array.isArray(v.versions) && v.versions.length>0 && h('details',null,h('summary',null,t('versions',{n:v.versions.length})),
          h('ul',null,v.versions.map(x=>h('li',{key:x.id},[text(x.title),text(x.created_at),Number.isSafeInteger(x.files)?t('versionFiles',{n:x.files}):''].filter(Boolean).join(' · '))))),
        link && h('a',{href:link,target:'_blank',rel:'noopener noreferrer',referrerpolicy:'no-referrer'},t('openLink')+' ↗'),
        localPath && h('div',{className:'chi-stack'},muted(t('localFile',{path:localPath})),
          h('div',{className:'chi-row'},btn(t('openLocal'),()=>openFile(localPath),{className:'chi-primary'}))),
        content && h('div',{className:'chi-row'},btn(t('download'),()=>downloadText(content,name))),
        content && h(PagedText,{t,value:content}),
        h(Raw,{title:t('raw'),value,t}))
    }
    function Conversation({t,conv,sessionId,workspaceId,supplements,onAdded}) {
      const g=useMemo(()=>graphOf(conv),[conv]);
      const [tip,setTip]=useState('all'),[page,go]=useState(0);
      const paths=useMemo(()=>tip==='all'?g.all:branchPath(g,Number(tip)),[g,tip]);
      const count=Math.ceil(paths.length/16);
      return h('div',{className:'chi-stack'},h('div',null,h('h3',{dir:'auto'},text(conv?.name)||text(conv?.title)||t('untitled')),
        muted(sessionId?t('originId',{id:sessionId}):t('noSession'))),
        g.msgs.length>0 ? h(React.Fragment,null,
          h('label',null,t('branch'),h('select',{className:'chi-picker',value:tip,onChange:e=>{setTip(e.target.value);go(0);}},
            h('option',{value:'all'},t('all')),g.tips.map(i=>h('option',{key:i,value:String(i)},t('tip',{n:i+1,label:messagePreview(g.msgs[i]).slice(0,46)||text(g.msgs[i]?.uuid)}))))),
          muted(t('pathCount',{n:paths.length,total:g.msgs.length})), h(Pages,{t,page,count,go}),
          paths.slice(page*16,(page+1)*16).map(i=>h(Message,{key:i,t,g,index:i,workspaceId,supplements,onAdded})), count>1 && h(Pages,{t,page,count,go})) : muted(t('missing')),
        h(Raw,{t,title:t('sourceConv'),value:conv}));
    }

    function Detail({t,workspaceId,record,back,openNative,onChanged,openFile}) {
      const m=useManage(t,workspaceId,onChanged);
      const [state,retry]=useRead(async signal=>{
        const chat=record.kind==='conversations';
        try {
          const data=await request(t,chat?'conversation':'original',{signal,query:chat?{workspaceId,id:record.id}:{workspaceId,id:record.id,kind:record.kind}});
          if (chat ? !isRecord(data.conversation) : !Object.hasOwn(data,'original')) throw new Error(t('unavailable'));
          return data;
        } catch(e) {
          if (record.current && e.status===404) throw new Error(t('noCurrent'));
          throw e;
        }
      },[workspaceId,record.id,record.kind]);
      return h('div',{className:'chi-card'},h('div',{className:'chi-row spread'},btn('‹ '+t('back'),back),
          record.kind==='conversations' && text(state.value?.sessionId) && btn(t('openNative'),()=>openNative(state.value.sessionId))),
        record.kind==='conversations' && !record.current && state.value?.sessionId && h('div',{className:'chi-row'},
          btn(t('rebuildOne'),()=>m.ask({action:'rebuild',ids:[record.id],hint:t('rebuildHint')}),{disabled:m.busy}),
          btn(t('removeOne'),()=>m.ask({action:'remove',ids:[record.id],hint:t('removeHint')}),{disabled:m.busy})),
        m.dialog,m.note,m.error,
        !state.value ? h(ReadState,{t,retry,state}) :
        record.kind==='conversations' ? h(Conversation,{t,conv:state.value.conversation,sessionId:state.value.sessionId,workspaceId,supplements:state.value.supplements,onAdded:retry}) :
        (record.kind==='artifacts'||record.kind==='files') ? h(DocumentView,{t,value:state.value.original,localPath:text(state.value.localPath)||null,openFile}) :
        h('div',{className:'chi-stack'},h('h3',{dir:'auto'},text(record.title)||t('untitled')),h(RawJSON,{t,value:state.value.original})));
    }
    // Removing or rewriting a session in DSH cannot be undone from the page, so
    // every destructive action is confirmed on screen before it is sent.
    function useManage(t,workspaceId,refresh) {
      const [pending,setPending]=useState(null),[busy,setBusy]=useState(false),[report,setReport]=useState(null),[error,setError]=useState('');
      async function run(action,ids) {
        if (busy) return;
        setBusy(true); setError(''); setReport(null); setPending(null);
        try {
          const r=await request(t,'manage',{json:{workspaceId,action,...(ids?{ids}:{})}});
          if (![r.removed,r.rebuilt,r.skipped,r.archived,r.unarchived].every(n=>Number.isSafeInteger(n)&&n>=0) || !Array.isArray(r.issues)) throw new Error(t('unavailable'));
          setReport(r); await refresh?.();
        } catch(e) { setError(explain(t,e)); }
        finally { setBusy(false) }
      }
      const dialog=pending && h('div',{className:'chi-card',role:'alertdialog','aria-label':t('confirmRun')},alert(pending.hint),
        h('div',{className:'chi-row'},btn(t('confirmRun'),()=>run(pending.action,pending.ids),{className:'chi-primary'}),btn(t('cancel'),()=>setPending(null))));
      const note=report && h('div',{role:'status',className:'chi-stack'},status(t('manageReport',report)),
        report.issues.length>0 && h('ul',null,report.issues.map((i,n)=>h('li',{key:n},text(i.title)||text(i.id),': ',text(i.reason)))));
      return {ask:setPending,run,dialog,note,busy,error:error && alert(error)};
    }
    function Manage({t,workspaceId,refresh,states,setStates}) {
      const [checking,setChecking]=useState(false),[error,setError]=useState('');
      const m=useManage(t,workspaceId,refresh);
      async function check() {
        setChecking(true); setError('');
        try {
          const r=await request(t,'manage',{json:{workspaceId,action:'inspect'}});
          if (!Array.isArray(r.sessions) || r.sessions.some(s=>!text(s?.id)||!text(s?.state))) throw new Error(t('unavailable'));
          setStates(Object.fromEntries(r.sessions.map(s=>[s.id,s.state])));
        } catch(e) { setError(explain(t,e)); }
        finally { setChecking(false) }
      }
      const n=s=>Object.values(states ?? {}).filter(x=>x===s).length;
      const total=Object.keys(states ?? {}).length;
      return h('details',{className:'chi-manage'},h('summary',null,t('manage')),h('div',{className:'chi-stack'},
        muted(t('manageHint')),
        h('div',{className:'chi-row'},btn(states?t('refresh'):t('check'),check,{disabled:checking||m.busy})),
        (error || m.error),
        states && muted(t('stateSummary',{pristine:n('pristine'),archived:n('archived'),continued:n('continued'),other:total-n('pristine')-n('archived')-n('continued')})),
        states && h('div',{className:'chi-row'},
          btn(t('rebuildAll'),()=>m.ask({action:'rebuild',hint:t('rebuildHint')}),{disabled:m.busy}),
          btn(t('removeAll'),()=>m.ask({action:'remove',hint:t('removeHint')}),{disabled:m.busy}),
          btn(t('archiveAll'),()=>m.run('archive'),{disabled:m.busy}),
          btn(t('unarchiveAll'),()=>m.run('unarchive'),{disabled:m.busy})),
        m.dialog,m.note));
    }
    function Catalog({t,workspaceId,currentSession,version,openNative,refreshSessions,openFile}) {
      const [state,retry]=useRead(async signal=>{
        const data=await request(t,'conversations',{signal,query:{workspaceId}});
        if (!kinds.every(k=>Array.isArray(data[k]) && data[k].every(r=>text(r?.id)))) throw new Error(t('unavailable'));
        return data;
      },[workspaceId,version]);
      const [kind,setKind]=useState('conversations'),[q,setQ]=useState(''),[page,setPage]=useState(0),[record,view]=useState(null),[states,setStates]=useState(null);
      const rows=state.value?.[kind] || [];
      const filtered=useMemo(()=>rows.filter(r=>[r.title,r.id,r.sessionId].some(v=>text(v).toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()))),[rows,q]);
      const count=Math.ceil(filtered.length/20), at=Math.min(page,Math.max(0,count-1));
      const reload=()=>{retry(); setStates(null); void refreshSessions?.();}
      if (record) return h(Detail,{key:record.kind+':'+record.id,t,workspaceId,record,openNative,back:()=>view(null),onChanged:reload,openFile});
      return h('div',{className:'chi-card'},h('div',{className:'chi-row spread'},h('h3',null,t('libraryTab')),btn(t('refresh'),retry)),muted(t('browseHint')),
        currentSession && h('div',null,btn(t('current'),()=>view({id:currentSession.id,kind:'conversations',current:true}))),
        kind==='conversations' && state.value && h(Manage,{t,workspaceId,refresh:reload,states,setStates}),
        !state.value ? h(ReadState,{t,state,retry}) : h(React.Fragment,null,
          h('label',null,t('kind'),h('select',{className:'chi-picker',value:kind,onChange:e=>{setKind(e.target.value);setQ('');setPage(0);}},
            kinds.map(k=>h('option',{key:k,value:k},t(k)+' ('+state.value[k].length+')')))),
          rows.length>0 && h('input',{type:'search',placeholder:t('search'),'aria-label':t('search'),value:q,onChange:e=>{setQ(e.target.value);setPage(0);}}),
          filtered.length ? h('div',{className:'chi-list'},muted(t('allCount',{count:filtered.length})),
            filtered.slice(at*20,(at+1)*20).map(row=>h('button',{type:'button',key:row.id,className:'chi-record',onClick:()=>view({...row,kind})},
              h('strong',{dir:'auto'},text(row.title)||row.id),kind==='conversations' && h('span',{className:'chi-muted'},t('counts',{count:row.messageCount,leaves:row.leafCount})
                +(states && states[row.id] && states[row.id]!=='pristine' ? ' · '+t({archived:'stateArchived',continued:'stateContinued',open:'stateOpen',missing:'stateMissing'}[states[row.id]] ?? 'stateMissing') : '')))),
            h(Pages,{t,page:at,count,go:setPage})) : muted(t(rows.length?'nothing':'empty'))));
    }
    function WorkspacePane({t,workspace,currentSession,setLocked,refreshSessions,openNative,openFile}) {
      const [tab,setTab]=useState('import'),[locked,lock]=useState(false),[version,setVersion]=useState(0);
      const setBusy=b=>{lock(b);setLocked(b);};
      return h('div',{className:'chi-stack'},h('div',{className:'chi-row',role:'group','aria-label':t('title')},
        ['import','library'].map(id=>btn(t(id+'Tab'),()=>setTab(id),{key:id,'aria-pressed':tab===id,disabled:locked}))),
        h('div',{hidden:tab!=='import'},h(Importer,{t,workspace,refreshSessions,lock:setBusy,onDone:()=>setVersion(x=>x+1),openLibrary:()=>setTab('library')})),
        tab==='library' && h(Catalog,{t,workspaceId:workspace.id,currentSession,version,openNative,refreshSessions,openFile}));
    }
    const activeSession=state=>Object.values(state.byId).find(s=>(s.retainedBy.mainView ?? 0)>0);
    function Section({t,useSessions,refreshSessions,openSession,close}) {
      const current=useSessions(activeSession);
      const [selection,choose]=useState(null),[locked,setLocked]=useState(false);
      const [state,retry]=useRead(async signal=>{
        const data=await request(t,'workspaces',{signal});
        if (!Array.isArray(data.workspaces)||data.workspaces.some(w=>!text(w?.id)||!text(w.path))) throw new Error(t('unavailable'));
        return data.workspaces;
      },[]);
      const workspaces=state.value||[];
      useEffect(()=>{
        if (selection===null && state.value) choose(state.value.find(w=>w.path===current?.cwd)?.id ?? '');
      },[state.value,selection,current?.cwd]);
      const ws=workspaces.find(w=>w.id===selection);
      const openNative=id=>{openSession(id);close();};
      return h('section',{className:'chi chi-stack'},h('style',null,css),h('div',null,h('h2',null,t('title')),muted(t('intro'))),
        !state.value ? h(ReadState,{t,state,retry}) : h(React.Fragment,null,
          h('div',{className:'chi-card'},h('div',{className:'chi-row spread'},h('label',{htmlFor:'chi-workspace'},t('workspace')),btn(t('refresh'),retry,{disabled:locked})),
            workspaces.length>0 ? h(React.Fragment,null,h('select',{id:'chi-workspace',className:'chi-picker',value:ws?.id||'',disabled:locked,onChange:e=>choose(e.target.value)},
              h('option',{value:''},t('chooseWorkspace')),workspaces.map(w=>h('option',{key:w.id,value:w.id},w.title ? w.title+' — '+w.path : w.path))),muted(t('workspaceHint'))) : muted(t('noWorkspaces'))),
          ws && h(WorkspacePane,{key:ws.id,t,workspace:ws,currentSession:current,setLocked,refreshSessions,openNative})));
    }
    function ImportIcon({size=16}) {
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        h('path',{d:'M3 14.5V19a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 19v-4.5M12 3v12m-4-4 4 4 4-4'}));
    }
    return {
      // Named exports let consumers exercise the same protocol and archive indexing as the Settings surface.
      previewFiles, commitPlan, graphOf, branchPath, okFile, fileCardsOf,
      inject:['slots','locale','sessions','uiWorkspace'],
      apply(ctx) {
        // DSH injects the opening peer baseline at index render. Missing, malformed or non-owner => no nav row, no request.
        // The exact fetch routes independently enforce the actual authenticated peer on every request.
        const baseline=globalThis.__DSH_REMOTE_ACCESS__;
        if (baseline?.type!=='baseline'||baseline.owner!==true) return;
        const dictionaries=Object.fromEntries(['zh','en'].map((language,n)=>[language,Object.fromEntries(Object.entries(copy).map(([k,v])=>[k,v[n]]))]));
        ctx.effect(()=>ctx.locale.register(NS,dictionaries),'claude-history-import: dictionaries');
        const t=ctx.locale.bind(NS);
        const refreshSessions=async()=>{try { await ctx.sessions.refresh(); } catch(e) { ctx.logger.warn('claude-history-import: session list refresh failed',e); }};
        ctx.slots.inject('settings.section',()=>ctx.slots.register({name:'settings.section', id:ID, order:75,
          locale:NS,label:()=>t('title'),inject:()=>({refreshSessions,openSession:id=>ctx.uiWorkspace.openSession(id),
            // A file opens in DSH's right Sidebar; the Settings dialog closes so the preview is visible.
            openFile:path=>{ctx.sidebarRight.openResource(fileAddress(path));close();}})},Section));
        ctx.slots.inject('settings.section.icon',()=>ctx.slots.register({name:'settings.section.icon', id:ID},ImportIcon));
      },
    };
  },
});
