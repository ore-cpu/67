/* ===================================================================
   TMB · Alpha 16.1  —— 新增交互层（不改 app.js）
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
        ? await api('/api/feedback', { text: '[Alpha 求助] ' + t }, { timeout: 40000 })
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
  var CH_KEY = 'tmb_alpha_codes_v1';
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
    { name: '正式版', version: '15.8.2', path: '/', kind: '正式' },
    { name: 'Beta', version: '16.0', path: '/beta/', kind: 'Beta' },
    { name: 'Alpha', version: '16.1', path: '/alpha/', kind: 'Alpha', cur: true },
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

  /* ------------------------------------------------ 登录页：文案收紧 + 周围浮现提示 */
  function gatePolish() {
    var sub = document.querySelector('.gateSub');
    if (sub) { sub.innerHTML = '输入 <b>密钥</b> + <b>16 位密码</b> 进入'; }
    var hint = document.querySelector('.gateBox .hint');
    if (hint) { hint.textContent = '没有密钥？找管理员要 · 每人只看自己的邮箱'; }

    var go = document.getElementById('lgGo');
    var box = document.querySelector('.gateBox');
    var gate = document.querySelector('.gate');
    if (!go || !box) { return; }

    /* 提示不放在弹窗里，散在卡片四周淡入 */
    if (!box.querySelector('.gnote-wrap')) {
      var wrap = document.createElement('div');
      wrap.className = 'gnote-wrap';
      wrap.innerHTML =
        '<span class="gn gn1">自建验证码代收站</span>' +
        '<span class="gn gn2">数据只在本机</span>' +
        '<span class="gn gn3">密钥 + 16 位密码才能进</span>' +
        '<span class="gn gn4">不会用？点左边「哪方面不会？」</span>';
      box.appendChild(wrap);
      var on = function () { wrap.classList.add('on'); };
      var off = function () { wrap.classList.remove('on'); };
      go.addEventListener('mouseenter', on);
      go.addEventListener('mouseleave', off);
      go.addEventListener('focus', on);
      go.addEventListener('blur', off);
    }

    /* 登录前就能用的求助：忘记密钥 / 忘记密码 / 哪方面不会 */
    gateHelp(box);

    /* 登录页慢慢飘的光点，让这一页自己会动 */
    if (gate && !gate.querySelector('.gdots')) {
      var dots = document.createElement('div');
      dots.className = 'gdots';
      var html = '';
      for (var i = 0; i < 9; i++) {
        var x = (i * 11 + 6) % 92 + 3;
        var y = (i * 17 + 9) % 86 + 4;
        var d = (i % 5) * 1.3 + 5;
        var s = 4 + (i % 3) * 2;
        html += '<i style="left:' + x + '%;top:' + y + '%;width:' + s + 'px;height:' + s + 'px;animation-duration:' + d + 's;animation-delay:-' + (i * 0.7) + 's"></i>';
      }
      dots.innerHTML = html;
      gate.appendChild(dots);
    }
    return;
  }

  /* ------------------------------------------------ 登录前的求助区（无需登录） */
  function gateHelp(box) {
    if (box.querySelector('.ghelp')) { return; }
    var h = document.createElement('div');
    h.className = 'ghelp';
    h.innerHTML =
      '<div class="glinks">' +
      '<button type="button" data-k="key">忘记密钥</button><i>·</i>' +
      '<button type="button" data-k="pwd">忘记密码</button><i>·</i>' +
      '<button type="button" data-k="faq">哪方面不会</button>' +
      '</div>' +
      '<div class="gsheet">' +
      '<div class="gstitle"></div>' +
      '<div class="gstext"></div>' +
      '<textarea class="gstArea" rows="2" placeholder="说说你卡在哪一步，可不填"></textarea>' +
      '<div class="gsrow"><button type="button" class="gsend">发给管理员</button><span class="gsstat"></span></div>' +
      '</div>';
    box.appendChild(h);

    var T = {
      key: ['忘记密钥', '密钥由管理员发放，格式 TMB-XXXX-XXXX。把你叫什么、想干嘛写下来发给管理员，会有人回你。'],
      pwd: ['忘记密码', '密码 16 位，分四段：XXXX-XXXX-XXXX-XXXX。记不住就让管理员重置，别反复试，试错多了会被锁。'],
      faq: ['哪方面不会', '验证码没来：等 1 分钟刷新一次，多数是对方还没发。登不进去：核对密钥和密码的大小写。收件箱是空的：先看左侧选的地址对不对。']
    };

    var sheet = h.querySelector('.gsheet');
    var tEl = h.querySelector('.gstitle');
    var xEl = h.querySelector('.gstext');
    var ta = h.querySelector('.gstArea');
    var stat = h.querySelector('.gsstat');
    var send = h.querySelector('.gsend');
    var cur = '';

    Array.prototype.forEach.call(h.querySelectorAll('.glinks button'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-k');
        if (cur === k) { cur = ''; sheet.classList.remove('on'); b.classList.remove('cur'); return; }
        cur = k;
        Array.prototype.forEach.call(h.querySelectorAll('.glinks button'), function (x) { x.classList.remove('cur'); });
        b.classList.add('cur');
        tEl.textContent = T[k][0];
        xEl.textContent = T[k][1];
        stat.textContent = '';
        ta.value = '';
        sheet.classList.add('on');
        setTimeout(function () { ta.focus(); }, 220);
      });
    });

    send.addEventListener('click', function () {
      if (!cur) { return; }
      var body = ta.value.trim();
      stat.textContent = '发送中…';
      send.disabled = true;
      fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: '【登录页求助·' + T[cur][0] + '】' + (body || '（没写说明）') })
      }).then(function (r) { return r.json(); }).then(function (j) {
        send.disabled = false;
        stat.textContent = j && j.ok ? '已发出，管理员会收到邮件 ✓' : '没发出去，稍后再试';
      }).catch(function () {
        send.disabled = false;
        stat.textContent = '没发出去，检查一下网络';
      });
    });
  }

  /* ------------------------------------------------ 右下角彩蛋：作者的 GitHub 仓库 */
  function githubEgg() {
    if (document.getElementById('tmbGh')) { return; }
    var a = document.createElement('a');
    a.id = 'tmbGh';
    a.href = 'https://github.com/ore-cpu/67';
    a.target = '_blank';
    a.rel = 'noopener';
    a.title = '彩蛋：作者的 GitHub 仓库';
    a.innerHTML = '<i class="ghd"></i>ore-cpu/67';
    document.body.appendChild(a);
  }

  /* ------------------------------------------------ 版本号：这一套就是 Alpha 16.1 */
  var MYVER = '16.1';
  function verBadge() {
    function fix() {
      var vl = document.getElementById('verLabel');
      if (vl && vl.textContent !== 'v' + MYVER) { vl.textContent = 'v' + MYVER; }
      var bc = document.querySelector('.bchip');
      if (bc && bc.textContent !== 'Alpha') { bc.textContent = 'Alpha'; }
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
    githubEgg();
    gatePolish();
    verBadge();
    /* 退出登录后门禁会重新出现，再补一次提示 */
    try {
      new MutationObserver(function () {
        if (document.querySelector('.gateBox') && !document.querySelector('.gnote-wrap')) { gatePolish(); }
        githubEgg();
      }).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    var f = $('railFoot');
    if (f) { f.textContent = 'TMB · Alpha 16.1'; }
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); }
  else { boot(); }
})();
