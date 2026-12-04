/* Tech AI Solution - site scripts (small, deferred). Theme, drawer, search, instant prefetch, copy, cookie notice. */
(function () {
  'use strict';
  var d = document, de = d.documentElement;
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  /* ---------- theme ---------- */
  var tb = $('#themeBtn');
  function paintTheme() { if (tb) tb.textContent = de.getAttribute('data-theme') === 'dark' ? '☀️' : '🌙'; }
  paintTheme();
  if (tb) tb.addEventListener('click', function () {
    var n = de.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    de.setAttribute('data-theme', n); store.set('tas_theme', n); paintTheme();
  });

  /* ---------- mobile drawer ---------- */
  var burger = $('#burger'), drawer = $('#drawer');
  function setDrawer(open) {
    if (!drawer) return;
    drawer.classList.toggle('open', open);
    de.classList.toggle('lock', open);
    if (burger) { burger.setAttribute('aria-expanded', open); burger.textContent = open ? '✕' : '☰'; }
  }
  if (burger) burger.addEventListener('click', function () { setDrawer(!drawer.classList.contains('open')); });
  if (drawer) drawer.addEventListener('click', function (e) { if (e.target.closest('a')) setDrawer(false); });

  /* ---------- search (index loads only when search is opened) ---------- */
  var modal = $('#sm'), input = $('#si'), out = $('#sr'), index = null, loading = false;
  function show(q) {
    if (!index) { out.innerHTML = '<p class="sr-empty">Loading…</p>'; return; }
    q = (q || '').trim().toLowerCase();
    var words = q.split(/\s+/).filter(Boolean);
    var res = index.filter(function (i) { return words.every(function (w) { return i._s.indexOf(w) > -1; }); }).slice(0, 10);
    out.innerHTML = res.length ? res.map(function (i) {
      return '<a class="sr" href="' + esc(i.u) + '"><span class="sr-e">' + i.e + '</span><span><strong>' + esc(i.t) + '</strong><small>' + esc(i.c) + '</small></span></a>';
    }).join('') : '<p class="sr-empty">Kuch nahi mila. Dusra keyword try karo.</p>';
  }
  function loadIndex() {
    if (index || loading) return; loading = true;
    fetch('/search.json').then(function (r) { return r.json(); }).then(function (j) {
      j.forEach(function (i) { i._s = (i.t + ' ' + i.d + ' ' + i.g + ' ' + i.c).toLowerCase(); });
      index = j; show(input.value);
    }).catch(function () { loading = false; out.innerHTML = '<p class="sr-empty">Search load nahi ho paya. Dobara try karo.</p>'; });
  }
  function openSearch() {
    if (!modal) return;
    setDrawer(false);
    modal.classList.add('open'); de.classList.add('lock');
    loadIndex(); show(input.value);
    setTimeout(function () { input.focus(); }, 30);
  }
  function closeSearch() {
    if (!modal || !modal.classList.contains('open')) return;
    modal.classList.remove('open'); de.classList.remove('lock'); input.value = '';
  }
  $$('[data-open-search]').forEach(function (el) { el.addEventListener('click', openSearch); });
  var closeBtn = $('#sc'); if (closeBtn) closeBtn.addEventListener('click', closeSearch);
  if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) closeSearch(); });
  if (input) {
    input.addEventListener('input', function () { show(input.value); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var a = $('.sr', out); if (a) location.href = a.getAttribute('href'); } });
  }
  d.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeSearch(); setDrawer(false); }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(d.activeElement.tagName)) { e.preventDefault(); openSearch(); }
  });

  /* ---------- instant page loads: prefetch pages before the click ---------- */
  var seen = {}, conn = navigator.connection || {};
  var canPrefetch = !conn.saveData && !/(^|-)2g$/.test(conn.effectiveType || '');
  var relPrefetch = (function () { try { return d.createElement('link').relList.supports('prefetch'); } catch (e) { return false; } })();
  function prefetch(url) {
    if (!canPrefetch || seen[url]) return; seen[url] = 1;
    if (relPrefetch) { var l = d.createElement('link'); l.rel = 'prefetch'; l.href = url; l.as = 'document'; d.head.appendChild(l); }
    else { fetch(url, { credentials: 'same-origin', priority: 'low' }).catch(function () {}); }
  }
  function okLink(a) {
    return a && a.href && a.origin === location.origin && a.pathname !== location.pathname && !a.target && !a.hasAttribute('download') && a.pathname.indexOf('/admin') !== 0;
  }
  var timer;
  d.addEventListener('touchstart', function (e) { var a = e.target.closest && e.target.closest('a'); if (okLink(a)) prefetch(a.href); }, { passive: true });
  d.addEventListener('mouseover', function (e) {
    var a = e.target.closest && e.target.closest('a'); if (!okLink(a)) return;
    clearTimeout(timer); timer = setTimeout(function () { prefetch(a.href); }, 50);
  });
  if (canPrefetch && 'IntersectionObserver' in window) {
    var idle = window.requestIdleCallback || function (f) { setTimeout(f, 1200); };
    idle(function () {
      var n = 0, io = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting && n < 8) { io.unobserve(en.target); if (okLink(en.target)) { n++; prefetch(en.target.href); } } });
      }, { rootMargin: '200px' });
      $$('main a[href^="/"]').forEach(function (a) { io.observe(a); });
    });
  }

  /* ---------- prompt boxes: auto copy button ---------- */
  $$('.prompt-box').forEach(function (b) {
    if ($('.copy-btn', b)) return;
    var btn = d.createElement('button'); btn.type = 'button'; btn.className = 'copy-btn'; btn.textContent = '📋 Copy prompt'; b.appendChild(btn);
  });
  function copyText(text, btn, done) {
    var old = btn.textContent;
    var ok = function () { btn.textContent = done; setTimeout(function () { btn.textContent = old; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, ok);
    else { var t = d.createElement('textarea'); t.value = text; d.body.appendChild(t); t.select(); try { d.execCommand('copy'); } catch (e) {} d.body.removeChild(t); ok(); }
  }
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.copy-btn');
    if (b) { var pre = b.parentNode.querySelector('pre'); if (pre) copyText(pre.innerText, b, 'Copied ✓'); }
    var l = e.target.closest && e.target.closest('[data-copy-link]');
    if (l) copyText(location.href, l, 'Link copied ✓');
  });

  /* ---------- reading progress (posts only) ---------- */
  var bar = $('#progress');
  if (bar) {
    var tick = false;
    window.addEventListener('scroll', function () {
      if (tick) return; tick = true;
      requestAnimationFrame(function () {
        var max = de.scrollHeight - de.clientHeight;
        bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, de.scrollTop / max) : 0) + ')'; tick = false;
      });
    }, { passive: true });
  }

  /* ---------- cookie notice ---------- */
  var ck = $('#cookie');
  if (ck) {
    if (!store.get('tas_consent')) ck.classList.add('show');
    $$('[data-consent]', ck).forEach(function (b) {
      b.addEventListener('click', function () { store.set('tas_consent', b.getAttribute('data-consent')); ck.classList.remove('show'); });
    });
  }

  /* ---------- contact form -> opens the visitor's mail app ---------- */
  var cf = $('#contactForm');
  if (cf) cf.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = new FormData(cf);
    var body = 'Name: ' + f.get('name') + '\nEmail: ' + f.get('email') + '\n\n' + f.get('message');
    location.href = 'mailto:' + cf.getAttribute('data-to') + '?subject=' + encodeURIComponent('Message from ' + f.get('name')) + '&body=' + encodeURIComponent(body);
  });
})();
