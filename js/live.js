/* 📺 直播 — pseudo-live loop over XZYT's own YouTube videos.
   Everyone computes the same position from the clock: (now - EPOCH) mod total duration.
   The loops are built here from the same data files 点播 uses (data/*.json). A video is in 直播 only if it is a
   YouTube link and its entry has "duration" (seconds; the XZYT Manager fills it in). Edit once → both tabs. */
(function () {
  var EPOCH = Date.parse('2026-12-01T00:00:00+08:00');
  var CH = [
    { key: 'drama',   zh: '剧集', en: 'Dramas' },
    { key: 'music',   zh: '音乐', en: 'Music' },
    { key: 'variety', zh: '综艺', en: 'Variety' }
  ];
  var D = {}, SUBS = {}, sub = null, loaded = false; // sub = key of a sub-channel (e.g. one drama), null = 全部
  var bad = {};   // videos that failed to play this visit (skipped while on air)

  /* ---------- loops from data/*.json ---------- */
  var YTID = /(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/;
  var NAME_FIX = { '陈情令精华版 前30集': '陈情令', '哦！我的皇帝陛下 第二季': '皇帝陛下 2', '哦！我的皇帝陛下 第一季': '皇帝陛下 1', '余生，请多指教': '余生请多指教' };
  var SUB_NAMES = { allstage: '舞台', mv: 'MV', variety: '节目', voice: '配音', sinainterview: '访谈' };
  var SUB_ORDER = { sinainterview: 1, variety: 2, voice: 3 };   // 直播 tab order (综艺 channel: 访谈 · 节目 · 配音); others keep the data order
  var CJK = /[一-鿿]/;
  function ytId(url) { url = url || ''; if (!/youtube\.com|youtu\.be/.test(url)) return null; var m = YTID.exec(url); return m ? m[1] : null; }
  function txt(t) { var d = document.createElement('div'); d.innerHTML = t || ''; return d.textContent.replace(/\s+/g, ' ').trim(); }
  function shortZh(t) { var m = /[一-鿿].*$/.exec(t || ''), n = m ? m[0].trim() : t; return NAME_FIX[n] || n; }
  function clean(t) {   // the last line of a <br>-split title that has Chinese in it
    var parts = String(t || '').split(/<br\s*\/?>/i).map(txt).filter(Boolean), zh = parts.filter(function (x) { return CJK.test(x); });
    return zh.length ? zh[zh.length - 1] : parts.length ? parts[parts.length - 1] : txt(t);
  }
  // a title that starts with a date (20200124明星大侦探…) reads as 2020.01.24 明星大侦探… — display only, data unchanged
  function niceDate(t) { return String(t || '').replace(/^((?:19|20)\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\s*(?=\S)/, '$1.$2.$3 '); }
  function item(url, title, show, dur) {
    var id = ytId(url), d = Math.round(+dur || 0);
    return id && d > 0 ? { id: id, title: niceDate(title), show: show, d: d } : null;
  }
  function build(dr, pf, vr) {
    var all = [], subs = [];
    (dr.dramas || []).forEach(function (x) {
      var zh = shortZh(x.title), items = (x.episodes || []).map(function (e) { return item(e.url, txt(String(e.title || '').replace(/<br\s*\/?>/gi, ' ')), zh, e.duration); }).filter(Boolean);
      if (!items.length) return;
      D['drama:' + x.id] = items; subs.push({ key: 'drama:' + x.id, zh: zh, n: items.length }); all = all.concat(items);
    });
    D.drama = all; SUBS.drama = subs;
    [['music', pf], ['variety', vr]].forEach(function (p) {
      var c = p[0], j = p[1] || {}, groups = [];
      (j.playlists || []).slice().sort(function (x, y) { return (SUB_ORDER[x.id] || 99) - (SUB_ORDER[y.id] || 99); }).forEach(function (pl) {
        var name = SUB_NAMES[pl.id] || clean(pl.title);
        groups.push([c + ':' + pl.id, name, (pl.episodes || []).map(function (e) { return item(e.url, clean(e.title), name, e.duration); }).filter(Boolean)]);
      });
      groups.push([c + ':featured', '精选', (j.featuredVideos || []).map(function (e) { return item(e.embedUrl, clean(e.title), '精选 · ' + txt(String(e.description || '').split(/<br\s*\/?>/i)[0]).slice(0, 24), e.duration); }).filter(Boolean)]);
      var every = [], seen = {}, sl = [];
      groups.forEach(function (g) {
        if (!g[2].length) return;
        D[g[0]] = g[2]; sl.push({ key: g[0], zh: g[1], n: g[2].length });
        g[2].forEach(function (it) { if (!seen[it.id]) { seen[it.id] = 1; every.push(it); } });
      });
      D[c] = every; SUBS[c] = sl;
    });
  }
  function getJson(f) { return fetch(f).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }); }
  var dataReady = Promise.all(['data/dramas.json', 'data/performances.json', 'data/variety.json'].map(getJson)).then(function (a) {
    build(a[0], a[1], a[2]); loaded = true;
  });
  var visible = false, muted = true, ch = CH[0], player = null, ready = false, curIdx = -1, behind = false, paused = false, l3t = null, curId = null;

  function $(id) { return document.getElementById(id); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function mmss(s) { s = Math.max(0, Math.round(s)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60); }
  function bj(ms, sec) { var d = new Date(ms + 8 * 3600e3); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + (sec ? ':' + pad(d.getUTCSeconds()) : ''); }
  function list() { return D[sub || ch.key] || []; }
  function subName() { var s = (SUBS[ch.key] || []).filter(function (x) { return x.key === sub; })[0]; return s ? s.zh : ''; }

  function onAir(now) {
    var L = list(), total = 0, i;
    if (!L.length) return { i: 0, offset: 0, start: now };
    for (i = 0; i < L.length; i++) total += L[i].d;
    var t = ((now - EPOCH) / 1000) % total; i = 0;
    while (t >= L[i].d) { t -= L[i].d; i++; }
    return { i: i, offset: t, start: now - t * 1000 };
  }
  function upcoming(n, now) {
    var a = onAir(now), L = list(), out = [], s = a.start, i = a.i;
    for (var k = 0; k < n; k++) { var it = L[i % L.length]; out.push({ it: it, start: s, end: s + it.d * 1000 }); s += it.d * 1000; i++; }
    return out;
  }

  /* ---------- player ---------- */
  function play(i, offset) {
    var it = list()[i]; curIdx = i; curId = it.id;
    if (!ready) return;
    player.loadVideoById({ videoId: it.id, startSeconds: Math.floor(offset) });
    if (muted) player.mute();
    showL3(it, offset);
  }
  function goLive() {
    behind = false; paused = false; ytAway = false;
    var L = list(); if (!L.length) return paint();
    var a = onAir(Date.now());
    // the video on air would not play here: show the next one that does, from its start
    if (bad[L[a.i].id]) {
      for (var k = 1; k < L.length && bad[L[(a.i + k) % L.length].id]; k++) {}
      if (k < L.length) play((a.i + k) % L.length, 0);
    } else play(a.i, a.offset);
    paint();
  }
  function onState(e) {
    if (e.data === YT.PlayerState.ENDED) {
      if (behind) { var n = (curIdx + 1) % list().length; play(n, 0); }
      else goLive();
    }
  }
  window.__liveYtReady = function () {
    if (player || !$('livePlayer')) return;
    player = new YT.Player('livePlayer', {
      playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, modestbranding: 1, iv_load_policy: 3 },
      events: {
        onReady: function () { ready = true; player.mute(); if (visible) goLive(); },
        onStateChange: onState,
        // private / deleted / not embeddable: skip it (on air → next video)
        onError: function () { var L = list(); if (curId) bad[curId] = 1; if (behind && L.length) play((curIdx + 1) % L.length, 0); else goLive(); }
      }
    });
  };
  if (window.YT && YT.Player) window.__liveYtReady();

  /* ---------- controls ---------- */
  function toggleMute() {
    if (!ready) return;
    muted = !muted;
    if (muted) player.mute(); else { player.unMute(); player.setVolume(100); }
    paint();
  }
  function togglePause() {
    if (!ready) return;
    if (paused) { player.playVideo(); paused = false; ytAway = false; }
    else { player.pauseVideo(); paused = true; behind = true; }
    paint();
  }
  /* 全屏 / 横屏 — real Fullscreen API where it exists; iPhone has none for a div, so fill the page with CSS
     (and rotate it for 横屏). The 全屏 button turns into 退出全屏 while full screen. */
  var fake = false;
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
  function isFs() { return !!fsEl() || fake; }
  function enterFs(land) {
    var el = $('liveStage'), req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      Promise.resolve(req.call(el)).catch(function () { fakeFs(true); });
      // some browsers neither grant nor refuse: fall back after a second
      setTimeout(function () { if (!fsEl() && !fake) fakeFs(true); }, 1000);
    } else fakeFs(true);
  }
  function exitFs() {
    setLand(false);
    if (fake) return fakeFs(false);
    (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  }
  function fakeFs(on) {
    fake = on;
    var el = $('liveStage');
    el.classList.toggle('fake-fs', on);
    document.body.style.overflow = on ? 'hidden' : '';
    syncFs();
  }
  /* desktop (not full screen): buttons go in the row above the video; otherwise they stay with the video */
  var mqDesk = window.matchMedia('(min-width: 769px)');
  function placeBar() {
    var bar = document.querySelector('.live-bar'), ctl = $('liveCtl'), head = document.querySelector('.live-head'), stage = $('liveStage');
    if (!bar || !ctl || !head) return;
    var fs = isFs();
    // full screen: the whole row (Next · LIVE · buttons) goes to the top of the full-screen player
    if (fs && head.parentNode !== stage) stage.insertBefore(head, stage.firstChild);
    if (!fs && head.parentNode === stage) stage.parentNode.insertBefore(head, stage);
    // buttons: in that row on desktop and in full screen; under the video on phones
    var host = fs || mqDesk.matches ? ctl : stage;
    if (bar.parentNode !== host) host.appendChild(bar);
    var toggle = $('liveBarToggle'), mini = document.querySelector('.live-mini');
    var landscapePhone = window.innerWidth < 769 && window.matchMedia('(orientation: landscape)').matches;
    var toggleHost = stage.classList.contains('bar-hidden') ? stage : (fs ? ((mqDesk.matches || landscapePhone) ? ctl : mini) : stage);
    if (toggle.parentNode !== toggleHost) toggleHost.appendChild(toggle);
  }
  /* 横屏 / 竖屏 — a button inside full screen on phones: lock the screen sideways where the phone allows it
     (Android), otherwise turn the player sideways with CSS (iPhone) */
  var landOn = false;
  function setLand(on) {
    landOn = on;
    var el = $('liveStage'), ori = screen.orientation;
    el.classList.remove('rot');
    if (on) {
      var rotate = function () { if (landOn && innerHeight > innerWidth) el.classList.add('rot'); };
      if (!fake && fsEl() && ori && ori.lock) {
        setTimeout(rotate, 500);   // DevTools can leave lock() pending without rotating its emulated viewport
        try { Promise.resolve(ori.lock('landscape')).then(function () { setTimeout(rotate, 350); }, rotate); }
        catch (e) { rotate(); }
      } else rotate();
    } else if (ori && ori.unlock) { try { ori.unlock(); } catch (e) {} }
    var lb = $('liveLand');
    lb.innerHTML = on ? '⟳<span>竖屏</span>' : '⟳<span>横屏</span>';
    lb.title = on ? '竖屏 Portrait' : '横屏 Landscape';
  }
  function syncBarToggle() {
    var stage = $('liveStage'), b = $('liveBarToggle'), hidden = stage.classList.contains('bar-hidden');
    var label = hidden ? '显示控制栏 Show controls' : '隐藏控制栏 Hide controls';
    b.innerHTML = hidden ? '⌄<span>显示控制栏</span>' : '⌃<span>隐藏控制栏</span>';
    b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', hidden ? 'false' : 'true'); b.title = label;
  }
  function toggleBar() {
    $('liveStage').classList.toggle('bar-hidden');
    syncBarToggle();
    placeBar();
  }
  function syncFs() {
    var on = isFs(), b = $('liveFs');
    if (!on && landOn) setLand(false);
    $('liveStage').classList.toggle('is-fs', on);
    if (!on) $('liveStage').classList.remove('bar-hidden');
    syncBarToggle();
    placeBar();
    b.classList.toggle('exit', on);
    b.innerHTML = on ? '<b class="xw">退出全屏</b>' : '⛶<span>全屏</span>';   // words, not ✕: a cross reads as close
    b.title = on ? '退出全屏 Exit full screen' : '全屏 Full screen';
  }
  /* YouTube ↗: open what is on now in YouTube, at the current moment; pause here so it doesn't play twice */
  var ytAway = false;   // left for YouTube ↗ → coming back rejoins live (a normal ⏸ pause still resumes in place)
  function openYt() {
    if (!curId) return;
    var t = ready && player.getCurrentTime ? player.getCurrentTime() || 0 : 0;
    if (!t && !behind) t = onAir(Date.now()).offset;   // player not started yet: the live moment
    t = Math.floor(t);
    if (isFs()) exitFs();
    if (ready && !paused) togglePause();
    ytAway = true;
    window.open('https://www.youtube.com/watch?v=' + curId + (t ? '&t=' + t + 's' : ''), '_blank', 'noopener');
  }
  function fullscreen() { if (isFs()) exitFs(); else enterFs(false); }
  function landscape() { if (isFs()) setLand(!landOn); }
  function showL3(it, at) {   // at = where in the video we are (seconds), when just loaded
    var l3 = $('liveL3'); l3.classList.remove('show'); void l3.offsetWidth; l3.classList.add('show');
    clearTimeout(l3t); l3t = setTimeout(function () { l3.classList.remove('show'); }, 10000);
    l3Mark = Math.floor((at != null ? at : player && player.getCurrentTime ? player.getCurrentTime() || 0 : 0) / 600);
  }
  /* long videos (over 10 min): the block slides in again every 10 minutes of the video; short ones show it once */
  var l3Mark = 0;
  function repeatL3() {
    if (!ready || paused || !player.getCurrentTime || curIdx < 0) return;
    var it = list()[curIdx]; if (!it || it.d <= 600) return;
    var m = Math.floor((player.getCurrentTime() || 0) / 600);
    if (m > l3Mark) showL3(it); else if (m < l3Mark) l3Mark = m;
  }

  /* ---------- render ---------- */
  function paint() {
        $('liveMute').innerHTML = muted ? '🔇<span>开声音</span>' : '🔊<span>静音</span>';
    $('liveSound').hidden = !muted || paused;
    $('livePause').innerHTML = paused ? '▶<span>继续</span>' : '⏸<span>暂停</span>';
    $('liveBack').hidden = !behind;
    $('liveCurtain').hidden = !paused;
    document.querySelectorAll('.live-badge').forEach(function (b) { b.classList.toggle('behind', behind); });
  }
  function renderTabs() {
    $('liveChs').innerHTML = CH.map(function (c, k) {
      return '<button class="live-ch' + (c === ch ? ' on' : '') + '" data-k="' + c.key + '"><b>' + pad(k + 1) + '</b>' + c.zh + '<span>' + c.en + '</span></button>';
    }).join('');
    Array.prototype.forEach.call($('liveChs').children, function (b) {
      b.onclick = function () { ch = CH.filter(function (c) { return c.key === b.dataset.k; })[0]; sub = null; renderTabs(); goLive(); tick(); };
    });
    $('liveBugCh').textContent = sub ? ch.zh + ' · ' + subName() : ch.zh + ' · ' + ch.en.toUpperCase();
    var S = SUBS[ch.key] || [];
    $('liveSubsWrap').hidden = !S.length;
    // 「全部 ▾」: orange when the mixed channel is playing; it opens the table (whose first tile is that channel)
    $('liveSubAll').classList.toggle('on', !sub);
    $('liveSubs').innerHTML = S.map(function (x) {
      return '<button class="live-subch' + (x.key === sub ? ' on' : '') + '" data-s="' + x.key + '">' + x.zh + ' <span>' + x.n + '</span></button>';
    }).join('');
    $('liveSubGrid').innerHTML = '<button class="ls-tile' + (!sub ? ' on' : '') + '" data-s="">全部 · 混合播放<small>' + (D[ch.key] || []).length + ' 段</small></button>' +
      S.map(function (x) { return '<button class="ls-tile' + (x.key === sub ? ' on' : '') + '" data-s="' + x.key + '">' + x.zh + '<small>' + x.n + ' 段</small></button>'; }).join('');
    showGrid(false);
    var sc = $('liveSubs'), on = sc.querySelector('.on');
    sc.style.scrollBehavior = 'auto';
    sc.scrollLeft = on ? on.offsetLeft - sc.clientWidth / 2 + on.offsetWidth / 2 : 0;
    sc.style.scrollBehavior = '';
    subEdges();
  }
  function pickSub(s) { sub = s || null; renderTabs(); goLive(); tick(); }
  function showGrid(on) { $('liveSubGrid').hidden = !on; $('liveSubAll').setAttribute('aria-expanded', on ? 'true' : 'false'); }
  // fade + arrows only where there is more to scroll to
  function subEdges() {
    var sc = $('liveSubs'), atL = sc.scrollLeft < 4, atR = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 4;
    document.querySelector('.ls-fl').style.opacity = atL ? 0 : 1;
    document.querySelector('.ls-fr').style.opacity = atR ? 0 : 1;
    $('liveSubL').classList.toggle('off', atL); $('liveSubR').classList.toggle('off', atR);
  }
  var lastMini = '';
  /* rolling 正在 / 稍后 box: show a line, and if its title doesn't fit, scroll it right → left to the end; then roll
     up to the next line. Each line stays until its whole title has been seen. Restarts when the text changes. */
  var rollGen = 0, rollT = null;
  function startRoll() {
    var gen = ++rollGen; clearTimeout(rollT);
    var box = $('liveMini'), track = box && box.querySelector('.mn-track'); if (!track) return;
    var rows = [].slice.call(track.children).filter(function (r) { return !r.classList.contains('later'); });   // 正在, 稍后, 正在 (copy)
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function later(ms, f) { rollT = setTimeout(function () { if (gen === rollGen) f(); }, ms); }
    function setY(k, anim) { track.style.transition = anim && !still ? 'transform .5s ease' : 'none'; track.style.transform = 'translateY(' + (-k * rows[0].offsetHeight) + 'px)'; }
    function resetX(r) { var mt = r.querySelector('.mt'); mt.style.transition = 'none'; mt.style.transform = ''; r.classList.remove('end'); }
    function hold(k) {
      var r = rows[k], mv = r.querySelector('.mv'), mt = r.querySelector('.mt');
      var over = still ? 0 : mt.scrollWidth - mv.clientWidth;
      r.classList.toggle('ovf', over > 2);
      if (over <= 2) return later(4000, function () { step(k); });
      var secs = Math.max(2, over / 35);   // ~35 px per second
      later(1500, function () {
        mt.style.transition = 'transform ' + secs + 's linear'; mt.style.transform = 'translateX(' + (-over) + 'px)'; r.classList.add('end');
        later(secs * 1000 + 1800, function () { step(k); });
      });
    }
    function step(k) {   // roll up to the next line
      var n = k + 1; setY(n, true);
      later(600, function () {
        resetX(rows[k]);
        if (n === 2) { setY(0, false); resetX(rows[2]); n = 0; }   // the copy of 正在 → back to the real one, invisibly
        hold(n);
      });
    }
    rows.forEach(resetX); setY(0, false); hold(0);
  }
  // the box changed width (full screen, rotation, window resize): start the roll again so scroll amounts fit
  var rollW = 0;
  if (window.ResizeObserver) document.addEventListener('DOMContentLoaded', function () {
    var box = $('liveMini'); if (!box) return;
    new ResizeObserver(function () { var w = box.clientWidth; if (w && Math.abs(w - rollW) > 2) { rollW = w; startRoll(); } }).observe(box);
  });
  function tick() {
    if (!list().length) return;
    var now = Date.now();
    var up = upcoming(5, now);
    if (!behind) {
      $('liveProg').style.width = ((now - up[0].start) / (up[0].end - up[0].start) * 100) + '%';
    } else if (player && player.getCurrentTime) {
      var a = onAir(now), lag = 0, L = list(), i;
      // how far behind live: (live position) - (my position), in seconds along the loop
      var mine = 0; for (i = 0; i < curIdx; i++) mine += L[i].d; mine += player.getCurrentTime() || 0;
      var live = 0; for (i = 0; i < a.i; i++) live += L[i].d; live += a.offset;
      var total = 0; for (i = 0; i < L.length; i++) total += L[i].d;
      lag = ((live - mine) % total + total) % total;
      document.querySelectorAll('.live-badge .lag').forEach(function (g) { g.textContent = '落后 ' + mmss(lag); });
      $('liveProg').style.width = ((player.getCurrentTime() || 0) / L[curIdx].d * 100) + '%';
    }
    // small preview in the channel header: 正在 (what is on screen) + the next 2 items.
    // Desktop shows 稍后 + 再后; phones roll 正在 ⇄ 稍后 in one box (CSS). Rebuilt only when the text
    // changes, so the roll animation isn't restarted every second.
    var onNow = behind && list()[curIdx] ? list()[curIdx] : up[0].it;
    var nowLine = '<div class="mn now"><em>正在</em><span class="mv"><span class="mt"><span class="n">' + onNow.title + '</span></span></span></div>';
    // the 正在 line again at the end, so the box always rolls UP (正在 → 稍后 → 正在 …), never back down
    var mini = '<div class="mn-track">' + nowLine +
      up.slice(1, 3).map(function (s, k) {
        return '<div class="mn' + (k ? ' later' : ' next') + '"><em>' + (k ? '再后' : '稍后<span class="en"> Next</span>') + '</em><span class="mv"><span class="mt"><span class="t">' + bj(s.start) + '</span> <span class="n">' + s.it.title + '</span></span></span></div>';
      }).join('') + nowLine + '</div>';
    if (mini !== lastMini) { lastMini = mini; $('liveMini').innerHTML = mini; startRoll(); }
    repeatL3();
    if (!behind && ready && visible) { var a2 = onAir(now); if (a2.i !== curIdx && !bad[list()[a2.i].id]) goLive(); }
  }

  /* full schedule: the whole loop, starting with what is on now (plus what just played) */
  function openSheet() {
    if (!list().length) return;
    var now = Date.now(), a = onAir(now), L = list(), rows = [], k, s;
    // one item before "now", then the full loop from now
    var prev = (a.i - 1 + L.length) % L.length;
    s = a.start - L[prev].d * 1000;
    rows.push({ it: L[prev], start: s, cls: 'past', i: prev });
    s = a.start;
    for (k = 0; k < L.length; k++) {
      var it = L[(a.i + k) % L.length];
      rows.push({ it: it, start: s, cls: k === 0 ? 'now' : '', i: (a.i + k) % L.length });
      s += it.d * 1000;
    }
    var total = 0; L.forEach(function (x) { total += x.d; });
    $('liveSheetT').textContent = '完整节目单 · ' + ch.zh + (sub ? ' · ' + subName() : ' · 全部');
    $('liveSheetS').textContent = L.length + ' 段 · 一轮 ' + mmss(total) + ' · 循环播放 · 北京时间';
    $('liveSheetList').innerHTML = rows.map(function (r) {
      return '<li class="' + r.cls + '" data-i="' + r.i + '" title="从头播放 Play from start"><span class="st">' + bj(r.start) + '</span>' +
        '<span class="tt"><div>' + r.it.title + '</div><small>' + r.it.show + '</small></span>' +
        '<span class="du"><i>▶</i>' + mmss(r.it.d) + '</span></li>';
    }).join('') + '<li class="loop">↻ ' + bj(s) + ' 起重新循环 · loops again</li>';
    $('liveSheet').hidden = false;
    document.body.style.overflow = 'hidden';
    var nowEl = $('liveSheetList').querySelector('.now'); if (nowEl) nowEl.scrollIntoView({ block: 'center' });
  }
  /* tap a row → play that video from the start in the site's normal player (seek allowed);
     closing that player returns to live */
  var vodOpen = false;
  function playFromList(i) {
    var it = list()[i]; if (!it || !window.openFeaturedVideo) return;
    closeSheet();
    if (ready) player.pauseVideo();
    vodOpen = true;
    window.openFeaturedVideo({ title: it.title, ytUrl: 'https://www.youtube.com/watch?v=' + it.id });
  }
  /* called by modes.js: which channel, and whether the 直播 tab is showing (player only runs while it is) */
  window.liveSetChannel = function (key) {
    if (ch.key === key) return;
    ch = CH.filter(function (c) { return c.key === key; })[0] || CH[0]; sub = null;
    if ($('liveChs')) renderTabs();
    if (visible && ready) goLive();
    if ($('liveMini')) tick();
  };
  window.liveShow = function (on) {
    if (on === visible) return;
    visible = on;
    if (!ready) return;
    if (on) goLive(); else { player.pauseVideo(); }
  };
  function closeSheet() { $('liveSheet').hidden = true; document.body.style.overflow = ''; }

  document.addEventListener('DOMContentLoaded', function () {
    $('liveAllBtn').onclick = openSheet;
    $('liveMini').onclick = openSheet;
    $('liveSheetX').onclick = closeSheet;
    $('liveSheetList').onclick = function (e) {
      var li = e.target.closest('li[data-i]'); if (li) playFromList(+li.dataset.i);
    };
    var vm = $('videoModal');
    if (vm) new MutationObserver(function () {
      if (vodOpen && vm.classList.contains('hidden')) { vodOpen = false; if (visible) goLive(); }
    }).observe(vm, { attributes: true, attributeFilter: ['class'] });
    $('liveSheetBg').onclick = closeSheet;
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('liveSheet').hidden) closeSheet(); });
    if (!$('live')) return;
    renderTabs();
    $('liveMute').onclick = toggleMute;
    $('liveSound').onclick = toggleMute;
    $('livePause').onclick = togglePause;
    $('liveBack').onclick = goLive;
    $('liveFs').onclick = fullscreen;
    $('liveBarToggle').onclick = toggleBar;
    $('liveLand').onclick = landscape;
    $('liveYt').onclick = openYt;
    $('liveSubs').onclick = function (e) { var b = e.target.closest('[data-s]'); if (b) pickSub(b.dataset.s); };
    $('liveSubGrid').onclick = function (e) { var b = e.target.closest('[data-s]'); if (b) pickSub(b.dataset.s); };
    $('liveSubAll').onclick = function () { showGrid($('liveSubGrid').hidden); };
    $('liveSubL').onclick = function () { $('liveSubs').scrollLeft -= $('liveSubs').clientWidth * 0.8; };
    $('liveSubR').onclick = function () { $('liveSubs').scrollLeft += $('liveSubs').clientWidth * 0.8; };
    $('liveSubs').addEventListener('scroll', subEdges);
    window.addEventListener('resize', subEdges);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') showGrid(false); });
    $('liveBadgeTop').onclick = function () { if (behind) goLive(); };
    placeBar();
    if (mqDesk.addEventListener) mqDesk.addEventListener('change', placeBar); else mqDesk.addListener(placeBar);
    window.addEventListener('resize', placeBar);
    window.addEventListener('resize', function () {
      if (!landOn || !isFs()) return;
      $('liveStage').classList.toggle('rot', innerHeight > innerWidth);
    });
    $('liveLand').title = '横屏 Landscape';
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fake) fakeFs(false); });
    $('liveShield').onclick = function () { if (muted) toggleMute(); };
    $('liveCurtain').onclick = togglePause;
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && visible && ready && (!behind || ytAway)) goLive(); });
    window.addEventListener('focus', function () { if (ytAway && visible && ready) goLive(); });
    // the YouTube script can finish before the page defines onYouTubeIframeAPIReady (then that is never called)
    if (window.YT && YT.Player) window.__liveYtReady();
    paint(); setInterval(tick, 1000);
    dataReady.then(function () { renderTabs(); if (visible && ready) goLive(); tick(); });
  });
})();
