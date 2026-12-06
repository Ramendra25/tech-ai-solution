'use strict';
/**
 * Tech AI Solution - static site generator (Vercel build: `npm run build`)
 * Reads : site.config.json, content/posts/*.json, content/pages/*.json, static/, partials/*.html
 * Writes: public/   (SEO-ready static HTML)
 * Sab kuch /admin/ page se edit hota hai (GitHub me save -> Vercel auto deploy).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'public');
const RAW = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));

const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const PER_PAGE = 12;
const HOME_COUNT = 9;
const RESERVED = ['admin', 'assets', 'uploads', 'page', 'search', 'sitemap', 'feed', 'robots', '404', 'static', 'api'];
const PALETTE = [['#8b5cf6', '#6366f1'], ['#f43f5e', '#fb923c'], ['#0891b2', '#3b82f6'], ['#059669', '#0d9488'], ['#d97706', '#ea580c'], ['#db2777', '#9333ea']];
const isColor = s => /^#[0-9a-fA-F]{6}$/.test(s || '');
const isSlug = s => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s || '');

/* ------------------------------------------------------------ config (defaults + cleanup) */
const cfg = Object.assign({
  name: 'My Website', markText: '', tagline: '', description: '', email: '', phone: '', address: '', author: '',
  siteUrl: '', legalUpdated: TODAY, accent: '#8b5cf6', accent2: '#22d3ee', logo: '', iconBase: '', ogImage: '',
  footerText: '', cookie: true
}, RAW);
cfg.home = Object.assign({ eyebrow: 'Fresh posts every week', headline: 'Welcome to {' + cfg.name + '}', lead: cfg.description }, RAW.home || {});
cfg.cta = Object.assign({ title: 'Join our community', text: 'Follow us to get new posts first.' }, RAW.cta || {});
cfg.author = cfg.author || cfg.name;
if (!isColor(cfg.accent)) cfg.accent = '#8b5cf6';
if (!isColor(cfg.accent2)) cfg.accent2 = '#22d3ee';
cfg.markText = cfg.markText || cfg.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

const SITE = (process.env.SITE_URL || cfg.siteUrl ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : 'https://example.vercel.app')
).replace(/\/+$/, '');

let socials = Array.isArray(RAW.socials) ? RAW.socials : [{ name: 'Telegram', url: RAW.telegram }, { name: 'YouTube', url: RAW.youtube }];
socials = socials.filter(s => s && s.name && /^https?:\/\//.test(s.url || ''));
const SOC_STYLE = { telegram: ['btn-tg', '✈️'], youtube: ['btn-yt', '▶️'], instagram: ['btn-ig', '📸'], facebook: ['btn-fb', '👍'], whatsapp: ['btn-wa', '💬'], x: ['btn-x', '✖️'], twitter: ['btn-x', '✖️'] };
const socStyle = s => SOC_STYLE[String(s.name).toLowerCase()] || ['btn-grad', '🔗'];

const CATS = {};
const CAT_LIST = [];
(RAW.categories || []).forEach((c, i) => {
  if (!c || !isSlug(c.key) || RESERVED.includes(c.key) || CATS[c.key]) { console.warn('SKIP category (bad/duplicate key):', c && c.key); return; }
  const pal = PALETTE[i % PALETTE.length];
  const cat = Object.assign({}, c, {
    name: c.name || c.key, emoji: c.emoji || '📁',
    title: c.title || c.name || c.key, desc: c.desc || '',
    c1: isColor(c.c1) ? c.c1 : pal[0], c2: isColor(c.c2) ? c.c2 : pal[1]
  });
  CATS[cat.key] = cat; CAT_LIST.push(cat);
});

/* ------------------------------------------------------------ helpers */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = iso => { const [y, m, d] = String(iso).split('-'); return `${+d} ${MON[+m - 1]} ${y}`; };
const stripTags = s => String(s).replace(/<[^>]+>/g, ' ');
const ldJson = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const abs = p => (/^https?:/.test(p) ? p : SITE + p);
const stripComments = s => String(s).replace(/<!--[\s\S]*?-->/g, '').trim();
const readOpt = f => (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8') : '');

function rmrf(p) { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); }
function write(rel, content) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}
function copyDir(src, dst, tpl) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), t = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, t, tpl);
    else if (tpl && e.name.endsWith('.html')) fs.writeFileSync(t, fs.readFileSync(s, 'utf8').split('{{V}}').join(tpl.V));
    else fs.copyFileSync(s, t);
  }
}
function readJsonDir(rel) {
  const dir = path.join(ROOT, rel), out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.json')) continue;
    try { const o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); o._f = f; out.push(o); }
    catch (e) { console.warn('SKIP (invalid JSON):', rel + '/' + f); }
  }
  return out;
}

/* ------------------------------------------------------------ posts + pages */
function loadPosts() {
  const out = [], urls = new Set();
  for (const p of readJsonDir('content/posts')) {
    p.slug = String(p.slug || p._f.replace(/\.json$/, '')).toLowerCase();
    if (!isSlug(p.slug) || p.slug === 'page') { console.warn('SKIP (bad slug):', p._f); continue; }
    if (!CATS[p.category]) { console.warn('SKIP (unknown category):', p._f); continue; }
    if (!p.title || !p.body) { console.warn('SKIP (title/body missing):', p._f); continue; }
    if (p.draft) continue;
    p.date = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : TODAY;
    p.tags = Array.isArray(p.tags) ? p.tags.map(String) : String(p.tags || '').split(',').map(s => s.trim()).filter(Boolean);
    p.emoji = p.emoji || CATS[p.category].emoji;
    p.desc = String(p.description || '').trim() || stripTags(p.body).replace(/\s+/g, ' ').trim().slice(0, 155);
    p.mins = Math.max(1, Math.round(stripTags(p.body).split(/\s+/).filter(Boolean).length / 200));
    p.url = `/${p.category}/${p.slug}/`;
    if (urls.has(p.url)) { console.warn('SKIP (duplicate url):', p._f); continue; }
    urls.add(p.url); out.push(p);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}
function loadPages() {
  const out = [], seen = new Set();
  for (const p of readJsonDir('content/pages')) {
    p.slug = String(p.slug || p._f.replace(/\.json$/, '')).toLowerCase();
    if (!isSlug(p.slug) || RESERVED.includes(p.slug) || CATS[p.slug] || seen.has(p.slug)) { console.warn('SKIP page (bad/duplicate slug):', p._f); continue; }
    if (!p.title || p.draft) continue;
    p.order = Number.isFinite(+p.order) ? +p.order : 100;
    p.desc = String(p.description || '').trim() || stripTags(p.body || '').replace(/\s+/g, ' ').trim().slice(0, 155);
    p.url = `/${p.slug}/`; seen.add(p.slug); out.push(p);
  }
  return out.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

/* ------------------------------------------------------------ build start */
rmrf(OUT);
fs.mkdirSync(OUT, { recursive: true });
const hashOf = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 8);
const V = hashOf(path.join(ROOT, 'static/assets/style.css')) + hashOf(path.join(ROOT, 'static/assets/app.js'));
copyDir(path.join(ROOT, 'static'), OUT, { V });

const POSTS = loadPosts();
const PAGES = loadPages();
const byCat = k => POSTS.filter(p => p.category === k);
const HEAD_EXTRA = stripComments(readOpt('partials/head-extra.html'));
const BODY_END = stripComments(readOpt('partials/body-end.html'));
const AD_SIDEBAR = stripComments(readOpt('partials/ad-sidebar.html'));
const AD_MIDDLE = stripComments(readOpt('partials/ad-post-middle.html'));
const AD_BOTTOM = stripComments(readOpt('partials/ad-post-bottom.html'));
const adBox = (code, cls) => (code ? `<div class="ad-box ${cls}"><span class="ad-cap">Advertisement</span>${code}</div>` : '');
function withMiddleAd(body) {
  if (!AD_MIDDLE) return body;
  const parts = body.split('</p>');
  if (parts.length < 5) return body;
  return parts.slice(0, 2).join('</p>') + '</p>' + adBox(AD_MIDDLE, 'ad-mid') + parts.slice(2).join('</p>');
}
const THEME_CSS = `<style>:root{--accent:${cfg.accent};--accent2:${cfg.accent2}}${CAT_LIST.map(c => `.c-${c.key}{--c1:${c.c1};--c2:${c.c2}}`).join('')}</style>`;

/* ------------------------------------------------------------ components */
const socialBtns = cls => socials.map(s => { const [c, i] = socStyle(s); return `<a class="btn ${cls || c}" href="${esc(s.url)}" target="_blank" rel="noopener">${i} ${esc(s.name)}</a>`; }).join('');
const socialLinks = () => socials.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join(' · ');

const nameWords = cfg.name.trim().split(/\s+/);
const lastWord = nameWords.pop();
const nameHtml = nameWords.length ? `<span>${esc(nameWords.join(' '))} <b>${esc(lastWord)}</b></span>` : `<span><b>${esc(lastWord)}</b></span>`;
const logoMark = cfg.logo ? `<img class="logo-img" src="${esc(cfg.logo)}" alt="" height="36">` : `<span class="logo-mark" aria-hidden="true">${esc(cfg.markText)}</span>`;
const logoHtml = `<a class="logo" href="/" aria-label="${esc(cfg.name)} home">${logoMark}${nameHtml}</a>`;

function card(p, feature) {
  const c = CATS[p.category];
  const cover = p.image
    ? `<img src="${esc(p.image)}" alt="" width="1200" height="675" loading="${feature ? 'eager' : 'lazy'}" decoding="async">`
    : `<span class="cover-emoji" aria-hidden="true">${p.emoji}</span>`;
  return `<article class="card c-${c.key}${feature ? ' feature' : ''}">
<a class="cover" href="${p.url}" tabindex="-1" aria-hidden="true"><span class="badge">${esc(c.name)}</span>${cover}</a>
<div class="card-body"><h3><a href="${p.url}">${esc(p.title)}</a></h3><p>${esc(p.desc)}</p>
<div class="meta"><span class="mcat">${esc(c.name)}</span><span>${fmtDate(p.date)}</span><span>${p.mins} min read</span></div></div>
</article>`;
}
const ctaBox = () => `<div class="cta-box"><h4>${esc(cfg.cta.title)}</h4><p>${esc(cfg.cta.text)}</p><div class="cta-btns">${socialBtns()}</div></div>`;
const ctaWide = () => `<div class="cta-wide"><div class="cta-box"><div><h4>${esc(cfg.cta.title)}</h4><p>${esc(cfg.cta.text)}</p></div><div class="cta-btns">${socialBtns()}</div></div></div>`;

function sidebar() {
  const cats = CAT_LIST.map(c => `<li><a class="c-${c.key}" href="/${c.key}/"><span>${c.emoji} ${esc(c.name)}</span><small>${byCat(c.key).length} posts</small></a></li>`).join('');
  const latest = POSTS.slice(0, 4).map(p => `<li><a class="c-${p.category}" href="${p.url}"><span class="thumb">${p.emoji}</span><span><strong>${esc(p.title)}</strong><small>${fmtDate(p.date)}</small></span></a></li>`).join('');
  return `<aside class="sidebar" aria-label="Sidebar">
${adBox(AD_SIDEBAR, 'ad-side')}
${cats ? `<div class="widget"><h4>Categories</h4><ul class="cat-list">${cats}</ul></div>` : ''}
${latest ? `<div class="widget"><h4>Latest posts</h4><ul class="mini">${latest}</ul></div>` : ''}
${socials.length ? ctaBox() : ''}
</aside>`;
}
function crumbs(items) {
  const parts = ['<a href="/">Home</a>'];
  items.forEach(([label, href]) => { parts.push('<span aria-hidden="true">›</span>'); parts.push(href ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`); });
  return `<nav class="crumbs" aria-label="Breadcrumb">${parts.join(' ')}</nav>`;
}
const bcLd = items => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: abs(u) })) });

/* ------------------------------------------------------------ page shell */
function page(o) {
  const url = SITE + o.path;
  let title = o.title;
  const suffix = ' | ' + cfg.name;
  if (!title.includes(cfg.name) && (title + suffix).length <= 62) title += suffix;
  const img = o.image ? abs(o.image) : abs(cfg.ogImage || '/og.png');
  const active = o.active || '';
  const menuPages = PAGES.filter(p => p.inMenu);
  const navItems = [['home', '/', 'Home', '🏠'], ...CAT_LIST.map(c => [c.key, `/${c.key}/`, c.name, c.emoji])];
  const desktopNav = navItems.map(([k, h, l, e]) => `<a href="${h}"${active === k ? ' class="active"' : ''}>${k === 'home' ? l : e + ' ' + esc(l)}</a>`).join('') +
    menuPages.map(p => `<a href="${p.url}"${active === 'page:' + p.slug ? ' class="active"' : ''}>${esc(p.title)}</a>`).join('');
  const bnav = navItems.slice(0, 5).map(([k, h, l, e]) => `<a href="${h}"${active === k ? ' class="active"' : ''}><span aria-hidden="true">${e}</span>${esc(l)}</a>`).join('');
  const drawerCats = CAT_LIST.slice(4).map(c => `<a class="dl" href="/${c.key}/">${c.emoji} ${esc(c.name)}</a>`).join('');
  const drawerPages = PAGES.filter(p => p.inMenu || p.inFooter).map(p => `<a class="dl" href="${p.url}">📄 ${esc(p.title)}</a>`).join('');
  const footPages = PAGES.filter(p => p.inFooter).map(p => `<li><a href="${p.url}">${esc(p.title)}</a></li>`).join('');
  const yr = NOW.getFullYear();
  const sameAs = socials.map(s => s.url);
  const iconBase = cfg.iconBase;
  const iconLinks = iconBase
    ? `<link rel="icon" href="${esc(iconBase)}-192.png" sizes="192x192" type="image/png"><link rel="apple-touch-icon" href="${esc(iconBase)}-180.png">`
    : `<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/icon-192.png" sizes="192x192" type="image/png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
  let schema = (o.ld || []).map(ldJson).join('');
  if (o.path === '/') {
    schema += ldJson({ '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.name, url: SITE + '/', description: cfg.description, inLanguage: 'en' });
    schema += ldJson(Object.assign({ '@context': 'https://schema.org', '@type': 'Organization', name: cfg.name, url: SITE + '/', logo: abs(cfg.logo || (iconBase ? iconBase + '-512.png' : '/icon-512.png')), sameAs },
      cfg.email ? { email: cfg.email } : {}, cfg.phone ? { telephone: cfg.phone } : {}));
  }
  const robots = o.noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1';
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(o.desc)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#0a0a13">
<meta name="author" content="${esc(cfg.author)}">
<meta property="og:site_name" content="${esc(cfg.name)}">
<meta property="og:locale" content="en_IN">
<meta property="og:type" content="${o.type || 'website'}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(o.desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(o.desc)}">
<meta name="twitter:image" content="${esc(img)}">
${o.type === 'article' ? `<meta property="article:published_time" content="${o.date}"><meta property="article:section" content="${esc(o.section || '')}">` : ''}
${iconLinks}
<link rel="manifest" href="/manifest.webmanifest">
<link rel="alternate" type="application/rss+xml" title="${esc(cfg.name)}" href="/feed.xml">
<script>try{var t=localStorage.getItem('tas_theme');if(!t)t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.setAttribute('data-theme',t)}catch(e){}</script>
<link rel="stylesheet" href="/assets/style.css?v=${V}">
${THEME_CSS}
<script defer src="/assets/app.js?v=${V}"></script>
<script type="speculationrules">{"prefetch":[{"source":"document","where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/admin/*"}}]},"eagerness":"moderate"}]}</script>
${HEAD_EXTRA}
${schema}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${o.progress ? '<div id="progress"></div>' : ''}
<header class="site-header"><div class="wrap nav">
${logoHtml}
<nav class="menu" aria-label="Main">${desktopNav}</nav>
<div class="nav-tools">
<button class="icon-btn" type="button" data-open-search aria-label="Search">🔍</button>
<button class="icon-btn" type="button" id="themeBtn" aria-label="Change theme">☀️</button>
<button class="icon-btn" type="button" id="burger" aria-label="Menu" aria-expanded="false" aria-controls="drawer">☰</button>
</div></div></header>
<nav class="drawer" id="drawer" aria-label="More">
${drawerCats}${drawerPages}
<div class="btns">${socialBtns()}</div>
</nav>
<main id="main">
${o.body}
</main>
<footer class="site-footer"><div class="wrap">
<div class="f-grid">
<div><a class="logo" href="/">${logoMark}${nameHtml}</a>
<p>${esc(cfg.footerText || cfg.tagline)}</p>
${socials.length ? `<div class="cta-btns" style="margin-top:1rem">${socialBtns()}</div>` : ''}</div>
<div><h5>Categories</h5><ul>${CAT_LIST.map(c => `<li><a href="/${c.key}/">${c.emoji} ${esc(c.name)}</a></li>`).join('')}</ul></div>
<div><h5>Company</h5><ul>${footPages}</ul></div>
<div><h5>Follow</h5><ul>${socials.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a></li>`).join('')}${cfg.email ? `<li><a href="mailto:${esc(cfg.email)}">Email us</a></li>` : ''}</ul></div>
</div>
<div class="copy"><span>© ${yr} ${esc(cfg.name)}. All rights reserved.</span><span>Made with ❤️ for curious minds</span></div>
</div></footer>
<nav class="bnav" aria-label="Quick navigation">${bnav}</nav>
<div class="modal" id="sm" role="dialog" aria-modal="true" aria-label="Search">
<div class="modal-box"><div class="sm-top"><input id="si" type="search" placeholder="Search…" autocomplete="off" enterkeyhint="search" aria-label="Search"><button class="sm-close" id="sc" type="button" aria-label="Close search">✕</button></div><div id="sr"></div></div>
</div>
${cfg.cookie === false ? '' : `<div id="cookie" role="dialog" aria-label="Cookie notice"><p>We use cookies to improve your experience and to show ads. Read our <a href="/privacy-policy/">Privacy Policy</a>.</p><div class="row"><button class="btn btn-sm btn-ghost" data-consent="no" type="button">Decline</button><button class="btn btn-sm btn-grad" data-consent="yes" type="button">Accept</button></div></div>`}
${BODY_END}
</body>
</html>`;
}

/* ------------------------------------------------------------ pages */
const sitemap = [];
const addMap = (p, pr, lm) => sitemap.push({ loc: SITE + p, pr, lm });

/* Home */
{
  const tiles = CAT_LIST.map(c => `<a class="tile c-${c.key}" href="/${c.key}/"><span class="big" aria-hidden="true">${c.emoji}</span><h3>${c.emoji} ${esc(c.name)}</h3><p>${esc(c.desc.split('. ')[0].replace(/\.$/, ''))}${c.desc ? '.' : ''}</p><span class="count">${byCat(c.key).length} posts</span></a>`).join('');
  const latest = POSTS.slice(0, HOME_COUNT);
  const grid = latest.length ? latest.map((p, i) => card(p, i === 0)).join('') : '<p>Posts jald aa rahe hain.</p>';
  const headline = esc(cfg.home.headline).replace(/\{(.+?)\}/g, '<span class="grad">$1</span>');
  const body = `
<section class="hero"><div class="wrap">
${cfg.home.eyebrow ? `<span class="eyebrow"><i></i> ${esc(cfg.home.eyebrow)}</span>` : ''}
<h1>${headline}</h1>
<p class="lead">${esc(cfg.home.lead)}</p>
<button class="sbar" type="button" data-open-search aria-label="Search"><span aria-hidden="true">🔍</span><span>Search…</span><kbd>/</kbd></button>
<div class="chips">${CAT_LIST.map(c => `<a class="chip c-${c.key}" href="/${c.key}/">${c.emoji} ${esc(c.name)}</a>`).join('')}</div>
</div></section>
<div class="wrap">
${CAT_LIST.length ? `<section class="section"><div class="sec-head"><h2>Explore categories</h2><p>Pick what you love and dive in.</p></div><div class="tiles">${tiles}</div></section>` : ''}
<div class="layout section">
<section aria-labelledby="latest"><div class="sec-head"><h2 id="latest">Latest posts</h2><p>Fresh, original and easy to follow.</p></div><div class="grid">${grid}</div></section>
${sidebar()}
</div>
${socials.length ? ctaWide() : ''}
</div>`;
  write('index.html', page({ path: '/', title: `${cfg.name} – ${cfg.tagline}`, desc: cfg.description, body, active: 'home' }));
  addMap('/', '1.0', TODAY);
}

/* Categories (paginated) */
for (const c of CAT_LIST) {
  const items = byCat(c.key);
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  for (let n = 1; n <= pages; n++) {
    const slice = items.slice((n - 1) * PER_PAGE, n * PER_PAGE);
    const pageUrl = i => (i === 1 ? `/${c.key}/` : `/${c.key}/page/${i}/`);
    const p = pageUrl(n);
    const pager = pages > 1 ? `<nav class="pager" aria-label="Pages">${n > 1 ? `<a href="${pageUrl(n - 1)}" rel="prev">← Prev</a>` : ''}${Array.from({ length: pages }, (_, i) => i + 1).map(i => i === n ? `<span class="cur">${i}</span>` : `<a href="${pageUrl(i)}">${i}</a>`).join('')}${n < pages ? `<a href="${pageUrl(n + 1)}" rel="next">Next →</a>` : ''}</nav>` : '';
    const grid = slice.length ? slice.map(x => card(x)).join('') : '<p>Is category me posts jald aayenge. Tab tak dusri categories dekho.</p>';
    const body = `
<section class="page-hero c-${c.key}"><div class="wrap">${crumbs([[c.name, null]])}<h1>${c.emoji} <span class="grad">${esc(c.name)}</span></h1><p>${esc(c.desc)}</p></div></section>
<div class="wrap"><div class="layout section"><section><div class="grid">${grid}</div>${pager}</section>${sidebar()}</div>${socials.length ? ctaWide() : ''}</div>`;
    write(p.slice(1) + 'index.html', page({ path: p, title: n === 1 ? c.title : `${c.name} – Page ${n}`, desc: c.desc || c.title, body, active: c.key, ld: [bcLd([['Home', '/'], [c.name, `/${c.key}/`]])] }));
    addMap(p, n === 1 ? '0.9' : '0.5', items[0] ? items[0].date : TODAY);
  }
}

/* Posts */
for (const p of POSTS) {
  const c = CATS[p.category];
  const related = POSTS.filter(x => x !== p && x.category === p.category).concat(POSTS.filter(x => x !== p && x.category !== p.category)).slice(0, 2);
  const link = SITE + p.url;
  const enc = encodeURIComponent;
  const cover = p.image
    ? `<div class="cover"><img src="${esc(p.image)}" alt="${esc(p.title)}" width="1200" height="675" fetchpriority="high" decoding="async"></div>`
    : `<div class="cover"><span class="cover-emoji" aria-hidden="true">${p.emoji}</span></div>`;
  const share = `<div class="share"><span>Share:</span>
<a href="https://wa.me/?text=${enc(p.title + ' ' + link)}" target="_blank" rel="noopener">WhatsApp</a>
<a href="https://t.me/share/url?url=${enc(link)}&text=${enc(p.title)}" target="_blank" rel="noopener">Telegram</a>
<a href="https://twitter.com/intent/tweet?url=${enc(link)}&text=${enc(p.title)}" target="_blank" rel="noopener">X</a>
<button type="button" data-copy-link>Copy link</button></div>`;
  const body = `
<div class="wrap" style="padding-top:1.2rem">${crumbs([[c.name, `/${c.key}/`], [p.title, null]])}
<div class="layout"><div>
<article class="article c-${c.key}">
<span class="pill">${esc(c.name)}</span>
<h1>${esc(p.title)}</h1>
<div class="meta"><span>✍️ ${esc(cfg.author)}</span><span><time datetime="${p.date}">${fmtDate(p.date)}</time></span><span>${p.mins} min read</span></div>
${cover}
<div class="prose">${withMiddleAd(p.body)}</div>
${p.tags.length ? `<div class="tags">${p.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
${share}
</article>
${adBox(AD_BOTTOM, 'ad-bottom')}
${socials.length ? ctaWide() : ''}
${related.length ? `<section class="related"><div class="sec-head"><h2>You may also like</h2></div><div class="grid">${related.map(x => card(x)).join('')}</div></section>` : ''}
</div>${sidebar()}</div></div>`;
  const ld = [{
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.desc,
    datePublished: p.date, dateModified: p.updated || p.date, keywords: p.tags.join(', '), inLanguage: 'en',
    articleSection: c.name, image: p.image ? abs(p.image) : abs(cfg.ogImage || '/og.png'),
    author: { '@type': 'Organization', name: cfg.author, url: SITE + '/' },
    publisher: { '@type': 'Organization', name: cfg.name, logo: { '@type': 'ImageObject', url: abs(cfg.logo || (cfg.iconBase ? cfg.iconBase + '-512.png' : '/icon-512.png')) } },
    mainEntityOfPage: { '@type': 'WebPage', '@id': link }
  }, bcLd([['Home', '/'], [c.name, `/${c.key}/`], [p.title, p.url]])];
  write(p.url.slice(1) + 'index.html', page({ path: p.url, title: p.title, desc: p.desc, body, type: 'article', date: p.date, section: c.name, ld, active: c.key, image: p.image, progress: true }));
  addMap(p.url, '0.8', p.updated || p.date);
}

/* Custom / legal pages (content/pages/*.json) with {{tokens}} */
function tokens(pg) {
  const contact = [
    cfg.email ? `<p>📧 <a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a></p>` : '',
    cfg.phone ? `<p>📞 <a href="tel:${esc(cfg.phone.replace(/[^\d+]/g, ''))}">${esc(cfg.phone)}</a></p>` : '',
    cfg.address ? `<p>📍 ${esc(cfg.address)}</p>` : ''
  ].join('');
  return {
    name: esc(cfg.name), tagline: esc(cfg.tagline), email: esc(cfg.email), phone: esc(cfg.phone), address: esc(cfg.address),
    siteurl: esc(SITE), year: String(NOW.getFullYear()), updated: esc(fmtDate(pg.updated || cfg.legalUpdated)),
    social_buttons: `<div class="cta-btns">${socialBtns()}</div>`, social_links: socialLinks(),
    category_list: `<ul>${CAT_LIST.map(c => `<li><strong>${c.emoji} ${esc(c.name)}:</strong> ${esc(c.desc)}</li>`).join('')}</ul>`,
    contact_details: contact
  };
}
for (const pg of PAGES) {
  const t = tokens(pg);
  const inner = String(pg.body || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k) => (k.toLowerCase() in t ? t[k.toLowerCase()] : m));
  const body = `
<section class="page-hero"><div class="wrap">${crumbs([[pg.title, null]])}<h1><span class="grad">${esc(pg.title)}</span></h1><p>${esc(pg.desc)}</p></div></section>
<div class="wrap legal"><div class="layout section"><article class="article"><div class="prose">${inner}</div></article>${sidebar()}</div></div>`;
  write(pg.slug + '/index.html', page({ path: pg.url, title: pg.title, desc: pg.desc, body, active: 'page:' + pg.slug, ld: [bcLd([['Home', '/'], [pg.title, pg.url]])] }));
  addMap(pg.url, pg.slug === 'about' ? '0.6' : '0.4', pg.updated || cfg.legalUpdated);
}

/* 404 */
write('404.html', page({
  path: '/404.html', title: 'Page Not Found', desc: 'The page you requested could not be found.', noindex: true,
  body: `<div class="wrap nf"><h1 class="grad">404</h1><h2>Oops, page not found</h2><p style="color:var(--muted);margin:.8rem 0 1.6rem">The page you are looking for may have moved or no longer exists.</p><a class="btn btn-grad" href="/">← Back to home</a></div>`
}).replace('<meta name="robots" content="noindex,follow">', '<meta name="robots" content="noindex,nofollow">'));

/* ------------------------------------------------------------ data files */
write('search.json', JSON.stringify(POSTS.map(p => ({ t: p.title, d: p.desc, g: p.tags.join(' '), c: CATS[p.category].name, e: p.emoji, u: p.url }))));
write('site-meta.json', JSON.stringify({ name: cfg.name, siteUrl: SITE, categories: CAT_LIST.map(c => ({ key: c.key, name: c.name, emoji: c.emoji })) }));
write('manifest.webmanifest', JSON.stringify({
  name: cfg.name, short_name: cfg.short || cfg.name, description: cfg.tagline, start_url: '/', scope: '/', display: 'standalone',
  background_color: '#0a0a13', theme_color: '#0a0a13',
  icons: [{ src: (cfg.iconBase || '/icon') + '-192.png', sizes: '192x192', type: 'image/png' }, { src: (cfg.iconBase || '/icon') + '-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }]
}));
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  sitemap.map(u => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lm}</lastmod><priority>${u.pr}</priority></url>`).join('\n') + '\n</urlset>\n');
write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n`);
write('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(cfg.name)}</title><link>${SITE}/</link><description>${esc(cfg.description)}</description><language>en</language>\n` +
  POSTS.slice(0, 20).map(p => `<item><title>${esc(p.title)}</title><link>${SITE}${p.url}</link><guid>${SITE}${p.url}</guid><pubDate>${new Date(p.date + 'T06:00:00Z').toUTCString()}</pubDate><category>${esc(CATS[p.category].name)}</category><description>${esc(p.desc)}</description></item>`).join('\n') +
  '\n</channel></rss>\n');

console.log(`Done: ${POSTS.length} posts, ${PAGES.length} pages, ${CAT_LIST.length} categories, ${sitemap.length} URLs in sitemap -> ${OUT}  (site url: ${SITE})`);
