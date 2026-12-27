/* ===================================================================
   TMB · Beta 16.0  —— 新增交互层（不改 app.js）
   1) 左侧小箭头功能栏   2) 求助面板   3) 验证码记录   4) 切换版本
   =================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function toastSafe(t, k) {
    try { if (typeof toast === 'function') { toast(t, k || 'ok'); return; } } catch (e) { }
    var box = $('toasts');
    if (!box) { return; }
    var el = document.createElement('div');
    el.className = 'toast ' + (k || 'ok');
    el.textContent = t;
    box.appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 400); }, 2600);
  }
  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t);
        return true;
      }
    } catch (e) { }
    try {
      var ta = document.createElement('textarea');
      ta.value = t;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch (e2) { return false; }
  }

  /* ------------------------------------------------ 1. 左侧功能栏 */
  var railOpen = false;
  function setRail(open) {
    railOpen = !!open;
    document.body.classList.toggle('railOpen', railOpen);
    var t = $('railToggle');
    if (t) {
      t.textContent = railOpen ? '‹' : '›';
      t.title = railOpen ? '收起功能菜单' : '功能菜单';
    }
  }
  function initRail() {
    var t = $('railToggle');
    if (t) {
      t.addEventListener('click', function (e) { e.stopPropagation(); setRail(!railOpen); });
    }
    document.addEventListener('click', function (e) {
      if (!railOpen) { return; }
      var rail = $('rail');
      if (rail && rail.contains(e.target)) { return; }
      if (t && t.contains(e.target)) { return; }
      setRail(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && railOpen) { setRail(false); }
    });
    // 手机上默认收起；宽屏也默认收起，保持页面干净
    setRail(false);
  }

  /* ------------------------------------------------ 2. 求助面板 */
  var FAQ = [
    {
      q: '邮箱收不到验证码，怎么办？',
      a: '① 先点功能栏里的 <code>刷新</code>；② 确认地址没错（复制时别多带空格）；③ 等 30 秒，有些网站发码慢；④ 还是空的就点左下角 <code>＋ 开新地址</code> 换一个地址去注册，旧的可以先留着。'
    },
    {
      q: '邮箱出问题（邮件忽然全没了 / 打不开）',
      a: '先别退出登录。点功能栏 <code>刷新</code> 一次；还不行就把情况写在下面发给管理员，写清楚：哪个地址、什么时候、屏幕上显示了什么。数据都在服务器上只有一份，换版本不会丢。'
    },
    {
      q: '手机上打得开，但一直闪回登录页',
      a: '多半是手机缓存了旧版本。浏览器里刷新一次（下拉刷新），或者在 <code>切换版本</code> 里点回正式版；再不行清一下这个网站的缓存后重新输密钥。'
    },
    {
      q: '忘记密钥 / 密码了',
      a: '密钥和密码只能找管理员要，自己找不回来。把你的名字告诉管理员，管理员在「登录密钥」页面能直接看到并重新生成一套给你。'
    },
    {
      q: '端口检测出现红点 / 黄点',
      a: '红=这个端口断了，黄=能通但有问题。管理员开「自动维护」后会自动修；修不动就把红点那一行截图发给管理员。'
    },
    {
      q: '我只是想收个验证码，需要会什么？',
      a: '三步：① 在 <code>地址池</code> 点「＋ 开新地址」；② 复制这个地址到要注册的网站；③ 回到这里看最新验证码，点一下就复制。就这些。'
    }
  ];

  function buildFaq() {
    var box = $('faqList');
    if (!box) { return; }
    box.innerHTML = '';
    FAQ.forEach(function (item, i) {
      var d = document.createElement('div');
      d.className = 'qa' + (i === 0 ? ' open' : '');
      var b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span>' + item.q + '</span><span class="arrow">›</span>';
      var ans = document.createElement('div');
      ans.className = 'ans';
      ans.innerHTML = item.a;
      b.addEventListener('click', function () { d.classList.toggle('open'); });
      d.appendChild(b);
      d.appendChild(ans);
      box.appendChild(d);
    });
  }

  function openHelp() { buildFaq(); if ($('helpModal')) { $('helpModal').style.display = 'flex'; } }
  function closeHelp() { if ($('helpModal')) { $('helpModal').style.display = 'none'; } }

  async function sendHelp() {
    var t = ($('helpText') && $('helpText').value || '').trim();
    var err = $('helpErr'), st = $('helpState');
    if (err) { err.style.display = 'none'; }
    if (!t) {
      if (err) { err.textContent = '先把遇到的问题写下来，管理员才看得懂。'; err.style.display = 'block'; }
      return;
    }
    if (st) { st.textContent = '发送中…'; }
    try {
      var d = (typeof api === 'function')
        ? await api('/api/feedback', { text: '[Beta 求助] ' + t }, { timeout: 40000 })
        : null;
      if (d && d.ok) {
        if ($('helpText')) { $('helpText').value = ''; }
        if (st) { st.textContent = ''; }
        toastSafe(d.mailed === false ? '已记下（邮件没发出去）' : '✅ 已发给管理员（xiaozuatre@163.com）', 'ok');
        closeHelp();
      } else {
        if (err) { err.textContent = '发送失败：' + ((d && d.error) || '网络错误'); err.style.display = 'block'; }
        if (st) { st.textContent = ''; }
      }
    } catch (e) {
      if (err) { err.textContent = '发送失败：' + (e && e.message ? e.message : e); err.style.display = 'block'; }
      if (st) { st.textContent = ''; }
    }
  }

  /* ------------------------------------------------ 3. 验证码记录 */
  var CH_KEY = 'tmb_beta_codes_v1';
  function readHist() {
    try { return JSON.parse(localStorage.getItem(CH_KEY) || '[]'); } catch (e) { return []; }
  }
  function writeHist(list) {
    try { localStorage.setItem(CH_KEY, JSON.stringify(list.slice(0, 80))); } catch (e) { }
  }
  function pushCode(code, addr, subj) {
    code = String(code || '').trim();
    if (!/^[0-9A-Za-z]{4,10}$/.test(code)) { return; }
    var list = readHist();
    if (list.length && list[0].code === code && list[0].addr === (addr || '')) { return; }
    for (var i = 0; i < list.length; i++) {
      if (list[i].code === code && list[i].addr === (addr || '')) { return; }
    }
    list.unshift({ code: code, addr: addr || '', subj: subj || '', t: Date.now() });
    writeHist(list);
  }
  function scanCodes() {
    // 从当前页面已渲染的验证码块里收集
    try {
      var addrEl = document.querySelector('#inboxHead .ia');
      var addr = addrEl ? (addrEl.textContent || '').trim() : '';
      var codes = document.querySelectorAll('.code, .latest .lcode');
      for (var i = 0; i < codes.length; i++) {
        var raw = (codes[i].textContent || '').replace(/\s+/g, ' ').trim();
        var m = raw.match(/[0-9A-Za-z]{4,10}/);
        if (m) { pushCode(m[0], addr, ''); }
      }
    } catch (e) { }
  }
  function fmtTime(ts) {
    var d = new Date(ts), n = new Date();
    function p(x) { return (x < 10 ? '0' : '') + x; }
    var sameDay = d.toDateString() === n.toDateString();
    if (sameDay) { return '今天 ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
    return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function renderHist() {
    var box = $('chList');
    if (!box) { return; }
    var list = readHist();
    var cnt = $('chCount');
    if (cnt) { cnt.textContent = list.length ? list.length + ' 条' : '空'; }
    if (!list.length) { box.innerHTML = '<div class="hint" style="padding:18px 0;text-align:center">还没有记录。页面出现过的验证码会自动记在这里。</div>'; return; }
    box.innerHTML = '';
    list.forEach(function (it) {
      var row = document.createElement('div');
      row.className = 'chrow';
      row.title = '点一下复制';
      row.innerHTML = '<span class="cc">' + it.code + '</span>' +
        '<span class="ca">' + (it.addr || '当前地址') + '</span>' +
        '<span class="ct">' + fmtTime(it.t) + '</span>';
      row.addEventListener('click', function () {
        if (copyText(it.code)) { toastSafe('已复制 ' + it.code, 'ok'); }
        else { toastSafe('复制失败，手动选一下吧', 'err'); }
      });
      box.appendChild(row);
    });
  }
  function initCodeHist() {
    scanCodes();
    setInterval(scanCodes, 4000);
    var inbox = $('inbox');
    if (inbox) {
      try {
        new MutationObserver(function () { scanCodes(); }).observe(inbox, { childList: true, subtree: true, characterData: true });
      } catch (e) { }
    }
    var latest = $('latest');
    if (latest) {
      try {
        new MutationObserver(function () { scanCodes(); }).observe(latest, { childList: true, subtree: true, characterData: true });
      } catch (e) { }
    }
    if ($('chClear')) {
      $('chClear').addEventListener('click', function () {
        writeHist([]);
        renderHist();
        toastSafe('已清空本机记录', 'ok');
      });
    }
  }

  /* ------------------------------------------------ 4. 切换版本 */
  var VERS = [
    { name: '正式版', version: '15.8.2', path: '/', kind: '正式', cur: true },
    { name: 'Beta', version: '16.0', path: '/beta/', kind: 'Beta' },
    { name: 'Alpha', version: '16.1', path: '/alpha/', kind: 'Alpha' },
    { name: '历史 · v15.8.2', version: '15.8.2', path: '/history/v15.8.2/', kind: '历史' }
  ];
  function renderVers() {
    var box = $('vsList');
    if (!box) { return; }
    box.innerHTML = '';
    var local = /^(127\.0\.0\.1|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
    VERS.forEach(function (v) {
      var row = document.createElement('div');
      row.className = 'vsrow';
      var sub = (v.version ? 'v' + v.version + ' · ' : '') + v.path;
      var html = '<span class="vkind">' + v.kind + '</span>' +
        '<span><div class="vn">' + v.name + '</div><div class="vp">' + sub + '</div></span>';
      if (v.cur) { html += '<span class="vcur">当前目录</span>'; }
      else if (local) { html += '<span class="vcur" style="color:#a3b0c0">本机需用启动器</span>'; }
      else { html += '<a href="' + v.path + '">打开</a>'; }
      row.innerHTML = html;
      box.appendChild(row);
    });
    var now = $('vsNow');
    if (now) {
      now.textContent = local
        ? '本机地址 ' + location.host + '：其他版本请用桌面上的 TMB启动器 切换（一个端口同一时间只跑一个版本）。'
        : '当前服务器 ' + location.host + '：上面的路径都由同一台服务器提供，手机直接点即可。';
    }
  }

  /* ------------------------------------------------ 启动 */
  /* 反馈抽屉在右侧：箭头方向跟着开合状态走（收起 ‹ / 打开 ›） */
  function syncFbArrow() {
    var tab = $('fbTab'), panel = $('fbPanel');
    if (!tab || !panel) { return; }
    var open = panel.classList.contains('open');
    tab.textContent = open ? '›' : '‹';
    tab.title = open ? '收起意见反馈' : '意见反馈';
    if (!tab.__syncBound) {
      tab.__syncBound = true;
      new MutationObserver(syncFbArrow).observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
  }

  /* ------------------------------------------------ 版本号：这一套就是 Beta 16.0 */
  var MYVER = '16.0';
  function verBadge() {
    function fix() {
      var vl = document.getElementById('verLabel');
      if (vl && vl.textContent !== 'v' + MYVER) { vl.textContent = 'v' + MYVER; }
      var bc = document.querySelector('.bchip');
      if (bc && bc.textContent !== 'Beta') { bc.textContent = 'Beta'; }
      var bs = document.getElementById('bootSub');
      if (bs && /^TMB v[\d.]/.test(bs.textContent || '')) {
        bs.textContent = bs.textContent.replace(/^TMB v[\d.]+/, 'TMB v' + MYVER);
      }
      var modal = document.getElementById('modal');
      if (modal && getComputedStyle(modal).display !== 'none') {
        try {
          var w = document.createTreeWalker(modal, NodeFilter.SHOW_TEXT, {
            acceptNode: function (n) {
              var s = n.nodeValue || '';
              return (s.indexOf('当前版本') >= 0 && s.indexOf('15.8.2') >= 0) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
            }
          }), n;
          while ((n = w.nextNode())) {
            n.nodeValue = n.nodeValue.split('15.8.2').join(MYVER);
          }
        } catch (e) { }
      }
    }
    fix();
    setInterval(fix, 800);
  }

  function boot() {
    initRail();
    buildFaq();
    syncFbArrow();

    if ($('btnHelp')) { $('btnHelp').addEventListener('click', function () { openHelp(); setRail(false); }); }
    if ($('helpClose')) { $('helpClose').addEventListener('click', closeHelp); }
    if ($('helpSend')) { $('helpSend').addEventListener('click', sendHelp); }

    if ($('btnCodeHist')) {
      $('btnCodeHist').addEventListener('click', function () {
        scanCodes(); renderHist();
        if ($('codeHistModal')) { $('codeHistModal').style.display = 'flex'; }
        setRail(false);
      });
    }
    if ($('chClose')) { $('chClose').addEventListener('click', function () { $('codeHistModal').style.display = 'none'; }); }

    if ($('btnSwitchVer')) {
      $('btnSwitchVer').addEventListener('click', function () {
        renderVers();
        if ($('verSwitchModal')) { $('verSwitchModal').style.display = 'flex'; }
        setRail(false);
      });
    }
    if ($('vsClose')) { $('vsClose').addEventListener('click', function () { $('verSwitchModal').style.display = 'none'; }); }

    // 点遮罩关闭新弹窗
    ['helpModal', 'codeHistModal', 'verSwitchModal'].forEach(function (id) {
      var el = $(id);
      if (!el) { return; }
      el.addEventListener('click', function (e) { if (e.target === el) { el.style.display = 'none'; } });
    });

    initCodeHist();
    verBadge();
    var f = $('railFoot');
    if (f) { f.textContent = 'TMB · Beta 16.0'; }
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); }
  else { boot(); }
})();
