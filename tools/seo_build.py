#!/usr/bin/env python3
"""SEO сайта: мета-теги, JSON-LD, текст для роботов, счётчики, sitemap, robots.txt, llms.txt.

    python3 tools/build_en.py && python3 tools/seo_build.py

Та же схема, что у startoken.ru (scripts/seo-prerender.ts, scripts/gtm.ts), только без сборщика:
сайт — чистый HTML, поэтому скрипт заполняет в страницах области между метками
    <!--seo:head-->…<!--/seo:head-->      title, description, canonical, hreflang, Open Graph, подтверждения, аналитика
    <!--seo:jsonld-->…<!--/seo:jsonld-->  schema.org: Organization, WebSite, SoftwareApplication, FAQPage
    <!--seo:about-->…<!--/seo:about-->    видимый блок «Что такое Мани» + FAQ: его читают роботы без JavaScript
и пишет в корень sitemap.xml, robots.txt, llms.txt и файл ключа IndexNow.

Откуда что берётся — правится там, а не в страницах:
    docs/seo/copy.json   тексты (ru/en): заголовки, описания, ключевые слова, FAQ, «Что такое Мани»
    seo.config.json      домен, номера GTM и Метрики, коды подтверждения Google / Яндекса / Bing, ключ IndexNow

Повторный запуск ничего не ломает: области перезаписываются целиком. Запускать после build_en.py —
он собирает en/index.html из index.html и оставляет в нём пустые метки.
"""
from __future__ import annotations

import datetime as dt
import html
import json
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
CFG = json.loads((SITE / 'seo.config.json').read_text(encoding='utf-8'))
COPY = json.loads((SITE / 'docs' / 'seo' / 'copy.json').read_text(encoding='utf-8'))
ORIGIN = CFG['site'].rstrip('/')
BRAND = CFG.get('brand', 'Honey Money')
TODAY = dt.date.today().isoformat()
OG_IMAGE = f'{ORIGIN}/assets/img/og-image.png'
LOGO = f'{ORIGIN}/assets/img/logo-dark.png'

# страница: файл, язык, адрес, путь к корню сайта, вид, пара на другом языке
PAGES = [
    {'file': 'index.html', 'lang': 'ru', 'path': '/', 'base': '', 'kind': 'home', 'pair': '/en/'},
    {'file': 'en/index.html', 'lang': 'en', 'path': '/en/', 'base': '../', 'kind': 'home', 'pair': '/'},
    {'file': 'privacy/index.html', 'lang': 'ru', 'path': '/privacy/', 'base': '../', 'kind': 'privacy', 'pair': '/en/privacy/'},
    {'file': 'en/privacy/index.html', 'lang': 'en', 'path': '/en/privacy/', 'base': '../../', 'kind': 'privacy', 'pair': '/privacy/'},
    {'file': 'product/index.html', 'lang': 'ru', 'path': '/product/', 'base': '../', 'kind': 'product', 'pair': '/en/product/'},
    {'file': 'en/product/index.html', 'lang': 'en', 'path': '/en/product/', 'base': '../../', 'kind': 'product', 'pair': '/product/'},
    {'file': 'about/index.html', 'lang': 'ru', 'path': '/about/', 'base': '../', 'kind': 'about', 'pair': '/en/about/'},
    {'file': 'en/about/index.html', 'lang': 'en', 'path': '/en/about/', 'base': '../../', 'kind': 'about', 'pair': '/about/'},
]
OG_LOCALE = {'ru': 'ru_RU', 'en': 'en_US'}

e = lambda s: html.escape(str(s), quote=True)           # noqa: E731
text = lambda s: re.sub(r'<[^>]+>', '', str(s))          # noqa: E731  — без разметки (для мета и JSON-LD)


def check_config() -> None:
    bad = []
    if CFG.get('gtmId') and not re.fullmatch(r'GTM-[A-Z0-9]+', CFG['gtmId']):
        bad.append('gtmId — вида GTM-XXXXXXX')
    if CFG.get('ymId') and not re.fullmatch(r'[1-9]\d*', str(CFG['ymId'])):
        bad.append('ymId — только цифры номера счётчика Метрики')
    for k in ('googleVerification', 'yandexVerification', 'bingVerification'):
        if CFG.get(k) and not re.fullmatch(r'[A-Za-z0-9_\-]+', CFG[k]):
            bad.append(f'{k} — значение content из мета-тега (без кавычек и тега)')
    if not re.fullmatch(r'[a-f0-9]{8,128}', CFG.get('indexnowKey', '')):
        bad.append('indexnowKey — 8–128 символов a-f0-9')
    if bad:
        sys.exit('seo.config.json:\n  ' + '\n  '.join(bad))


def alternates(p: dict) -> list[tuple[str, str]]:
    ru = p['path'] if p['lang'] == 'ru' else p['pair']
    en = p['path'] if p['lang'] == 'en' else p['pair']
    return [('ru', ORIGIN + ru), ('en', ORIGIN + en), ('x-default', ORIGIN + ru)]


def head(p: dict) -> str:
    c = COPY[p['lang']]
    home = p['kind'] == 'home'
    title = c['title'] if home else c[p['kind']]['title']
    desc = c['description'] if home else c[p['kind']]['description']
    url = ORIGIN + p['path']
    og_title = c['ogTitle'] if home else c[p['kind']].get('ogTitle', title)
    og_desc = c['ogDescription'] if home else desc
    tw_desc = c['twitterDescription'] if home else desc
    pair_lang = 'en' if p['lang'] == 'ru' else 'ru'
    out = [
        f'<title>{e(title)}</title>',
        f'<meta name="description" content="{e(desc)}">',
    ]
    if home:
        out.append(f'<meta name="keywords" content="{e(c["keywords"])}">')
    out += [
        # max-snippet:-1 — поисковик вправе цитировать страницу целиком, в том числе в нейросетевых ответах
        '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">',
        f'<meta name="author" content="{e(BRAND)}">',
        f'<link rel="canonical" href="{e(url)}">',
        *[f'<link rel="alternate" hreflang="{l}" href="{e(h)}">' for l, h in alternates(p)],
        f'<link rel="alternate" type="text/markdown" title="llms.txt" href="{ORIGIN}/llms.txt">',
        '<meta property="og:type" content="website">',
        f'<meta property="og:site_name" content="{e(BRAND)}">',
        f'<meta property="og:title" content="{e(og_title)}">',
        f'<meta property="og:description" content="{e(og_desc)}">',
        f'<meta property="og:url" content="{e(url)}">',
        f'<meta property="og:image" content="{OG_IMAGE}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        f'<meta property="og:image:alt" content="{e(c["ogImageAlt"])}">',
        f'<meta property="og:locale" content="{OG_LOCALE[p["lang"]]}">',
        f'<meta property="og:locale:alternate" content="{OG_LOCALE[pair_lang]}">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{e(og_title)}">',
        f'<meta name="twitter:description" content="{e(tw_desc)}">',
        f'<meta name="twitter:image" content="{OG_IMAGE}">',
    ]
    # подтверждение прав: Google Search Console, Яндекс Вебмастер, Bing Webmaster Tools
    for name, key in (('google-site-verification', 'googleVerification'),
                      ('yandex-verification', 'yandexVerification'),
                      ('msvalidate.01', 'bingVerification')):
        if CFG.get(key):
            out.append(f'<meta name="{name}" content="{e(CFG[key])}">')
    # аналитика: сам скрипт решает, ставить ли счётчики (согласие, боевой домен) — см. assets/js/analytics.js
    out.append(f'<script src="{p["base"]}assets/js/analytics.js" data-gtm="{e(CFG.get("gtmId", ""))}" '
               f'data-ym="{e(CFG.get("ymId", ""))}" data-host="{e(CFG.get("hostPattern", ""))}" defer></script>')
    return '\n' + '\n'.join(out) + '\n'


def jsonld(p: dict) -> str:
    c = COPY[p['lang']]
    url = ORIGIN + p['path']
    org = {
        '@type': 'Organization', '@id': f'{ORIGIN}/#org', 'name': BRAND,
        'alternateName': ['Хани Мани', 'Honey Money AI'], 'url': ORIGIN + '/', 'logo': LOGO,
        'description': text(c['orgDescription']), 'knowsAbout': c['knowsAbout'],
        'sameAs': CFG.get('telegram', []),
    }
    if CFG.get('publisher'):
        org['parentOrganization'] = {'@type': 'Organization', 'name': CFG['publisher']['name'], 'url': CFG['publisher']['url']}
    site = {'@type': 'WebSite', '@id': f'{ORIGIN}/#website', 'url': ORIGIN + '/', 'name': BRAND,
            'inLanguage': ['ru', 'en'], 'publisher': {'@id': f'{ORIGIN}/#org'}}
    if p['kind'] != 'home':
        k = c[p['kind']]
        page = {'@type': 'AboutPage' if p['kind'] == 'about' else 'WebPage', '@id': url, 'url': url, 'name': k['title'],
                'description': k['description'], 'inLanguage': p['lang'],
                'isPartOf': {'@id': f'{ORIGIN}/#website'}, 'dateModified': TODAY}
        if p['kind'] == 'product':
            page['about'] = {'@id': f'{ORIGIN}/#app'}
            page['primaryImageOfPage'] = OG_IMAGE
        if p['kind'] == 'about':
            page['about'] = {'@id': f'{ORIGIN}/#org'}
            org['award'] = k.get('awards', [])
        graph = [org, site, page]
    else:
        page = {'@type': 'WebPage', '@id': url, 'url': url, 'name': c['title'], 'description': c['description'],
                'inLanguage': p['lang'], 'isPartOf': {'@id': f'{ORIGIN}/#website'}, 'about': {'@id': f'{ORIGIN}/#app'},
                'primaryImageOfPage': OG_IMAGE, 'dateModified': TODAY}
        app = {
            '@type': 'SoftwareApplication', '@id': f'{ORIGIN}/#app', 'name': 'Мани' if p['lang'] == 'ru' else 'Mani',
            'alternateName': f'{BRAND} — Мани' if p['lang'] == 'ru' else f'{BRAND} Mani',
            'applicationCategory': 'FinanceApplication', 'operatingSystem': 'Web', 'url': url,
            'description': text(c['appDescription']), 'image': OG_IMAGE, 'inLanguage': p['lang'],
            'publisher': {'@id': f'{ORIGIN}/#org'},
            'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'RUB'},
        }
        faq = {'@type': 'FAQPage', '@id': url + '#faq',
               'mainEntity': [{'@type': 'Question', 'name': text(q['q']),
                               'acceptedAnswer': {'@type': 'Answer', 'text': text(q['a'])}} for q in c['faq']]}
        graph = [org, site, page, app, faq]
    data = json.dumps({'@context': 'https://schema.org', '@graph': graph}, ensure_ascii=False, indent=1)
    return '\n<script type="application/ld+json">\n' + data.replace('</', '<\\/') + '\n</script>\n'


def about(p: dict) -> str:
    c = COPY[p['lang']]
    faq_h = 'Частые вопросы' if p['lang'] == 'ru' else 'Frequently asked questions'
    parts = [
        '\n  <section class="about" id="about" aria-labelledby="aboutTitle">',
        '    <div class="about__in">',
        f'      <p class="caps">{e(text(c["h1Tail"]))}</p>',
        f'      <h2 class="about__h" id="aboutTitle">{e(c["aboutHeading"])}</h2>',
        f'      <p class="about__lead">{c["intro"]}</p>',
        *[f'      <p>{x}</p>' for x in c['aboutParagraphs']],
        f'      <h3 class="about__faqh" id="faq">{faq_h}</h3>',
        '      <div class="faq">',
        *[f'        <details><summary>{e(text(q["q"]))}</summary><p>{q["a"]}</p></details>' for q in c['faq']],
        '      </div>',
        '    </div>',
        '  </section>\n  ',
    ]
    return '\n'.join(parts)


def fill(src: str, name: str, body: str, file: str) -> str:
    rx = re.compile(rf'<!--seo:{name}-->.*?<!--/seo:{name}-->', re.S)
    if not rx.search(src):
        sys.exit(f'{file}: нет меток <!--seo:{name}--><!--/seo:{name}-->')
    return rx.sub(lambda _: f'<!--seo:{name}-->{body}<!--/seo:{name}-->', src, count=1)


def articles() -> dict:
    """Список статей от tools/build_blog.py (docs/seo/articles.json); нет файла — статей нет."""
    f = SITE / 'docs' / 'seo' / 'articles.json'
    try:
        return json.loads(f.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {'cats': {}, 'articles': []}


def sitemap() -> str:
    rows = []
    for p in PAGES:
        prio = '1.0' if p['path'] == '/' else {'home': '0.9', 'product': '0.8', 'about': '0.7'}.get(p['kind'], '0.2')
        freq = {'home': 'daily', 'product': 'monthly', 'about': 'monthly'}.get(p['kind'], 'yearly')
        alts = ''.join(f'\n    <xhtml:link rel="alternate" hreflang="{l}" href="{h}"/>' for l, h in alternates(p))
        rows.append(f'  <url>\n    <loc>{ORIGIN}{p["path"]}</loc>\n    <lastmod>{TODAY}</lastmod>\n'
                    f'    <changefreq>{freq}</changefreq>\n    <priority>{prio}</priority>{alts}\n  </url>')
    # статьи (tools/build_blog.py): хаб, разделы и сами статьи — только по-русски
    blog = articles()
    if blog['articles']:
        last = max(a['updated'] for a in blog['articles'])
        rows.append(f'  <url>\n    <loc>{ORIGIN}/articles/</loc>\n    <lastmod>{last}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>')
        for k in blog['cats']:
            sub = [a for a in blog['articles'] if a['category'] == k]
            if sub:
                rows.append(f'  <url>\n    <loc>{ORIGIN}/articles/{k}/</loc>\n    <lastmod>{max(a["updated"] for a in sub)}</lastmod>\n'
                            f'    <changefreq>weekly</changefreq>\n    <priority>0.6</priority>\n  </url>')
        for a in blog['articles']:
            rows.append(f'  <url>\n    <loc>{ORIGIN}/articles/{a["slug"]}/</loc>\n    <lastmod>{a["updated"]}</lastmod>\n'
                        f'    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>')
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
            + '\n'.join(rows) + '\n</urlset>\n')


ROBOTS_OPEN = [
    # поисковые системы
    'Googlebot', 'Bingbot', 'Yandex', 'YandexBot', 'YandexAdditional', 'YandexAdditionalBot', 'DuckDuckBot', 'Applebot',
    # нейросетевые ассистенты и поиск ИИ: явное разрешение по имени — часть операторов индексирует только так
    'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot',
    'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'meta-externalagent', 'Amazonbot', 'MistralAI-User',
    'DuckAssistBot', 'DeepSeekBot', 'CCBot',
]
CLEAN = ('utm_source&utm_medium&utm_campaign&utm_term&utm_content&utm_id&yclid&gclid&fbclid&_openstat&from'
         '&lang&api')


def robots() -> str:
    lines = [
        f'# {BRAND} — {ORIGIN.split("//")[1]}',
        '# Сайт открыт поисковикам и нейросетевым ассистентам. /api/ — данные для страницы (JSON), индексировать нечего.',
        '# Файл собирает tools/seo_build.py — правки вносите там.',
        '',
        'User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /admin/', '',
    ]
    for ua in ROBOTS_OPEN:
        lines += [f'User-agent: {ua}', 'Allow: /', 'Disallow: /api/', 'Disallow: /admin/']
        if ua == 'Yandex':
            lines.append(f'Clean-param: {CLEAN}')
        lines.append('')
    lines.append(f'Sitemap: {ORIGIN}/sitemap.xml')
    return '\n'.join(lines) + '\n'


def blog_llms() -> list:
    blog = articles()
    if not blog['articles']:
        return []
    out = ['## Articles (Russian)', '',
           f'Expert articles on the Moscow Exchange market, fintech and AI/ML/LLM in investing. Full text in one file: {ORIGIN}/llms-full.txt', '']
    for k, name in blog['cats'].items():
        sub = [a for a in blog['articles'] if a['category'] == k]
        if sub:
            out += [f'### {name}', '', *[f'- [{a["title"]}]({ORIGIN}/articles/{a["slug"]}/): {a["description"]}' for a in sub], '']
    return out


def llms() -> str:
    ru, en = COPY['ru'], COPY['en']
    md = lambda s: re.sub(r'\s+', ' ', text(s)).strip()   # noqa: E731
    out = [f'# {BRAND} — Mani, AI news analyst for Moscow Exchange stocks', '', f'> {md(en["description"])}', '',
           md(en['intro']), '', *[md(x) + '\n' for x in en['aboutParagraphs']],
           '## Pages', '',
           f'- [Mani — live demo (English)]({ORIGIN}/en/): pick a news item or any MOEX ticker and get an explained verdict',
           f'- [Мани — демо (русский)]({ORIGIN}/): основная версия сайта',
           f'- [Product]({ORIGIN}/en/product/): what Mani does, how it works, MOEX AI Hack results, blind test, business model, deck',
           f'- [About us]({ORIGIN}/en/about/): the Startoken team, awards (1st place MOEX AI Hack 2026, Generations Innovation Award 2026 finalist), markets and scaling',
           f'- [Privacy policy]({ORIGIN}/en/privacy/)', '',
           *blog_llms(),
           '## FAQ', '', *[f'- **{md(q["q"])}** {md(q["a"])}' for q in en['faq']], '',
           '## Кратко по-русски', '', md(ru['intro']), '', *[f'- **{md(q["q"])}** {md(q["a"])}' for q in ru['faq']], '',
           '## Notes', '',
           '- Not individual investment advice. Mani does not trade and does not recommend buying or selling.',
           f'- Built by {CFG.get("publisher", {}).get("name", "Startoken Team")} × R&D Lab.']
    return '\n'.join(out) + '\n'


def main() -> int:
    check_config()
    for p in PAGES:
        f = SITE / p['file']
        src = f.read_text(encoding='utf-8')
        out = fill(src, 'head', head(p), p['file'])
        if p['kind'] == 'home':
            out = fill(out, 'jsonld', jsonld(p), p['file'])
            out = fill(out, 'about', about(p), p['file'])
        else:
            out = fill(out, 'jsonld', jsonld(p), p['file'])
        if out != src:
            f.write_text(out, encoding='utf-8')
        print(f'{p["file"]}: {"обновлён" if out != src else "без изменений"}')

    (SITE / 'sitemap.xml').write_text(sitemap(), encoding='utf-8')
    (SITE / 'robots.txt').write_text(robots(), encoding='utf-8')
    (SITE / 'llms.txt').write_text(llms(), encoding='utf-8')
    key = CFG['indexnowKey']
    for old in SITE.glob('*.txt'):                        # ключ сменили — старый файл убираем
        if re.fullmatch(r'[a-f0-9]{8,128}\.txt', old.name) and old.stem != key:
            old.unlink()
    (SITE / f'{key}.txt').write_text(key, encoding='utf-8')
    on = [n for n, k in (('GTM', 'gtmId'), ('Метрика', 'ymId'), ('Google SC', 'googleVerification'),
                         ('Вебмастер', 'yandexVerification'), ('Bing', 'bingVerification')) if CFG.get(k)]
    print(f'sitemap.xml, robots.txt, llms.txt, {key}.txt — готово; включено: {", ".join(on) or "пока ничего (seo.config.json пуст)"}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
