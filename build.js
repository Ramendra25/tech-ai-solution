'use strict';
/**
 * Tech AI Solution - static site generator (Vercel build: `npm run build`)
 * Reads : site.config.json, content/posts/*.json, static/, partials/head-extra.html
 * Writes: public/   (SEO-ready static HTML)
 * Posts admin page (/admin/) se GitHub me content/posts/ me save hote hain; Vercel har commit par ye build chalata hai.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'public');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));

const SITE = (process.env.SITE_URL || cfg.siteUrl ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : 'https://techaisolution.vercel.app')
).replace(/\/+$/, '');
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const PER_PAGE = 12;
const HOME_COUNT = 9;

const CATS = {};
cfg.categories.forEach(c => { CATS[c.key] = c; });
const CAT_LIST = cfg.categories;

/* ------------------------------------------------------------ helpers */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = iso => { const [y, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1]} ${y}`; };
const stripTags = s => String(s).replace(/<[^>]+>/g, ' ');
const ldJson = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const abs = p => (/^https?:/.test(p) ? p : SITE + p);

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

/* ------------------------------------------------------------ posts */
function loadPosts() {
  const dir = path.join(ROOT, 'content', 'posts');
  const out = [], urls = new Set();
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.json')) continue;
    let p;
    try { p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch (e) { console.warn('SKIP (invalid JSON):', f); continue; }
    p.slug = String(p.slug || f.replace(/\.json$/, '')).toLowerCase();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug) || p.slug === 'page') { console.warn('SKIP (bad slug):', f); continue; }
    if (!CATS[p.category]) { console.warn('SKIP (unknown category):', f); continue; }
    if (!p.title || !p.body) { console.warn('SKIP (title/body missing):', f); continue; }
    if (p.draft) continue;
    p.date = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : TODAY;
    p.tags = Array.isArray(p.tags) ? p.tags.map(String) : String(p.tags || '').split(',').map(s => s.trim()).filter(Boolean);
    p.emoji = p.emoji || CATS[p.category].emoji;
    p.desc = String(p.description || '').trim() || stripTags(p.body).replace(/\s+/g, ' ').trim().slice(0, 155);
    p.mins = Math.max(1, Math.round(stripTags(p.body).split(/\s+/).filter(Boolean).length / 200));
    p.url = `/${p.category}/${p.slug}/`;
    if (urls.has(p.url)) { console.warn('SKIP (duplicate url):', f); continue; }
    urls.add(p.url);
    out.push(p);
  }
  out.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
  return out;
}

/* ------------------------------------------------------------ build start */
rmrf(OUT);
fs.mkdirSync(OUT, { recursive: true });
const hashOf = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 8);
const V = hashOf(path.join(ROOT, 'static/assets/style.css')) + hashOf(path.join(ROOT, 'static/assets/app.js'));
copyDir(path.join(ROOT, 'static'), OUT, { V });

const POSTS = loadPosts();
const byCat = k => POSTS.filter(p => p.category === k);
const HEAD_EXTRA = fs.existsSync(path.join(ROOT, 'partials/head-extra.html')) ? fs.readFileSync(path.join(ROOT, 'partials/head-extra.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim() : '';

/* ------------------------------------------------------------ components */
const SOCIAL = [
  { name: 'Telegram', url: cfg.telegram, cls: 'btn-tg', icon: '✈️' },
  { name: 'YouTube', url: cfg.youtube, cls: 'btn-yt', icon: '▶️' }
];
const socialBtns = (cls) => SOCIAL.map(s => `<a class="btn ${cls || s.cls}" href="${esc(s.url)}" target="_blank" rel="noopener">${s.icon} ${s.name}</a>`).join('');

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

function ctaBox() {
  return `<div class="cta-box"><h4>Join our community</h4><p>Naye prompts, game tips aur tech updates sabse pehle paane ke liye Telegram aur YouTube se jud jao.</p><div class="cta-btns">${socialBtns()}</div></div>`;
}
function ctaWide() {
  return `<div class="cta-wide"><div class="cta-box"><div><h4>🔥 Don't miss the next update</h4><p>Free AI prompts, game tricks and useful tools, shared regularly. Join us on Telegram and subscribe on YouTube.</p></div><div class="cta-btns">${socialBtns()}</div></div></div>`;
}

function sidebar() {
  const cats = CAT_LIST.map(c => `<li><a class="c-${c.key}" href="/${c.key}/"><span>${c.emoji} ${esc(c.name)}</span><small>${byCat(c.key).length} posts</small></a></li>`).join('');
  const latest = POSTS.slice(0, 4).map(p => `<li><a class="c-${p.category}" href="${p.url}"><span class="thumb">${p.emoji}</span><span><strong>${esc(p.title)}</strong><small>${fmtDate(p.date)}</small></span></a></li>`).join('');
  return `<aside class="sidebar" aria-label="Sidebar">
<div class="widget"><h4>Categories</h4><ul class="cat-list">${cats}</ul></div>
${latest ? `<div class="widget"><h4>Latest posts</h4><ul class="mini">${latest}</ul></div>` : ''}
${ctaBox()}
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
  const img = o.image ? abs(o.image) : SITE + '/og.png';
  const active = o.active || '';
  const navItems = [['home', '/', 'Home', '🏠'], ...CAT_LIST.map(c => [c.key, `/${c.key}/`, c.name, c.emoji])];
  const desktopNav = navItems.map(([k, h, l, e]) => `<a href="${h}"${active === k ? ' class="active"' : ''}>${k === 'home' ? l : e + ' ' + l}</a>`).join('') + `<a href="/about/"${active === 'about' ? ' class="active"' : ''}>About</a>`;
  const bnav = navItems.map(([k, h, l, e]) => `<a href="${h}"${active === k ? ' class="active"' : ''}><span aria-hidden="true">${e}</span>${esc(l)}</a>`).join('');
  const yr = NOW.getFullYear();
  const sameAs = [cfg.telegram, cfg.youtube];
  let schema = (o.ld || []).map(ldJson).join('');
  if (o.path === '/') {
    schema += ldJson({ '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.name, url: SITE + '/', description: cfg.description, inLanguage: 'en' });
    schema += ldJson({ '@context': 'https://schema.org', '@type': 'Organization', name: cfg.name, url: SITE + '/', logo: SITE + '/icon-512.png', email: cfg.email, sameAs });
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
${o.image ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(o.desc)}">
<meta name="twitter:image" content="${esc(img)}">
${o.type === 'article' ? `<meta property="article:published_time" content="${o.date}"><meta property="article:section" content="${esc(o.section || '')}">` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icon-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="alternate" type="application/rss+xml" title="${esc(cfg.name)}" href="/feed.xml">
<script>try{var t=localStorage.getItem('tas_theme');if(!t)t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.setAttribute('data-theme',t)}catch(e){}</script>
<link rel="stylesheet" href="/assets/style.css?v=${V}">
<script defer src="/assets/app.js?v=${V}"></script>
<script type="speculationrules">{"prefetch":[{"source":"document","where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/admin/*"}}]},"eagerness":"moderate"}]}</script>
${HEAD_EXTRA}
${schema}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${o.progress ? '<div id="progress"></div>' : ''}
<header class="site-header"><div class="wrap nav">
<a class="logo" href="/" aria-label="${esc(cfg.name)} home"><span class="logo-mark" aria-hidden="true">AI</span><span>Tech AI <b>Solution</b></span></a>
<nav class="menu" aria-label="Main">${desktopNav}</nav>
<div class="nav-tools">
<button class="icon-btn" type="button" data-open-search aria-label="Search">🔍</button>
<button class="icon-btn" type="button" id="themeBtn" aria-label="Change theme">☀️</button>
<button class="icon-btn" type="button" id="burger" aria-label="Menu" aria-expanded="false" aria-controls="drawer">☰</button>
</div></div></header>
<nav class="drawer" id="drawer" aria-label="More">
<a class="dl" href="/about/">ℹ️ About Us</a><a class="dl" href="/contact/">✉️ Contact</a><a class="dl" href="/privacy-policy/">🔒 Privacy Policy</a><a class="dl" href="/terms-and-conditions/">📄 Terms &amp; Conditions</a><a class="dl" href="/disclaimer/">⚠️ Disclaimer</a>
<div class="btns">${socialBtns()}</div>
</nav>
<main id="main">
${o.body}
</main>
<footer class="site-footer"><div class="wrap">
<div class="f-grid">
<div><a class="logo" href="/"><span class="logo-mark" aria-hidden="true">AI</span><span>Tech AI <b>Solution</b></span></a>
<p>${esc(cfg.tagline)}. Free, original guides to help you learn faster and play smarter.</p>
<div class="cta-btns" style="margin-top:1rem">${socialBtns()}</div></div>
<div><h5>Categories</h5><ul>${CAT_LIST.map(c => `<li><a href="/${c.key}/">${c.emoji} ${esc(c.name)}</a></li>`).join('')}</ul></div>
<div><h5>Company</h5><ul><li><a href="/about/">About Us</a></li><li><a href="/contact/">Contact</a></li><li><a href="/privacy-policy/">Privacy Policy</a></li><li><a href="/terms-and-conditions/">Terms &amp; Conditions</a></li><li><a href="/disclaimer/">Disclaimer</a></li></ul></div>
<div><h5>Follow</h5><ul><li><a href="${esc(cfg.telegram)}" target="_blank" rel="noopener">Telegram</a></li><li><a href="${esc(cfg.youtube)}" target="_blank" rel="noopener">YouTube</a></li><li><a href="mailto:${esc(cfg.email)}">Email us</a></li></ul></div>
</div>
<div class="copy"><span>© ${yr} ${esc(cfg.name)}. All rights reserved.</span><span>Made with ❤️ for curious minds</span></div>
</div></footer>
<nav class="bnav" aria-label="Quick navigation">${bnav}</nav>
<div class="modal" id="sm" role="dialog" aria-modal="true" aria-label="Search">
<div class="modal-box"><div class="sm-top"><input id="si" type="search" placeholder="Search prompts, games, tools, news…" autocomplete="off" enterkeyhint="search" aria-label="Search"><button class="sm-close" id="sc" type="button" aria-label="Close search">✕</button></div><div id="sr"></div></div>
</div>
<div id="cookie" role="dialog" aria-label="Cookie notice"><p>We use cookies to improve your experience and to show ads. Read our <a href="/privacy-policy/">Privacy Policy</a>.</p><div class="row"><button class="btn btn-sm btn-ghost" data-consent="no" type="button">Decline</button><button class="btn btn-sm btn-grad" data-consent="yes" type="button">Accept</button></div></div>
</body>
</html>`;
}

/* ------------------------------------------------------------ pages */
const sitemap = [];
const addMap = (p, pr, lm) => sitemap.push({ loc: SITE + p, pr, lm });

/* Home */
{
  const tiles = CAT_LIST.map(c => `<a class="tile c-${c.key}" href="/${c.key}/"><span class="big" aria-hidden="true">${c.emoji}</span><h3>${c.emoji} ${esc(c.name)}</h3><p>${esc(c.desc.split('. ')[0].replace(/\.$/, ''))}.</p><span class="count">${byCat(c.key).length} posts</span></a>`).join('');
  const latest = POSTS.slice(0, HOME_COUNT);
  const grid = latest.length ? latest.map((p, i) => card(p, i === 0)).join('') : '<p>Posts jald aa rahe hain.</p>';
  const body = `
<section class="hero"><div class="wrap">
<span class="eyebrow"><i></i> Fresh posts every week</span>
<h1>Smart <span class="grad">AI Prompts</span>, Games, Tools &amp; Tech News</h1>
<p class="lead">Copy-paste prompts that really work, game tips that make you better, useful tools and clear news explainers, all in one place.</p>
<button class="sbar" type="button" data-open-search aria-label="Search"><span aria-hidden="true">🔍</span><span>Search prompts, games, tools…</span><kbd>/</kbd></button>
<div class="chips">${CAT_LIST.map(c => `<a class="chip c-${c.key}" href="/${c.key}/">${c.emoji} ${esc(c.name)}</a>`).join('')}</div>
</div></section>
<div class="wrap">
<section class="section"><div class="sec-head"><h2>Explore categories</h2><p>Pick what you love and dive in.</p></div><div class="tiles">${tiles}</div></section>
<div class="layout section">
<section aria-labelledby="latest"><div class="sec-head"><h2 id="latest">Latest posts</h2><p>Fresh, original and easy to follow.</p></div><div class="grid">${grid}</div></section>
${sidebar()}
</div>
${ctaWide()}
</div>`;
  write('index.html', page({ path: '/', title: `${cfg.name} – AI Prompts, Games, Tools & News`, desc: cfg.description, body, active: 'home' }));
  addMap('/', '1.0', TODAY);
}

/* Categories (paginated) */
for (const c of CAT_LIST) {
  const items = byCat(c.key);
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  for (let n = 1; n <= pages; n++) {
    const slice = items.slice((n - 1) * PER_PAGE, n * PER_PAGE);
    const p = n === 1 ? `/${c.key}/` : `/${c.key}/page/${n}/`;
    const pageUrl = i => (i === 1 ? `/${c.key}/` : `/${c.key}/page/${i}/`);
    const pager = pages > 1 ? `<nav class="pager" aria-label="Pages">${n > 1 ? `<a href="${pageUrl(n - 1)}" rel="prev">← Prev</a>` : ''}${Array.from({ length: pages }, (_, i) => i + 1).map(i => i === n ? `<span class="cur">${i}</span>` : `<a href="${pageUrl(i)}">${i}</a>`).join('')}${n < pages ? `<a href="${pageUrl(n + 1)}" rel="next">Next →</a>` : ''}</nav>` : '';
    const grid = slice.length ? slice.map(x => card(x)).join('') : '<p>Is category me posts jald aayenge. Tab tak dusri categories dekho.</p>';
    const body = `
<section class="page-hero c-${c.key}"><div class="wrap">${crumbs([[c.name, null]])}<h1>${c.emoji} <span class="grad">${esc(c.name)}</span></h1><p>${esc(c.desc)}</p></div></section>
<div class="wrap"><div class="layout section"><section><div class="grid">${grid}</div>${pager}</section>${sidebar()}</div>${ctaWide()}</div>`;
    const t = n === 1 ? c.title : `${c.name} – Page ${n}`;
    write(p.slice(1) + 'index.html', page({ path: p, title: t, desc: c.desc, body, active: c.key, ld: [bcLd([['Home', '/'], [c.name, `/${c.key}/`]])], noindex: false }));
    addMap(p, n === 1 ? '0.9' : '0.5', items[0] ? items[0].date : TODAY);
  }
}

/* Posts */
const injectNothing = b => b;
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
<div class="prose">${injectNothing(p.body)}</div>
${p.tags.length ? `<div class="tags">${p.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
${share}
</article>
${ctaWide()}
${related.length ? `<section class="related"><div class="sec-head"><h2>You may also like</h2></div><div class="grid">${related.map(x => card(x)).join('')}</div></section>` : ''}
</div>${sidebar()}</div></div>`;
  const ld = [{
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.desc,
    datePublished: p.date, dateModified: p.updated || p.date, keywords: p.tags.join(', '), inLanguage: 'en',
    articleSection: c.name, image: p.image ? abs(p.image) : SITE + '/og.png',
    author: { '@type': 'Organization', name: cfg.author, url: SITE + '/' },
    publisher: { '@type': 'Organization', name: cfg.name, logo: { '@type': 'ImageObject', url: SITE + '/icon-512.png' } },
    mainEntityOfPage: { '@type': 'WebPage', '@id': link }
  }, bcLd([['Home', '/'], [c.name, `/${c.key}/`], [p.title, p.url]])];
  write(p.url.slice(1) + 'index.html', page({ path: p.url, title: p.title, desc: p.desc, body, type: 'article', date: p.date, section: c.name, ld, active: c.key, image: p.image, progress: true }));
  addMap(p.url, '0.8', p.updated || p.date);
}

/* Static + legal pages */
const E = esc(cfg.email), N = esc(cfg.name), U = fmtDate(cfg.legalUpdated);
function simple(slug, title, h1, desc, inner, pr) {
  const p = `/${slug}/`;
  const body = `
<section class="page-hero"><div class="wrap">${crumbs([[h1, null]])}<h1><span class="grad">${esc(h1)}</span></h1><p>${esc(desc)}</p></div></section>
<div class="wrap legal"><div class="layout section"><article class="article"><div class="prose">${inner}</div></article>${sidebar()}</div></div>`;
  write(slug + '/index.html', page({ path: p, title, desc, body, active: slug === 'about' ? 'about' : '', ld: [bcLd([['Home', '/'], [h1, p]])] }));
  addMap(p, pr, cfg.legalUpdated);
}

simple('about', 'About Us', 'About Us', `Learn who we are, what ${cfg.name} covers and how we create helpful, original content.`, `
<p>Welcome to <strong>${N}</strong>, a friendly corner of the internet for people who love AI, games and technology. We started this website with one simple idea: useful information should be easy to find, easy to understand and free to read.</p>
<h2>What we cover</h2>
<ul>
<li><strong>✨ Prompt:</strong> ready-to-use AI prompts for study, work, content and image creation, plus guides that teach you to write better prompts yourself.</li>
<li><strong>🎮 Game:</strong> beginner guides, improvement tips, free game picks and smart buying advice.</li>
<li><strong>📰 News:</strong> plain-language explainers and outlooks on tech, AI and gaming, without the hype.</li>
<li><strong>🧰 Tools:</strong> honest guides to useful AI and online tools, with simple checklists to choose the right one.</li>
</ul>
<h2>Our mission</h2>
<p>We want to save you time. Every article is written to give you something practical you can use the same day, whether that is a prompt to copy, a habit to try or a checklist to follow.</p>
<h2>How we create content</h2>
<ul>
<li>We write original articles and test the prompts and tips we share wherever possible.</li>
<li>We keep facts and opinions separate, and we clearly mark outlooks and analysis.</li>
<li>We fix mistakes quickly. If you spot an error, please tell us.</li>
</ul>
<h2>How the website is funded</h2>
<p>${N} is free to use. We show advertisements to cover hosting and the time it takes to create quality content. Ads never change our opinions or recommendations.</p>
<h2>Stay connected</h2>
<p>Join our community on <a href="${esc(cfg.telegram)}" target="_blank" rel="noopener">Telegram</a> and watch our videos on <a href="${esc(cfg.youtube)}" target="_blank" rel="noopener">YouTube</a>. Have a question or a topic request? Visit our <a href="/contact/">Contact page</a> or email <a href="mailto:${E}">${E}</a>.</p>`, '0.6');

simple('contact', 'Contact Us', 'Contact Us', 'Questions, feedback or business enquiries? Get in touch with the team.', `
<p>We love hearing from readers. Whether you have feedback, spotted a mistake, want to suggest a topic or discuss a partnership, send us a message and we will reply as soon as we can, usually within 2–3 working days.</p>
<h2>Email</h2>
<p><a href="mailto:${E}">${E}</a></p>
<h2>Send a message</h2>
<form class="form" id="contactForm" data-to="${E}">
<input type="text" name="name" placeholder="Your name" autocomplete="name" required>
<input type="email" name="email" placeholder="Your email" autocomplete="email" required>
<textarea name="message" rows="6" placeholder="Your message" required></textarea>
<button class="btn btn-grad" type="submit">Send message</button>
</form>
<p style="font-size:.9rem;color:var(--muted)">Send dabane par aapka email app khulega, jisme message ready hoga.</p>
<h2>Follow us</h2>
<div class="cta-btns">${socialBtns()}</div>`, '0.5');

simple('privacy-policy', 'Privacy Policy', 'Privacy Policy', `How ${cfg.name} collects, uses and protects your information, including cookies and advertising.`, `
<p><em>Last updated: ${U}</em></p>
<p>At <strong>${N}</strong> (${esc(SITE)}), your privacy matters to us. This Privacy Policy explains what information we collect, how we use it and the choices you have. By using our website you agree to this policy.</p>
<h2>1. Information we collect</h2>
<p><strong>Information you give us:</strong> if you contact us by email, we receive your name, email address and message so that we can reply.</p>
<p><strong>Information collected automatically:</strong> like most websites, we may collect non-personal data such as IP address, browser type, device type, pages visited, referring pages and time spent, through server logs and analytics tools.</p>
<h2>2. How we use information</h2>
<ul>
<li>To operate, maintain and improve the website and its content.</li>
<li>To understand which articles are useful and how visitors use the site.</li>
<li>To respond to your questions and requests.</li>
<li>To show advertising and prevent fraud or abuse.</li>
</ul>
<h2>3. Cookies and web beacons</h2>
<p>We use cookies and similar technologies to remember preferences (such as light or dark theme and your cookie choice), to measure traffic and to serve ads. You can control or delete cookies in your browser settings, but some features may not work properly if cookies are disabled.</p>
<h2>4. Google AdSense and third-party advertising</h2>
<p>We may use third-party advertising companies, including Google, to serve ads when you visit our website. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this and other websites.</p>
<ul>
<li>Google's use of advertising cookies enables it and its partners to serve ads based on your visit to our site and/or other sites on the internet.</li>
<li>You may opt out of personalised advertising by visiting <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener">Google Ads Settings</a>.</li>
<li>You can also opt out of some third-party vendors' use of cookies for personalised advertising by visiting <a href="https://www.aboutads.info" target="_blank" rel="noopener">www.aboutads.info</a>.</li>
<li>To learn how Google uses data from sites that use its services, see <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">policies.google.com/technologies/partner-sites</a>.</li>
</ul>
<p>We do not control the cookies used by third-party advertisers. Please read their own privacy policies for details.</p>
<h2>5. Analytics</h2>
<p>We may use tools such as Google Analytics to understand traffic in aggregate. These tools may set cookies and collect anonymous usage data.</p>
<h2>6. Third-party links</h2>
<p>Our articles link to other websites and social platforms such as Telegram and YouTube. We are not responsible for the content or privacy practices of those sites, and we encourage you to read their policies.</p>
<h2>7. Your rights</h2>
<p>Depending on where you live (for example under GDPR, UK GDPR, CCPA or Indian data-protection law), you may have the right to access, correct or delete personal data we hold about you, or to object to certain processing. To make a request, email us at <a href="mailto:${E}">${E}</a>.</p>
<h2>8. Children's privacy</h2>
<p>Our website is not directed at children under 13, and we do not knowingly collect personal information from them. If you believe a child has provided us with personal data, please contact us and we will delete it.</p>
<h2>9. Data security</h2>
<p>We take reasonable steps to protect information, but no method of transmission over the internet is completely secure, so we cannot guarantee absolute security.</p>
<h2>10. Changes to this policy</h2>
<p>We may update this Privacy Policy from time to time. Changes take effect when they are posted on this page, and the date above will be updated.</p>
<h2>11. Contact</h2>
<p>If you have any questions about this policy, email <a href="mailto:${E}">${E}</a>.</p>`, '0.3');

simple('terms-and-conditions', 'Terms & Conditions', 'Terms & Conditions', `The terms and conditions that apply when you use ${cfg.name}.`, `
<p><em>Last updated: ${U}</em></p>
<p>Welcome to <strong>${N}</strong>. By accessing or using this website you agree to be bound by these Terms &amp; Conditions. If you do not agree, please do not use the site.</p>
<h2>1. Use of the website</h2>
<p>You may use this website for lawful, personal and non-commercial purposes. You agree not to misuse the site, attempt unauthorised access, interfere with its operation, upload malicious code or use automated tools to scrape content in a way that harms the service.</p>
<h2>2. Intellectual property</h2>
<p>Unless otherwise stated, all text, graphics, logos, design and code on this website are owned by or licensed to ${N} and are protected by copyright and other laws. You may share short excerpts with a clear link back to the original article, but you may not copy, republish or sell our content without written permission.</p>
<h2>3. Prompts and AI output</h2>
<p>Prompts shared on this website are provided for your personal use. Results produced by AI tools can vary and may contain errors. You are responsible for how you use any output and for following the rules of the AI tool you use.</p>
<h2>4. Advertising</h2>
<p>This website displays advertisements from third parties. We are not responsible for the content of advertisements or for products and services offered by advertisers. Please do not click on ads for any reason other than genuine interest.</p>
<h2>5. Third-party links</h2>
<p>We may link to external websites for your convenience. We do not endorse or control them and are not responsible for their content, accuracy or practices.</p>
<h2>6. Disclaimer of warranties</h2>
<p>The content on this website is provided "as is" for general information and entertainment. We make no guarantees about accuracy, completeness or suitability for any purpose. See also our <a href="/disclaimer/">Disclaimer</a>.</p>
<h2>7. Limitation of liability</h2>
<p>To the fullest extent permitted by law, ${N} and its owners will not be liable for any direct, indirect or consequential loss or damage arising from your use of, or inability to use, this website or from reliance on its content.</p>
<h2>8. Changes to the site and terms</h2>
<p>We may change, suspend or remove any part of the website, or update these terms, at any time. Continued use after changes means you accept the updated terms.</p>
<h2>9. Governing law</h2>
<p>These terms are governed by the laws of India. Any disputes will be subject to the exclusive jurisdiction of the courts located in India.</p>
<h2>10. Contact</h2>
<p>Questions about these terms? Email us at <a href="mailto:${E}">${E}</a>.</p>`, '0.3');

simple('disclaimer', 'Disclaimer', 'Disclaimer', `Important information about the content, advice and ads on ${cfg.name}.`, `
<p><em>Last updated: ${U}</em></p>
<h2>General information only</h2>
<p>All content on ${N} is published for general informational and educational purposes. It is not professional, legal, financial or medical advice. Please consult a qualified professional for decisions that matter.</p>
<h2>Accuracy</h2>
<p>We work hard to keep our articles accurate and up to date, but technology, tools and games change quickly. We cannot guarantee that every detail is complete or current, and we are not liable for any loss resulting from reliance on our content.</p>
<h2>AI-generated results</h2>
<p>Prompts and tips on this site may produce different results on different AI tools and over time. Always review AI output for errors before you rely on it.</p>
<h2>Tools and products</h2>
<p>When we mention a tool, app or game, it is for information only. Features and prices change, so please check the official website before you sign up or buy.</p>
<h2>Advertising and affiliate links</h2>
<p>This site shows ads and may, in the future, include affiliate links. If you buy through an affiliate link we may earn a small commission at no extra cost to you. This never influences our honest opinions.</p>
<h2>Trademarks</h2>
<p>All product names, logos and brands mentioned are the property of their respective owners and are used for identification only. ${N} is not affiliated with or endorsed by them.</p>
<h2>Contact</h2>
<p>If you believe something on this site is inaccurate or infringes your rights, please email <a href="mailto:${E}">${E}</a>.</p>`, '0.3');

/* 404 */
write('404.html', page({
  path: '/404.html', title: 'Page Not Found', desc: 'The page you requested could not be found.', noindex: true,
  body: `<div class="wrap nf"><h1 class="grad">404</h1><h2>Oops, page not found</h2><p style="color:var(--muted);margin:.8rem 0 1.6rem">The page you are looking for may have moved or no longer exists.</p><a class="btn btn-grad" href="/">← Back to home</a></div>`
}).replace('<meta name="robots" content="noindex,follow">', '<meta name="robots" content="noindex,nofollow">'));

/* ------------------------------------------------------------ data files */
write('search.json', JSON.stringify(POSTS.map(p => ({ t: p.title, d: p.desc, g: p.tags.join(' '), c: CATS[p.category].name, e: p.emoji, u: p.url }))));
write('site-meta.json', JSON.stringify({ name: cfg.name, siteUrl: SITE, categories: CAT_LIST.map(c => ({ key: c.key, name: c.name, emoji: c.emoji })) }));

write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  sitemap.map(u => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lm}</lastmod><priority>${u.pr}</priority></url>`).join('\n') + '\n</urlset>\n');

write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n`);

write('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(cfg.name)}</title><link>${SITE}/</link><description>${esc(cfg.description)}</description><language>en</language>\n` +
  POSTS.slice(0, 20).map(p => `<item><title>${esc(p.title)}</title><link>${SITE}${p.url}</link><guid>${SITE}${p.url}</guid><pubDate>${new Date(p.date + 'T06:00:00Z').toUTCString()}</pubDate><category>${esc(CATS[p.category].name)}</category><description>${esc(p.desc)}</description></item>`).join('\n') +
  '\n</channel></rss>\n');

console.log(`Done: ${POSTS.length} posts, ${sitemap.length} URLs in sitemap -> ${OUT}  (site url: ${SITE})`);
