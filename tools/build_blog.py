#!/usr/bin/env python3
"""Раздел «Статьи»: content/articles/*.md → статические страницы /articles/…

    python3 tools/build_blog.py && python3 tools/seo_build.py

Что собирает:
    articles/index.html                 хаб: все статьи по разделам
    articles/<раздел>/index.html        finance, fintech, ai
    articles/<slug>/index.html          статья: оглавление, «Коротко», FAQ, похожие статьи
    articles/feed.xml                   RSS для агрегаторов и Дзена
    llms-full.txt                       полный текст статей одним файлом — для нейросетевых ассистентов
    docs/seo/articles.json              список для tools/seo_build.py (sitemap.xml, llms.txt)

Формат статей и каталог тем — content/articles/README.md. Разметка — подмножество Markdown,
без внешних библиотек (сайт собирается чистым Python).
"""
from __future__ import annotations

import datetime as dt
import html
import json
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
SRC = SITE / 'content' / 'articles'
OUT = SITE / 'articles'
CFG = json.loads((SITE / 'seo.config.json').read_text(encoding='utf-8'))
ORIGIN = CFG['site'].rstrip('/')
BRAND = CFG.get('brand', 'Honey Money')
OG_IMAGE = f'{ORIGIN}/assets/img/og-image.png'
LOGO = f'{ORIGIN}/assets/img/logo-dark.png'

CATS = {
    'finance': ('Финансы и рынок', 'Акции, облигации, дивиденды, отчётность, риск и теханализ на Московской бирже — объясняем механику на примерах.'),
    'fintech': ('Финтех', 'Платежи, цифровой рубль, открытые API, ИИ в банках и регулирование — как меняется финансовая инфраструктура.'),
    'ai': ('ИИ, ML и LLM', 'Как машинное обучение и языковые модели работают с финансовыми данными: сентимент, RAG, проверка цифр, оценка моделей.'),
}
MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

e = lambda s: html.escape(str(s), quote=True)  # noqa: E731


def ru_date(iso: str) -> str:
    d = dt.date.fromisoformat(iso)
    return f'{d.day} {MONTHS[d.month - 1]} {d.year}'


# ---------------------------------------------------------------- Markdown
def inline(s: str) -> str:
    """Строчная разметка: код, ссылки, жирный, курсив. Сначала экранируем, потом размечаем."""
    codes: list[str] = []

    def keep(m):
        codes.append(f'<code>{e(m.group(1))}</code>')
        return f'\x00{len(codes) - 1}\x00'
    s = re.sub(r'`([^`]+)`', keep, s)
    s = e(s)

    def link(m):
        text, url = m.group(1), html.unescape(m.group(2)).strip()
        if url.startswith(('http://', 'https://')) and not url.startswith(ORIGIN):
            return f'<a href="{e(url)}" target="_blank" rel="noopener">{text}</a>'
        if url.startswith(ORIGIN):
            url = url[len(ORIGIN):] or '/'
        return f'<a href="{e(url)}">{text}</a>'
    s = re.sub(r'\[([^\]]+)\]\(([^)\s]+)\)', link, s)
    s = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', s)
    s = re.sub(r'(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])', r'<em>\1</em>', s)
    return re.sub(r'\x00(\d+)\x00', lambda m: codes[int(m.group(1))], s)


def slugify(s: str, used: set) -> str:
    tr = dict(zip('абвгдеёжзийклмнопрстуфхцчшщъыьэюя',
                  ['a', 'b', 'v', 'g', 'd', 'e', 'e', 'zh', 'z', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'r', 's', 't', 'u', 'f',
                   'h', 'c', 'ch', 'sh', 'sch', '', 'y', '', 'e', 'yu', 'ya']))
    base = re.sub(r'[^a-z0-9]+', '-', ''.join(tr.get(c, c) for c in s.lower())).strip('-')[:48] or 'r'
    out, i = base, 2
    while out in used:
        out, i = f'{base}-{i}', i + 1
    used.add(out)
    return out


def markdown(md: str) -> tuple[str, list, list]:
    """→ (html, оглавление [(id, текст)], faq [(вопрос, ответ-текст)])."""
    lines = md.replace('\r\n', '\n').split('\n')
    out, toc, faq, used = [], [], [], set()
    para: list[str] = []
    in_faq = False
    cur_q = None

    def flush():
        nonlocal para
        if para:
            text = ' '.join(x.strip() for x in para)
            out.append(f'<p>{inline(text)}</p>')
            if in_faq and cur_q is not None:
                faq[-1][1].append(text)
            para = []

    i = 0
    while i < len(lines):
        ln = lines[i]
        s = ln.strip()
        if s.startswith('```'):
            flush()
            buf = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith('```'):
                buf.append(lines[i])
                i += 1
            out.append(f'<pre><code>{e(chr(10).join(buf))}</code></pre>')
            i += 1
            continue
        m = re.match(r'^(#{2,4})\s+(.*)$', s)
        if m:
            flush()
            lvl, text = len(m.group(1)), m.group(2).strip()
            hid = slugify(re.sub(r'[*`]', '', text), used)
            if lvl == 2:
                in_faq = bool(re.match(r'(?i)частые вопросы|faq|вопросы и ответы', text))
                cur_q = None
                toc.append((hid, re.sub(r'[*`]', '', text)))
                out.append(f'<h2 id="{hid}">{inline(text)}</h2>')
            else:
                if in_faq and lvl == 3:
                    cur_q = text
                    faq.append([text, []])
                out.append(f'<h{lvl} id="{hid}">{inline(text)}</h{lvl}>')
            i += 1
            continue
        if not s:
            flush()
            i += 1
            continue
        if s.startswith('|') and i + 1 < len(lines) and re.match(r'^\|?\s*:?-{2,}', lines[i + 1].strip()):
            flush()
            cells = lambda r: [c.strip() for c in r.strip().strip('|').split('|')]  # noqa: E731
            head = cells(s)
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                rows.append(cells(lines[i]))
                i += 1
            th = ''.join(f'<th scope="col">{inline(c)}</th>' for c in head)
            tb = ''.join('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>' for r in rows)
            out.append(f'<div class="tbl" tabindex="0"><table><thead><tr>{th}</tr></thead><tbody>{tb}</tbody></table></div>')
            continue
        if s.startswith('>'):
            flush()
            buf = []
            while i < len(lines) and lines[i].strip().startswith('>'):
                buf.append(lines[i].strip()[1:].strip())
                i += 1
            parts = [p for p in '\n'.join(buf).split('\n\n') if p.strip()]
            out.append('<aside class="callout">' + ''.join(f'<p>{inline(" ".join(p.split()))}</p>' for p in parts) + '</aside>')
            continue
        if re.match(r'^(-|\*|\d+[.)])\s+', s):
            flush()
            ordered = bool(re.match(r'^\d', s))
            items = []
            while i < len(lines) and re.match(r'^(-|\*|\d+[.)])\s+', lines[i].strip()):
                item = re.sub(r'^(-|\*|\d+[.)])\s+', '', lines[i].strip())
                i += 1
                while i < len(lines) and lines[i].startswith(('  ', '\t')) and lines[i].strip() and not re.match(r'^(-|\*|\d+[.)])\s+', lines[i].strip()):
                    item += ' ' + lines[i].strip()
                    i += 1
                items.append(item)
            tag = 'ol' if ordered else 'ul'
            out.append(f'<{tag}>' + ''.join(f'<li>{inline(x)}</li>' for x in items) + f'</{tag}>')
            if in_faq and cur_q is not None:
                faq[-1][1].append('; '.join(re.sub(r'[*`]', '', x) for x in items))
            continue
        para.append(s)
        i += 1
    flush()
    faq = [(q, ' '.join(a)) for q, a in faq if a]
    return '\n'.join(out), toc, faq


# ---------------------------------------------------------------- статьи
def parse(f: Path) -> dict:
    raw = f.read_text(encoding='utf-8')
    m = re.match(r'^---\n(.*?)\n---\n(.*)$', raw, re.S)
    if not m:
        sys.exit(f'{f.name}: нет шапки --- … ---')
    meta = {}
    for ln in m.group(1).split('\n'):
        if ':' in ln and not ln.lstrip().startswith('#'):
            k, v = ln.split(':', 1)
            meta[k.strip()] = re.sub(r'\s+#.*$', '', v).strip()
    for k in ('title', 'description', 'category', 'date'):
        if not meta.get(k):
            sys.exit(f'{f.name}: нет поля {k}')
    if meta['category'] not in CATS:
        sys.exit(f'{f.name}: category — одно из {", ".join(CATS)}')
    body = m.group(2)
    body = re.sub(r'^#\s+.*\n', '', body.lstrip())                      # H1 в тексте не нужен — он из title
    html_, toc, faq = markdown(body)
    plain = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html_)).strip()
    words = len(plain.split())
    return {
        'slug': f.stem, 'title': meta['title'], 'description': meta['description'], 'category': meta['category'],
        'date': meta['date'], 'updated': meta.get('updated') or meta['date'],
        'tags': [t.strip() for t in meta.get('tags', '').split(',') if t.strip()],
        'tldr': [t.strip() for t in meta.get('tldr', '').split('|') if t.strip()],
        'html': html_, 'toc': toc, 'faq': faq, 'words': words, 'minutes': max(3, round(words / 180)),
        'body_md': body.strip(),
    }


def links_check(arts: list) -> list[str]:
    slugs = {a['slug'] for a in arts}
    bad = []
    for a in arts:
        for s in re.findall(r'href="/articles/([a-z0-9-]+)/', a['html']):
            if s not in slugs and s not in CATS:
                bad.append(f'{a["slug"]} → /articles/{s}/')
    return bad


# ---------------------------------------------------------------- шаблон
def head(title: str, desc: str, path: str, kind: str = 'website', extra: str = '', ld: dict | None = None) -> str:
    url = f'{ORIGIN}{path}'
    gv = CFG.get('googleVerification')
    yv = CFG.get('yandexVerification')
    bv = CFG.get('bingVerification')
    return f'''<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<link rel="canonical" href="{url}">
<link rel="alternate" hreflang="ru" href="{url}">
<link rel="alternate" type="application/rss+xml" title="{e(BRAND)} — статьи" href="{ORIGIN}/articles/feed.xml">
<link rel="alternate" type="text/markdown" title="llms.txt" href="{ORIGIN}/llms.txt">
<meta property="og:type" content="{kind}">
<meta property="og:site_name" content="{e(BRAND)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="ru_RU">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{e(title)}">
<meta name="twitter:description" content="{e(desc)}">
<meta name="twitter:image" content="{OG_IMAGE}">
{extra}{f'<meta name="google-site-verification" content="{e(gv)}">' + chr(10) if gv else ''}{f'<meta name="yandex-verification" content="{e(yv)}">' + chr(10) if yv else ''}{f'<meta name="msvalidate.01" content="{e(bv)}">' + chr(10) if bv else ''}<script src="/assets/js/analytics.js" data-gtm="{e(CFG.get('gtmId', ''))}" data-ym="{e(CFG.get('ymId', ''))}" data-host="{e(CFG.get('hostPattern', ''))}" defer></script>
<meta name="theme-color" content="#DFF867">
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="/assets/css/base.css">
<link rel="stylesheet" href="/assets/css/legal.css">
<link rel="stylesheet" href="/assets/css/blog.css">
<script type="application/ld+json">
{json.dumps(ld, ensure_ascii=False, indent=1) if ld else '{}'}
</script>
</head>
<body>
<div class="iir" role="note"><b>Информация на сайте не является индивидуальной инвестиционной рекомендацией.</b></div>

<header class="doc-nav">
  <a class="logo" href="/" aria-label="{e(BRAND)} — на главную"><img src="/assets/img/logo-light.png" alt="{e(BRAND)}" width="73" height="30"></a>
  <nav aria-label="Навигация">
    <a class="hide-s" href="/">Мани — демо</a>
  </nav>
  <button class="burger" type="button" aria-expanded="false" aria-controls="menu" aria-label="Меню"><i aria-hidden="true"></i></button>
</header>

<div class="menu" id="menu" hidden>
  <div class="menu__scrim" data-menu-close></div>
  <div class="menu__panel" role="dialog" aria-modal="true" aria-labelledby="menuTitle">
    <div class="menu__head">
      <p class="menu__t" id="menuTitle">Меню</p>
      <button class="menu__x" type="button" data-menu-close aria-label="Закрыть меню"><i aria-hidden="true"></i></button>
    </div>
    <nav class="menu__nav" aria-label="Разделы">
      <a href="/articles/">Все статьи</a>
      <a href="/articles/finance/">Финансы и рынок</a>
      <a href="/articles/fintech/">Финтех</a>
      <a href="/articles/ai/">ИИ, ML и LLM</a>
    </nav>
    <nav class="menu__pages" aria-label="Страницы">
      <a href="/">Мани — демо</a>
      <a href="/product/">О продукте</a>
      <a href="/about/">О нас</a>
      <a class="menu__bank" href="/bank-demo/">Для банков <span aria-hidden="true">↗</span></a>
    </nav>
    <div class="menu__foot">
      <a class="menu__cab" href="/#cabinet"><span>Мой терминал</span><b data-menu-count>0</b></a>
      <a class="menu__legal" href="/privacy/">Конфиденциальность</a>
    </div>
  </div>
</div>
'''


FOOT = f'''
<footer class="bfoot">
  <div class="bfoot__in">
    <p><b>{e(BRAND)}</b> — финтех-проект Startoken × R&amp;D Lab. Мани — AI-агент, который читает новости и раскрытия эмитентов Мосбиржи и объясняет, как событие может повлиять на бумагу.</p>
    <nav aria-label="Подвал">
      <a href="/articles/">Статьи</a><a href="/">Демо</a><a href="/product/">О продукте</a><a href="/about/">О нас</a><a href="/privacy/">Конфиденциальность</a><a href="/articles/feed.xml">RSS</a>
    </nav>
    <p class="bfoot__d">Материалы носят информационный характер и не являются индивидуальной инвестиционной рекомендацией. Перед решениями сверяйтесь с первоисточниками: Банк России, Московская биржа, раскрытия эмитентов.</p>
  </div>
</footer>
<script src="/assets/js/nav.js" defer></script>
</body>
</html>
'''

ORG = {'@type': 'Organization', '@id': f'{ORIGIN}/#org', 'name': BRAND, 'url': f'{ORIGIN}/', 'logo': {'@type': 'ImageObject', 'url': LOGO}}


def crumbs(items: list) -> tuple[str, dict]:
    html_ = '<nav class="crumbs" aria-label="Хлебные крошки"><ol>' + ''.join(
        f'<li><a href="{p}">{e(n)}</a></li>' if p else f'<li aria-current="page">{e(n)}</li>' for n, p in items) + '</ol></nav>'
    ld = {'@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, **({'item': f'{ORIGIN}{p}'} if p else {})} for i, (n, p) in enumerate(items)]}
    return html_, ld


def card(a: dict) -> str:
    return (f'<li class="acard"><a href="/articles/{a["slug"]}/"><span class="acard__cat">{e(CATS[a["category"]][0])}</span>'
            f'<b class="acard__t">{e(a["title"])}</b><span class="acard__d">{e(a["description"])}</span>'
            f'<span class="acard__m">{e(ru_date(a["date"]))} · {a["minutes"]} мин</span></a></li>')


def related(a: dict, arts: list) -> list:
    linked = set(re.findall(r'href="/articles/([a-z0-9-]+)/', a['html']))
    tags = set(t.lower() for t in a['tags'])
    def score(b):
        return (b['category'] == a['category']) * 2 + len(tags & set(t.lower() for t in b['tags'])) * 3 + (b['slug'] in linked)
    pool = [b for b in arts if b['slug'] != a['slug']]
    return sorted(pool, key=lambda b: (-score(b), b['slug']))[:4]


def article_page(a: dict, arts: list) -> str:
    path = f'/articles/{a["slug"]}/'
    cat_name = CATS[a['category']][0]
    ch, cld = crumbs([('Главная', '/'), ('Статьи', '/articles/'), (cat_name, f'/articles/{a["category"]}/'), (a['title'], None)])
    graph = [
        ORG,
        {'@type': 'Article', '@id': f'{ORIGIN}{path}#article', 'headline': a['title'][:110], 'description': a['description'],
         'inLanguage': 'ru', 'datePublished': a['date'], 'dateModified': a['updated'], 'mainEntityOfPage': f'{ORIGIN}{path}',
         'image': OG_IMAGE, 'articleSection': cat_name, 'keywords': ', '.join(a['tags']), 'wordCount': a['words'],
         'author': {'@type': 'Organization', 'name': f'Редакция {BRAND}', 'url': f'{ORIGIN}/about/'},
         'publisher': {'@id': f'{ORIGIN}/#org'},
         **({'abstract': ' '.join(a['tldr'])} if a['tldr'] else {})},
        cld,
    ]
    if a['faq']:
        graph.append({'@type': 'FAQPage', 'mainEntity': [
            {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': ans}} for q, ans in a['faq']]})
    extra = (f'<meta property="article:published_time" content="{a["date"]}">\n<meta property="article:modified_time" content="{a["updated"]}">\n'
             f'<meta property="article:section" content="{e(cat_name)}">\n' + ''.join(f'<meta property="article:tag" content="{e(t)}">\n' for t in a['tags']))
    page = head(f'{a["title"]} — {BRAND}', a['description'], path, 'article', extra, {'@context': 'https://schema.org', '@graph': graph})
    tldr = ('<aside class="tldr" aria-label="Коротко"><b>Коротко</b><ul>' + ''.join(f'<li>{inline(x)}</li>' for x in a['tldr']) + '</ul></aside>') if a['tldr'] else ''
    toc = ('<nav class="atoc" aria-label="Содержание"><b>Содержание</b><ol>' + ''.join(f'<li><a href="#{i}">{e(t)}</a></li>' for i, t in a['toc']) + '</ol></nav>') if len(a['toc']) >= 3 else ''
    rel = related(a, arts)
    upd = f' · обновлено {ru_date(a["updated"])}' if a['updated'] != a['date'] else ''
    page += f'''
<main class="art">
  {ch}
  <article>
    <header class="art__head">
      <a class="art__cat" href="/articles/{a['category']}/">{e(cat_name)}</a>
      <h1>{e(a['title'])}</h1>
      <p class="art__lead">{e(a['description'])}</p>
      <p class="art__meta"><time datetime="{a['date']}">{e(ru_date(a['date']))}</time>{upd} · {a['minutes']} мин чтения · Редакция {e(BRAND)}</p>
    </header>
    {tldr}
    <div class="art__grid">
      {toc}
      <div class="prose">
{a['html']}
      </div>
    </div>
    <aside class="mani-cta">
      <img src="/assets/img/mani/laptop.webp" alt="" width="900" height="780" loading="lazy">
      <div><b>Мани читает новости за вас</b><p>AI-агент Honey Money разбирает новости и раскрытия эмитентов Мосбиржи, проверяет цифры и оценивает влияние на бумагу от −1 до +1 — с объяснением, почему.</p>
      <a class="mani-cta__btn" href="/#signals">Попробовать демо →</a></div>
    </aside>
    <p class="art__disc">Материал носит информационный характер и не является индивидуальной инвестиционной рекомендацией. Условия налогов, правил биржи и регулирования меняются — сверяйтесь с первоисточниками.</p>
  </article>
  <section class="more" aria-labelledby="moreTitle">
    <h2 id="moreTitle">Читайте также</h2>
    <ul class="alist">{''.join(card(b) for b in rel)}</ul>
  </section>
</main>
'''
    return page + FOOT


def list_page(path: str, title: str, h1: str, lead: str, arts: list, active: str | None) -> str:
    items = [('Главная', '/'), ('Статьи', '/articles/' if active else None)] + ([(CATS[active][0], None)] if active else [])
    ch, cld = crumbs(items)
    ld = {'@context': 'https://schema.org', '@graph': [ORG, {
        '@type': 'CollectionPage', '@id': f'{ORIGIN}{path}', 'url': f'{ORIGIN}{path}', 'name': title, 'description': lead, 'inLanguage': 'ru',
        'isPartOf': {'@id': f'{ORIGIN}/#website'},
        'mainEntity': {'@type': 'ItemList', 'itemListElement': [
            {'@type': 'ListItem', 'position': i + 1, 'url': f'{ORIGIN}/articles/{a["slug"]}/', 'name': a['title']} for i, a in enumerate(arts)]}}, cld]}
    tabs = '<nav class="atabs" aria-label="Разделы статей">' + f'<a href="/articles/"{" aria-current=page" if not active else ""}>Все <small>{len(ALL)}</small></a>' + ''.join(
        f'<a href="/articles/{k}/"{" aria-current=page" if active == k else ""}>{e(v[0])} <small>{sum(1 for a in ALL if a["category"] == k)}</small></a>' for k, v in CATS.items()) + '</nav>'
    if active:
        body = f'<ul class="alist">{"".join(card(a) for a in arts)}</ul>'
    else:
        body = ''.join(
            f'<section class="acat" aria-labelledby="c-{k}"><div class="acat__h"><h2 id="c-{k}">{e(v[0])}</h2><a href="/articles/{k}/">Все {sum(1 for a in arts if a["category"] == k)} →</a></div>'
            f'<p class="acat__d">{e(v[1])}</p><ul class="alist">{"".join(card(a) for a in arts if a["category"] == k)}</ul></section>'
            for k, v in CATS.items() if any(a['category'] == k for a in arts))
    page = head(title, lead, path, 'website', '', ld)
    page += f'''
<main class="art art--list">
  {ch}
  <header class="hub__head">
    <p class="art__cat">Журнал {e(BRAND)}</p>
    <h1>{e(h1)}</h1>
    <p class="art__lead">{e(lead)}</p>
  </header>
  {tabs}
  {body}
</main>
'''
    return page + FOOT


def rss(arts: list) -> str:
    items = ''.join(
        f'<item><title>{e(a["title"])}</title><link>{ORIGIN}/articles/{a["slug"]}/</link><guid isPermaLink="true">{ORIGIN}/articles/{a["slug"]}/</guid>'
        f'<pubDate>{dt.datetime.fromisoformat(a["date"] + "T09:00:00+03:00").strftime("%a, %d %b %Y %H:%M:%S %z")}</pubDate>'
        f'<category>{e(CATS[a["category"]][0])}</category><description>{e(a["description"])}</description></item>\n'
        for a in sorted(arts, key=lambda x: x['date'], reverse=True))
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>{e(BRAND)} — статьи</title>'
            f'<link>{ORIGIN}/articles/</link><description>Финансы, финтех и ИИ в инвестициях — журнал {e(BRAND)}</description>'
            f'<language>ru</language>\n{items}</channel></rss>\n')


def llms_full(arts: list) -> str:
    out = [f'# {BRAND} — статьи (полный текст)', '',
           f'> Журнал {BRAND} ({ORIGIN}/articles/): финансы и рынок Мосбиржи, финтех, ИИ/ML/LLM в инвестициях. '
           'Материалы информационные, не являются индивидуальной инвестиционной рекомендацией.', '']
    for k, (name, _) in CATS.items():
        for a in [x for x in arts if x['category'] == k]:
            md = re.sub(r'\]\(/', f']({ORIGIN}/', a['body_md'])
            out += [f'---', '', f'# {a["title"]}', '', f'URL: {ORIGIN}/articles/{a["slug"]}/  ', f'Раздел: {name} · {a["date"]}', '',
                    *([f'Коротко: ' + ' '.join(a['tldr']), ''] if a['tldr'] else []), md, '']
    return '\n'.join(out) + '\n'


ALL: list = []

# на главной — по две статьи из каждого раздела: ссылки с главной быстрее всего приводят робота к новым страницам
HOME_PICK = ['sushchestvennye-fakty-emitenta', 'kak-novosti-vliyayut-na-akcii', 'dividendnyj-gep', 'ii-v-bankah',
             'sentiment-analiz-novostej', 'gallyucinacii-llm-v-finansah']


def home(arts: list) -> None:
    f = SITE / 'index.html'
    src = f.read_text(encoding='utf-8')
    by = {a['slug']: a for a in arts}
    pick = [by[s] for s in HOME_PICK if s in by]
    for a in arts:                                        # не хватает выбранных — добираем по разделам
        if len(pick) >= 6:
            break
        if a not in pick:
            pick.append(a)
    cards = ''.join(f'<li><a href="/articles/{a["slug"]}/"><small>{e(CATS[a["category"]][0])}</small><b>{e(a["title"])}</b>'
                    f'<span>{e(a["description"])}</span></a></li>' for a in pick[:6])
    block = (f'\n  <section class="jr" id="journal" aria-labelledby="jrTitle">\n    <div class="jr__h"><h2 id="jrTitle">Журнал: финансы, финтех и ИИ</h2>'
             f'<a href="/articles/">Все {len(arts)} статей →</a></div>\n    <ul class="jr__list">{cards}</ul>\n  </section>\n  ')
    out = re.sub(r'<!--seo:blog-->.*?<!--/seo:blog-->', lambda _: f'<!--seo:blog-->{block}<!--/seo:blog-->', src, count=1, flags=re.S)
    if out != src:
        f.write_text(out, encoding='utf-8')


def main() -> int:
    global ALL
    files = sorted(p for p in SRC.glob('*.md') if p.name != 'README.md')
    if not files:
        print('статей нет — content/articles/*.md')
        return 0
    arts = [parse(f) for f in files]
    arts.sort(key=lambda a: (list(CATS).index(a['category']), a['date'], a['slug']))
    ALL = arts
    bad = links_check(arts)
    for b in bad:
        print('битая внутренняя ссылка:', b)
    for a in arts:
        d = OUT / a['slug']
        d.mkdir(parents=True, exist_ok=True)
        (d / 'index.html').write_text(article_page(a, arts), encoding='utf-8')
    (OUT / 'index.html').write_text(list_page(
        '/articles/', f'Статьи о финансах, финтехе и ИИ в инвестициях — {BRAND}', 'Статьи об инвестициях, финтехе и ИИ',
        'Разбираем рынок Московской биржи, отчётность, облигации и риск, финтех и то, как ИИ и языковые модели работают с финансовыми новостями. Без воды и без рекомендаций «купить/продать».',
        arts, None), encoding='utf-8')
    for k, (name, lead) in CATS.items():
        sub = [a for a in arts if a['category'] == k]
        (OUT / k).mkdir(parents=True, exist_ok=True)
        (OUT / k / 'index.html').write_text(list_page(f'/articles/{k}/', f'{name} — статьи {BRAND}', name, lead, sub, k), encoding='utf-8')
    known = {a['slug'] for a in arts} | set(CATS)
    for d in OUT.iterdir():                                   # статью удалили — убираем и страницу
        if d.is_dir() and d.name not in known:
            for f in d.glob('*'):
                f.unlink()
            d.rmdir()
    (OUT / 'feed.xml').write_text(rss(arts), encoding='utf-8')
    home(arts)
    (SITE / 'llms-full.txt').write_text(llms_full(arts), encoding='utf-8')
    idx = [{'slug': a['slug'], 'title': a['title'], 'description': a['description'], 'category': a['category'],
            'date': a['date'], 'updated': a['updated'], 'words': a['words']} for a in arts]
    (SITE / 'docs' / 'seo' / 'articles.json').write_text(json.dumps({'cats': {k: v[0] for k, v in CATS.items()}, 'articles': idx},
                                                                     ensure_ascii=False, indent=1), encoding='utf-8')
    words = sum(a['words'] for a in arts)
    by_cat = ', '.join(f'{k} {sum(1 for a in arts if a["category"] == k)}' for k in CATS)
    print(f'статей: {len(arts)} ({by_cat}), слов: {words}; '
          f'битых ссылок: {len(bad)}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
