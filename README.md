# Tech AI Solution – Vercel Blog (SEO + Mobile + Admin)

Categories: **Prompt, Game, News, Tools** · Email, Telegram aur YouTube links already set hain.
Is website me **koi ad space nahi** hai. Ads ka code aap khud lagaoge (neeche "Ads kaise lagayein" dekho).

## 1. Vercel par live karna (5 minute)
1. GitHub par ek **naya repository** banao (jaise `tech-ai-solution`) aur is folder ki saari files upload/push karo.
2. vercel.com → **Add New → Project** → apna GitHub repo Import karo.
3. Settings ko jaisa hai waisa rehne do (`vercel.json` sab set kar deta hai: build `npm run build`, output `public`). **Deploy** dabao.
4. Domain: Vercel → Project → Settings → Domains me apna domain jodo.
5. **Zaroori (SEO):** Settings → Environment Variables me `SITE_URL` = `https://aapkadomain.com` daalo (bina last `/` ke) aur Redeploy karo.
   Isse canonical links, sitemap aur social preview sahi domain ke saath banenge.

## 2. Admin page (sirf aap ke liye) – poori website ka control
Link: `https://aapkadomain.com/admin/`
Ye page seedha aapke GitHub repo me save karta hai, aur Vercel 1–2 minute me website update kar deta hai.

Tabs:
- **Posts:** naya post, edit, delete, draft, cover image, SEO counter, preview.
- **Pages:** About, Contact, Privacy, Terms ya apni nayi page. Menu/footer me dikhana, delete karna.
- **Categories:** nayi category jodo, naam/emoji/colour/SEO title badlo, order badlo, delete karo.
- **Settings:** website ka naam, logo, site icon, share image, colours, home page ka text, email/phone/address, social links, footer, cookie notice.
- **Code & Ads:** `<head>` code (Analytics, Search Console, AdSense, Adsterra), body-end code, `ads.txt`.

Pages me `{{name}}`, `{{email}}`, `{{phone}}`, `{{social_buttons}}` jaise tokens likh sakte ho; ye Settings se apne aap bhar jaate hain.

Token banana: GitHub → Settings → Developer settings → Fine-grained tokens → sirf apna repo → Contents: Read and write.

## 3. Ads kaise lagayein
- **Poori site ke liye (AdSense/Analytics script):** Admin ke **Code & Ads** tab me paste karo (ya `partials/head-extra.html` me).
- **`ads.txt`:** `static/ads.txt` me AdSense wali line paste karo.
- **Kisi post ke beech me ad:** admin me post ke HTML content me ad code paste kar do.
- Auto Ads on karoge to Google khud jagah choose karega.

## 4. Social links / naam / email badalna
`site.config.json` me name, email, telegram, youtube badal sakte ho. Naya category chahiye to wahi `categories` list me jodo (aur `static/assets/style.css` me `.c-naamkey{--c1:..;--c2:..}` colour add karo).

## 5. Speed ke liye kya kiya gaya
- Pure static HTML (build time par bana hua), koi database ya server wait nahi.
- Google Fonts hata diye (system fonts), heavy blur effects nahi, chhota CSS/JS (CSS ~20 KB, JS ~8 KB).
- Page ko click se pehle hi preload kar deta hai (hover/touch par prefetch + browser prefetch rules).
- Search ka data tabhi load hota hai jab search khule. CSS/JS 1 saal tak cache hote hain (`vercel.json`).
- Images ko admin automatically 1280px WebP me chhota kar deta hai.

## 6. SEO checklist
- Har page me title, description, canonical, Open Graph, schema (BlogPosting, Breadcrumb), `sitemap.xml`, `robots.txt`, `feed.xml` hain.
- Google Search Console me site add karo aur `https://aapkadomain.com/sitemap.xml` submit karo.
- Title 50–60 aur description 120–160 characters rakho (admin me counter dikhta hai).
- **Zaroori:** Ye 8 posts sirf sample hain. Apne original posts likho (AdSense ko original, helpful content chahiye), aur sample posts admin se delete kar do.

## 7. Computer par preview (optional)
`node preview.js` chalao → http://localhost:3000 (Node 18+ chahiye).

## Zaroori baatein
- Apne ads par khud click mat karo aur logo se click maangna AdSense policy ke khilaf hai.
- EEA/UK visitors ke liye AdSense me consent (CMP) message on karna padta hai. Site ka cookie notice sirf basic hai.
