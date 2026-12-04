/* Tech AI Solution - Admin (sirf owner ke liye)
 * Kaise kaam karta hai: ye page seedha GitHub API se aapke repo me content/posts/*.json save karta hai.
 * Commit hote hi Vercel automatically site dobara build/deploy kar deta hai (1-2 minute).
 * Aapka GitHub token sirf aapke browser (localStorage) me rehta hai, kisi aur server par nahi jata.
 */
(function () {
  'use strict';
  var LS = 'tas_admin_v1';
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');
  var meta = { name: 'Tech AI Solution', siteUrl: location.origin, categories: [
    { key: 'prompt', name: 'Prompt', emoji: '✨' }, { key: 'game', name: 'Game', emoji: '🎮' },
    { key: 'news', name: 'News', emoji: '📰' }, { key: 'tools', name: 'Tools', emoji: '🧰' }] };
  var cfg = load();
  var posts = [];
  var ed = null;          // post being edited
  var pending = {};       // path -> {b64, dataUrl}  (images waiting for Save)
  var tab = 'edit';

  /* ---------------- helpers ---------------- */
  function load() { try { return JSON.parse(localStorage.getItem(LS)) || null; } catch (e) { return null; } }
  function saveCfg() { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(s, c) { return (c || document).querySelector(s); }
  function toast(msg, kind) {
    toastEl.className = 'show ' + (kind || ''); toastEl.textContent = msg;
    clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.className = ''; }, kind === 'err' ? 7000 : 3500);
  }
  function b64FromText(s) {
    var bytes = new TextEncoder().encode(s), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function textFromB64(b) {
    var bin = atob(b.replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function slugify(s) {
    return String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
  }
  function today() { var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  function catOf(k) { return meta.categories.filter(function (c) { return c.key === k; })[0] || meta.categories[0]; }

  /* ---------------- GitHub API ---------------- */
  function gh(p, opts) {
    opts = opts || {};
    return fetch('https://api.github.com' + p, {
      method: opts.method || 'GET', cache: 'no-store',
      headers: { 'Accept': opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'Authorization': 'Bearer ' + cfg.token, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      if (r.status === 204) return null;
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) {
        var e = new Error(j.message || ('GitHub error ' + r.status)); e.status = r.status; throw e;
      });
      return opts.raw ? r.text() : r.json();
    });
  }
  function repoPath(s) { return '/repos/' + cfg.owner + '/' + cfg.repo + s; }
  function niceErr(e) {
    if (e.status === 401) return 'Token galat ya expire ho gaya hai. Naya token banao.';
    if (e.status === 403) return 'Permission nahi mili ya limit lag gayi: ' + e.message;
    if (e.status === 404) return 'Repo nahi mila, ya token ko is repo ka access nahi hai.';
    return e.message;
  }

  /* One commit = many files (kam deploys, atomic) */
  function commitFiles(files, message) {
    var branch = cfg.branch, headSha, baseTree;
    return gh(repoPath('/git/ref/heads/' + encodeURIComponent(branch))).then(function (ref) {
      headSha = ref.object.sha; return gh(repoPath('/git/commits/' + headSha));
    }).then(function (c) {
      baseTree = c.tree.sha;
      return Promise.all(files.map(function (f) {
        if (f.del) return { path: f.path, mode: '100644', type: 'blob', sha: null };
        return gh(repoPath('/git/blobs'), { method: 'POST', body: { content: f.b64, encoding: 'base64' } }).then(function (b) {
          return { path: f.path, mode: '100644', type: 'blob', sha: b.sha };
        });
      }));
    }).then(function (tree) {
      return gh(repoPath('/git/trees'), { method: 'POST', body: { base_tree: baseTree, tree: tree } });
    }).then(function (t) {
      return gh(repoPath('/git/commits'), { method: 'POST', body: { message: message, tree: t.sha, parents: [headSha] } });
    }).then(function (c) {
      return gh(repoPath('/git/refs/heads/' + encodeURIComponent(branch)), { method: 'PATCH', body: { sha: c.sha } });
    });
  }

  function listPosts() {
    return gh(repoPath('/contents/content/posts?ref=' + encodeURIComponent(cfg.branch))).catch(function (e) {
      if (e.status === 404) return []; throw e;
    }).then(function (items) {
      var files = (items || []).filter(function (i) { return /\.json$/.test(i.name); });
      var out = [], idx = 0;
      function worker() {
        if (idx >= files.length) return Promise.resolve();
        var f = files[idx++];
        return gh(repoPath('/contents/' + f.path + '?ref=' + encodeURIComponent(cfg.branch)), { raw: true }).then(function (t) {
          try { var p = JSON.parse(t); p._file = f.path; out.push(p); } catch (e) {}
        }).then(worker);
      }
      var ws = []; for (var i = 0; i < 6; i++) ws.push(worker());
      return Promise.all(ws).then(function () {
        out.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
        return out;
      });
    });
  }

  /* ---------------- views ---------------- */
  function bar(title, right) {
    return '<div class="a-bar"><div class="in"><h1>' + title + '</h1>' + (right || '') + '</div></div>';
  }

  function viewConnect(err) {
    var c = cfg || {};
    app.innerHTML = bar('🔐 Admin – Connect') + '<div class="a-main"><div class="a-card">' +
      '<h2>GitHub se connect karo</h2><p class="a-muted">Ek baar details bharo. Ye sirf is device ke browser me save hoti hain. Sirf apne personal phone/laptop par use karo.</p>' +
      (err ? '<p class="a-hint bad" style="margin-top:.8rem">' + esc(err) + '</p>' : '') +
      '<div class="a-row two"><div class="a-field"><label for="o">GitHub username</label><input id="o" value="' + esc(c.owner || '') + '" autocapitalize="none" autocomplete="off" placeholder="e.g. ramyash"></div>' +
      '<div class="a-field"><label for="r">Repository name</label><input id="r" value="' + esc(c.repo || '') + '" autocapitalize="none" autocomplete="off" placeholder="e.g. tech-ai-solution"></div></div>' +
      '<div class="a-row two"><div class="a-field"><label for="b">Branch</label><input id="b" value="' + esc(c.branch || 'main') + '" autocapitalize="none" autocomplete="off"></div>' +
      '<div class="a-field"><label for="t">GitHub token</label><input id="t" type="password" value="' + esc(c.token || '') + '" autocomplete="off" placeholder="github_pat_…"></div></div>' +
      '<details class="a-help"><summary>Token kaise banaye?</summary><ol>' +
      '<li>GitHub → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token.</li>' +
      '<li>Repository access: <b>Only select repositories</b> → sirf apni website ka repo chuno.</li>' +
      '<li>Permissions → Repository permissions → <b>Contents: Read and write</b>.</li>' +
      '<li>Expiration lamba rakho (jaise 1 saal), Generate karke token yahan paste karo.</li></ol></details>' +
      '<div class="a-actions"><button class="btn btn-grad" id="go">Connect</button></div></div></div>';
    $('#go').onclick = function () {
      var btn = $('#go');
      cfg = { owner: $('#o').value.trim(), repo: $('#r').value.trim(), branch: $('#b').value.trim() || 'main', token: $('#t').value.trim() };
      if (!cfg.owner || !cfg.repo || !cfg.token) return viewConnect('Saari details bharo.');
      btn.innerHTML = '<span class="a-spin"></span> Checking…'; btn.disabled = true;
      gh(repoPath('')).then(function (r) {
        if (r.permissions && !r.permissions.push) throw new Error('Token ko is repo me likhne (write) ki permission nahi hai. Contents: Read and write do.');
        saveCfg(); return viewList();
      }).catch(function (e) { viewConnect(niceErr(e)); });
    };
  }

  function viewList() {
    app.innerHTML = bar('📝 Posts', '<button class="btn btn-grad btn-sm" id="new">+ New post</button><button class="btn btn-ghost btn-sm" id="out">Logout</button>') +
      '<div class="a-main"><p class="a-muted" style="margin-bottom:.8rem">Repo: <b>' + esc(cfg.owner + '/' + cfg.repo) + '</b> · <a href="/" target="_blank" rel="noopener" style="color:var(--accent)">Website dekho ↗</a></p><div id="list" class="a-list"><p class="a-muted"><span class="a-spin"></span> Posts load ho rahe hain…</p></div></div>';
    $('#new').onclick = function () { openEditor(null); };
    $('#out').onclick = function () { if (confirm('Logout karein? Token is browser se hat jayega.')) { try { localStorage.removeItem(LS); } catch (e) {} cfg = null; viewConnect(); } };
    listPosts().then(function (ps) {
      posts = ps;
      $('#list').innerHTML = ps.length ? ps.map(function (p, i) {
        var c = catOf(p.category);
        return '<button class="a-item c-' + esc(c.key) + '" data-i="' + i + '"><span class="em">' + esc(p.emoji || c.emoji) + '</span><span><strong>' + esc(p.title) + (p.draft ? '<span class="tag-draft">DRAFT</span>' : '') + '</strong><small>' + esc(c.name) + ' · ' + esc(p.date) + '</small></span></button>';
      }).join('') : '<p class="a-muted">Abhi koi post nahi hai. "+ New post" dabao.</p>';
      Array.prototype.forEach.call(document.querySelectorAll('.a-item'), function (b) { b.onclick = function () { openEditor(posts[+b.getAttribute('data-i')]); }; });
    }).catch(function (e) {
      if (e.status === 401 || e.status === 404) return viewConnect(niceErr(e));
      $('#list').innerHTML = '<p class="a-hint bad">' + esc(niceErr(e)) + '</p>';
    });
  }

  function openEditor(p) {
    pending = {}; tab = 'edit';
    ed = p ? JSON.parse(JSON.stringify(p)) : { title: '', slug: '', category: meta.categories[0].key, emoji: '', date: today(), description: '', tags: [], body: '', image: '', draft: false };
    ed._orig = p ? p._file : null; ed._slugTouched = !!p;
    viewEditor();
  }

  function snippet(kind) {
    return ({
      h2: ['<h2>', 'Heading', '</h2>\n'], h3: ['<h3>', 'Sub heading', '</h3>\n'],
      b: ['<strong>', 'bold text', '</strong>'], p: ['<p>', 'Paragraph likho', '</p>\n'],
      ul: ['<ul>\n<li>', 'Point 1', '</li>\n<li>Point 2</li>\n</ul>\n'], ol: ['<ol>\n<li>', 'Step 1', '</li>\n<li>Step 2</li>\n</ol>\n'],
      a: ['<a href="https://">', 'link text', '</a>'],
      prompt: ['<div class="prompt-box"><span class="label">Prompt</span><pre>', 'Yahan prompt likho', '</pre></div>\n'],
      tip: ['<div class="tip"><strong>Tip:</strong> ', 'tip likho', '</div>\n'], quote: ['<blockquote>', 'quote', '</blockquote>\n']
    })[kind];
  }
  function insertAt(kind) {
    var ta = $('#body'), s = snippet(kind); if (!ta || !s) return;
    var a = ta.selectionStart, b = ta.selectionEnd, sel = ta.value.slice(a, b) || s[1];
    ta.value = ta.value.slice(0, a) + s[0] + sel + s[2] + ta.value.slice(b);
    ta.focus(); ta.selectionStart = a + s[0].length; ta.selectionEnd = a + s[0].length + sel.length;
    ed.body = ta.value; seoHints();
  }

  /* resize in browser -> small WebP/JPEG = fast site */
  function processImage(file, maxW) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, maxW / w);
        var cw = Math.round(w * k), ch = Math.round(h * k), cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch; cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        URL.revokeObjectURL(url);
        cv.toBlob(function (blob) {
          if (!blob) return rej(new Error('Image process nahi hui'));
          var ext = blob.type === 'image/webp' ? 'webp' : (blob.type === 'image/jpeg' ? 'jpg' : 'png');
          var fr = new FileReader();
          fr.onload = function () { res({ w: cw, h: ch, ext: ext, dataUrl: fr.result, b64: String(fr.result).split(',')[1] }); };
          fr.readAsDataURL(blob);
        }, 'image/webp', 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Ye image khul nahi payi')); };
      img.src = url;
    });
  }
  function pickImage(forCover) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      processImage(f, 1280).then(function (r) {
        var base = (slugify(ed.slug || ed.title) || 'img') + '-' + Date.now().toString(36);
        var web = '/uploads/' + base + '.' + r.ext;
        pending['static' + web] = { b64: r.b64, dataUrl: r.dataUrl, web: web };
        if (forCover) { ed.image = web; viewEditor(true); }
        else { var ta = $('#body'); var alt = prompt('Image ka short description (alt text, SEO ke liye):', ed.title) || ''; ta.value += '\n<img src="' + web + '" alt="' + esc(alt) + '" width="' + r.w + '" height="' + r.h + '" loading="lazy">\n'; ed.body = ta.value; if (tab === 'preview') renderPreview(); toast('Image add ho gayi. Save karne par upload hogi.', 'ok'); }
      }).catch(function (e) { toast(e.message, 'err'); });
    };
    inp.click();
  }

  function pendingUrl(web) { var p = pending['static' + web]; return p ? p.dataUrl : null; }
  function renderPreview() {
    var html = ed.body.replace(/(src=")(\/uploads\/[^"]+)(")/g, function (m, a, u, c) { return a + (pendingUrl(u) || u) + c; });
    $('#pv').innerHTML = '<div class="prose">' + html + '</div>';
    Array.prototype.forEach.call(document.querySelectorAll('#pv .prompt-box'), function (b) {
      if (!b.querySelector('.copy-btn')) { var x = document.createElement('button'); x.className = 'copy-btn'; x.type = 'button'; x.textContent = '📋 Copy prompt'; b.appendChild(x); }
    });
  }

  function seoHints() {
    var t = $('#title'), d = $('#desc'); if (!t) return;
    var tl = t.value.trim().length, dl = d.value.trim().length;
    $('#tl').className = 'a-hint ' + (tl === 0 ? '' : tl <= 60 ? 'ok' : 'warn'); $('#tl').textContent = tl + ' / 60 characters ' + (tl > 60 ? '(Google me kat sakta hai)' : '');
    $('#dl').className = 'a-hint ' + (dl === 0 ? '' : (dl >= 120 && dl <= 160) ? 'ok' : 'warn'); $('#dl').textContent = dl + ' / 160 characters (best: 120–160)';
  }

  function viewEditor(keepScroll) {
    var cats = meta.categories.map(function (c) { return '<option value="' + c.key + '"' + (c.key === ed.category ? ' selected' : '') + '>' + c.emoji + ' ' + esc(c.name) + '</option>'; }).join('');
    var coverSrc = ed.image ? (pendingUrl(ed.image) || ed.image) : '';
    app.innerHTML = bar(ed._orig ? '✏️ Edit post' : '✨ New post', '<button class="btn btn-ghost btn-sm" id="back">← Back</button>') +
      '<div class="a-main"><div class="a-card">' +
      '<div class="a-field"><label for="title">Title</label><input id="title" value="' + esc(ed.title) + '" placeholder="Post ka title" autocomplete="off"><span id="tl" class="a-hint"></span></div>' +
      '<div class="a-row three"><div class="a-field"><label for="cat">Category</label><select id="cat">' + cats + '</select></div>' +
      '<div class="a-field"><label for="date">Date</label><input id="date" type="date" value="' + esc(ed.date) + '"></div>' +
      '<div class="a-field"><label for="emoji">Emoji (cover)</label><input id="emoji" value="' + esc(ed.emoji) + '" maxlength="4" placeholder="🔥"></div></div>' +
      '<div class="a-field"><label for="slug">URL slug</label><input id="slug" value="' + esc(ed.slug) + '" autocapitalize="none" autocomplete="off" placeholder="auto-ban-jayega"><span class="a-hint" id="url"></span></div>' +
      '<div class="a-field"><label for="desc">Meta description (Google me dikhta hai)</label><textarea id="desc" rows="3" placeholder="120–160 characters me post ka short summary">' + esc(ed.description) + '</textarea><span id="dl" class="a-hint"></span></div>' +
      '<div class="a-field"><label for="tags">Tags (comma se alag)</label><input id="tags" value="' + esc((ed.tags || []).join(', ')) + '" placeholder="AI tools, prompts, students"></div>' +
      '<div class="a-field"><label>Cover image (optional)</label><div class="a-cover">' + (coverSrc ? '<img src="' + esc(coverSrc) + '" alt="">' : '<span class="a-muted">Nahi hai, emoji cover dikhega.</span>') +
      '<button class="btn btn-ghost btn-sm" id="cov" type="button">' + (ed.image ? 'Change' : 'Upload') + ' image</button>' + (ed.image ? '<button class="btn btn-ghost btn-sm" id="covx" type="button">Remove</button>' : '') + '</div></div>' +
      '<div class="a-tabs"><button type="button" id="tEdit" class="' + (tab === 'edit' ? 'on' : '') + '">HTML Editor</button><button type="button" id="tPrev" class="' + (tab === 'preview' ? 'on' : '') + '">Preview</button></div>' +
      '<div id="pane-edit" style="display:' + (tab === 'edit' ? 'block' : 'none') + '"><div class="a-tools">' +
      [['h2', 'H2'], ['h3', 'H3'], ['p', '¶'], ['b', 'Bold'], ['ul', '• List'], ['ol', '1. List'], ['a', '🔗 Link'], ['prompt', '📋 Prompt box'], ['tip', '💡 Tip'], ['quote', '❝ Quote']].map(function (x) { return '<button type="button" data-ins="' + x[0] + '">' + x[1] + '</button>'; }).join('') +
      '<button type="button" id="img">🖼 Image</button></div>' +
      '<div class="a-field"><label for="body">Post content (HTML). Ad ya embed code bhi yahan paste kar sakte ho.</label><textarea id="body" spellcheck="true">' + esc(ed.body) + '</textarea></div></div>' +
      '<div id="pane-prev" style="display:' + (tab === 'preview' ? 'block' : 'none') + '"><div class="a-preview"><h2 style="margin-bottom:.8rem">' + esc(ed.title || 'Untitled') + '</h2><div id="pv"></div></div></div>' +
      '<label class="a-check" style="margin-top:1rem"><input type="checkbox" id="draft"' + (ed.draft ? ' checked' : '') + '> Draft (website par publish mat karo)</label>' +
      '<div class="a-actions"><button class="btn btn-grad" id="save">💾 Save &amp; Publish</button>' + (ed._orig ? '<button class="btn btn-danger" id="del">🗑 Delete</button>' : '') + '</div>' +
      '<p class="a-hint" style="margin-top:.8rem">Save karne ke baad Vercel 1–2 minute me website update kar dega.</p></div></div>';

    var title = $('#title'), slug = $('#slug');
    function syncUrl() { $('#url').textContent = 'URL: ' + meta.siteUrl + '/' + $('#cat').value + '/' + (slug.value || '…') + '/'; }
    title.oninput = function () { ed.title = title.value; if (!ed._slugTouched && !ed._orig) { ed.slug = slugify(title.value); slug.value = ed.slug; } seoHints(); syncUrl(); };
    slug.oninput = function () { ed._slugTouched = true; ed.slug = slugify(slug.value); syncUrl(); };
    slug.onblur = function () { slug.value = ed.slug; };
    $('#cat').onchange = function () { ed.category = $('#cat').value; syncUrl(); };
    $('#date').onchange = function () { ed.date = $('#date').value; };
    $('#emoji').oninput = function () { ed.emoji = $('#emoji').value; };
    $('#desc').oninput = function () { ed.description = $('#desc').value; seoHints(); };
    $('#tags').oninput = function () { ed.tags = $('#tags').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); };
    $('#body').oninput = function () { ed.body = $('#body').value; };
    $('#draft').onchange = function () { ed.draft = $('#draft').checked; };
    Array.prototype.forEach.call(document.querySelectorAll('[data-ins]'), function (b) { b.onclick = function () { insertAt(b.getAttribute('data-ins')); }; });
    $('#img').onclick = function () { pickImage(false); };
    $('#cov').onclick = function () { pickImage(true); };
    if ($('#covx')) $('#covx').onclick = function () { ed.image = ''; viewEditor(true); };
    $('#tEdit').onclick = function () { tab = 'edit'; viewEditor(true); };
    $('#tPrev').onclick = function () { tab = 'preview'; viewEditor(true); renderPreview(); };
    if (tab === 'preview') renderPreview();
    $('#back').onclick = function () { if (confirm('Bina save kiye wapas jaayein?')) viewList(); };
    $('#save').onclick = save;
    if ($('#del')) $('#del').onclick = del;
    seoHints(); syncUrl();
    if (!keepScroll) window.scrollTo(0, 0);
  }

  function save() {
    var btn = $('#save');
    ed.title = $('#title').value.trim(); ed.body = $('#body').value; ed.description = $('#desc').value.trim();
    if (!ed.slug) ed.slug = slugify(ed.title) || ('post-' + Date.now().toString(36));
    if (!ed.title) return toast('Title likho.', 'err');
    if (!ed.body.trim()) return toast('Post ka content khali hai.', 'err');
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(ed.slug) || ed.slug === 'page') return toast('Slug sirf a-z, 0-9 aur "-" ho sakta hai (aur "page" nahi).', 'err');
    var path = 'content/posts/' + ed.slug + '.json';
    var clash = posts.some(function (p) { return p._file === path && p._file !== ed._orig; });
    if (clash) return toast('Is slug ka post pehle se hai. Slug badlo.', 'err');
    var data = { title: ed.title, slug: ed.slug, category: ed.category, emoji: ed.emoji || '', date: ed.date || today(), description: ed.description, tags: ed.tags || [], image: ed.image || '', draft: !!ed.draft, body: ed.body };
    if (ed._orig) data.updated = today();
    // images actually used by this post
    var files = [{ path: path, b64: b64FromText(JSON.stringify(data, null, 2) + '\n') }];
    Object.keys(pending).forEach(function (k) {
      var web = pending[k].web;
      if (data.image === web || data.body.indexOf(web) > -1) files.push({ path: k, b64: pending[k].b64 });
    });
    if (ed._orig && ed._orig !== path) files.push({ path: ed._orig, del: true });
    btn.disabled = true; btn.innerHTML = '<span class="a-spin"></span> Saving…';
    commitFiles(files, (ed._orig ? 'Update post: ' : 'New post: ') + ed.title).then(function () {
      pending = {};
      toast(ed.draft ? 'Draft save ho gaya ✓' : 'Publish ho gaya ✓  Website 1–2 min me update hogi.', 'ok');
      viewList();
    }).catch(function (e) { btn.disabled = false; btn.innerHTML = '💾 Save &amp; Publish'; toast(niceErr(e), 'err'); });
  }

  function del() {
    if (!confirm('Is post ko permanently delete karein?\n\n' + ed.title)) return;
    var btn = $('#del'); btn.disabled = true; btn.innerHTML = '<span class="a-spin"></span>';
    commitFiles([{ path: ed._orig, del: true }], 'Delete post: ' + ed.title).then(function () {
      toast('Post delete ho gaya.', 'ok'); viewList();
    }).catch(function (e) { btn.disabled = false; btn.textContent = '🗑 Delete'; toast(niceErr(e), 'err'); });
  }

  /* ---------------- start ---------------- */
  fetch('/site-meta.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (m) { if (m) meta = m; }).catch(function () {}).then(function () {
    if (cfg && cfg.token && cfg.owner && cfg.repo) viewList(); else viewConnect();
  });
})();
