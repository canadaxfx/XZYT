/* Top tabs 直播 / 点播 + one shared category row (剧集 · 音乐 · 综艺) 
   The category is remembered when switching between 直播 and 点播.
   Hashes: #live, #live-music, #live-variety · 点播 keeps the old ones (#all-dramas, #performances, #variety). */
(function () {
  var CAT = [
    { key: 'drama',   tab: 'all-dramas',   zh: '剧集', en: 'Dramas',  hint: '正片 · 花絮 · 专访' },
    { key: 'music',   tab: 'performances', zh: '音乐', en: 'Music',   hint: '舞台 · MV' },
    { key: 'variety', tab: 'variety',      zh: '综艺', en: 'Variety', hint: '综艺 · 访谈 · 配音' }
  ];
  var mode = 'vod', cat = CAT[0];

  function apply(writeHash) {
    document.querySelectorAll('.mode-link').forEach(function (a) { a.classList.toggle('active', a.dataset.mode === mode); });
    document.querySelectorAll('.cat-btn').forEach(function (b) { b.classList.toggle('on', b.dataset.k === cat.key); });
    document.querySelectorAll('.tab-content').forEach(function (c) { c.classList.remove('active'); });
    document.getElementById(mode === 'live' ? 'live' : cat.tab).classList.add('active');
    document.body.classList.toggle('live-on', mode === 'live');
    var hint = document.getElementById('heroModeHint');
    if (hint) hint.textContent = mode === 'live' ? '同步轮播 · 和大家同时看 · Everyone watches together' : '自己挑着看 · Pick any video';
    if (window.liveSetChannel) window.liveSetChannel(cat.key);
    if (window.liveShow) window.liveShow(mode === 'live');
    if (writeHash) {
      var h = mode === 'live' ? 'live' + (cat.key === 'drama' ? '' : '-' + cat.key) : cat.tab;
      history.replaceState(null, '', '#' + h);
    }
  }

  /* used by the site's search: show a 点播 category by its old tab id */
  window.xzShowTab = function (id) {
    if (id === 'live') mode = 'live';
    else { mode = 'vod'; cat = CAT.filter(function (c) { return c.tab === id; })[0] || cat; }
    apply(true);
  };

  window.xzModesInit = function () {
    var row = document.getElementById('catRow');
    row.innerHTML = '<div class="mode-sw bar-mode"><button class="mode-link" data-mode="live"><span class="ml-zh"><i class="nl-dot"></i>直播</span><span class="ml-en">Live</span></button><button class="mode-link" data-mode="vod"><span class="ml-zh">点播</span><span class="ml-en">On demand</span></button></div><div class="cat-label">XZ 轮播频道<span>Channels</span></div><div class="cat-btns">' + CAT.map(function (c) {
      return '<button class="cat-btn" data-k="' + c.key + '"><b>' + c.zh + ' <span>' + c.en + '</span></b><small>' + c.hint + '</small></button>';
    }).join('') + '</div>';
    row.addEventListener('click', function (e) {
      var b = e.target.closest('.cat-btn'); if (!b) return;
      cat = CAT.filter(function (c) { return c.key === b.dataset.k; })[0]; apply(true);
    });
    document.addEventListener('click', function (e) {
      var a = e.target.closest('.mode-link'); if (!a) return;
      e.preventDefault(); mode = a.dataset.mode; apply(true);
    });
    // open on 点播 unless the link says otherwise (old links like #variety still work)
    var h = location.hash.slice(1);
    if (h.indexOf('live') === 0) { mode = 'live'; var k = h.split('-')[1]; cat = CAT.filter(function (c) { return c.key === k; })[0] || CAT[0]; }
    else { var c = CAT.filter(function (x) { return x.tab === h; })[0]; if (c) cat = c; }
    apply(false);
    // header scrolled away → show the small switch in the sticky bar
    var hdr = document.querySelector('.site-header');
    if (hdr && window.IntersectionObserver) new IntersectionObserver(function (es) {
      document.body.classList.toggle('hero-gone', !es[0].isIntersecting);
    }).observe(hdr);
  };
})();
