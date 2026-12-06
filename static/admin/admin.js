/* Admin panel (sirf owner ke liye) - poori website ka control.
 * Ye page seedha GitHub API se aapke repo ki files (site.config.json, content/posts, content/pages, partials, static)
 * save karta hai. Commit hote hi Vercel automatically site dobara build/deploy karta hai (1-2 minute).
 * GitHub token sirf aapke browser (localStorage) me rehta hai.
 */
(function () {
  'use strict';
  var LS = 'tas_admin_v1';
  var RESERVED = ['admin', 'assets', 'uploads', 'page', 'search', 'sitemap', 'feed', 'robots', '404', 'static', 'api'];
  var TABS = [['posts', '📝 Posts'], ['pages', '📄 Pages'], ['cats', '🗂 Categories'], ['settings', '⚙️ Settings'], ['code', '🧩 Code & Ads']];
  var TOKENS = ['name', 'tagline', 'email', 'phone', 'address', 'siteUrl', 'year', 'updated', 'social_buttons', 'social_links', 'category_list', 'contact_details'];
  var app = document.getElementById('app'), toastEl = document.getElementById('toast');
  var cfg = loadCfg();
  var site = null, posts = [], pages = [], tab = 'posts';
  var pending = {};            // 'static/uploads/x.webp' -> {b64,dataUrl,web}
  var ed = null, sd = null;    // item being edited, settings draft
  var edTab = 'edit';

  /* ---------------- helpers ---------------- */
  function loadCfg() { try { return JSON.parse(localStorage.getItem(LS)) || null; } catch (e) { return null; } }
  function saveCfg() { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(s, c) { return (c || document).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function toast(msg, kind) {
    toastEl.className = 'show ' + (kind || ''); toastEl.textContent = msg;
    clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.className = ''; }, kind === 'err' ? 8000 : 3800);
  }
  function b64FromText(s) {
    var bytes = new TextEncoder().encode(s), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function slugify(s) { return String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, ''); }
  function today() { var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function cats() { return (site && site.categories) || []; }
  function catOf(k) { return cats().filter(function (c) { return c.key === k; })[0] || { key: k, name: k, emoji: '📁', c1: '#8b5cf6', c2: '#6366f1' }; }
  function spin(btn, label) { btn.disabled = true; btn.innerHTML = '<span class="a-spin"></span> ' + (label || 'Saving…'); }

  function fld(id, label, val, o) {
    o = o || {};
    var input = o.area
      ? '<textarea id="' + id + '" rows="' + (o.rows || 3) + '"' + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>' + esc(val) + '</textarea>'
      : '<input id="' + id + '" type="' + (o.type || 'text') + '" value="' + esc(val) + '"' + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + (o.ro ? ' readonly' : '') + (o.max ? ' maxlength="' + o.max + '"' : '') + ' autocomplete="off" autocapitalize="none">';
    return '<div class="a-field"><label for="' + id + '">' + label + '</label>' + input + (o.hint ? '<span class="a-hint">' + o.hint + '</span>' : '') + '</div>';
  }
  function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }

  /* ---------------- GitHub API ---------------- */
  function gh(p, opts) {
    opts = opts || {};
    return fetch('https://api.github.com' + p, {
      method: opts.method || 'GET', cache: 'no-store',
      headers: { 'Accept': opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'Authorization': 'Bearer ' + cfg.token, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      if (r.status === 204) return null;
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { var e = new Error(j.message || ('GitHub error ' + r.status)); e.status = r.status; throw e; });
      return opts.raw ? r.text() : r.json();
    });
  }
  function repoPath(s) { return '/repos/' + cfg.owner + '/' + cfg.repo + s; }
  function encPath(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  function niceErr(e) {
    if (e.status === 401) return 'Token galat ya expire ho gaya hai. Naya token banao.';
    if (e.status === 403) return 'Permission nahi mili ya limit lag gayi: ' + e.message;
    if (e.status === 404) return 'Repo/file nahi mila, ya token ko is repo ka access nahi hai.';
    return e.message;
  }
  function readFile(p) {
    return gh(repoPath('/contents/' + encPath(p) + '?ref=' + encodeURIComponent(cfg.branch)), { raw: true }).catch(function (e) { if (e.status === 404) return null; throw e; });
  }
  function listJson(dir) {
    return gh(repoPath('/contents/' + dir + '?ref=' + encodeURIComponent(cfg.branch))).catch(function (e) { if (e.status === 404) return []; throw e; }).then(function (items) {
      var files = (items || []).filter(function (i) { return /\.json$/.test(i.name); }), out = [], idx = 0;
      function worker() {
        if (idx >= files.length) return Promise.resolve();
        var f = files[idx++];
        return readFile(f.path).then(function (t) { try { var o = JSON.parse(t); o._file = f.path; out.push(o); } catch (e) {} }).then(worker);
      }
      var ws = []; for (var i = 0; i < 6; i++) ws.push(worker());
      return Promise.all(ws).then(function () { return out; });
    });
  }
  /* One commit = many files (kam deploys) */
  function commitFiles(files, message) {
    var branch = cfg.branch, headSha, baseTree;
    return gh(repoPath('/git/ref/heads/' + encodeURIComponent(branch))).then(function (ref) {
      headSha = ref.object.sha; return gh(repoPath('/git/commits/' + headSha));
    }).then(function (c) {
      baseTree = c.tree.sha;
      return Promise.all(files.map(function (f) {
        if (f.del) return { path: f.path, mode: '100644', type: 'blob', sha: null };
        return gh(repoPath('/git/blobs'), { method: 'POST', body: { content: f.b64, encoding: 'base64' } }).then(function (b) { return { path: f.path, mode: '100644', type: 'blob', sha: b.sha }; });
      }));
    }).then(function (tree) {
      return gh(repoPath('/git/trees'), { method: 'POST', body: { base_tree: baseTree, tree: tree } });
    }).then(function (t) {
      return gh(repoPath('/git/commits'), { method: 'POST', body: { message: message, tree: t.sha, parents: [headSha] } });
    }).then(function (c) {
      return gh(repoPath('/git/refs/heads/' + encodeURIComponent(branch)), { method: 'PATCH', body: { sha: c.sha } });
    });
  }
  function jsonFile(path, obj) { return { path: path, b64: b64FromText(JSON.stringify(obj, null, 2) + '\n') }; }
  function attachPending(files, jsonStr) {
    Object.keys(pending).forEach(function (k) { var w = pending[k].web; if (jsonStr.indexOf(w) > -1 || (w.match(/-(512|192|180)\.png$/) && jsonStr.indexOf(w.replace(/-(512|192|180)\.png$/, '')) > -1)) files.push({ path: k, b64: pending[k].b64 }); });
  }
  function done(msg) { pending = {}; toast(msg || 'Save ho gaya ✓  Website 1–2 min me update hogi.', 'ok'); }

  /* ---------------- images (browser me chhoti/fast bana deta hai) ---------------- */
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), i = new Image();
      i.onload = function () { URL.revokeObjectURL(u); res(i); };
      i.onerror = function () { URL.revokeObjectURL(u); rej(new Error('Ye image khul nahi payi')); };
      i.src = u;
    });
  }
  function toBlob(cv, type, q) { return new Promise(function (res) { cv.toBlob(res, type, q); }); }
  function readB64(blob) { return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res({ dataUrl: fr.result, b64: String(fr.result).split(',')[1] }); }; fr.readAsDataURL(blob); }); }
  function extOf(blob) { return blob.type === 'image/webp' ? 'webp' : blob.type === 'image/jpeg' ? 'jpg' : 'png'; }
  function pickFile(cb) { var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = function () { if (i.files[0]) cb(i.files[0]); }; i.click(); }
  function scaled(file, maxW, maxH) {
    return loadImage(file).then(function (img) {
      var k = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
      return toBlob(cv, 'image/webp', 0.85).then(function (b) { if (!b) throw new Error('Image process nahi hui'); return readB64(b).then(function (r) { return { w: w, h: h, ext: extOf(b), dataUrl: r.dataUrl, b64: r.b64 }; }); });
    });
  }
  function coverCanvas(img, w, h, bg) {
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h; var x = cv.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    var k = Math.max(w / img.naturalWidth, h / img.naturalHeight), dw = img.naturalWidth * k, dh = img.naturalHeight * k;
    x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh); return cv;
  }
  function addPending(path, r) { pending['static' + path] = { b64: r.b64, dataUrl: r.dataUrl, web: path }; }
  function pendUrl(web) { var p = pending['static' + web]; return p ? p.dataUrl : web; }

  /* ---------------- shell ---------------- */
  function shell(inner, o) {
    o = o || {};
    var tabs = TABS.map(function (t) { return '<button type="button" data-tab="' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' + t[1] + '</button>'; }).join('');
    app.innerHTML = '<div class="a-bar"><div class="in"><h1>' + (o.title || '🛠 Admin') + '</h1><div class="r">' + (o.right || '<a class="btn btn-ghost btn-sm" href="/" target="_blank" rel="noopener">Site ↗</a><button class="btn btn-ghost btn-sm" id="out" type="button">Logout</button>') + '</div></div>' + (o.noTabs ? '' : '<div class="a-nav">' + tabs + '</div>') + '</div><div class="a-main">' + inner + '</div>';
    $$('.a-nav [data-tab]').forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-tab')); }; });
    if ($('#out')) $('#out').onclick = function () { if (confirm('Logout karein? Token is browser se hat jayega.')) { try { localStorage.removeItem(LS); } catch (e) {} cfg = null; viewConnect(); } };
  }
  function go(t) { tab = t; ({ posts: viewPosts, pages: viewPages, cats: viewCats, settings: viewSettings, code: viewCode })[t](); window.scrollTo(0, 0); }
  function reload() {
    return Promise.all([readFile('site.config.json'), listJson('content/posts'), listJson('content/pages')]).then(function (r) {
      if (!r[0]) throw new Error('site.config.json repo me nahi mili. Poori website files upload hui hain na?');
      site = JSON.parse(r[0]); sd = null;
      posts =r[1].sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      pages = r[2].sort(function (a, b) { return (a.order || 100) - (b.order || 100); });
    });
  }
  function boot() {
    shell('<p class="a-muted"><span class="a-spin"></span> Load ho raha hai…</p>');
    reload().then(function () { go(tab); }).catch(function (e) { if (e.status === 401 || e.status === 404) return viewConnect(niceErr(e)); shell('<div class="a-card"><p class="a-hint bad">' + esc(niceErr(e)) + '</p><div class="a-actions"><button class="btn btn-grad" id="rt">Retry</button></div></div>'); $('#rt').onclick = boot; });
  }
  function saveThen(files, msg, after, btn, okMsg) {
    if (btn) spin(btn);
    return commitFiles(files, msg).then(function () { done(okMsg); return reload(); }).then(function () { after(); })
      .catch(function (e) { if (btn) { btn.disabled = false; btn.innerHTML = btn.getAttribute('data-label') || 'Save'; } toast(niceErr(e), 'err'); });
  }

  /* ---------------- connect ---------------- */
  function viewConnect(err) {
    var c = cfg || {};
    shell('<div class="a-card"><h2>GitHub se connect karo</h2><p class="a-muted">Ek baar details bharo. Ye sirf is device ke browser me save hoti hain. Sirf apne personal phone/laptop par use karo.</p>' +
      (err ? '<p class="a-hint bad" style="margin-top:.8rem">' + esc(err) + '</p>' : '') +
      '<div class="a-row two">' + fld('o', 'GitHub username', c.owner || '', { ph: 'e.g. Ramendra25' }) + fld('r', 'Repository name', c.repo || '', { ph: 'e.g. tech-ai-solution' }) + '</div>' +
      '<div class="a-row two">' + fld('b', 'Branch', c.branch || 'main') + fld('t', 'GitHub token', c.token || '', { type: 'password', ph: 'github_pat_…' }) + '</div>' +
      '<details class="a-help"><summary>Token kaise banaye?</summary><ol><li>GitHub → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token.</li><li>Repository access: <b>Only select repositories</b> → sirf apni website ka repo chuno.</li><li>Permissions → Repository permissions → <b>Contents: Read and write</b>.</li><li>Expiration lamba rakho (jaise 1 saal), Generate karke token yahan paste karo.</li></ol></details>' +
      '<div class="a-actions"><button class="btn btn-grad" id="go">Connect</button></div></div>', { title: '🔐 Admin – Connect', noTabs: true, right: ' ' });
    $('#go').onclick = function () {
      var btn = $('#go');
      cfg = { owner: val('o'), repo: val('r'), branch: val('b') || 'main', token: val('t') };
      if (!cfg.owner || !cfg.repo || !cfg.token) return viewConnect('Saari details bharo.');
      spin(btn, 'Checking…');
      gh(repoPath('')).then(function (r) {
        if (r.permissions && !r.permissions.push) throw new Error('Token ko is repo me likhne (write) ki permission nahi hai. Contents: Read and write do.');
        saveCfg(); boot();
      }).catch(function (e) { viewConnect(niceErr(e)); });
    };
  }

  /* ---------------- editor helpers (posts + pages) ---------------- */
  function snippet(kind) {
    return ({
      h2: ['<h2>', 'Heading', '</h2>\n'], h3: ['<h3>', 'Sub heading', '</h3>\n'], b: ['<strong>', 'bold text', '</strong>'], p: ['<p>', 'Paragraph likho', '</p>\n'],
      ul: ['<ul>\n<li>', 'Point 1', '</li>\n<li>Point 2</li>\n</ul>\n'], ol: ['<ol>\n<li>', 'Step 1', '</li>\n<li>Step 2</li>\n</ol>\n'],
      a: ['<a href="https://">', 'link text', '</a>'],
      prompt: ['<div class="prompt-box"><span class="label">Prompt</span><pre>', 'Yahan prompt likho', '</pre></div>\n'],
      tip: ['<div class="tip"><strong>Tip:</strong> ', 'tip likho', '</div>\n'], quote: ['<blockquote>', 'quote', '</blockquote>\n']
    })[kind];
  }
  function insertText(open, mid, close) {
    var ta = $('#body'); if (!ta) return;
    var a = ta.selectionStart, b = ta.selectionEnd, sel = ta.value.slice(a, b) || mid;
    ta.value = ta.value.slice(0, a) + open + sel + close + ta.value.slice(b);
    ta.focus(); ta.selectionStart = a + open.length; ta.selectionEnd = a + open.length + sel.length; ed.body = ta.value;
  }
  function toolbar(withTokens) {
    return '<div class="a-tools">' + [['h2', 'H2'], ['h3', 'H3'], ['p', '¶'], ['b', 'Bold'], ['ul', '• List'], ['ol', '1. List'], ['a', '🔗 Link'], ['prompt', '📋 Prompt box'], ['tip', '💡 Tip'], ['quote', '❝ Quote']].map(function (x) { return '<button type="button" data-ins="' + x[0] + '">' + x[1] + '</button>'; }).join('') +
      '<button type="button" id="img">🖼 Image</button>' +
      (withTokens ? '<select id="tok" style="min-height:40px;border-radius:10px;border:1px solid var(--border);background:var(--surface2);color:var(--text);padding:0 .5rem"><option value="">＋ Auto-fill token</option>' + TOKENS.map(function (t) { return '<option value="{{' + t + '}}">{{' + t + '}}</option>'; }).join('') + '</select>' : '') + '</div>';
  }
  function bindToolbar() {
    $$('[data-ins]').forEach(function (b) { b.onclick = function () { var s = snippet(b.getAttribute('data-ins')); insertText(s[0], s[1], s[2]); }; });
    if ($('#tok')) $('#tok').onchange = function () { if (this.value) insertText(this.value, '', ''); this.value = ''; };
    $('#img').onclick = function () {
      pickFile(function (f) {
        scaled(f, 1280, 4000).then(function (r) {
          var web = '/uploads/' + (slugify(ed.slug || ed.title) || 'img') + '-' + Date.now().toString(36) + '.' + r.ext; addPending(web, r);
          var alt = prompt('Image ka short description (alt text, SEO ke liye):', ed.title || '') || '';
          insertText('\n<img src="' + web + '" alt="' + esc(alt) + '" width="' + r.w + '" height="' + r.h + '" loading="lazy">\n', '', '');
          toast('Image add ho gayi. Save karne par upload hogi.', 'ok');
        }).catch(function (e) { toast(e.message, 'err'); });
      });
    };
  }
  function tokenPreview(html) {
    var s = site || {}, vals = { name: s.name, tagline: s.tagline, email: s.email, phone: s.phone, address: s.address, siteUrl: location.origin, year: new Date().getFullYear(), updated: today(), social_buttons: '[social buttons]', social_links: '[social links]', category_list: '[category list]', contact_details: '[contact details]' };
    return html.replace(/\{\{\s*([A-Za-z_]+)\s*\}\}/g, function (m, k) { return vals[k] != null ? esc(vals[k]) : m; });
  }
  function renderPreview() {
    var html = tokenPreview(ed.body).replace(/(src=")(\/uploads\/[^"]+)(")/g, function (m, a, u, c) { return a + pendUrl(u) + c; });
    $('#pv').innerHTML = '<div class="prose">' + html + '</div>';
    $$('#pv .prompt-box').forEach(function (b) { if (!b.querySelector('.copy-btn')) { var x = document.createElement('button'); x.className = 'copy-btn'; x.type = 'button'; x.textContent = '📋 Copy prompt'; b.appendChild(x); } });
  }
  function editorTabs() {
    return '<div class="a-tabs"><button type="button" id="tEdit" class="' + (edTab === 'edit' ? 'on' : '') + '">HTML Editor</button><button type="button" id="tPrev" class="' + (edTab === 'preview' ? 'on' : '') + '">Preview</button></div>';
  }
  function bindTabs(rerender) {
    $('#tEdit').onclick = function () { edTab = 'edit'; rerender(true); };
    $('#tPrev').onclick = function () { edTab = 'preview'; rerender(true); renderPreview(); };
    if (edTab === 'preview') renderPreview();
  }
  function seoHints() {
    var t = $('#title'), d = $('#desc'); if (!t || !$('#tl')) return;
    var tl = t.value.trim().length, dl = d.value.trim().length;
    $('#tl').className = 'a-hint ' + (tl === 0 ? '' : tl <= 60 ? 'ok' : 'warn'); $('#tl').textContent = tl + ' / 60 characters' + (tl > 60 ? ' (Google me kat sakta hai)' : '');
    $('#dl').className = 'a-hint ' + (dl === 0 ? '' : (dl >= 120 && dl <= 160) ? 'ok' : 'warn'); $('#dl').textContent = dl + ' / 160 characters (best: 120–160)';
  }

  /* ================= POSTS ================= */
  function viewPosts() {
    tab = 'posts';
    var list = posts.length ? posts.map(function (p, i) {
      var c = catOf(p.category);
      return '<button class="a-item c-x" style="--c1:' + esc(c.c1) + ';--c2:' + esc(c.c2) + '" data-i="' + i + '"><span class="em">' + esc(p.emoji || c.emoji) + '</span><span><strong>' + esc(p.title) + (p.draft ? '<span class="tag-draft">DRAFT</span>' : '') + '</strong><small>' + esc(c.name) + ' · ' + esc(p.date) + '</small></span></button>';
    }).join('') : '<p class="a-muted">Abhi koi post nahi hai.</p>';
    shell('<div class="a-actions" style="margin:0 0 1rem"><button class="btn btn-grad" id="new">+ New post</button></div><div class="a-list">' + list + '</div>');
    $('#new').onclick = function () { openPost(null); };
    $$('.a-item').forEach(function (b) { b.onclick = function () { openPost(posts[+b.getAttribute('data-i')]); }; });
  }
  function openPost(p) {
    pending = {}; edTab = 'edit';
    ed = p ? clone(p) : { title: '', slug: '', category: (cats()[0] || {}).key || '', emoji: '', date: today(), description: '', tags: [], body: '', image: '', draft: false };
    ed._orig = p ? p._file : null; ed._touched = !!p; viewPostEditor();
  }
  function viewPostEditor(keep) {
    var opts = cats().map(function (c) { return '<option value="' + c.key + '"' + (c.key === ed.category ? ' selected' : '') + '>' + c.emoji + ' ' + esc(c.name) + '</option>'; }).join('');
    var cov = ed.image ? pendUrl(ed.image) : '';
    shell('<div class="a-card">' +
      '<div class="a-field"><label for="title">Title</label><input id="title" value="' + esc(ed.title) + '" placeholder="Post ka title" autocomplete="off"><span id="tl" class="a-hint"></span></div>' +
      '<div class="a-row three"><div class="a-field"><label for="cat">Category</label><select id="cat">' + opts + '</select></div>' +
      fld('date', 'Date', ed.date, { type: 'date' }) + fld('emoji', 'Emoji (cover)', ed.emoji, { max: 4, ph: '🔥' }) + '</div>' +
      '<div class="a-field"><label for="slug">URL slug</label><input id="slug" value="' + esc(ed.slug) + '" autocapitalize="none" autocomplete="off" placeholder="auto-ban-jayega"><span class="a-hint" id="url"></span></div>' +
      '<div class="a-field"><label for="desc">Meta description (Google me dikhta hai)</label><textarea id="desc" rows="3" placeholder="120–160 characters me post ka short summary">' + esc(ed.description) + '</textarea><span id="dl" class="a-hint"></span></div>' +
      fld('tags', 'Tags (comma se alag)', (ed.tags || []).join(', '), { ph: 'AI tools, prompts, students' }) +
      '<div class="a-field"><label>Cover image (optional)</label><div class="a-cover">' + (cov ? '<img src="' + esc(cov) + '" alt="">' : '<span class="a-muted">Nahi hai, emoji cover dikhega.</span>') + '<button class="btn btn-ghost btn-sm" id="cov" type="button">' + (ed.image ? 'Change' : 'Upload') + ' image</button>' + (ed.image ? '<button class="btn btn-ghost btn-sm" id="covx" type="button">Remove</button>' : '') + '</div></div>' +
      editorTabs() +
      '<div id="pane-edit" style="display:' + (edTab === 'edit' ? 'block' : 'none') + '">' + toolbar(false) + '<div class="a-field"><label for="body">Post content (HTML). Ad ya embed code bhi yahan paste kar sakte ho.</label><textarea id="body" spellcheck="true">' + esc(ed.body) + '</textarea></div></div>' +
      '<div id="pane-prev" style="display:' + (edTab === 'preview' ? 'block' : 'none') + '"><div class="a-preview"><h2 style="margin-bottom:.8rem">' + esc(ed.title || 'Untitled') + '</h2><div id="pv"></div></div></div>' +
      '<label class="a-check" style="margin-top:1rem"><input type="checkbox" id="draft"' + (ed.draft ? ' checked' : '') + '> Draft (website par publish mat karo)</label>' +
      '<div class="a-actions"><button class="btn btn-grad" id="save" data-label="💾 Save &amp; Publish">💾 Save &amp; Publish</button>' + (ed._orig ? '<button class="btn btn-danger" id="del">🗑 Delete</button>' : '') + '</div>' +
      '<p class="a-hint" style="margin-top:.8rem">Save karne ke baad Vercel 1–2 minute me website update kar dega.</p></div>',
      { title: ed._orig ? '✏️ Edit post' : '✨ New post', noTabs: true, right: '<button class="btn btn-ghost btn-sm" id="back" type="button">← Back</button>' });
    var title = $('#title'), slug = $('#slug');
    function syncUrl() { $('#url').textContent = 'URL: ' + location.origin + '/' + $('#cat').value + '/' + (slug.value || '…') + '/'; }
    title.oninput = function () { ed.title = title.value; if (!ed._touched && !ed._orig) { ed.slug = slugify(title.value); slug.value = ed.slug; } seoHints(); syncUrl(); };
    slug.oninput = function () { ed._touched = true; ed.slug = slugify(slug.value); syncUrl(); };
    slug.onblur = function () { slug.value = ed.slug; };
    $('#cat').onchange = function () { ed.category = $('#cat').value; syncUrl(); };
    $('#date').onchange = function () { ed.date = $('#date').value; };
    $('#emoji').oninput = function () { ed.emoji = $('#emoji').value; };
    $('#desc').oninput = function () { ed.description = $('#desc').value; seoHints(); };
    $('#tags').oninput = function () { ed.tags = $('#tags').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); };
    $('#body').oninput = function () { ed.body = $('#body').value; };
    $('#draft').onchange = function () { ed.draft = $('#draft').checked; };
    bindToolbar(); bindTabs(viewPostEditor);
    $('#cov').onclick = function () {
      pickFile(function (f) { scaled(f, 1280, 4000).then(function (r) { var web = '/uploads/' + (slugify(ed.slug || ed.title) || 'cover') + '-' + Date.now().toString(36) + '.' + r.ext; addPending(web, r); ed.image = web; viewPostEditor(true); }).catch(function (e) { toast(e.message, 'err'); }); });
    };
    if ($('#covx')) $('#covx').onclick = function () { ed.image = ''; viewPostEditor(true); };
    $('#back').onclick = function () { if (confirm('Bina save kiye wapas jaayein?')) go('posts'); };
    $('#save').onclick = savePost;
    if ($('#del')) $('#del').onclick = function () {
      if (!confirm('Is post ko permanently delete karein?\n\n' + ed.title)) return;
      saveThen([{ path: ed._orig, del: true }], 'Delete post: ' + ed.title, function () { go('posts'); }, $('#del'), 'Post delete ho gaya.');
    };
    seoHints(); syncUrl(); if (!keep) window.scrollTo(0, 0);
  }
  function savePost() {
    ed.title = val('title'); ed.body = $('#body').value; ed.description = val('desc');
    if (!ed.slug) ed.slug = slugify(ed.title) || ('post-' + Date.now().toString(36));
    if (!ed.title) return toast('Title likho.', 'err');
    if (!ed.body.trim()) return toast('Post ka content khali hai.', 'err');
    if (!ed.category) return toast('Pehle Categories tab me ek category banao.', 'err');
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(ed.slug) || ed.slug === 'page') return toast('Slug sirf a-z, 0-9 aur "-" ho sakta hai (aur "page" nahi).', 'err');
    var path = 'content/posts/' + ed.slug + '.json';
    if (posts.some(function (p) { return p._file === path && p._file !== ed._orig; })) return toast('Is slug ka post pehle se hai. Slug badlo.', 'err');
    var data = { title: ed.title, slug: ed.slug, category: ed.category, emoji: ed.emoji || '', date: ed.date || today(), description: ed.description, tags: ed.tags || [], image: ed.image || '', draft: !!ed.draft, body: ed.body };
    if (ed._orig) data.updated = today();
    var f = jsonFile(path, data), files = [f]; attachPending(files, JSON.stringify(data));
    if (ed._orig && ed._orig !== path) files.push({ path: ed._orig, del: true });
    saveThen(files, (ed._orig ? 'Update post: ' : 'New post: ') + ed.title, function () { go('posts'); }, $('#save'), ed.draft ? 'Draft save ho gaya ✓' : 'Publish ho gaya ✓  Website 1–2 min me update hogi.');
  }

  /* ================= PAGES ================= */
  function viewPages() {
    tab = 'pages';
    var list = pages.length ? pages.map(function (p, i) {
      return '<button class="a-item" data-i="' + i + '" style="--c1:#8b5cf6;--c2:#22d3ee"><span class="em">📄</span><span><strong>' + esc(p.title) + '<span class="a-badges">' + (p.inMenu ? '<i>MENU</i>' : '') + (p.inFooter ? '<i>FOOTER</i>' : '') + (p.draft ? '<i>DRAFT</i>' : '') + '</span></strong><small>/' + esc(p.slug) + '/</small></span></button>';
    }).join('') : '<p class="a-muted">Abhi koi page nahi hai.</p>';
    shell('<p class="a-muted" style="margin-bottom:.8rem">About, Contact, Privacy Policy, Terms jaise pages yahan se edit karo, nayi page banao ya hata do.</p><div class="a-actions" style="margin:0 0 1rem"><button class="btn btn-grad" id="new">+ New page</button></div><div class="a-list">' + list + '</div>');
    $('#new').onclick = function () { openPage(null); };
    $$('.a-item').forEach(function (b) { b.onclick = function () { openPage(pages[+b.getAttribute('data-i')]); }; });
  }
  function openPage(p) {
    pending = {}; edTab = 'edit';
    ed = p ? clone(p) : { title: '', slug: '', description: '', order: 100, inMenu: false, inFooter: false, draft: false, body: '' };
    ed._orig = p ? p._file : null; ed._touched = !!p; viewPageEditor();
  }
  function viewPageEditor(keep) {
    shell('<div class="a-card">' +
      '<div class="a-field"><label for="title">Page title</label><input id="title" value="' + esc(ed.title) + '" placeholder="e.g. FAQ" autocomplete="off"><span id="tl" class="a-hint"></span></div>' +
      '<div class="a-row two"><div class="a-field"><label for="slug">URL slug</label><input id="slug" value="' + esc(ed.slug) + '" autocapitalize="none" autocomplete="off" placeholder="faq"><span class="a-hint" id="url"></span></div>' + fld('order', 'Order (chhota number pehle dikhta hai)', ed.order, { type: 'number' }) + '</div>' +
      '<div class="a-field"><label for="desc">Meta description</label><textarea id="desc" rows="2">' + esc(ed.description) + '</textarea><span id="dl" class="a-hint"></span></div>' +
      '<label class="a-check"><input type="checkbox" id="inMenu"' + (ed.inMenu ? ' checked' : '') + '> Top menu me dikhao</label>' +
      '<label class="a-check"><input type="checkbox" id="inFooter"' + (ed.inFooter ? ' checked' : '') + '> Footer (Company list) me dikhao</label>' +
      editorTabs() +
      '<div id="pane-edit" style="display:' + (edTab === 'edit' ? 'block' : 'none') + '">' + toolbar(true) + '<div class="a-field"><label for="body">Page content (HTML). <code>{{name}}</code>, <code>{{email}}</code> jaise tokens site settings se apne aap bhar jaate hain.</label><textarea id="body" spellcheck="true">' + esc(ed.body) + '</textarea></div></div>' +
      '<div id="pane-prev" style="display:' + (edTab === 'preview' ? 'block' : 'none') + '"><div class="a-preview"><h2 style="margin-bottom:.8rem">' + esc(ed.title || 'Untitled') + '</h2><div id="pv"></div></div></div>' +
      '<label class="a-check" style="margin-top:1rem"><input type="checkbox" id="draft"' + (ed.draft ? ' checked' : '') + '> Draft (website par publish mat karo)</label>' +
      '<div class="a-actions"><button class="btn btn-grad" id="save" data-label="💾 Save &amp; Publish">💾 Save &amp; Publish</button>' + (ed._orig ? '<button class="btn btn-danger" id="del">🗑 Delete</button>' : '') + '</div></div>',
      { title: ed._orig ? '✏️ Edit page' : '✨ New page', noTabs: true, right: '<button class="btn btn-ghost btn-sm" id="back" type="button">← Back</button>' });
    var title = $('#title'), slug = $('#slug');
    function syncUrl() { $('#url').textContent = 'URL: ' + location.origin + '/' + (slug.value || '…') + '/'; }
    title.oninput = function () { ed.title = title.value; if (!ed._touched && !ed._orig) { ed.slug = slugify(title.value); slug.value = ed.slug; } seoHints(); syncUrl(); };
    slug.oninput = function () { ed._touched = true; ed.slug = slugify(slug.value); syncUrl(); };
    slug.onblur = function () { slug.value = ed.slug; };
    $('#desc').oninput = function () { ed.description = $('#desc').value; seoHints(); };
    $('#order').oninput = function () { ed.order = +$('#order').value || 100; };
    $('#inMenu').onchange = function () { ed.inMenu = this.checked; };
    $('#inFooter').onchange = function () { ed.inFooter = this.checked; };
    $('#draft').onchange = function () { ed.draft = this.checked; };
    $('#body').oninput = function () { ed.body = $('#body').value; };
    bindToolbar(); bindTabs(viewPageEditor);
    $('#back').onclick = function () { if (confirm('Bina save kiye wapas jaayein?')) go('pages'); };
    $('#save').onclick = savePage;
    if ($('#del')) $('#del').onclick = function () {
      var warn = ed.slug === 'privacy-policy' ? '\n\nDhyan: AdSense ke liye Privacy Policy page zaroori hota hai.' : '';
      if (!confirm('Is page ko permanently delete karein?\n\n' + ed.title + warn)) return;
      saveThen([{ path: ed._orig, del: true }], 'Delete page: ' + ed.title, function () { go('pages'); }, $('#del'), 'Page delete ho gaya.');
    };
    seoHints(); syncUrl(); if (!keep) window.scrollTo(0, 0);
  }
  function savePage() {
    ed.title = val('title'); ed.body = $('#body').value; ed.description = val('desc');
    if (!ed.title) return toast('Title likho.', 'err');
    if (!ed.slug) ed.slug = slugify(ed.title);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(ed.slug)) return toast('Slug sirf a-z, 0-9 aur "-" ho sakta hai.', 'err');
    if (RESERVED.indexOf(ed.slug) > -1 || cats().some(function (c) { return c.key === ed.slug; })) return toast('Ye slug reserved hai (category ya system naam). Dusra slug rakho.', 'err');
    var path = 'content/pages/' + ed.slug + '.json';
    if (pages.some(function (p) { return p._file === path && p._file !== ed._orig; })) return toast('Is slug ka page pehle se hai.', 'err');
    var data = { title: ed.title, slug: ed.slug, description: ed.description, order: +ed.order || 100, inMenu: !!ed.inMenu, inFooter: !!ed.inFooter, draft: !!ed.draft, updated: today(), body: ed.body };
    var files = [jsonFile(path, data)]; attachPending(files, JSON.stringify(data));
    if (ed._orig && ed._orig !== path) files.push({ path: ed._orig, del: true });
    saveThen(files, (ed._orig ? 'Update page: ' : 'New page: ') + ed.title, function () { go('pages'); }, $('#save'), 'Page save ho gaya ✓  Website 1–2 min me update hogi.');
  }

  /* ================= CATEGORIES ================= */
  function viewCats() {
    tab = 'cats';
    var list = cats().map(function (c, i) {
      var n = posts.filter(function (p) { return p.category === c.key; }).length;
      return '<div class="a-row-item"><button class="a-item" data-i="' + i + '" style="--c1:' + esc(c.c1) + ';--c2:' + esc(c.c2) + '"><span class="em">' + esc(c.emoji) + '</span><span><strong>' + esc(c.name) + '</strong><small>/' + esc(c.key) + '/ · ' + n + ' posts</small></span></button><div class="a-order"><button type="button" data-up="' + i + '" aria-label="Upar">↑</button><button type="button" data-dn="' + i + '" aria-label="Neeche">↓</button></div></div>';
    }).join('');
    shell('<p class="a-muted" style="margin-bottom:.8rem">Categories ka order wahi hai jo website ke menu me dikhta hai. Menu ke pehle 4 categories phone ke neeche wale bar me aate hain.</p><div class="a-actions" style="margin:0 0 1rem"><button class="btn btn-grad" id="new">+ Add category</button></div><div class="a-list">' + (list || '<p class="a-muted">Koi category nahi.</p>') + '</div>');
    $('#new').onclick = function () { openCat(-1); };
    $$('.a-item').forEach(function (b) { b.onclick = function () { openCat(+b.getAttribute('data-i')); }; });
    $$('[data-up],[data-dn]').forEach(function (b) {
      b.onclick = function () {
        var up = b.hasAttribute('data-up'), i = +b.getAttribute(up ? 'data-up' : 'data-dn'), j = up ? i - 1 : i + 1, arr = clone(site.categories);
        if (j < 0 || j >= arr.length) return;
        var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        var n = Object.assign({}, site, { categories: arr });
        saveThen([jsonFile('site.config.json', n)], 'Reorder categories', viewCats, null, 'Order badal gaya ✓');
      };
    });
  }
  function openCat(i) {
    ed = i >= 0 ? clone(site.categories[i]) : { key: '', name: '', emoji: '📁', title: '', desc: '', c1: '#8b5cf6', c2: '#6366f1' };
    ed._i = i; ed._touched = i >= 0; viewCatEditor();
  }
  function viewCatEditor() {
    var n = ed._i >= 0 ? posts.filter(function (p) { return p.category === ed.key; }).length : 0;
    shell('<div class="a-card">' +
      '<div class="a-row two">' + fld('c_name', 'Category name', ed.name, { ph: 'e.g. Reviews' }) + fld('c_emoji', 'Emoji', ed.emoji, { max: 4 }) + '</div>' +
      fld('c_key', 'URL key', ed.key, { ro: ed._i >= 0, ph: 'reviews', hint: ed._i >= 0 ? 'Key badal nahi sakte (URL bigad jayega).' : 'Auto banta hai. URL: /<b>key</b>/' }) +
      fld('c_title', 'SEO page title (Google me dikhta hai, ~60 chars)', ed.title, { ph: 'Best Product Reviews & Buying Guides' }) +
      fld('c_desc', 'Description', ed.desc, { area: true, rows: 3 }) +
      '<div class="a-row two"><div class="a-field"><label>Colour 1</label><div class="a-color"><input type="color" id="c_c1" value="' + esc(ed.c1) + '"></div></div><div class="a-field"><label>Colour 2</label><div class="a-color"><input type="color" id="c_c2" value="' + esc(ed.c2) + '"></div></div></div>' +
      '<div class="a-actions"><button class="btn btn-grad" id="save" data-label="💾 Save category">💾 Save category</button>' + (ed._i >= 0 ? '<button class="btn btn-danger" id="del">🗑 Delete</button>' : '') + '</div>' +
      (ed._i >= 0 && n ? '<p class="a-hint" style="margin-top:.8rem">Is category me ' + n + ' posts hain.</p>' : '') + '</div>',
      { title: ed._i >= 0 ? '✏️ Edit category' : '✨ New category', noTabs: true, right: '<button class="btn btn-ghost btn-sm" id="back" type="button">← Back</button>' });
    $('#c_name').oninput = function () { if (!ed._touched) { var k = slugify(this.value); $('#c_key').value = k; } };
    $('#c_key').oninput = function () { ed._touched = true; };
    $('#back').onclick = function () { go('cats'); };
    $('#save').onclick = saveCat;
    if ($('#del')) $('#del').onclick = function () {
      var c = posts.filter(function (p) { return p.category === ed.key; }).length;
      if (!confirm('Category "' + ed.name + '" delete karein?' + (c ? '\n\nIs me ' + c + ' posts hain. Wo website par dikhna band ho jayenge (GitHub me file bachi rahegi). Pehle unhe dusri category me daal do to behtar.' : ''))) return;
      var n = Object.assign({}, site, { categories: site.categories.filter(function (x, i) { return i !== ed._i; }) });
      saveThen([jsonFile('site.config.json', n)], 'Delete category: ' + ed.name, function () { go('cats'); }, $('#del'), 'Category delete ho gayi.');
    };
  }
  function saveCat() {
    var c = { key: slugify(val('c_key') || val('c_name')), name: val('c_name'), emoji: val('c_emoji') || '📁', title: val('c_title'), desc: val('c_desc'), c1: val('c_c1'), c2: val('c_c2') };
    if (!c.name) return toast('Category ka naam likho.', 'err');
    if (!c.key) return toast('URL key banane ke liye English naam/key likho (a-z, 0-9).', 'err');
    if (!c.title) c.title = c.name;
    if (ed._i < 0) {
      if (RESERVED.indexOf(c.key) > -1 || pages.some(function (p) { return p.slug === c.key; })) return toast('Ye key reserved hai ya kisi page ka slug hai.', 'err');
      if (cats().some(function (x) { return x.key === c.key; })) return toast('Is key ki category pehle se hai.', 'err');
    }
    var arr = clone(site.categories); if (ed._i >= 0) arr[ed._i] = Object.assign({}, arr[ed._i], c); else arr.push(c);
    var n = Object.assign({}, site, { categories: arr });
    saveThen([jsonFile('site.config.json', n)], (ed._i >= 0 ? 'Update category: ' : 'New category: ') + c.name, function () { go('cats'); }, $('#save'), 'Category save ho gayi ✓  Website 1–2 min me update hogi.');
  }

  /* ================= SETTINGS ================= */
  var SOC_NAMES = ['Telegram', 'YouTube', 'Instagram', 'Facebook', 'WhatsApp', 'X', 'LinkedIn'];
  function viewSettings(keep) {
    tab = 'settings';
    if (!sd) sd = clone(site);
    var s = sd, h = s.home || {}, c = s.cta || {};
    function media(label, key, path, hint) {
      return '<div class="a-field"><label>' + label + '</label><div class="a-media">' + (path ? '<img src="' + esc(pendUrl(path)) + '" alt="">' : '<span class="a-muted">Default</span>') + '<button class="btn btn-ghost btn-sm" type="button" data-up="' + key + '">' + (path ? 'Change' : 'Upload') + '</button>' + (path ? '<button class="btn btn-ghost btn-sm" type="button" data-rm="' + key + '">Remove</button>' : '') + '</div><span class="a-hint">' + hint + '</span></div>';
    }
    var iconPrev = s.iconBase ? s.iconBase + '-192.png' : '';
    var soc = (s.socials || []).map(function (x, i) {
      return '<div class="a-soc" data-r="' + i + '"><input class="sn" list="socnames" value="' + esc(x.name) + '" placeholder="Name (Telegram)"><input class="su" type="url" value="' + esc(x.url) + '" placeholder="https://…" autocapitalize="none"><button class="btn btn-ghost btn-sm x" type="button" data-sx="' + i + '">Remove</button></div>';
    }).join('');
    shell('<datalist id="socnames">' + SOC_NAMES.map(function (n) { return '<option value="' + n + '">'; }).join('') + '</datalist>' +
      '<div class="a-card"><h2 class="a-sec">🏷 Brand</h2>' + fld('s_name', 'Website ka naam', s.name) + fld('s_short', 'Chhota naam (phone home screen icon ke neeche)', s.short || '', { max: 16 }) + '<div class="a-row two">' + fld('s_tagline', 'Tagline', s.tagline) + fld('s_author', 'Author naam (posts me dikhta hai)', s.author) + '</div>' +
      fld('s_desc', 'Default description (Google me home page par dikhta hai)', s.description, { area: true, rows: 3 }) +
      '<div class="a-row three"><div class="a-field"><label>Colour 1</label><div class="a-color"><input type="color" id="s_accent" value="' + esc(s.accent || '#8b5cf6') + '"></div></div><div class="a-field"><label>Colour 2</label><div class="a-color"><input type="color" id="s_accent2" value="' + esc(s.accent2 || '#22d3ee') + '"></div></div>' + fld('s_mark', 'Logo icon text', s.markText || '', { max: 3, hint: 'Logo image na ho tab ye dikhta hai' }) + '</div></div>' +
      '<div class="a-card"><h2 class="a-sec">🖼 Logo & icons</h2>' + media('Logo (header + footer)', 'logo', s.logo, 'Transparent PNG/WebP achha rehta hai. Apne aap chhota (fast) ho jata hai.') +
      media('Site icon (browser tab / phone home screen)', 'icon', iconPrev, 'Square image (kam se kam 512×512) upload karo.') +
      media('Social share image (WhatsApp/Facebook preview)', 'og', s.ogImage, '1200×630 best hai. Apne aap crop ho jati hai.') + '</div>' +
      '<div class="a-card"><h2 class="a-sec">🏠 Home page text</h2>' + fld('h_eyebrow', 'Chhota badge text (khali = hide)', h.eyebrow || '') + fld('h_headline', 'Main heading', h.headline || '', { hint: 'Rang wale (gradient) words ko <b>{ }</b> me likho. Jaise: Smart {AI Prompts} & Games' }) + fld('h_lead', 'Heading ke neeche ka text', h.lead || '', { area: true, rows: 3 }) + '</div>' +
      '<div class="a-card"><h2 class="a-sec">📞 Contact details</h2>' + fld('s_email', 'Email', s.email, { type: 'email' }) + '<div class="a-row two">' + fld('s_phone', 'Phone / WhatsApp (optional)', s.phone || '') + fld('s_address', 'Address (optional)', s.address || '') + '</div><p class="a-hint">Ye Contact page, Privacy Policy aur footer me apne aap lag jaata hai.</p></div>' +
      '<div class="a-card"><h2 class="a-sec">🔗 Social links</h2><p class="a-muted">Ye header menu, footer aur community boxes me dikhte hain.</p><div id="socs">' + soc + '</div><div class="a-actions" style="margin-top:.7rem"><button class="btn btn-ghost btn-sm" id="addsoc" type="button">+ Add link</button></div></div>' +
      '<div class="a-card"><h2 class="a-sec">📣 Community box & footer</h2>' + fld('c_title', 'Community box title', c.title || '') + fld('c_text', 'Community box text', c.text || '', { area: true, rows: 2 }) + fld('s_footer', 'Footer me logo ke neeche ka text', s.footerText || '', { area: true, rows: 2 }) + '</div>' +
      '<div class="a-card"><h2 class="a-sec">🌐 Advanced</h2>' + fld('s_url', 'Website URL', s.siteUrl || '', { ph: 'https://yourdomain.com', hint: 'Vercel me <code>SITE_URL</code> variable set hai to wahi use hota hai. Khali chhodo to Vercel ka link use hota hai.' }) + fld('s_upd', '"Last updated" date (legal pages)', s.legalUpdated || today(), { type: 'date' }) +
      '<label class="a-check"><input type="checkbox" id="s_cookie"' + (s.cookie === false ? '' : ' checked') + '> Cookie notice dikhao</label></div>' +
      '<div class="a-savebar"><button class="btn btn-grad" id="save" data-label="💾 Save settings" style="width:100%">💾 Save settings</button></div>');
    $$('[data-up]').forEach(function (b) { b.onclick = function () { pickMedia(b.getAttribute('data-up')); }; });
    $$('[data-rm]').forEach(function (b) { b.onclick = function () { collectSettings(); var k = b.getAttribute('data-rm'); if (k === 'logo') sd.logo = ''; if (k === 'icon') sd.iconBase = ''; if (k === 'og') sd.ogImage = ''; viewSettings(true); }; });
    $$('[data-sx]').forEach(function (b) { b.onclick = function () { collectSettings(); sd.socials.splice(+b.getAttribute('data-sx'), 1); viewSettings(true); }; });
    $('#addsoc').onclick = function () { collectSettings(); sd.socials.push({ name: '', url: '' }); viewSettings(true); };
    $('#save').onclick = saveSettings;
    if (!keep) window.scrollTo(0, 0);
  }
  function collectSettings() {
    if (!$('#s_name')) return sd;
    sd.name = val('s_name'); sd.tagline = val('s_tagline'); sd.author = val('s_author'); sd.description = val('s_desc');
    sd.short = val('s_short'); sd.accent = val('s_accent'); sd.accent2 = val('s_accent2'); sd.markText = val('s_mark');
    sd.home = { eyebrow: val('h_eyebrow'), headline: val('h_headline'), lead: val('h_lead') };
    sd.email = val('s_email'); sd.phone = val('s_phone'); sd.address = val('s_address');
    sd.cta = { title: val('c_title'), text: val('c_text') }; sd.footerText = val('s_footer');
    sd.siteUrl = val('s_url').replace(/\/+$/, ''); sd.legalUpdated = val('s_upd') || today(); sd.cookie = $('#s_cookie').checked;
    sd.socials = $$('.a-soc').map(function (r) { return { name: $('.sn', r).value.trim(), url: $('.su', r).value.trim() }; });
    return sd;
  }
  function pickMedia(key) {
    collectSettings();
    pickFile(function (f) {
      var ts = Date.now().toString(36);
      loadImage(f).then(function (img) {
        if (key === 'logo') return scaled(f, 600, 120).then(function (r) { var web = '/uploads/logo-' + ts + '.' + r.ext; addPending(web, r); sd.logo = web; });
        if (key === 'og') { var cv = coverCanvas(img, 1200, 630, '#ffffff'); return toBlob(cv, 'image/jpeg', 0.86).then(function (b) { return readB64(b).then(function (r) { var web = '/uploads/og-' + ts + '.jpg'; addPending(web, r); sd.ogImage = web; }); }); }
        var sizes = [512, 192, 180], base = '/uploads/icon-' + ts;
        return Promise.all(sizes.map(function (z) { return toBlob(coverCanvas(img, z, z), 'image/png').then(function (b) { return readB64(b).then(function (r) { addPending(base + '-' + z + '.png', r); }); }); })).then(function () { sd.iconBase = base; });
      }).then(function () { viewSettings(true); }).catch(function (e) { toast(e.message, 'err'); });
    });
  }
  function saveSettings() {
    var n = Object.assign({}, site, pick(collectSettings()));
    if (!n.name) return toast('Website ka naam likho.', 'err');
    if (n.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(n.email)) return toast('Email sahi nahi lag raha.', 'err');
    if (n.siteUrl && !/^https?:\/\//.test(n.siteUrl)) return toast('Website URL https:// se shuru hona chahiye.', 'err');
    n.socials = (n.socials || []).filter(function (x) { return x.name || x.url; });
    for (var i = 0; i < n.socials.length; i++) if (!n.socials[i].name || !/^https?:\/\//.test(n.socials[i].url)) return toast('Social link ' + (i + 1) + ': naam aur https:// se shuru hone wala link dono chahiye.', 'err');
    delete n.telegram; delete n.youtube;
    var files = [jsonFile('site.config.json', n)]; attachPending(files, JSON.stringify(n));
    saveThen(files, 'Update site settings', function () { go('settings'); }, $('#save'), 'Settings save ho gayi ✓  Website 1–2 min me update hogi.');
  }
  var SET_KEYS = ['name', 'short', 'tagline', 'author', 'description', 'accent', 'accent2', 'markText', 'home', 'email', 'phone', 'address', 'cta', 'footerText', 'siteUrl', 'legalUpdated', 'cookie', 'socials', 'logo', 'iconBase', 'ogImage'];
  function pick(o) { var r = {}; SET_KEYS.forEach(function (k) { if (k in o) r[k] = o[k]; }); return r; }

  /* ================= CODE & ADS ================= */
  var CODE_FILES = [['c_head', 'partials/head-extra.html', '<head> code', 'Google Analytics, Search Console verification, AdSense script, Adsterra script yahan. Har page ke <head> me lagta hai.'],
    ['c_body', 'partials/body-end.html', 'Body ke end ka code', 'Jo scripts </body> se pehle chahiye (jaise Adsterra Social Bar / Popunder, chat widget).'],
    ['c_side', 'partials/ad-sidebar.html', 'Sidebar ad (har page ke sidebar me, sabse upar)', 'Banner (jaise 300x250) yahan paste karo. Khali = ad nahi.'],
    ['c_mid', 'partials/ad-post-middle.html', 'Post ke beech me ad (har post me 2nd paragraph ke baad)', 'In-article ad. Chhote post (5 paragraph se kam) me nahi dikhta. Khali = ad nahi.'],
    ['c_bot', 'partials/ad-post-bottom.html', 'Post ke neeche ad (share buttons ke baad)', 'Native Banner yahan achha lagta hai. Khali = ad nahi.'],
    ['c_ads', 'static/ads.txt', 'ads.txt', 'AdSense jo line de wo yahan paste karo. Har line alag.']];
  var codeOrig = {};
  function viewCode() {
    tab = 'code';
    shell('<p class="a-muted"><span class="a-spin"></span> Files load ho rahi hain…</p>');
    Promise.all(CODE_FILES.map(function (f) { return readFile(f[1]); })).then(function (r) {
      CODE_FILES.forEach(function (f, i) { codeOrig[f[1]] = r[i]; });
      shell('<div class="a-warn">⚠️ Yahan galat code daalne se website ka design bigad sakta hai. Sirf wahi code paste karo jo Google/Adsterra ne diya ho. Kuch bigad jaye to GitHub me file ka purana version restore kar sakte ho.</div>' +
        CODE_FILES.map(function (f, i) { return '<div class="a-card a-code"><h2 class="a-sec">' + esc(f[2]) + '</h2><p class="a-muted">' + esc(f[3]) + '</p><div class="a-field"><textarea id="' + f[0] + '" spellcheck="false" rows="7">' + esc(r[i] || '') + '</textarea></div></div>'; }).join('') +
        '<div class="a-savebar"><button class="btn btn-grad" id="save" data-label="💾 Save code" style="width:100%">💾 Save code</button></div>');
      $('#save').onclick = function () {
        var files = [];
        CODE_FILES.forEach(function (f) {
          var v = $('#' + f[0]).value, o = codeOrig[f[1]];
          if ((o || '') !== v) files.push({ path: f[1], b64: b64FromText(v) });
        });
        if (!files.length) return toast('Koi badlav nahi hai.', 'err');
        saveThen(files, 'Update code & ads files', viewCode, $('#save'), 'Code save ho gaya ✓  Website 1–2 min me update hogi.');
      };
    }).catch(function (e) { shell('<p class="a-hint bad">' + esc(niceErr(e)) + '</p>'); });
  }

  /* ---------------- start ---------------- */
  if (cfg && cfg.token && cfg.owner && cfg.repo) boot(); else viewConnect();
})();
