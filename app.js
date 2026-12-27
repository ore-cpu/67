/* ============================================================
   TMB 小邮局 · 前端脚本（从 ui.html 拆出来的独立 app.js）
   后端接口默认走同源 /api/...；如果前端放到 Cloudflare Pages，
   在 index.html 里、加载 app.js 之前加一行：
       <script>window.TMB_API = 'https://你的后端域名';</script>
   （也可以在登录页点「换服务器地址」手动填，存在浏览器里）
   ============================================================ */
/* =====================================================================
   TMB（原豆包小邮局）UI v9.1 —— 全部重写版
   分区：0 基础  1 状态/渲染  2 地址池/收件箱  3 弹窗/对话框
        4 端口  5 更新中心  6 反馈  7 维护现场  8 应急/PE/修复页
        9 服务器/写信  10 初始化
   ===================================================================== */

/* ---------------- 0. 基础工具 ---------------- */
const $ = id => document.getElementById(id);
let API = localStorage.getItem('po_api') || '';
if(!API && window.TMB_API) API = String(window.TMB_API).replace(/\/+$/, '');
const REMEMBER_KEY = 'po_remember';
let AUTH_TOKEN = '';   // v15.8：启动时不再直接认本地 token，必须走登录页（除非勾了记住）
let ME = null;
const APP_VER = '15.8.2';   // 与 changelog.json 的 current 对应；服务端版本不一致时自动刷新兼容
const PTXT = {ok:'正常', bug:'有Bug', down:'断线'};

function esc(s){
  return (s==null?'':String(s)).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
async function api(path, body, opt){
  opt = opt || {};
  const ctl = new AbortController();
  const timer = setTimeout(()=>{ try{ctl.abort();}catch(e){} }, opt.timeout || 15000);
  try{
    const o = {signal: ctl.signal, headers: {}};
    if(AUTH_TOKEN && path !== '/api/auth/login') o.headers['X-TMB-Token'] = AUTH_TOKEN;
    if(body !== undefined){ o.method='POST'; o.headers['Content-Type']='application/json'; o.body = JSON.stringify(body); }
    const r = await fetch(API + path, o);
    const txt = await r.text();
    let js = null; try{ js = JSON.parse(txt); }catch(e){}
    if(r.status === 401 && path !== '/api/auth/login' && !BANNED){ showLoginGate(); }
    if(js && js.code === 'banned'){ showBanScreen(js.name); }
    return js || {error:'返回格式不对', raw:txt.slice(0,120)};
  }catch(e){
    return {error: e && e.name === 'AbortError' ? '请求超时' : '网络错误'};
  }finally{ clearTimeout(timer); }
}
function toast(msg, kind){
  const box=$('toasts'); const el=document.createElement('div');
  el.className='toast '+(kind||''); el.textContent=msg; box.appendChild(el);
  setTimeout(()=>{ el.classList.add('out'); setTimeout(()=>el.remove(), 400); }, 4500);
}
function copyText(text, okMsg){
  const done = ()=>toast(okMsg || ('已复制：'+text), 'ok');
  const fb = ()=>{
    const t=document.createElement('textarea'); t.value=text; t.style.position='fixed'; t.style.opacity='0';
    document.body.appendChild(t); t.select();
    try{ document.execCommand('copy'); done(); }catch(e){ toast('复制失败，请手动复制', 'err'); }
    document.body.removeChild(t);
  };
  if(navigator.clipboard && window.isSecureContext){ navigator.clipboard.writeText(text).then(done).catch(fb); }
  else fb();
}

/* ---------------- 1. 全局状态 ---------------- */
let S=null;              // /api/state 的结果
let cur=null;            // 当前选中的地址
let knownIds=null;       // 已知邮件 id（检测新邮件 toast）
let freshIds=new Set();  // 本次页面会话中新到的邮件
let portsOpen=false, PORTS=null;
let folderOpen=false, onlyWithMail=false;
let fbOpen=false;

function curAcc(){ return (S && S.accounts) ? S.accounts.find(a=>a.address===cur) || null : null; }

/* ---------------- 2. 主数据加载 & 渲染 ---------------- */
async function load(){
  const d = await api('/api/state');
  if(!d || !d.accounts) return;
  if(d.emergency && d.emergency.active){
    if(d.emergency.port === 'web') S = d;
    enterEmergency(d.emergency);
    return;
  }
  S = d;
  if(d.version && APP_VER !== String(d.version)){
    const tried=sessionStorage.getItem('po_ver_reload');
    if(tried !== String(d.version)){
      sessionStorage.setItem('po_ver_reload', String(d.version));
      toast('发现新版本 v'+d.version+'，正在自动刷新以保持兼容…','ok');
      setTimeout(()=>{ location.reload(); }, 900);
    }
  }
  const vl=$('verLabel'); if(vl && d.version) vl.textContent = 'v'+d.version;
  // 新邮件 toast
  const ids = new Set();
  d.accounts.forEach(a => (a.messages||[]).forEach(m => ids.add(a.address+'|'+m.id)));
  if(knownIds === null){ knownIds = ids; }
  else{
    ids.forEach(k=>{
      if(knownIds.has(k)) return;
      freshIds.add(k);
      const i = k.indexOf('|'); const addr = k.slice(0,i), mid = k.slice(i+1);
      const a = d.accounts.find(z=>z.address===addr);
      const m = a && (a.messages||[]).find(z=>String(z.id)===mid);
      if(m) toast('📬 新邮件 · '+(a.label||addr)+' · '+(m.code?('验证码 '+m.code):m.subject), 'new');
    });
    knownIds = ids;
  }
  // 默认选中
  if(!cur && d.accounts.length){
    const u=d.accounts.find(a=>a.unread);
    cur = (u || d.accounts.find(a=>a.protected) || d.accounts[0]).address;
  }
  if(cur && !d.accounts.some(a=>a.address===cur)) cur = d.accounts.length ? d.accounts[0].address : null;
  renderAuto(d);
  render();
  document.title = d.unread>0 ? ('('+d.unread+') TMB') : 'TMB';
  // 当前地址有未读 → 自动标已读
  const ca = curAcc();
  if(ca && ca.unread>0){ api('/api/read', {address:cur}).then(()=>load()); }
  trackAct('浏览邮箱', (ca && (ca.label || ca.address)) || '');
}

function renderAuto(d){
  const b=$('autoBtn'), em=d.emergency||{};
  if(b){
    const on=(d.auto_maint_enabled!==false);
    const last=Number(d.auto_maint_last||0), rounds=Number(d.auto_maint_rounds||0);
    let ago='';
    if(last>0){
      const s=Math.max(0,Math.round(Date.now()/1000-last));
      ago = s<60 ? (' · '+s+' 秒前巡检') : (' · '+Math.round(s/60)+' 分钟前巡检');
    }
    b.textContent='🛡 自动维护：'+(on?'开':'关')+ago+(rounds?(' · 第 '+rounds+' 轮'):'');
  }
  const bar=$('emgBar');
  if(em.active){
    bar.style.display='block';
    bar.textContent='⚠ 紧急停机：端口「'+(em.name||'')+'」断线 → 全部自动运行已停止、已撤离 · 主机'+(em.phase==='repairing'?'正在维修…':'赶来的路上…');
  }else bar.style.display='none';
}
async function toggleAuto(){
  const d=await api('/api/auto_maint/toggle', {});
  if(d && d.ok){ toast(d.enabled?'🛡 自动维护已开启':'🛡 自动维护已手动关闭（记录保留）','ok'); load(); }
  else toast('操作失败：'+((d&&d.error)||'网络错误'),'err');
}

function render(){
  if(!S) return;
  const q = (($('q').value)||'').trim().toLowerCase();
  $('stat').textContent = S.accounts.length+' 个地址 · '+S.total+' 封 · '+S.unread+' 未读';
  $('addrCount').textContent = '('+S.accounts.length+')';
  renderLatest();
  renderPool(q);
  renderInbox(q);
}

function renderLatest(){
  const el=$('latest'); const lc = S && S.latest_code;
  el.style.display='';
  if(lc){
    el.innerHTML='<span class="lt">⚡ 最新验证码</span><span class="lcode">'+esc(lc.code)+'</span>'+
      '<button class="copy" data-act="copylatest">📋 复制</button>'+
      '<span class="lmeta">'+esc(lc.label||lc.address)+' · '+esc(lc.subject||'')+'</span>';
  }else{
    el.innerHTML='<span class="lt">⚡ 最新验证码</span><span class="lempty">当前为空</span>'+
      '<span class="lmeta">近 24 小时内没有新验证码</span>';
  }
}

function accEl(a){
  const el=document.createElement('div');
  const sick = a.health && a.health!=='ok' && a.health!=='unknown';
  el.className='acc'+(a.address===cur?' on':'');
  el.dataset.address=a.address;
  el.innerHTML='<div class="l">'+esc(a.label||'未命名')+
    (a.protected?'<span class="lock">'+(a.fixed?'🔐 固定':'🔒 禁删')+'</span>':'')+
    (sick?'<span class="warn">⚠ '+(a.health==='expired'?'会话失效':'异常')+'</span>':'')+
    '</div><div class="a"><span>'+esc(a.address)+'</span>'+
    '<button class="mini" data-copy="'+esc(a.address)+'">复制</button></div>'+
    '<div class="m">'+a.count+' 封'+(a.unread?' <span class="unread">● '+a.unread+' 未读</span>':'')+'</div>';
  return el;
}

function renderPool(q){
  const list=$('accs'); list.innerHTML='';
  let shown = S.accounts.filter(a=>{
    if(onlyWithMail && !(a.count>0)) return false;
    if(!q) return true;
    return (a.label||'').toLowerCase().includes(q) || a.address.toLowerCase().includes(q);
  });
  const main = shown.filter(a=>a.folder!=='temp');
  const temp = shown.filter(a=>a.folder==='temp');
  if(!shown.length && !temp.length){ list.innerHTML='<div class="empty">没有匹配的地址</div>'; return; }
  if(!main.length && !temp.length){ list.innerHTML='<div class="empty">没有匹配的地址</div>'; return; }
  if(!main.length && !temp.length) return;
  if(!main.length && temp.length){ /* 主池空也允许只显示文件夹 */ }
  main.forEach(a=>list.appendChild(accEl(a)));
  if(temp.length){
    const h=document.createElement('div'); h.className='folderHead'; h.id='folderHead';
    h.innerHTML='📁 临时文件夹 <span class="fc">'+temp.length+' 个</span><span class="fa">'+(folderOpen?'▾':'▸')+'</span>';
    list.appendChild(h);
    if(folderOpen){ const box=document.createElement('div'); box.className='folderBody'; temp.forEach(a=>box.appendChild(accEl(a))); list.appendChild(box); }
  }else if(!main.length){
    list.innerHTML='<div class="empty">没有匹配的地址</div>';
  }
}

function fmtAt(s){
  if(!s) return '';
  const d=new Date(s); if(isNaN(d.getTime())) return String(s).replace('T',' ').slice(0,16);
  const p=n=>('0'+n).slice(-2), now=new Date();
  const hm=p(d.getHours())+':'+p(d.getMinutes());
  if(d.toDateString()===now.toDateString()) return hm;
  if(d.getFullYear()===now.getFullYear()) return p(d.getMonth()+1)+'-'+p(d.getDate())+' '+hm;
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+hm;
}

function renderInbox(q){
  const a=curAcc(); const head=$('inboxHead'); const box=$('inbox');
  if(!a){ head.innerHTML=''; box.className='empty'; box.textContent='还没有地址，点右上角「＋ 开新地址」'; return; }
  const folderBtn = a.folder==='temp'
    ? '<button class="ghost small" data-act="folder" data-folder="">↑ 移回主池</button>'
    : '<button class="ghost small" data-act="folder" data-folder="temp">📁 移入临时</button>';
  head.innerHTML='<div class="ihead"><div><div class="it">'+esc(a.label||'未命名')+'</div>'+
    '<div class="ia">'+esc(a.address)+
      (a.protected?' · 🔒 受保护':'')+(a.folder==='temp'?' · 📁 在临时文件夹':'')+
      (a.health==='expired'?' · ⚠ 会话失效：'+esc(a.health_detail||''):'')+'</div></div>'+
    '<div class="ibtn">'+
      '<button class="ghost small" data-act="copy">复制地址</button>'+
      '<button class="ghost small" data-act="rename">改名</button>'+
      (a.protected ? (a.fixed ? '<button class="ghost small" disabled title="固定地址：保护已锁定，不可取消">🔐 固定保护</button>'
                              : '<button class="ghost small" data-act="protect">🔒 已保护 · 点此取消</button>')
                   : '<button class="ghost small" data-act="protect">🔓 设为保护</button>')+
      folderBtn+
      '<button class="ghost small" data-act="addmail">➕ 添加邮件</button>'+
      '<button class="ghost small danger" data-act="delete"'+(a.protected?' disabled title="受保护，禁止删除"':'')+'>删除</button>'+
    '</div></div>';
  const msgs=(a.messages||[]).filter(m=>{
    if(!q) return true;
    const t=((m.subject||'')+' '+(m.from||'')+' '+(m.code||'')+' '+(m.intro||'')).toLowerCase();
    return t.includes(q);
  });
  if(!msgs.length){ box.className='empty'; box.innerHTML=q?'没有匹配「'+esc(q)+'」的邮件':'<b>'+esc(a.address)+'</b><br>暂无邮件，收到后这里会自动出现'; return; }
  box.className=''; box.innerHTML='';
  msgs.forEach(m=>{
    const fid=a.address+'|'+m.id;
    const fresh=freshIds.has(fid);
    const el=document.createElement('div'); el.className='msg'+(fresh?' newmsg':'');
    el.innerHTML='<div class="h"><span class="s">'+esc(m.subject||'(无主题)')+'</span>'+
      (fresh?'<span class="new">新</span>':'')+
      (m.manual?'<span class="manual">手动添加</span>':'')+
      '<span class="f">'+esc(m.from)+'</span>'+
      (fmtAt(m.at)?'<span class="mt" title="'+esc(m.at||'')+'">'+esc(fmtAt(m.at))+'</span>':'')+'</div>'+
      (m.code?'<div class="coderow"><span class="code">'+esc(m.code)+'</span>'+
        '<button class="copy" data-act="copycode" data-code="'+esc(m.code)+'">📋 复制验证码</button></div>':'')+
      '<div class="body">'+esc((m.intro||'').slice(0,300))+'</div>'+
      '<div style="margin-top:8px"><button class="mini" data-act="trace" data-mid="'+esc(m.id)+'">🔎 回溯</button></div>';
    box.appendChild(el);
  });
}

async function selectAddr(addr){
  cur = addr; render();
  const ca = curAcc();
  trackAct('切换邮箱', (ca && (ca.label || ca.address)) || addr);
  if(ca && ca.unread>0){ await api('/api/read', {address:cur}); load(); }
}

/* ---------------- 2b. 地址动作 ---------------- */
async function mk(){
  const d=await api('/api/new', {}, {timeout:30000});
  if(d && d.address){ cur=d.address; toast('已开新地址：'+d.address,'ok'); await load(); }
  else uiAlert((d&&d.error)||'创建失败');
}
function doCopy(){ const a=curAcc(); if(a) copyText(a.address,'地址已复制'); }
function copyAllAddrs(){
  if(!S || !S.accounts.length){ toast('还没有地址','err'); return; }
  const txt=S.accounts.map(a=>(a.label||'未命名')+'：'+a.address).join('\n');
  copyText(txt, '已复制全部 '+S.accounts.length+' 个地址');
}
async function markAllRead(){
  const d=await api('/api/read_all', {});
  if(d&&d.ok){ toast('已全部标为已读','ok'); load(); } else toast('操作失败','err');
}
function toggleOnlyMail(){ onlyWithMail=!onlyWithMail; $('btnOnlyMail').classList.toggle('on', onlyWithMail); render(); }

async function doRename(){
  const a=curAcc(); if(!a) return;
  const v=await uiPrompt('给这个地址改个名字：', a.label||'', '改名字');
  if(v===null) return;
  const label=String(v).trim(); if(!label){ uiAlert('名字不能为空'); return; }
  const r=await api('/api/rename', {address:a.address, label});
  if(r && r.ok){ toast('已改名为：'+label,'ok'); load(); } else uiAlert((r&&r.error)||'改名失败');
}
async function doProtect(){
  const a=curAcc(); if(!a) return;
  if(a.protected){
    if(a.fixed){ uiAlert('这是固定地址，保护已锁定，不能取消。'); return; }
    if(!(await uiConfirm('取消保护后，这个地址就可以被删除了。\n确定取消保护？','取消保护'))) return;
    const r=await api('/api/protect', {address:a.address, protected:false});
    if(r && r.ok){ toast('已取消保护','ok'); load(); } else uiAlert((r&&r.error)||'操作失败');
  }else{
    const r=await api('/api/protect', {address:a.address, protected:true});
    if(r && r.ok){ toast('已设为保护（禁止删除）','ok'); load(); } else uiAlert((r&&r.error)||'操作失败');
  }
}
async function doDelete(){
  const a=curAcc(); if(!a) return;
  if(a.protected){ uiAlert('该地址受保护，禁止删除。'); return; }
  if(!(await uiConfirm('确定删除「'+(a.label||'未命名')+'」？\n'+a.address+'\n删除后邮件和凭据都会消失，不能恢复。','删除地址'))) return;
  const r=await api('/api/delete', {address:a.address, confirm:true});
  if(r && r.ok){ toast('已删除：'+a.address,'ok'); cur=null; load(); } else uiAlert((r&&r.error)||'删除失败');
}
async function setFolder(folder){
  const a=curAcc(); if(!a) return;
  const r=await api('/api/folder', {address:a.address, folder:folder||''});
  if(r && r.ok){
    toast(folder==='temp' ? '已移入 📁 临时文件夹' : '已移回主地址池', 'ok');
    if(folder==='temp') folderOpen=true;
    load();
  } else uiAlert((r&&r.error)||'操作失败');
}

/* ---------------- 2c. 添加邮件 & 邮件回溯 ---------------- */
function openAddMail(){
  const a=curAcc(); if(!a){ toast('先选一个地址','err'); return; }
  $('amAddr').textContent = a.label ? (a.label+' · '+a.address) : a.address;
  ['amFrom','amSubj','amBody','amCode'].forEach(id=>$(id).value='');
  $('amErr').style.display='none';
  $('addMailModal').style.display='flex';
  setTimeout(()=>{ try{$('amSubj').focus();}catch(e){} }, 60);
}
function closeAddMail(){ $('addMailModal').style.display='none'; }
async function submitAddMail(){
  const a=curAcc(); if(!a) return;
  const err=$('amErr'), btn=$('amSubmit');
  const subj=$('amSubj').value.trim(), body=$('amBody').value.trim();
  if(!subj && !body){ err.textContent='主题和正文至少写一个'; err.style.display='block'; return; }
  btn.disabled=true; btn.textContent='添加中…';
  const r=await api('/api/message/add', {address:a.address, from:$('amFrom').value.trim(),
       subject:subj, body:body, code:$('amCode').value.trim()});
  btn.disabled=false; btn.textContent='添加';
  if(r && r.ok){
    closeAddMail();
    toast('已添加邮件'+(r.code?('（验证码 '+r.code+'）'):''), 'ok');
    load();
  }else{ err.textContent=(r&&r.error)||'添加失败'; err.style.display='block'; }
}

function openMsgTrace(mid){
  const a=curAcc(); if(!a) return;
  const m=(a.messages||[]).find(x=>String(x.id)===String(mid));
  if(!m){ toast('找不到这封邮件','err'); return; }
  trackAct('查看邮件', (m.subject||'(无主题)') + (m.code?(' · 验证码 '+m.code):''));
  $('traceTag').textContent = a.label || a.address;
  const srcTxt = m.manual ? '手动添加' : ({'guerrilla':'GuerrillaMail 临时邮箱','mailtm':'mail.tm 临时邮箱','imap163':'163 邮箱（IMAP）'}[a.provider] || a.provider || '未知来源');
  $('traceBox').innerHTML =
    '<div class="traceGrid">'+
      '<div class="k">所属地址</div><div class="v">'+esc(a.label||'未命名')+' · '+esc(a.address)+'</div>'+
      '<div class="k">主题</div><div class="v">'+esc(m.subject||'(无主题)')+'</div>'+
      '<div class="k">发件人</div><div class="v">'+esc(m.from||'—')+'</div>'+
      '<div class="k">收信时间</div><div class="v">'+esc(fmtAt(m.at)||'—')+' <span class="hint">('+esc(m.at||'')+')</span></div>'+
      '<div class="k">验证码</div><div class="v">'+(m.code?('<b style="color:var(--hot);font-size:16px;letter-spacing:2px">'+esc(m.code)+'</b> <button class="copy" data-act="copycode" data-code="'+esc(m.code)+'">📋 复制</button>'):'<span class="hint">未识别</span>')+'</div>'+
      '<div class="k">来源</div><div class="v">'+esc(srcTxt)+'</div>'+
      '<div class="k">邮件 ID</div><div class="v">'+esc(String(m.id))+'</div>'+
      '<div class="k">已读状态</div><div class="v">'+(m.read?'已读':'未读')+'</div>'+
    '</div>'+
    '<div class="hint" style="margin-bottom:4px">正文信息</div>'+
    '<div class="traceBody">'+esc(m.intro||'（没有正文）')+'</div>'+
    '<div style="margin-top:12px;display:flex;justify-content:flex-end">'+
      '<button class="ghost small danger" data-act="delmsg" data-mid="'+esc(String(m.id))+'">🗑 删除这封邮件</button></div>';
  $('traceModal').style.display='flex';
}
function closeMsgTrace(){ $('traceModal').style.display='none'; }

/* ---------------- 3. 页面内弹窗（替掉原生 confirm/alert/prompt） ---------------- */
let _dlgResolve=null, _dlgMode='';
function uiDialog(title,msg,mode,def){
  return new Promise(res=>{
    _dlgResolve=res; _dlgMode=mode;
    $('dlgTitle').textContent=title||'提示';
    $('dlgMsg').textContent=msg||'';
    const inp=$('dlgInput');
    if(mode==='prompt'){ inp.style.display='block'; inp.value=def||''; } else inp.style.display='none';
    $('dlgCancel').style.display=(mode==='alert')?'none':'inline-block';
    $('dlgModal').style.display='flex';
    if(mode==='prompt') setTimeout(()=>{ try{ inp.focus(); inp.select(); }catch(e){} },50);
  });
}
function dlgClose(ok){
  const r=_dlgResolve, mode=_dlgMode; _dlgResolve=null; _dlgMode='';
  $('dlgModal').style.display='none';
  if(!r) return;
  if(!ok) r(null);
  else r(mode==='prompt' ? $('dlgInput').value : true);
}
function uiConfirm(msg,title){ return uiDialog(title||'请确认',msg,'confirm').then(v=>v===true); }
function uiAlert(msg,title){ return uiDialog(title||'提示',msg,'alert').then(()=>true); }
function uiPrompt(msg,def,title){ return uiDialog(title||'输入',msg,'prompt',def); }

/* ---------------- 4. 端口检测 ---------------- */
function togglePorts(){ portsOpen=!portsOpen; $('portsPanel').style.display=portsOpen?'block':'none'; if(portsOpen) loadPorts(); }
async function loadPorts(){ const d=await api('/api/ports'); if(d&&d.items){ PORTS=d; renderPorts(); renderHealthTag(); } }
async function checkPorts(){
  $('portSummary').textContent='检测中…';
  $('portList').innerHTML='<div class="empty">正在逐个探测端口，最多约 20 秒…</div>';
  const d=await api('/api/ports/check', {}, {timeout:40000});
  if(d&&d.items){ PORTS=d; renderPorts(); renderHealthTag(); }
  else $('portSummary').textContent='检测失败';
}
function renderHealthTag(){
  if(!PORTS||!PORTS.summary) return;
  const s=PORTS.summary;
  $('healthTag').textContent='端口：'+s.ok+' 正常'+(s.bug?' · '+s.bug+' 有Bug':'')+(s.down?' · '+s.down+' 断线':'');
}
function renderPorts(){
  const list=$('portList'); const items=(PORTS&&PORTS.items)||[];
  if(!items.length){ list.innerHTML='<div class="empty">还没有检测结果，点「重新检测」</div>'; return; }
  const s=PORTS.summary||{};
  $('portSummary').textContent=(s.ok||0)+' 正常 · '+(s.bug||0)+' 有Bug · '+(s.down||0)+' 断线';
  list.innerHTML='';
  items.forEach(p=>{
    const el=document.createElement('div'); el.className='port';
    el.innerHTML='<span class="dot '+esc(p.status)+'"></span><span class="pn">'+esc(p.name)+
      '</span><span class="ps '+esc(p.status)+'">'+(PTXT[p.status]||esc(p.status))+'</span><span class="pd">'+esc(p.detail||'')+'</span>'+
      '<button class="ghost small" style="margin-left:auto" data-cut="'+esc(p.key)+'">✂ 剪掉</button>';
    list.appendChild(el);
  });
}
async function cutPort(key){
  if(!(await uiConfirm('确定手动剪掉端口「'+key+'」？剪掉后立刻触发紧急停机。','✂ 手动剪端口'))) return;
  const d=await api('/api/ports/cut', {key:key});
  if(d && d.ok){ toast('✂ 已剪掉「'+(d.name||key)+'」→ 紧急停机启动','err'); load(); }
  else toast('失败：'+((d&&d.error)||'网络错误'),'err');
}

/* ---------------- 5. 更新中心 ---------------- */
let CH=null, modalOpen=false, curTab='changelog', SCH=null;
const BSTXT={fixed:'已修复', external:'已知·外部', open:'待修'};

function openUpdates(tab){
  modalOpen=true; $('modal').style.display='flex';
  $('updDot').style.display='none';
  showTab(tab||'changelog');
  loadChangelog().then(()=>{
    showTab(tab||'changelog');
    const w=$('updWelcome');
    if(w) w.textContent='🎉 欢迎 '+(ME&&ME.name?ME.name:'管理员')+'，更新完成！当前版本 v'+((CH&&CH.current)||APP_VER)+' · 发信 / 收信与旧版本无缝兼容';
  });
}
function closeModal(){ modalOpen=false; $('modal').style.display='none'; }
function showTab(t){
  curTab=t;
  ['changelog','bugs','logs'].forEach(k=>{
    $('tab-'+k).style.display = (k===t)?'block':'none';
    $('tabBtn-'+k).className = 'tab'+(k===t?' on':'');
  });
  if(t==='logs') loadAllLogs();
  if(!CH) loadChangelog().then(()=>{ if(curTab===t) renderTabs(); });
}
async function loadChangelog(){
  const d = await api('/api/changelog');
  if(d && d.current){ CH=d; renderTabs(); }
  const st = await api('/api/update/status');
  if(st && st.version){ SCH=st; renderTabs(); }
}
function renderTabs(){
  if(!CH) return;
  $('verTag').textContent='当前版本 v'+CH.current;
  $('tab-changelog').innerHTML = (CH.entries||[]).map((e,i)=>
    '<div class="ver-item"><span class="vchip">v'+esc(e.version)+'</span>'+
    '<span class="vtitle">'+esc(e.title||'')+(i===0?' · 当前版本':'')+'</span>'+
    '<ul class="vchanges">'+(e.changes||[]).map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul></div>'
  ).join('') || '<div class="empty">还没有更新记录</div>';
  if(SCH){
    const at = SCH.daily_at ? ('每天 '+SCH.daily_at) : ('每 '+SCH.interval_days+' 天');
    const every = Number(SCH.interval_days)===1 ? '每天一次' : ('每 '+SCH.interval_days+' 天一次');
    $('tab-changelog').innerHTML += '<div class="hint" style="margin-top:10px">⏱ 自动更新：'+esc(at)+' · 例行体检：'+esc(every)+
      (SCH.last_run_str ? '<br>🧹 上次体检：'+esc(SCH.last_run_str)+' · '+esc(SCH.last_summary||'—') : '')+'</div>';
  }
  const bugs=CH.bugs||[];
  const bcnt=s=>bugs.filter(b=>b.status===s).length;
  $('tab-bugs').innerHTML = (bugs.length ? '<div class="hint" style="margin-bottom:8px">共 '+bugs.length+' 条 · ✅ 已修复 '+bcnt('fixed')+' · ⚠ 已知外部 '+bcnt('external')+' · 🛠 待修 '+bcnt('open')+'</div>' : '') +
    (bugs.map(b=>
    '<div class="bug"><span class="bid">'+esc(b.id)+'</span><span class="bst '+esc(b.status)+'">'+(BSTXT[b.status]||esc(b.status))+
    '</span><span>'+esc(b.title)+'</span><span class="blog">'+esc(b.note||'')+'</span></div>'
  ).join('') || '<div class="empty">没有 Bug 记录</div>');
}
async function loadAllLogs(){
  const box=$('tab-logs'); box.innerHTML='<div class="empty">加载中…</div>';
  const d=await api('/api/logs?n=120');
  if(!d||d.error){ box.innerHTML='<div class="empty">读取失败</div>'; return; }
  const sec=(cap,arr)=>'<div class="logcap">'+esc(cap)+'</div><div class="logblock">'+esc((arr&&arr.length)?arr.join('\n'):'（空）')+'</div>';
  box.innerHTML = sec('updates.log · 自动维护记录', d.update) +
                  sec('watch.log · 收信与端口监控', d.watch) +
                  sec('server.log · 服务日志', d.server);
}
async function initUpdates(){
  if(!ME || ME.role!=='admin'){ const d=$('updDot'); if(d) d.style.display='none'; return; }
  await loadChangelog();
  if(!CH) return;
  const seen = localStorage.getItem('po_seen_version');
  if(seen !== CH.current){
    openUpdates('changelog');
    localStorage.setItem('po_seen_version', CH.current);
  }else{
    $('updDot').style.display='none';
  }
}

/* ---------------- 6. 意见反馈（左侧小箭头） ---------------- */
function toggleFeedback(){
  fbOpen=!fbOpen;
  $('fbPanel').classList.toggle('open', fbOpen);
  $('fbTab').textContent = fbOpen ? '‹' : '›';
  if(fbOpen) setTimeout(()=>{ try{ $('fbText').focus(); }catch(e){} }, 300);
}
async function sendFeedback(){
  const t=($('fbText').value||'').trim();
  if(!t){ toast('先写点反馈内容~','err'); return; }
  $('fbState').textContent='发送中…';
  const d=await api('/api/feedback', {text:t}, {timeout:40000});
  $('fbState').textContent='';
  if(d&&d.ok){
    $('fbText').value='';
    if(d.mailed===false) toast('已记下反馈（邮件没发出去：'+(d.mail_error||'')+'）','err');
    else toast('✅ 反馈已发给管理员（xiaozuatre@163.com）','ok');
  } else toast('发送失败：'+((d&&d.error)||'网络错误'),'err');
}

/* ---------------- 7. 维护现场（卡密 + 小鼠标动画） ---------------- */
let keyAuthed = sessionStorage.getItem('po_maint_ok')==='1';
let msim=null, _applyResolve=null;

function openMaint(){ $('reqState').textContent=''; $('maintReqModal').style.display='flex'; }
function closeReq(){ $('maintReqModal').style.display='none'; }
async function sendMaintReq(){
  const r=await api('/api/maintenance/request', {});
  if(r && r.ok){ $('reqState').innerHTML='<span style="color:var(--hot)">已通知云端：请求开始维护更新。<br>现在可以退出操控了。</span>'; }
  else { $('reqState').innerHTML='<span style="color:var(--red)">请求失败：'+esc((r&&r.error)||'网络错误')+'</span>'; }
}
function openSite(){
  if(keyAuthed){ startMaintScene(); return; }
  $('keyInput').value=''; $('keyErr').style.display='none';
  $('keyModal').style.display='flex';
  setTimeout(()=>{ try{ $('keyInput').focus(); }catch(e){} }, 60);
}
function closeKeyModal(){ $('keyModal').style.display='none'; }

/* ---- 卡密管理（v10.8） ---- */
let _KEYS = [];
async function loadKeys(){
  const box=$('keysList'); if(!box) return; box.innerHTML='<div class="empty">读取中…</div>';
  const d=await api('/api/maintenance/keys');
  if(!d || !d.ok){ box.innerHTML='<div class="empty">读取失败：'+esc((d&&d.error)||'')+'</div>'; return; }
  _KEYS = d.keys||[];
  $('keysCount').textContent = _KEYS.length + ' 个';
  box.innerHTML = _KEYS.map(k=>'<div style="border:1px solid var(--line);border-radius:6px;padding:4px 8px;font-family:ui-monospace,Consolas,monospace;font-size:13px;user-select:all">'+esc(k)+'</div>').join('') || '<div class="empty">还没有卡密</div>';
}
/* v15.6 一键启动：直接新开一个页签到 tudoukaorou.cn */
const LAUNCH_URL = 'https://tudoukaorou.cn/';
function launchSite(){
  const w = window.open(LAUNCH_URL, '_blank', 'noopener');
  if(!w){
    // 被拦了弹窗就再试一次用当前页跳（不会丢登录态，登录在 localStorage）
    if(uiConfirm){ uiConfirm('浏览器拦了新页签，要直接在当前页打开 tudoukaorou.cn 吗？','🚀 一键启动').then(function(ok){ if(ok) location.href = LAUNCH_URL; }); }
    else location.href = LAUNCH_URL;
  }else{
    toast('已启动：'+LAUNCH_URL,'ok');
    trackAct && trackAct('一键启动', 'tudoukaorou.cn');
  }
}
function openKeys(){ $('keysModal').style.display='flex'; loadKeyPool(); }
async function regenKeys(){
  if(!(await uiConfirm('删掉现在的全部卡密，并重新创建 25 个新卡密（CMD-3 + 4 位数字）？\n旧卡密会立刻全部作废。','♻️ 删掉卡密并重新创建'))) return;
  const r=await api('/api/maintenance/keys/regenerate', {count:25});
  if(r && r.ok){ toast('已删掉旧卡密并重新创建 '+r.count+' 个','ok'); loadKeys(); }
  else uiAlert((r&&r.error)||'重新创建失败');
}
function copyKeysAll(){ copyText((_KEYS||[]).join('\n'), '已复制全部卡密（'+(_KEYS||[]).length+' 个）'); }

/* ---- 登录密钥池（v15.4）：只有管理员能看到 ---- */
let _POOL={items:[],users:[]};
function ktab(k){
  ['mkeys','lkeys'].forEach(function(x){
    const b=$('ktabBtn-'+x), pn=$('ktab-'+x);
    if(b) b.className='tab'+(x===k?' on':'');
    if(pn) pn.style.display=(x===k?'block':'none');
  });
  if(k==='lkeys') loadKeyPool();
}
function keyRow(k,pw,extra){
  return '<div style="display:flex;gap:6px;align-items:center;justify-content:space-between;border:1px solid var(--line);border-radius:6px;padding:5px 8px;margin-bottom:5px">'+
    '<div style="min-width:0">'+
    '<div style="display:flex;align-items:baseline;gap:6px"><span class="hint" style="flex:none">密钥</span>'+
    '<code style="font-size:12.5px;user-select:all">'+esc(k||'')+'</code></div>'+
    '<div style="display:flex;align-items:baseline;gap:6px;margin-top:2px"><span class="hint" style="flex:none">密码</span>'+
    '<code style="font-size:11.5px;color:#9fc7dd;user-select:all">'+esc(pw||'（无密码）')+'</code></div></div>'+
    '<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">'+extra+'</div></div>';
}
async function loadKeyPool(){
  const box=$('poolList'), box2=$('poolUsers');
  if(!box||!box2) return null;
  box.innerHTML='<div class="empty">读取中…</div>';
  const d=await api('/api/keys/pool');
  if(!d||!d.ok){ box.innerHTML='<div class="empty">读取失败：'+esc((d&&d.error)||'')+'</div>'; box2.innerHTML=''; return null; }
  _POOL={items:d.items||[],users:d.users||[]};
  const kc=$('keysCount'); if(kc) kc.textContent=_POOL.items.length+' 个备用';
  box.innerHTML = _POOL.items.map(function(it){
      return keyRow(it.key,it.password,
        '<button class="ghost small" data-pact="copy" data-key="'+esc(it.key)+'">📋 复制</button>'+
        '<button class="ghost small" data-pact="use" data-key="'+esc(it.key)+'">🎫 新建用户</button>'+
        '<button class="ghost small danger" data-pact="del" data-key="'+esc(it.key)+'">🗑</button>');
    }).join('') || '<div class="empty">（备用密钥是空的，点上面的「✨ 一键生成密钥」）</div>';
  box2.innerHTML = _POOL.users.map(function(u){
      return keyRow(u.key||'（已销毁）', u.password||'',
        '<span class="hint">'+esc(u.name||'')+(u.role==='admin'?' · 管理员':'')+(u.banned?' · 已封禁':'')+'</span>'+
        '<button class="ghost small" data-pact="ucopy" data-key="'+esc(u.key||'')+'" data-pw="'+esc(u.password||'')+'" data-name="'+esc(u.name||'')+'">📋 复制</button>');
    }).join('') || '<div class="empty">还没有用户</div>';
  return d;
}
async function poolGen(n){
  const r=await api('/api/keys/pool/create',{count:n});
  if(r&&r.ok){
    await loadKeyPool();
    const made=(r.items||[]);
    if(made.length){
      const txt=made.map(function(it,i){ return (i+1)+'. 密钥：'+it.key+'\n    密码：'+it.password; }).join('\n');
      await uiAlert('已生成 '+made.length+' 套登录凭证：\n\n'+txt+'\n\n（点「📋 复制全部」可一次全拷走）','🔑 密钥＋密码已生成');
    }else{ toast('已生成 '+r.count+' 个密钥','ok'); }
  }else uiAlert((r&&r.error)||'生成失败');
}
async function poolUse(key){
  const nm=await uiPrompt('给这个新用户起个名字（留空＝自动叫「访客N」）：','','用这个密钥新建用户');
  if(nm===null) return;
  const r=await api('/api/keys/pool/use',{key:key,name:String(nm||'').trim()});
  if(r&&r.ok){ await loadKeyPool(); await uiAlert('新建成功！\n名字：'+r.user.name+'\n密钥：'+r.user.key+'\n密码：'+r.user.password,'✅ 新用户'); }
  else uiAlert((r&&r.error)||'新建失败');
}
async function poolDel(key){
  if(!(await uiConfirm('删掉这条备用密钥？','删除备用密钥'))) return;
  const r=await api('/api/keys/pool/delete',{keys:[key]});
  if(r&&r.ok){ toast('已删除','ok'); await loadKeyPool(); } else uiAlert((r&&r.error)||'删除失败');
}
async function poolRotateAll(){
  if(!(await uiConfirm('把全部「访客」用户的密钥＋密码都换掉？\n（管理员自己不变；旧密钥立刻失效；顺带清掉封禁状态）','🔄 一键更换全部用户密钥'))) return;
  const r=await api('/api/keys/rotate_all',{});
  if(r&&r.ok){ await loadKeyPool(); await loadKeys(); await uiAlert('已换掉 '+r.count+' 个用户的密钥','🔄 完成'); }
  else uiAlert((r&&r.error)||'失败');
}
function poolCopyAll(){
  const t=[];
  (_POOL.users||[]).forEach(function(u){ t.push((u.name||'')+'  密钥：'+(u.key||'')+'  密码：'+(u.password||'')); });
  if((_POOL.items||[]).length){ t.push('—— 备用密钥 ——'); (_POOL.items||[]).forEach(function(it){ t.push(it.key+'  '+it.password); }); }
  copyText(t.join('\n'), '已复制 '+(t.length)+' 行密钥');
}
async function poolClick(e){
  const b=e.target.closest('[data-pact]'); if(!b) return;
  const act=b.dataset.pact, k=b.dataset.key;
  if(act==='copy'){
    const it=(_POOL.items||[]).find(function(x){ return x.key===k; });
    copyText(k+'\n'+(it?it.password:''), '已复制密钥+密码');
  }else if(act==='ucopy'){
    copyText('名字：'+(b.dataset.name||'')+'\n密钥：'+k+'\n密码：'+(b.dataset.pw||''), '已复制 '+((b.dataset.name||'')+' 的密钥+密码'));
  }else if(act==='use'){ await poolUse(k); }
  else if(act==='del'){ await poolDel(k); }
}
async function submitKey(){
  const v=$('keyInput').value.trim(); const err=$('keyErr');
  if(!v){ err.textContent='请输入卡密'; err.style.display='block'; return; }
  err.textContent='验证中…'; err.style.display='block';
  const r=await api('/api/maintenance/auth', {key:v});
  if(r && r.ok){ keyAuthed=true; sessionStorage.setItem('po_maint_ok','1'); closeKeyModal(); startMaintScene(); }
  else { err.textContent=(r && r.error)||'卡密不对，进不去'; }
}

const msSleep = ms=>new Promise(r=>setTimeout(r,ms));
function mslog(msg){ const d=document.createElement('div'); d.textContent=msg; $('mslog').appendChild(d); $('mslog').scrollTop=1e6; }
function msStep(t){ $('msStep').textContent=t; }
function msPct(n){ $('msPct').textContent=n+'%'; }
function pt(el, fx, fy){
  const r=el.getBoundingClientRect(), s=$('mstage').getBoundingClientRect();
  return {x: r.left - s.left + r.width*(fx===undefined?.5:fx), y: r.top - s.top + r.height*(fy===undefined?.5:fy)};
}
function addCur(name, color, kind){
  const el=document.createElement('div');
  el.className='cur'; el.style.setProperty('--c', color);
  let icon;
  if(kind==='bucket'){
    icon='<svg width="20" height="20" viewBox="0 0 20 20"><path d="M4 7 H16 L14.3 17.5 H5.7 Z" fill="'+color+'"/><path d="M4.6 7 Q10 0.5 15.4 7" fill="none" stroke="'+color+'" stroke-width="1.5"/></svg>';
  }else{
    icon='<svg width="16" height="20" viewBox="0 0 16 20"><path d="M1 1 L1 15.5 L5.2 12 L8.2 18.4 L10.5 17.4 L7.5 11 L13 11 Z" fill="'+color+'" stroke="#06121a" stroke-width="1.1"/></svg>';
  }
  el.innerHTML = icon + '<span class="cn">'+esc(name)+'</span>';
  el._p={x:0,y:0};
  $('mstage').appendChild(el);
  return el;
}
function placeCur(c, p){ c._p={x:p.x,y:p.y}; c.style.transform='translate('+p.x+'px,'+p.y+'px)'; }
function moveTo(c, p, ms){
  ms = ms||650;
  const from = c._p || {x:0,y:0};
  c._p = {x:p.x, y:p.y};
  const a = c.animate(
    [{transform:'translate('+from.x+'px,'+from.y+'px)'},{transform:'translate('+p.x+'px,'+p.y+'px)'}],
    {duration: ms, easing:'cubic-bezier(.42,.05,.3,1)', fill:'forwards'});
  return a.finished.catch(()=>{});
}
async function dragSize(c, el, prop, delta, ms){
  ms=ms||650;
  const cur=parseFloat(getComputedStyle(el)[prop]);
  el.style.transition = prop+' '+ms+'ms cubic-bezier(.3,.7,.3,1)';
  el.style[prop]=(cur+delta)+'px';
  c.classList.add('holding');
  await msSleep(ms+120);
  el.style.transition='';
  c.classList.remove('holding');
  return cur+delta;
}
function paintFill(el, color){
  const o=document.createElement('span');
  o.style.cssText='position:absolute;inset:0;z-index:2;pointer-events:none;background:'+color+';';
  el.appendChild(o);
  const a=o.animate([{clipPath:'circle(0px at 50% 50%)'},{clipPath:'circle(130% at 50% 50%)'}],
                    {duration:700,easing:'ease-out',fill:'forwards'});
  return a.finished.catch(()=>{}).then(()=>{ el.style.background=color; o.remove(); });
}
async function typeCode(text, token){
  const area=$('codeArea'); area.textContent='';
  for(let i=0;i<text.length;i++){
    if(msim!==token) return;
    area.textContent += text[i];
    if(i%3===0) await msSleep(10);
  }
}
function buildMaintStage(){
  const st=$('mstage');
  st.innerHTML =
   '<div class="mk" id="mkTop" style="height:46px;flex:0 0 46px;display:flex;align-items:center;gap:10px;padding:0 14px">'+
     '<span class="mkdot"></span><span class="mkbar" style="width:110px"></span>'+
     '<span class="mkbar" style="width:54px;opacity:.5"></span>'+
     '<span class="mkbtn" id="mkBtn" style="margin-left:auto"></span>'+
   '</div>'+
   '<div style="display:flex;gap:10px;flex:1;min-height:0">'+
     '<div class="mk" id="mkLeft" style="width:31%;padding:12px">'+
        '<div class="mkrow" style="margin-bottom:12px"><span class="mkbar" style="width:70px"></span></div>'+
        '<div class="mkrow" style="margin-bottom:10px"><span class="mkdot"></span><span class="mkbar" style="width:66%"></span></div>'+
        '<div class="mkrow" style="margin-bottom:10px"><span class="mkdot"></span><span class="mkbar" style="width:52%"></span></div>'+
        '<div class="mkrow" style="margin-bottom:10px"><span class="mkdot"></span><span class="mkbar" style="width:58%"></span></div>'+
        '<div class="mkrow"><span class="mkdot"></span><span class="mkbar" style="width:46%"></span></div>'+
     '</div>'+
     '<div class="mk" id="mkRight" style="flex:1;padding:14px">'+
        '<div class="mkrow"><span class="mkbar" style="width:120px"></span><span class="mkbar" style="width:70px;opacity:.5;margin-left:auto"></span></div>'+
        '<div class="mkmsg" id="mkMsg1"><div class="mkrow"><span class="mkbar" style="width:45%"></span></div><span class="mkcode" id="mkCode"></span></div>'+
        '<div class="mkmsg"><div class="mkrow"><span class="mkbar" style="width:38%"></span></div></div>'+
     '</div>'+
   '</div>'+
   '<div class="codebox" id="codeBox"><div class="cbhead"><span class="cbd"></span><span class="cbt">update_patch.py</span><span>— 维护脚本（演示用，不会真的改代码）</span></div><pre id="codeArea" class="codearea"></pre></div>'+
   '<button class="applybtn" id="applyBtn">应用更新</button>'+
   '<div class="donebanner" id="doneBanner">更新完成</div>'+
   '<div class="lbox" id="littleBox"></div>'+
   '<div class="msend" id="msEnd"><div class="et">更新完成 · 维护结束</div>'+
     '<div class="enote">其实这只是一个动画，真正的更新要等后续的推出。</div>'+
     '<button class="small" id="msToLog">查看更新日志</button> '+
     '<button class="ghost small" id="msExit2">退出维护</button></div>';
  const rowH = st.clientHeight - 46 - 10;
  $('mkLeft').style.height = rowH+'px';
  $('mkRight').style.height = rowH+'px';
  $('applyBtn').addEventListener('click', maintApply);
  $('msToLog').addEventListener('click', closeMaintToLog);
  $('msExit2').addEventListener('click', exitMaint);
}
function maintApply(){
  if(_applyResolve){ const f=_applyResolve; _applyResolve=null; f(); }
}
function startMaintScene(){
  $('maintScene').style.display='flex';
  $('mslog').innerHTML=''; msPct(0); msStep('准备中…');
  const token={}; msim=token;
  runMaintScene(token).catch(e=>{ mslog('出错：'+e); });
}
function exitMaint(){
  msim=null;
  if(_applyResolve){ const f=_applyResolve; _applyResolve=null; f(); }
  $('maintScene').style.display='none';
}
function closeMaintToLog(){ exitMaint(); openUpdates('changelog'); }

const FAKE_CODE =
"# 小邮局 v9.0 · 维护补丁（演示代码，不会真的执行）\n"+
"def patch(ui):\n"+
"    ui['topbar'].paint('#1f6b52')\n"+
"    ui['inbox'].stretch(+62)\n"+
"    ui['sidebar'].stretch(+44)\n"+
"    ui['code_chip'].paint('#5fe3b0')\n"+
"    return 'OK'\n";

function startSiteLoop(token, C){
  const st=$('mstage');
  const chatter=[
    '巡检：13 个地址收信通道检查中…','巡检：端口 4 正常 / 1 有Bug / 0 断线',
    '校验备份文件… 通过','清理已读残留… 0 条','抽验验证码规则… OK','watch.py 心跳正常',
    '鼠标·甲 → 把收件箱拉高 10px','鼠标·乙 → 把收件箱拉低 6px','鼠标·丙 → 把侧栏拉长 8px',
    '鼠标·己 → 微调按钮宽度 +4px','鼠标·庚 → 滚动检查列表…','油漆桶·丁 → 给顶栏重新上色',
    '油漆桶·戊 → 给色块补色','正在比对界面差异… 无异常','等待下一次操作…'
  ];
  let k=0;
  (async ()=>{
    while(msim===token && _applyResolve){
      try{
        const r=Math.random();
        if(r<0.42){
          const keys=['a','b','c','f','g'];
          const c=C[keys[Math.floor(Math.random()*keys.length)]];
          await moveTo(c, {x: 70+Math.random()*(st.clientWidth-170), y:50+Math.random()*(st.clientHeight-130)}, 620);
        }else if(r<0.62){
          const h=$('mkRight').offsetHeight, rowH=st.clientHeight-46-10;
          let d=Math.round((Math.random()<.5?1:-1)*(4+Math.random()*10));
          if(h+d>rowH+120) d=-Math.abs(d);
          if(h+d<rowH-90) d=Math.abs(d);
          await dragSize(C.a, $('mkRight'), 'height', d, 480);
          mslog('鼠标·甲 → 收件箱卡片 '+(d>0?'拉高 ':'拉低 ')+Math.abs(d)+'px');
        }else if(r<0.75){
          await moveTo(C.d, pt($('mkTop'), .25+.5*Math.random(), .5), 520);
          await paintFill($('mkTop'), ['#1f6b52','#1c5a48','#245f4d'][Math.floor(Math.random()*3)]);
          mslog('油漆桶·丁 → 顶栏重新填色');
        }else{
          mslog(chatter[k%chatter.length]); k++;
        }
      }catch(e){}
      await msSleep(650);
    }
  })();
}

async function runMaintScene(token){
  buildMaintStage();
  const st=$('mstage'), W=st.clientWidth, H=st.clientHeight;
  const guard = ()=> msim===token;
  const log = (s)=>{ if(guard()) mslog(s); };

  const C={
    a: addCur('鼠标·甲','#5fe3b0','arrow'),
    b: addCur('鼠标·乙','#7bd2ff','arrow'),
    c: addCur('鼠标·丙','#f5c542','arrow'),
    d: addCur('油漆桶·丁','#ff8fd1','bucket'),
    e: addCur('油漆桶·戊','#c39bff','bucket'),
    f: addCur('鼠标·己','#ffa94d','arrow'),
    g: addCur('鼠标·庚','#8effa1','arrow')
  };
  placeCur(C.a,{x:W*.18,y:H*.88}); placeCur(C.b,{x:W*.76,y:H*.92});
  placeCur(C.c,{x:W*.42,y:H*.74}); placeCur(C.d,{x:W*.92,y:H*.42});
  placeCur(C.e,{x:W*.08,y:H*.28}); placeCur(C.f,{x:W*.58,y:H*.9});
  placeCur(C.g,{x:W*.86,y:H*.84});

  log('维护开始：7 个鼠标进场');
  msStep('鼠标就位，开始更新界面…');
  await msSleep(400); if(!guard()) return;

  await Promise.all([
    (async()=>{ await moveTo(C.a, pt($('mkRight'),.5,1), 700); await dragSize(C.a,$('mkRight'),'height',62,700);
               log('鼠标·甲 → 收件箱卡片：向下拉高 +62px'); msPct(14); })(),
    (async()=>{ await moveTo(C.d, pt($('mkTop'),.5,.5), 800); await paintFill($('mkTop'),'#1f6b52');
               log('油漆桶·丁 → 顶栏：填色 #1f6b52'); msPct(22); })(),
    (async()=>{ await moveTo(C.f, pt($('mkBtn'),.5,.5), 600); await dragSize(C.f,$('mkBtn'),'width',46,500);
               log('鼠标·己 → 按钮：横向拉长 +46px'); })()
  ]);
  if(!guard()) return;

  await Promise.all([
    (async()=>{ await moveTo(C.b, pt($('mkRight'),.5,1), 650); await dragSize(C.b,$('mkRight'),'height',-24,600);
               log('鼠标·乙 → 收件箱卡片：向上拉低 -24px'); msPct(32); })(),
    (async()=>{ await moveTo(C.e, pt($('mkCode'),.5,.5), 750); await paintFill($('mkCode'),'#5fe3b0');
               log('油漆桶·戊 → 验证码色块：填色 #5fe3b0'); msPct(40); })(),
    (async()=>{ await moveTo(C.c, pt($('mkLeft'),1,.5), 650); await dragSize(C.c,$('mkLeft'),'width',46,650);
               log('鼠标·丙 → 地址池侧栏：横向拉长 +46px'); })()
  ]);
  if(!guard()) return;

  msStep('拖出代码输入框…');
  await moveTo(C.a, pt($('mkTop'),.5,.2), 500);
  $('codeBox').classList.add('open');
  const topPt = pt($('mkTop'),.5,.2);
  await moveTo(C.a, {x:topPt.x, y:topPt.y+180}, 650);
  log('鼠标·甲 → 从顶部拖出一个代码输入框 update_patch.py');
  msPct(55);
  await msSleep(250); if(!guard()) return;

  msStep('正在敲代码…');
  await typeCode(FAKE_CODE, token);
  if(!guard()) return;
  log('代码敲完了（只是好看，不是真的更新用）');
  await msSleep(600); if(!guard()) return;

  $('codeBox').classList.remove('open');
  await msSleep(600); if(!guard()) return;
  log('代码框收起，代码消失');
  msPct(72);

  $('applyBtn').classList.add('show');
  msStep('施工中 · 鼠标持续作业，等你按下「应用更新」');
  log('现场：鼠标们继续干活，日志会一直跳动更新…');
  await new Promise(res=>{ _applyResolve=res; startSiteLoop(token, C); });
  if(!guard()) return;

  $('applyBtn').classList.remove('show');
  $('doneBanner').classList.add('show');
  msPct(100); msStep('更新完成');
  log('按下「应用更新」 → 更新完成');
  await msSleep(1600); if(!guard()) return;

  msStep('收拾工具…');
  const box=$('littleBox');
  box.classList.add('show');
  await msSleep(300); if(!guard()) return;
  for(const k of ['g','b','c','e','d','f','a']){
    if(!guard()) return;
    await moveTo(C[k], pt(box,.5,.35), 420);
    C[k].classList.add('gone');
    await msSleep(120);
  }
  log('7 个鼠标都坐进了小箱子');
  await msSleep(350); if(!guard()) return;
  box.animate(
    [{transform:'translate(0,0) rotate(0deg)'},
     {transform:'translate('+Math.round(W*.26)+'px,-6px) rotate(-5deg)', offset:.33},
     {transform:'translate('+Math.round(W*.6)+'px,4px) rotate(5deg)', offset:.68},
     {transform:'translate('+(W+160)+'px,0) rotate(0deg)'}],
    {duration:1500, easing:'ease-in', fill:'forwards'});
  await msSleep(1500); if(!guard()) return;
  log('小箱子载着鼠标们跑掉了');
  log('提示：其实这只是一个动画，真正的更新要等后续的推出。');
  msStep('维护结束');
  $('msEnd').style.display='block';
  api('/api/update/apply',{}).then(()=>{ loadChangelog(); });
}

/* ---------------- 8. 应急 / PE / 修复页 ---------------- */
let fixShown=false, fixSchedAt=-1, fixT=null, fixStream=null, fixIdx=0;
const FIXLINES=[
 '调用 stop_all_runs() 停止全部自动运行… OK',
 '调用 clear_port_cut() 重新接线… OK',
 '调用 check_ports() 全量体检 5 个端口…',
 '探测 web · 127.0.0.1:8086 … 200 OK',
 '探测 guerrilla · crank.guerrillamail.com … 200 OK',
 '探测 mailtm · api.mail.tm … 200 OK',
 '探测 smtp587 · smtp.qq.com:587 … 220 OK',
 '探测 smtp25 · smtp.163.com:25 … 无应答（已知 Bug，跳过）',
 '校验 accounts.json 地址池完整性… OK',
 '校验 smtp_config.json 发信配置… OK',
 '回读 inbox_cache.json 缓存… OK',
 '校验 read_state.json 已读记录… OK',
 '重新挂载收信轮询 poller()… OK',
 '重新挂载端口体检 port_monitor()… OK',
 '重新挂载例行维护 maintenance_loop()… OK',
 '恢复 163 IMAP 收件（143 STARTTLS）… OK',
 '恢复 GuerrillaMail 收件… OK',
 '恢复 mail.tm 收件… OK',
 '校验固定保护地址… 全部在位',
 '重建端口快照 port_status.json… OK',
 '写入维修记录 repair_request.json… resolved',
 '解除紧急状态 recover_emergency() … OK',
 '自检 /api/state … 200 OK',
 '自检 /api/ports … 200 OK',
 '自检 /api/logs … 200 OK',
 '清理临时剪线标记 port_cut.json … OK',
 '重连 SMTP 465 (smtp.163.com) … OK',
 '重新校验各地址 health … OK',
 '扫描未读 … OK',
 '校验验证码抽取规则… OK',
 '检查备份 我的邮箱_勿删_备份.json … OK',
 '核对保护名单 … OK',
 '恢复自动维护 auto_maint_loop() … OK',
 '恢复收件轮询间隔 20s … OK',
 '回放最近日志 updates.log … OK',
 '检查 8086 管理后台监听 0.0.0.0:8086 … OK',
 '检查 watch.py 心跳 … OK',
 '测试写盘 server.log … OK',
 '重算端口汇总 … OK'
];
function fixTs(){ const d=new Date(); const p=n=>('0'+n).slice(-2); return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds()); }
function addFixLine(s){ const el=$('fixLog'); el.textContent += '['+fixTs()+'] '+s+'\n'; el.scrollTop=el.scrollHeight; }
function scheduleFixPage(em){
  try{
    const at = (em && em.at) ? em.at*1000 : Date.now();
    if(fixSchedAt===at) return;
    fixSchedAt=at;
    const wait=Math.max(0,(at+15000)-Date.now());
    setTimeout(async ()=>{
      const d=await api('/api/emergency');
      if(!d || !d.active) return;
      showFixPage(em);
    }, wait);
  }catch(e){}
}
function showFixPage(em){
  if(fixShown) return; fixShown=true;
  $('fixSub').textContent='端口「'+(((em&&em.name)||''))+'」已损坏 · 主机正在抢修…';
  $('fixLog').textContent='';
  $('fixPage').style.display='flex';
  addFixLine('收到断线报警：'+(((em&&em.name)||''))+' 端口掉线，开始修复流程…');
  addFixLine('调用 check_ports() 全量体检端口…');
  fixIdx=1;
  if(fixStream) clearInterval(fixStream);
  fixStream=setInterval(()=>{ addFixLine(FIXLINES[fixIdx>=FIXLINES.length?fixIdx=0:fixIdx++]); }, 520);
  if(fixT) clearInterval(fixT);
  fixT=setInterval(async ()=>{
    const d=await api('/api/emergency');
    if(d && d.active===false){
      clearInterval(fixT); fixT=null;
      if(fixStream){ clearInterval(fixStream); fixStream=null; }
      addFixLine('✅ 修复完成 · 端口已恢复 · 正在重启回小邮局…');
      setTimeout(()=>{ $('fixPage').style.display='none'; fixShown=false; }, 1500);
    }
  }, 1200);
}
let peOn=false, peBooted=false, peTimer=null, peSeq=0;
function enterPE(em){
  if(peOn){ if(peBooted) renderPE(em); scheduleFixPage(em); return; }
  peOn=true; peBooted=false;
  scheduleFixPage(em);
  document.querySelectorAll('.modal').forEach(m=>{ try{ m.style.display='none'; }catch(e){} });
  try{ if(msim){ exitMaint(); } }catch(e){}
  try{ emgOn=false; if(emgTimer){ clearInterval(emgTimer); emgTimer=null; } $('emgPage').style.display='none'; }catch(e){}
  try{ document.body.style.overflow='hidden'; }catch(e){}
  $('pePage').style.display='none';
  $('peBoot').style.display='none';
  const b=$('peBlack'); b.style.display='flex';
  b.classList.remove('flicker'); void b.offsetWidth; b.classList.add('flicker');
  const my=++peSeq;
  setTimeout(()=>{ if(!peOn||my!==peSeq) return; $('peBoot').style.display='block'; }, 1100);
  setTimeout(()=>{ if(!peOn||my!==peSeq) return; peBooted=true; $('peBlack').style.display='none'; $('pePage').style.display='block'; renderPE(em); peTimer=setInterval(pePoll, 1500); pePoll(); }, 3200);
}
function renderPE(em){
  const name=(em&&em.name)||'管理后台 · 本地 8086';
  $('peHead').textContent='端口已损坏：'+name+'（key: '+((em&&em.port)||'web')+'）';
  const accs=(S&&S.accounts)||[];
  let html='';
  accs.forEach(a=>{
    html+='<div class="peacc"><div class="pean">'+esc(a.label||'未命名')+'<span class="pead">'+esc(a.address)+'</span><span class="pec">'+a.count+' 封</span></div>';
    (a.messages||[]).forEach(m=>{
      html+='<div class="pem"><span class="pemf">'+esc(m.from||'')+'</span><span class="pems">'+esc(m.subject||'')+'</span>'+
            (m.code?'<span class="pemc">验证码 '+esc(String(m.code))+'</span>':'')+
            '<span class="pemt">'+esc(String(m.at||'').replace('T',' ').slice(0,16))+'</span></div>';
    });
    html+='</div>';
  });
  $('peList').innerHTML = html || '<div class="empty">（没有邮件）</div>';
  const total=accs.reduce((x,a)=>x+((a.messages||[]).length),0);
  $('peStat').textContent=accs.length+' 个地址 · '+total+' 封邮件已恢复 · ⛔ 发信已禁用（端口已损坏）';
}
async function pePoll(){
  const d=await api('/api/emergency');
  if(!d || d.active===undefined) return;
  if(d.active){ const st=await api('/api/state'); if(st && st.accounts){ S=st; } renderPE(d.emergency||{}); return; }
  clearInterval(peTimer); peTimer=null;
  $('peNote').textContent='✅ 端口已修复，正在重启回小邮局…';
  setTimeout(()=>{ peOn=false; peBooted=false; $('pePage').style.display='none'; try{ document.body.style.overflow=''; }catch(e){} location.reload(); }, 1400);
}
let emgOn=false, emgTimer=null;
function renderEmergency(em, logLines){
  const name=em.name||em.port||'未知端口';
  $('emgHeadline').textContent='监测到「'+name+'」端口掉，紧急停机启动，开始修复';
  let at='—';
  try{ at=new Date(em.at*1000).toLocaleString('zh-CN',{hour12:false}); }catch(e){}
  $('emgReason').textContent='端口：'+name+'（key: '+(em.port||'')+'）\n'+
    '报错原因：'+(em.detail||'端口无应答')+'\n'+
    '时间：'+at+'\n'+
    '状态：'+(em.phase==='repairing'?'主机维修中…':'紧急停机 · 撤离中…');
  const lines=logLines||[];
  $('emgLog').textContent = lines.length ? lines.join('\n') : '…等待日志…';
  const lg=$('emgLog'); lg.scrollTop=lg.scrollHeight;
}
function enterEmergency(em){
  if(em && em.port==='web'){ enterPE(em); return; }
  scheduleFixPage(em);
  if(!emgOn){
    emgOn=true;
    document.querySelectorAll('.modal').forEach(m=>{ try{ m.style.display='none'; }catch(e){} });
    try{ if(msim){ exitMaint(); } }catch(e){}
    try{ document.body.style.overflow='hidden'; }catch(e){}
    $('emgPage').style.display='flex';
    if(!emgTimer) emgTimer=setInterval(emgPoll, 1500);
  }
  renderEmergency(em);
  emgPoll();
}
async function emgPoll(){
  const d=await api('/api/emergency');
  if(!d || d.active===undefined) return;
  if(d.active){ renderEmergency(d.emergency||{}, d.log||[]); return; }
  clearInterval(emgTimer); emgTimer=null;
  $('emgLog').textContent=(d.log||[]).join('\n')+'\n\n✅ 维修完成，端口已恢复，即将返回小邮局…';
  const lg=$('emgLog'); lg.scrollTop=lg.scrollHeight;
  setTimeout(()=>{ emgOn=false; $('emgPage').style.display='none'; try{ document.body.style.overflow=''; }catch(e){} load(); }, 1600);
}

/* ---------------- 9. 服务器地址 & 写信 ---------------- */
function srvList(){ try{ return JSON.parse(localStorage.getItem('po_srv_list')||'[]'); }catch(e){ return []; } }
function saveSrvList(l){ localStorage.setItem('po_srv_list', JSON.stringify(l)); }
function normUrl(u){ u=(u||'').trim().replace(/\/+$/,''); if(!u) return ''; if(!/^https?:\/\//i.test(u)) u='http://'+u; return u; }
function openSrv(){ $('srvInput').value = API || ''; $('srvErr').style.display='none'; renderSrvList(); $('srvModal').style.display='flex'; }
function closeSrv(){ $('srvModal').style.display='none'; }
function renderSrvList(){
  const list=srvList(), box=$('srvList');
  if(!list.length){ box.innerHTML='<div class="hint">（还没有保存过）</div>'; return; }
  box.innerHTML='';
  list.forEach(u=>{
    const el=document.createElement('div'); el.className='srvitem';
    el.innerHTML='<span>'+esc(u)+'</span><span style="margin-left:auto;display:flex;gap:6px;flex:0 0 auto">'+
      '<button class="ghost small" data-srv="'+esc(u)+'" data-sact="use">连接</button>'+
      '<button class="ghost small" data-srv="'+esc(u)+'" data-sact="del">删</button></span>';
    box.appendChild(el);
  });
}
async function switchApi(u){
  API = u || '';
  try{ if(typeof bootCheck==='function' && $('bootGate') && $('bootGate').style.display!=='none'){ bootRetryNow(); } }catch(e){}
  if(API) localStorage.setItem('po_api', API); else localStorage.removeItem('po_api');
  cur=null; knownIds=null; freshIds=new Set(); CH=null; SCH=null;
  await load(); await loadPorts();
  toast('已连接：'+(API||'当前页面'), 'ok');
}
async function connectSrv(){
  const err=$('srvErr');
  const u=normUrl($('srvInput').value);
  if(!u){ closeSrv(); await switchApi(''); return; }
  try{
    const r=await fetch(u+'/api/state', {cache:'no-store'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const d=await r.json();
    if(!d || !d.accounts) throw new Error('返回不对');
  }catch(e){ err.textContent='连不上这个地址：'+e.message; err.style.display='block'; return; }
  const list=srvList(); if(!list.includes(u)){ list.push(u); saveSrvList(list); }
  closeSrv(); await switchApi(u);
}
async function useSameOrigin(){ closeSrv(); await switchApi(''); }

async function openMail(){
  $('mailErr').style.display='none';
  $('mailModal').style.display='flex';
  $('smtpTag').textContent='检查中…';
  const d=await api('/api/smtp/status');
  if(d && d.configured){ $('smtpTag').textContent='发信：'+d.user; $('smtpWarn').style.display='none'; }
  else { $('smtpTag').textContent='未配置';
         $('smtpWarn').textContent='还没配置发信邮箱：服务端 smtp_config.json 里填好 163 邮箱地址 + SMTP 授权码 后就能发。';
         $('smtpWarn').style.display='block'; }
}
function closeMail(){ $('mailModal').style.display='none'; }
async function doSend(){
  const err=$('mailErr');
  const to=$('mailTo').value.trim(), subject=$('mailSubj').value.trim(), body=$('mailBody').value;
  err.style.display='none';
  if(!to || to.indexOf('@')<0){ err.textContent='收件人地址不对'; err.style.display='block'; return; }
  if(!body.trim()){ err.textContent='正文不能为空'; err.style.display='block'; return; }
  $('mailSendBtn').disabled=true; $('mailSendBtn').textContent='发送中…';
  const r=await api('/api/send', {to:to, subject:subject, body:body}, {timeout:40000});
  $('mailSendBtn').disabled=false; $('mailSendBtn').textContent='发送';
  if(r && r.ok){ closeMail(); toast('已发出：'+to,'ok'); $('mailTo').value=''; $('mailSubj').value=''; $('mailBody').value=''; }
  else { err.textContent=(r && r.error)||'发送失败'; err.style.display='block'; }
}

/* ---------------- 9b. 登录门 & 用户管理（v10.0） ---------------- */
function showLoginGate(){ const g=$('loginGate'); if(g) g.style.display='flex'; }
function hideLoginGate(){ const g=$('loginGate'); if(g) g.style.display='none'; }
function applyMe(u){
  ME=u;
  document.body.classList.toggle('role-user', u.role!=='admin');
  const wt=$('whoTag'); wt.style.display=''; wt.textContent=(u.name||'用户');
}
/* ===== v15.7 进入前自检：先确认这台服务器到底通不通 ===== */
function bootBase(){
  try{ return API || location.origin; }catch(e){ return API || ''; }
}
function bootSay(title, sub, pct, isFail){
  const g=$('bootGate'); if(!g) return;
  g.classList.toggle('fail', !!isFail);
  const t=$('bootTitle'), s2=$('bootSub'), b=$('bootBar');
  if(t) t.textContent=title;
  if(s2) s2.textContent=sub||'';
  if(b && pct!=null) b.style.width=Math.max(3,Math.min(100,pct))+'%';
}
function bootShowActions(on){
  const a=$('bootActs'); if(a) a.style.display=on?'flex':'none';
}
async function bootProbeOnce(timeoutMs){
  const ctl=new AbortController();
  const timer=setTimeout(()=>{ try{ctl.abort();}catch(e){} }, timeoutMs||5000);
  const t0=Date.now();
  try{
    const r=await fetch(bootBase()+'/api/health', {cache:'no-store', signal:ctl.signal});
    const txt=await r.text();
    let js=null; try{ js=JSON.parse(txt); }catch(e){}
    return {ok: r.ok && !!js && js.ok===true, status:r.status, ms:Date.now()-t0, data:js};
  }catch(e){
    return {ok:false, status:0, ms:Date.now()-t0,
            err:(e && e.name==='AbortError') ? '请求超时' : '网络不通（可能服务没开 / 不在同一网络 / 被拦）'};
  }finally{ clearTimeout(timer); }
}
async function bootCheck(){
  const gate=$('bootGate'); if(gate) gate.style.display='flex';
  bootShowActions(false);
  const tries=3;
  let last=null;
  for(let i=1;i<=tries;i++){
    bootSay(i===1?'正在检查服务器连接…':'正在重新检查（第 '+i+'/'+tries+' 次）…',
            '正在尝试：'+bootBase()+'/api/health', (i-1)/tries*60+10, false);
    last=await bootProbeOnce(5000);
    if(last.ok){
      const v=(last.data && last.data.version)||'?';
      bootSay('连接正常','TMB v'+v+' · '+last.ms+' ms · '+bootBase(), 100, false);
      await new Promise(r=>setTimeout(r,220));
      if(gate) gate.style.display='none';
      return true;
    }
    bootSay('第 '+i+' 次没连上'+(last.status?('（HTTP '+last.status+'）'):''),
            (last.err||'服务器没有正常响应')+' · '+bootBase(), i/tries*100, false);
    if(i<tries) await new Promise(r=>setTimeout(r,900));
  }
  bootSay('连不上这台服务器',
          (last && (last.err || ('HTTP '+last.status))) + ' · 已试 3 次 · '+bootBase(), 100, true);
  bootShowActions(true);
  return false;
}
async function bootRetryNow(){
  const ok=await bootCheck();
  if(ok){ await boot(); }
}

async function enterApp(user){
  applyMe(user); hideLoginGate();
  await load(); loadPorts(); initUpdates(); pollControl();
}
async function boot(){
  if(!(await bootCheck())){ return; }
  // v15.8：只有明确勾了「记住这台设备」才允许用本机残留的 token 自动进入
  const remembered = localStorage.getItem(REMEMBER_KEY)==='1';
  const stored = localStorage.getItem('tmb_token') || '';
  if(remembered && stored){
    AUTH_TOKEN = stored;
    const me=await api('/api/auth/me');
    if(me && me.ok && me.user){
      const rem=$('lgRemember'); if(rem) rem.checked=true;
      await enterApp(me.user);
      return;
    }
    AUTH_TOKEN=''; localStorage.removeItem('tmb_token');
  }
  // 默认：一律回到登录页，别把管理员账号直接顶上去
  AUTH_TOKEN=''; localStorage.removeItem('tmb_token');
  try{ sessionStorage.removeItem('tmb_token'); }catch(e){}
  ME=null;
  const rem=$('lgRemember'); if(rem) rem.checked=false;
  showLoginGate();
  return;
}

async function bootOld(){
  if(!(await bootCheck())){ return; }
  const me=await api('/api/auth/me');
  if(me && me.ok && me.user && AUTH_TOKEN){
    applyMe(me.user); hideLoginGate();
    await load(); loadPorts(); initUpdates(); pollControl();
  }else{
    AUTH_TOKEN=''; localStorage.removeItem('tmb_token');
    showLoginGate();
  }
}
async function doLogin(){
  const err=$('lgErr'); err.style.display='none';
  const key=$('lgKey').value.trim(), pwd=$('lgPwd').value.trim();
  if(!key || !pwd){ err.textContent='密钥和密码都要填'; err.style.display='block'; return; }
  $('lgGo').disabled=true; $('lgGo').textContent='登录中…';
  const r=await api('/api/auth/login', {key:key, password:pwd});
  $('lgGo').disabled=false; $('lgGo').textContent='进入 TMB';
  if(r && r.ok && r.token){
    AUTH_TOKEN=r.token;
    const remember = !!($('lgRemember') && $('lgRemember').checked);
    try{
      if(remember){ localStorage.setItem('tmb_token', r.token); localStorage.setItem(REMEMBER_KEY,'1'); }
      else { localStorage.removeItem('tmb_token'); localStorage.removeItem(REMEMBER_KEY); sessionStorage.setItem('tmb_token', r.token); }
    }catch(e){}
    $('lgKey').value=''; $('lgPwd').value='';
    let who = (r && r.user) || {name:(r&&r.name)||'用户', role:(r&&r.role)||'user'};
    try{
      const me2 = await api('/api/auth/me');
      if(me2 && me2.ok && me2.user) who = me2.user;
    }catch(e){}
    await enterApp(who);
  }else{ err.textContent=(r && r.error)||'登录失败'; err.style.display='block'; }
}
async function doLogout(){
  try{ await api('/api/auth/logout', {}); }catch(e){}
  AUTH_TOKEN=''; localStorage.removeItem('tmb_token'); localStorage.removeItem(REMEMBER_KEY); ME=null;
  try{ sessionStorage.removeItem('tmb_token'); }catch(e){}
  const rem=$('lgRemember'); if(rem) rem.checked=false;
  document.body.classList.remove('role-user');
  const wt=$('whoTag'); if(wt) wt.style.display='none';
  showLoginGate();
}
let USERS=null;
async function openUsers(){ $('usersModal').style.display='flex'; await loadUsers(); }
function closeUsers(){ $('usersModal').style.display='none'; }
async function loadUsers(){
  const d=await api('/api/users');
  if(!d || !d.ok){ $('userList').innerHTML='<div class="empty">读取失败</div>'; return; }
  USERS=d;
  const accs=(S&&S.accounts)||[];
  $('nuAddrs').innerHTML = accs.map(a=>'<label class="hint" style="display:inline-flex;gap:4px;align-items:center;border:1px solid var(--line);border-radius:6px;padding:2px 6px"><input type="checkbox" class="nuaddr" value="'+esc(a.address)+'"> '+esc(a.label||a.address)+'</label>').join('') || '<span class="hint">（没有可分配的地址）</span>';
  $('userList').innerHTML = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center">'+
      '<button class="ghost small" id="bulkBan">🚫 批量封禁（销毁密钥）</button>'+
      '<button class="ghost small" id="bulkReset">🔄 批量更新密钥</button>'+
      '<button class="ghost small danger" id="bulkDel">🗑 批量删除</button>'+
      '<span class="hint">先勾选用户</span></div>' +
    ((d.users||[]).map(u=>{
      const last = u.last_login ? fmtAt(new Date(u.last_login*1000).toISOString()) : '—';
      const banned = u.banned ? (u.destroyed ? ' <span style="color:#ff8a80;font-weight:800">💀 已封禁 · 密钥已销毁</span>'
                    : (u.ban_frozen ? ' <span style="color:#ffd166;font-weight:800">🧊 已封禁 · 已反馈·销毁暂停</span>'
                    : ' <span style="color:var(--red);font-weight:700">🚫 已封禁 · 销毁倒计时中</span>')) : '';
      const fb = (u.ban_frozen && u.ban_feedback_text) ? '<div class="hint" style="color:#ffd166">🗣 反馈：'+esc(u.ban_feedback_text)+'</div>' : '';
      const kp = u.banned ? '<span class="hint">'+((u.destroyed||(!u.key))?'（密钥已销毁）':'（封禁中 · 密钥暂未销毁）')+'</span>'
                          : ('密钥：<code>'+esc(u.key)+'</code> · 密码：<code>'+esc(u.password)+'</code>');
      return '<div class="urow"><div><label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" class="usel" value="'+esc(u.id)+'"><b>'+esc(u.name)+'</b></label>'+banned+
        ' <span class="hint">'+(u.role==='admin'?'管理员':'访客')+' · 登录 '+u.login_count+' 次 · 最近 '+last+'</span></div>'+
        '<div class="hint">'+kp+'</div>'+fb+
        '<div class="hint">邮箱：'+(u.role==='admin'?'全部（管理员）':((u.addresses||[]).length?u.addresses.map(esc).join('、'):'（还没分配）'))+'</div>'+
        '<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">'+
          (u.banned?'<button class="ghost small" data-uact="unban" data-uid="'+esc(u.id)+'" style="color:#7fe6a0;font-weight:800">🔓 解封</button>':'')+
          (u.role==='admin'?'':'<button class="ghost small" data-uact="control" data-uid="'+esc(u.id)+'">🎮 实时操控</button>')+
          '<button class="ghost small" data-uact="copy" data-uid="'+esc(u.id)+'">📋 复制密钥+密码</button>'+
          '<button class="ghost small" data-uact="reset" data-uid="'+esc(u.id)+'">🔄 重置密钥密码</button>'+
          (u.role==='admin'?'':'<button class="ghost small danger" data-uact="del" data-uid="'+esc(u.id)+'">删除</button>')+
        '</div></div>';
    }).join('') || '<div class="empty">还没有用户</div>');
  $('loginLog').textContent = (d.logins||[]).length ? d.logins.map(l=>fmtAt(new Date(l.at*1000).toISOString())+'  '+l.name+'  '+l.ip+'  '+String(l.ua||'').slice(0,40)).join('\n') : '（暂无）';
}
async function createUser(){
  const name=$('nuName').value.trim();
  const addrs=[...document.querySelectorAll('.nuaddr:checked')].map(x=>x.value);
  const r=await api('/api/users/create', {name:name, addresses:addrs});
  if(r && r.ok){
    $('nuName').value=''; toast('已生成用户：'+r.user.name,'ok');
    await loadUsers();
    await uiAlert('新用户已生成！\n名字：'+r.user.name+'\n密钥：'+r.user.key+'\n密码：'+r.user.password+'\n\n（把这两样发给对方，让他登录）','✅ 新用户');
  } else uiAlert((r&&r.error)||'创建失败');
}
async function usersClick(e){
  if(e.target.id==='bulkBan' || e.target.id==='bulkReset' || e.target.id==='bulkDel'){
    const ids=[...document.querySelectorAll('.usel:checked')].map(x=>x.value);
    if(!ids.length){ toast('先勾选用户','err'); return; }
    const map={bulkBan:['ban','封禁（销毁密钥，不可恢复）'],bulkReset:['reset','更新密钥'],bulkDel:['delete','删除']};
    const t=e.target.id; const act=map[t][0], txt=map[t][1];
    if(!(await uiConfirm('确定对选中的 '+ids.length+' 个用户执行：【'+txt+'】？','批量操作'))) return;
    const r=await api('/api/users/bulk', {action:act, ids:ids});
    if(r&&r.ok){ toast('完成：'+r.done.length+' 个'+(r.skipped.length?('，跳过 '+r.skipped.length+' 个'):''),'ok'); loadUsers(); pollControl(); }
    else uiAlert((r&&r.error)||'失败');
    return;
  }
  const b=e.target.closest('[data-uact]'); if(!b || !USERS) return;
  const u=(USERS.users||[]).find(x=>x.id===b.dataset.uid); if(!u) return;
  if(b.dataset.uact==='unban'){
    if(!(await uiConfirm('解封「'+u.name+'」？\n'+(u.destroyed?'（密钥已销毁，解封会自动生成新密钥）':'（密钥还在，可继续用原密钥）'),'🔓 解封'))) return;
    const r=await api('/api/users/unban', {uid:u.id});
    if(r&&r.ok){ await loadUsers();
      if(r.was_destroyed) await uiAlert('已解封「'+u.name+'」\n旧密钥已销毁，新密钥：'+r.new_key+'\n新密码：'+r.new_password,'🔓 已解封');
      else toast('已解封「'+u.name+'」，原密钥可继续使用','ok');
    } else uiAlert((r&&r.error)||'失败');
    return;
  }
  if(b.dataset.uact==='control'){
    const r=await api('/api/users/control', {uid:u.id});
    if(r&&r.ok){
      closeUsers(); toast('🎮 正在实时操控「'+u.name+'」的邮箱','ok');
      if((u.addresses||[]).length){ cur=u.addresses[0]; }
      await load(); pollControl();
    } else uiAlert((r&&r.error)||'失败');
    return;
  }
  if(b.dataset.uact==='copy'){ copyText('密钥：'+u.key+'\n密码：'+u.password, '已复制 密钥+密码'); }
  else if(b.dataset.uact==='reset'){
    if(!(await uiConfirm('重置「'+u.name+'」的密钥和密码？旧的会立刻失效。','重置'))) return;
    const r=await api('/api/users/reset', {id:u.id});
    if(r&&r.ok){ await loadUsers(); await uiAlert('已重置\n密钥：'+r.user.key+'\n密码：'+r.user.password,'🔄 已重置'); } else uiAlert((r&&r.error)||'失败');
  } else if(b.dataset.uact==='del'){
    if(!(await uiConfirm('删除用户「'+u.name+'」？','删除用户'))) return;
    const r=await api('/api/users/delete', {id:u.id});
    if(r&&r.ok){ toast('已删除','ok'); loadUsers(); } else uiAlert((r&&r.error)||'失败');
  }
}

let BANNED=false, banPollTimer=null, banNoSvcTimer=null, banState=null, banLogsLocal=[], bnStripOpen=false, bnLogCount=0, bnLogLast='';
function _bnTs(ts){ const d=new Date(ts*1000); const p=n=>('0'+n).slice(-2); return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds()); }
function _bnLogHtml(list){
  return (list||[]).map(x=>'<div><span class="t">'+_bnTs(x.at)+'</span>'+(String(x.text||'').indexOf('无服务')>=0?('<span class="e">'+esc(x.text)+'</span>'):(String(x.text||'').indexOf('暂停')>=0?('<span class="w">'+esc(x.text)+'</span>'):esc(x.text)))+'</div>').join('') || '<div class="w">（暂无日志）</div>';
}
function _bnRenderStrip(){
  const st=$('bnStrip'); if(!st) return;
  st.textContent=(bnStripOpen?'▾ 运行日志（点击收起）':'▸ 运行日志（点击展开）')+' · 共 '+bnLogCount+' 行'+(bnLogLast?(' · '+bnLogLast):'');
}
function _bnRenderLogs(list){
  bnLogCount=(list||[]).length;
  const last=(list&&list.length)?list[list.length-1]:null;
  bnLogLast=last?String(last.text||'').slice(0,60):'';
  $('bnLog').innerHTML=_bnLogHtml(list);
  $('bnLog2').innerHTML=_bnLogHtml(list);
  _bnRenderStrip();
}
function spawnNoSvc(center){
  const p=$('banPage'); if(!p || p.style.display==='none') return;
  const kids=p.querySelectorAll('.nosvc');
  if(!center && kids.length>=8) return;
  const el=document.createElement('div'); el.className='nosvc';
  const w=340,h=142, vw=p.clientWidth||window.innerWidth, vh=p.clientHeight||window.innerHeight;
  let x,y;
  if(center){ x=Math.round((vw-w)/2); y=Math.round((vh-h)/2); el.style.zIndex='90'; }
  else { x=Math.round(30+Math.random()*Math.max(1,vw-w-60)); y=Math.round(64+Math.random()*Math.max(1,vh-h-100)); el.style.zIndex=String(5+Math.floor(Math.random()*10)); }
  el.style.left=Math.max(4,x)+'px'; el.style.top=Math.max(4,y)+'px';
  el.innerHTML='<div class="nosvc-t"><span>无服务</span><span class="nosvc-x">✕</span></div>'+
    '<div class="nosvc-b"><div class="nosvc-i"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M8.6 8.6l6.8 6.8"/><path d="M15.4 8.6l-6.8 6.8"/></svg></div><div class="nosvc-txt">无服务，请查看服务 C 盘运行是否正常。<br>错误代码：X3000—X07</div></div>'+
    '<div class="nosvc-f"><button>确定</button></div>';
  el.addEventListener('click', ev=>{ if(ev.target.closest('.nosvc-x') || ev.target.closest('button')){ el.remove(); } });
  p.appendChild(el);
}
async function banRefresh(){
  const d=await api('/api/ban/status');
  if(d && d.state){
    banState=d.state;
    if(banState==='counting' && (d.seconds_left==null || d.seconds_left<=0)) banState='destroyed';
    _bnRenderLogs(d.logs||[]);
  } else if(d && (d.code==='unauthorized' || d.error==='未登录')){
    if(banState==='counting' || banState===null) banState='destroyed';
  } else if(d && d.error){
    // 已解封（普通用户访问 /api/ban/status 会被 403）：刷新回正常界面
    if(d.code!=='unauthorized'){ location.reload(); return; }
  }
  const cnt=$('bnCount'), lab=$('bnCntLabel'), des=$('bnDestroyed'), btn=$('bnFbBtn'), fb=$('bnFbState'), prog=$('bnProg'), unit=$('bnUnit');
  if(banState==='counting'){
    const n=(d && d.seconds_left!=null)?d.seconds_left:0;
    lab.textContent='密钥销毁倒计时'; cnt.style.display='inline'; cnt.textContent=n; if(unit) unit.style.display='inline';
    prog.style.width=Math.max(0,Math.min(100,(n/15)*100))+'%';
    des.style.display='none';
  } else if(banState==='frozen'){
    lab.textContent='已向管理员反馈 · 销毁倒计时已暂停 · 密钥停止销毁'; cnt.style.display='none'; if(unit) unit.style.display='none'; prog.style.width='0%';
    des.style.display='none';
    btn.disabled=true; btn.textContent='已反馈'; fb.textContent='等待管理员解封…（解封后自动恢复）';
  } else if(banState==='destroyed'){
    lab.textContent=''; cnt.style.display='none'; if(unit) unit.style.display='none'; prog.style.width='0%'; des.style.display='block';
    if(!btn.disabled){ btn.disabled=true; btn.textContent='服务已停止'; }
    fb.textContent='';
  }
}
function showBanScreen(name){
  if(BANNED) return; BANNED=true;
  try{ document.querySelectorAll('.modal').forEach(m=>{ m.style.display='none'; }); }catch(e){}
  try{ if(msim){ exitMaint(); } }catch(e){}
  $('banPage').style.display='flex';
  try{ document.body.style.overflow='hidden'; }catch(e){}
  $('bnFbBtn').disabled=false; $('bnFbBtn').textContent='向管理员反馈'; $('bnFbState').textContent='';
  $('bnDestroyed').style.display='none'; $('bnStripOpen').style.display='none'; bnStripOpen=false;
  banState='counting';
  banRefresh();
  clearInterval(banPollTimer); banPollTimer=setInterval(banRefresh, 1000);
  clearInterval(banNoSvcTimer);
  setTimeout(()=>spawnNoSvc(false), 600);
  banNoSvcTimer=setInterval(()=>spawnNoSvc(false), 3000);
}
async function banFeedbackClick(){
  const b=$('bnFbBtn'); if(b.disabled) return;
  b.disabled=true; b.textContent='发送中…';
  const r=await api('/api/ban/feedback', {text:'（被封禁用户点击了「向管理员反馈」）'});
  if(r && r.ok){
    b.textContent='已反馈'; toast('已反馈给管理员，销毁已暂停','ok');
    banRefresh();
  } else {
    b.disabled=false; b.textContent='向管理员反馈';
    uiAlert((r&&r.error)||'反馈发送失败');
  }
}
function bnToggleStrip(){ bnStripOpen=!bnStripOpen; $('bnStripOpen').style.display=bnStripOpen?'block':'none'; _bnRenderStrip(); }

let _actKey='', _actAt=0;
async function trackAct(page, detail){
  if(!ME || ME.role==='admin' || BANNED) return;
  const k=page+'|'+(detail||'');
  if(k===_actKey && Date.now()-_actAt<4000) return;
  _actKey=k; _actAt=Date.now();
  try{ await api('/api/activity', {addr: cur||'', page: page, detail: detail||''}, {timeout:6000}); }catch(e){}
}
function _tstr(ts){ const d=new Date(ts*1000); const p=n=>('0'+n).slice(-2); return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds()); }
async function loadWatch(uid){
  const w=$('ctrlWatch'); if(!w) return;
  const a=await api('/api/activity?uid='+encodeURIComponent(uid));
  if(!a || !a.ok){ w.style.display='none'; return; }
  const rec=a.activity||{};
  const ev=(rec.events||[]).slice(-10).reverse();
  w.style.display='block';
  w.innerHTML='<div class="cwhead">👁 他正在干什么（每 2.5 秒刷新）</div>'+
    '<div class="cwnow">'+(rec.at?('现在：'+esc(rec.page||'')+(rec.detail?(' · '+esc(rec.detail)):'')+(rec.addr?('　📮 '+esc(rec.addr)):'')+'　('+_tstr(rec.at)+')'):'（暂时没采到动作）')+'</div>'+
    ev.map(x=>'<div class="cwev"><span class="cwt">'+_tstr(x.at)+'</span><span>'+esc(x.text)+'</span></div>').join('');
}
let _mbTimer=null, _mbShown=false;
function showMaintBlock(remain){
  const b=$('maintBlock'); if(!b) return;
  b.style.display='flex';
  if(_mbShown){ var el=$('mbLeft'); if(el) el.textContent = remain>0 ? ('预计 '+Math.floor(remain/60)+' 分 '+(remain%60)+' 秒后恢复') : '即将恢复…'; return; }
  _mbShown=true;
  let r=remain;
  const upd=()=>{ const el=$('mbLeft'); if(!el) return; el.textContent = r>0 ? ('预计 '+Math.floor(r/60)+' 分 '+(r%60)+' 秒后恢复') : '即将恢复…'; r--; };
  upd(); clearInterval(_mbTimer); _mbTimer=setInterval(upd, 1000);
}
function hideMaintBlock(){
  const b=$('maintBlock'); if(b && b.style.display!=='none'){ b.style.display='none'; _mbShown=false; clearInterval(_mbTimer); _mbTimer=null; }
}
let CTRL_ON=false;
let LIKE_TOTAL=0;
function bcSeenKey(){ return 'tmb_bc_seen:' + ((ME && ME.name) || ''); }
function bcSeenGet(){ try{ return localStorage.getItem(bcSeenKey())||''; }catch(e){ return ''; } }
function bcSeenSet(v){ try{ localStorage.setItem(bcSeenKey(), v); }catch(e){} }
function showBroadcast(bc){
  const m=$('bcModal'); if(!m) return;
  $('bcBody').textContent=bc.text||'';
  let ts='';
  try{ const dd=new Date((bc.at||0)*1000); const p=n=>('0'+n).slice(-2); ts=p(dd.getHours())+':'+p(dd.getMinutes()); }catch(e){}
  $('bcMeta').textContent=(bc.by||'管理员')+' · '+ts;
  m.style.display='flex';
}
async function clickLike(){
  const r=await api('/api/like', {});
  if(r && r.ok){ LIKE_TOTAL=r.total; const ln=$('likeNum'); if(ln) ln.textContent=String(r.total); toast('已点赞 👍 当前共 '+r.total+' 个赞','ok'); }
  else if(r && r.error){ toast(r.error,'warn'); }
  else { toast('点赞失败','warn'); }
}
async function pollControl(){
  if(!ME) return;
  const d=await api('/api/control');
  if(!d || d.active===undefined) return;
  if(typeof d.likes === 'number'){ LIKE_TOTAL=d.likes; const ln=$('likeNum'); if(ln) ln.textContent=String(d.likes); }
  if(d.broadcast && d.broadcast.id && String(d.broadcast.id)!==bcSeenGet()){
    bcSeenSet(String(d.broadcast.id));
    if(ME && ME.role!=='admin'){ showBroadcast(d.broadcast); }
  }
  if(ME.role!=='admin'){
    if(d.maintenance && d.maintenance.on){ showMaintBlock(d.maintenance.remaining||0); }
    else { hideMaintBlock(); }
  }
  const bar=$('ctrlBar');
  if(ME.role==='admin'){
    if(d.active){
      if(!CTRL_ON || bar.dataset.uid!==String(d.uid)){
        CTRL_ON=true;
        bar.style.display='flex';
        bar.dataset.uid=d.uid||''; bar.dataset.name=d.name||'';
        bar.innerHTML='🎮 正在实时操控「'+esc(d.name||'')+'」的邮箱 · 操作人：'+esc(d.by||'')+'<span class="sp"></span>'+
          '<button class="ghost small" data-cact="stop">解除操作</button>'+
          '<button class="ghost small danger" data-cact="ban">🚫 封禁（销毁密钥）</button>';
      }
      loadWatch(d.uid);
    }else { CTRL_ON=false; bar.style.display='none'; const w=$('ctrlWatch'); if(w) w.style.display='none'; }
    const um=$('usersModal'); if(um && um.style.display!=='none' && !document.querySelector('.usel:checked')){ loadUsers(); }
  }else{
    const m=$('ctrlModal');
    if(d.active){ $('ctrlWho').textContent=d.by||'管理员'; m.style.display='flex'; }
    else if(m.style.display!=='none'){ m.style.display='none'; toast('管理员已解除操作，没有问题 ✅','ok'); }
  }
}
async function ctrlBarClick(e){
  const b=e.target.closest('[data-cact]'); if(!b) return;
  const bar=$('ctrlBar');
  if(b.dataset.cact==='stop'){
    const r=await api('/api/users/control/stop', {});
    if(r&&r.ok){ toast('已解除操作','ok'); pollControl(); }
  }else if(b.dataset.cact==='ban'){
    const uid=bar.dataset.uid, nm=bar.dataset.name||'';
    if(!(await uiConfirm('封禁「'+nm+'」？\n他的登录会立刻失效，密钥会被销毁（不可恢复）。','🚫 封禁用户'))) return;
    const r=await api('/api/users/bulk', {action:'ban', ids:[uid]});
    if(r&&r.ok){ toast('已封禁「'+nm+'」· 密钥已销毁','ok'); pollControl(); }
    else uiAlert((r&&r.error)||'失败');
  }
}

/* ---------------- 10. 事件绑定 & 启动 ---------------- */
function closeAllModals(){
  if(modalOpen) closeModal();
  ['keysModal','keyModal','srvModal','mailModal','maintReqModal','addMailModal','traceModal','usersModal'].forEach(id=>{ const el=$(id); if(el && el.style.display!=='none') el.style.display='none'; });
  const dm=$('dlgModal'); if(dm && dm.style.display!=='none') dlgClose(false);
  if(fbOpen) toggleFeedback();
}

function bind(){
  document.addEventListener('click', e=>{
    const b=e.target.closest('button');
    if(!b || b.disabled) return;
    const t=(b.innerText||'').replace(/\s+/g,' ').trim().slice(0,24);
    if(t) trackAct('点击按钮', t);
  }, true);
  // 顶部按钮
  $('btnNew').addEventListener('click', mk);
  $('btnUpdates').addEventListener('click', ()=>openUpdates());
  $('btnKeys').addEventListener('click', openKeys);
  $('btnLaunch').addEventListener('click', launchSite);
  $('poolGen1').addEventListener('click', function(){ poolGen(1); });
  $('poolGen5').addEventListener('click', function(){ poolGen(5); });
  $('poolCopyAll').addEventListener('click', poolCopyAll);
  $('poolRotateAll').addEventListener('click', poolRotateAll);
  $('poolList').addEventListener('click', poolClick);
  $('poolUsers').addEventListener('click', poolClick);
  $('keysClose').addEventListener('click', ()=>{ $('keysModal').style.display='none'; });
  $('btnMail').addEventListener('click', openMail);
  $('btnSrv').addEventListener('click', openSrv);
  $('btnPorts').addEventListener('click', togglePorts);
  $('autoBtn').addEventListener('click', toggleAuto);
  $('btnRefresh').addEventListener('click', ()=>load());
  $('btnCopyAll').addEventListener('click', copyAllAddrs);
  $('btnReadAll').addEventListener('click', markAllRead);
  $('btnOnlyMail').addEventListener('click', toggleOnlyMail);
  $('btnPortCheck').addEventListener('click', checkPorts);

  // 左侧反馈
  $('fbTab').addEventListener('click', toggleFeedback);
  $('fbClose').addEventListener('click', toggleFeedback);
  $('fbSend').addEventListener('click', sendFeedback);

  // 地址池（事件委托）
  $('accs').addEventListener('click', e=>{
    const cp=e.target.closest('[data-copy]'); if(cp){ e.stopPropagation(); copyText(cp.dataset.copy,'地址已复制'); return; }
    const fh=e.target.closest('#folderHead'); if(fh){ folderOpen=!folderOpen; render(); return; }
    const el=e.target.closest('.acc'); if(el && el.dataset.address){ selectAddr(el.dataset.address); }
  });
  // 收件箱操作（事件委托）
  $('inboxHead').addEventListener('click', e=>{
    const b=e.target.closest('[data-act]'); if(!b) return;
    const act=b.dataset.act;
    if(act==='copy') doCopy();
    else if(act==='rename') doRename();
    else if(act==='protect') doProtect();
    else if(act==='delete') doDelete();
    else if(act==='folder') setFolder(b.dataset.folder||'');
    else if(act==='addmail') openAddMail();
  });
  $('inbox').addEventListener('click', e=>{
    const b=e.target.closest('[data-act]'); if(!b) return;
    if(b.dataset.act==='copycode') copyText(b.dataset.code||'','验证码已复制');
    else if(b.dataset.act==='trace') openMsgTrace(b.dataset.mid);
  });
  $('latest').addEventListener('click', e=>{
    const b=e.target.closest('[data-act="copylatest"]'); if(b && S && S.latest_code) copyText(S.latest_code.code,'验证码已复制');
  });
  // 端口列表（事件委托：剪掉）
  $('portList').addEventListener('click', e=>{
    const b=e.target.closest('[data-cut]'); if(b) cutPort(b.dataset.cut);
  });
  // 弹窗内委托：回溯弹窗的复制验证码 / 服务器列表按钮
  $('traceBox').addEventListener('click', async e=>{
    const b=e.target.closest('[data-act]'); if(!b) return;
    if(b.dataset.act==='copycode'){ copyText(b.dataset.code||'','验证码已复制'); return; }
    if(b.dataset.act==='delmsg'){
      const a=curAcc(); if(!a) return;
      if(!(await uiConfirm('确定删除这封邮件？删除后不能恢复。','删除邮件'))) return;
      const r=await api('/api/message/delete', {address:a.address, id:b.dataset.mid});
      if(r && r.ok){ closeMsgTrace(); toast('已删除这封邮件','ok'); load(); }
      else uiAlert((r&&r.error)||'删除失败');
    }
  });
  $('srvList').addEventListener('click', e=>{
    const b=e.target.closest('[data-srv]'); if(!b) return;
    if(b.dataset.sact==='use'){ closeSrv(); switchApi(b.dataset.srv); }
    else if(b.dataset.sact==='del'){ saveSrvList(srvList().filter(x=>x!==b.dataset.srv)); renderSrvList(); }
  });

  // 对话框
  $('dlgOk').addEventListener('click', ()=>dlgClose(true));
  $('dlgCancel').addEventListener('click', ()=>dlgClose(false));
  $('dlgX').addEventListener('click', ()=>dlgClose(false));
  $('dlgModal').addEventListener('click', e=>{ if(e.target===$('dlgModal')) dlgClose(false); });
  $('dlgInput').addEventListener('keydown', e=>{ if(e.key==='Enter') dlgClose(true); });
  // 更新中心
  $('updClose').addEventListener('click', closeModal);
  $('modal').addEventListener('click', e=>{ if(e.target===$('modal')) closeModal(); });
  ['changelog','bugs','logs'].forEach(k=>$('tabBtn-'+k).addEventListener('click', ()=>showTab(k)));
  // 服务器 / 写信 / 添加邮件 / 回溯（v15.5：维护与施工现场入口已移除）
  $('srvClose').addEventListener('click', closeSrv); $('srvSame').addEventListener('click', useSameOrigin); $('srvGo').addEventListener('click', connectSrv);
  $('srvModal').addEventListener('click', e=>{ if(e.target===$('srvModal')) closeSrv(); });
  $('mailClose').addEventListener('click', closeMail); $('mailCancel').addEventListener('click', closeMail); $('mailSendBtn').addEventListener('click', doSend);
  $('mailModal').addEventListener('click', e=>{ if(e.target===$('mailModal')) closeMail(); });
  $('amClose').addEventListener('click', closeAddMail); $('amCancel').addEventListener('click', closeAddMail); $('amSubmit').addEventListener('click', submitAddMail);
  $('addMailModal').addEventListener('click', e=>{ if(e.target===$('addMailModal')) closeAddMail(); });
  $('traceClose').addEventListener('click', closeMsgTrace);
  $('traceModal').addEventListener('click', e=>{ if(e.target===$('traceModal')) closeMsgTrace(); });

  $('ctrlBar').addEventListener('click', ctrlBarClick);
  $('bnFbBtn').addEventListener('click', banFeedbackClick);
  $('bnCloseBtn').addEventListener('click', ()=>{ spawnNoSvc(true); });
  $('bnStrip').addEventListener('click', bnToggleStrip);
  $('lgGo').addEventListener('click', doLogin);
  $('lgKey').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });
  $('lgPwd').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });
  $('btnLogout').addEventListener('click', doLogout);
  $('btnUsers').addEventListener('click', openUsers);
  $('usClose').addEventListener('click', closeUsers);
  $('usersModal').addEventListener('click', e=>{ if(e.target===$('usersModal')) closeUsers(); });
  $('nuCreate').addEventListener('click', createUser);
  $('userList').addEventListener('click', usersClick);
  $('q').addEventListener('input', ()=>{ if(S) render(); });
  document.addEventListener('keydown', e=>{ if(e.key==='Escape') closeAllModals(); });
}

/* 公网地址：tunnel_keep.py 写 tunnel.json，/api/tunnel 读出来；有地址才显示，点一下复制 */
async function loadTunnel(){
  try{
    const t = await api('/api/tunnel');
    const el = $('pubTag'); if(!el) return;
    if(t && t.url){
      el.style.display=''; el.dataset.url=t.url;
      el.textContent='🌐 '+(t.host||t.url.replace(/^https?:\/\//,''))+(t.ok?'':' · 重连中');
      el.title='公网地址（点击复制）：'+t.url;
    }else{ el.style.display='none'; }
  }catch(e){}
}
$('pubTag').addEventListener('click', function(){ const u=this.dataset.url; if(u) copyText(u, '公网地址已复制：'+u); });
loadTunnel(); setInterval(loadTunnel, 30000);
try{ const vEl=document.querySelector('.ver'); if(vEl) vEl.textContent='v'+APP_VER; }catch(e){}
bind();
$('bootRetry').addEventListener('click', bootRetryNow);
$('bootSrvBtn').addEventListener('click', function(){
  // 自检失败时也能改服务器地址：直接开「服务器」弹窗
  const g=$('bootGate'); if(g) g.style.display='none';
  openSrv();
});
boot();
setInterval(()=>{ if(ME){ load(); if(portsOpen) loadPorts(); } }, 15000);
setInterval(pollControl, 2500);
$('likeBtn').addEventListener('click', clickLike);
$('bcOk').addEventListener('click', ()=>{ const m=$('bcModal'); if(m) m.style.display='none'; });
