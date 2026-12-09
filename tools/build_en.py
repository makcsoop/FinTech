#!/usr/bin/env python3
"""Собирает английскую страницу en/index.html из index.html.

    python3 tools/build_en.py

Тексты разметки — по таблице ниже, тексты скриптов — словарь assets/js/i18n.en.js.
Сборка падает, если на странице остался русский текст или в словаре нет строки из t('…') в скриптах,
так что после правки index.html или скриптов достаточно перезапустить скрипт.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]

# (русский текст в index.html, английский) — подстановки по порядку
HTML = [
    ('<html lang="ru">', '<html lang="en" data-base="../">'),
    # title, description, canonical, hreflang и Open Graph — tools/seo_build.py (тексты в docs/seo/copy.json)
    ('<p class="loader__t">Мани читает отчёт</p>', '<p class="loader__t">Mani is reading the report</p>'),
    ('honey money · новостной модуль', 'honey money · news module'),
    ('aria-label="Honey Money — наверх"', 'aria-label="Honey Money — back to top"'),
    ('aria-label="Разделы"', 'aria-label="Sections"'),
    ('<a href="#market">Рынок</a>', '<a href="#market">Market</a>'),
    ('<a href="#signals">Сигналы</a>', '<a href="#signals">Signals</a>'),
    ('<h2 class="big" data-split>Разборы акций. <em>Как сработали оценки.</em></h2>', '<h2 class="big" data-split>Stock breakdowns. <em>How the scores played out.</em></h2>'),
    ('<p class="sec-head__aside">Сигналы Мани по трём бумагам за последний месяц: сколько раз угадано направление и что дала бы торговля по ним против «купить и держать».</p>', '<p class="sec-head__aside">Mani’s signals on three stocks over the past month: how often the direction was right and what trading on them would have returned versus buy-and-hold.</p>'),
    ('<h2 class="big" data-split>Голубые фишки. <em>Тренды сейчас.</em></h2>', '<h2 class="big" data-split>Blue chips. <em>Trends right now.</em></h2>'),
    ('<p class="sec-head__aside">Технический анализ 15 крупнейших акций Мосбиржи: тренд на дне и на часе, сила, RSI. Нажмите на бумагу — откроется терминал с графиком и новостями.</p>',
     '<p class="sec-head__aside">Technical analysis of the 15 largest Moscow Exchange stocks: daily and hourly trend, strength, RSI. Click a stock to open the terminal with the chart and news.</p>'),
    ('<a href="#trust">Точность</a>', '<a href="#trust">Accuracy</a>'),
    ('<a href="#how">Как устроен</a>', '<a href="#how">How it works</a>'),
    ('title="ИИ-помощник менеджера банка — демо для банков"><span class="nav__bt">Для банков</span><span class="nav__bs">Банкам</span>',
     'title="AI assistant for bank managers — a demo for banks"><span class="nav__bt">For banks</span><span class="nav__bs">Banks</span>'),
    ('<a class="nav__lang" href="en/" hreflang="en" lang="en" title="English version">EN</a>',
     '<a class="nav__lang" href="../" hreflang="ru" lang="ru" title="Русская версия">RU</a>'),
    # боковое меню (assets/js/nav.js)
    ('aria-controls="menu" aria-label="Меню">', 'aria-controls="menu" aria-label="Menu">'),
    ('<p class="menu__t" id="menuTitle">Меню</p>', '<p class="menu__t" id="menuTitle">Menu</p>'),
    ('aria-label="Закрыть меню"', 'aria-label="Close menu"'),
    ('aria-label="Разделы главной"', 'aria-label="Home page sections"'),
    ('<a href="#faq">Вопросы и ответы</a>', '<a href="#faq">FAQ</a>'),
    ('<nav class="menu__pages" aria-label="Страницы">', '<nav class="menu__pages" aria-label="Pages">'),
    ('<a class="menu__bank" href="/bank-demo/">Для банков <span', '<a class="menu__bank" href="/bank-demo/">For banks <span'),
    ('<span>Мой терминал</span>', '<span>My terminal</span>'),
    ('<div class="menu__lang" role="group" aria-label="Язык"><a aria-current="true" lang="ru">RU</a><a href="en/" hreflang="en" lang="en">EN</a></div>',
     '<div class="menu__lang" role="group" aria-label="Language"><a href="../" hreflang="ru" lang="ru">RU</a><a aria-current="true" lang="en">EN</a></div>'),
    ('<a class="menu__legal" href="privacy/">Конфиденциальность</a>', '<a class="menu__legal" href="privacy/">Privacy</a>'),
    ('<span class="caps">AI-агент для инвестиций</span>', '<span class="caps">AI agent for investors</span>'),
    ('<span class="live"><i></i>прототип · реальные данные</span>', '<span class="live"><i></i>prototype · real data</span>'),
    ('aria-label="Мани читает новости за вас"', 'aria-label="Mani reads the news for you"'),
    ('<span class="ln"><span>Мани читает</span></span>', '<span class="ln"><span>Mani reads</span></span>'),
    ('<span class="ln"><span>новости</span></span>', '<span class="ln"><span>the news</span></span>'),
    ('за&nbsp;вас<img', 'for&nbsp;you<img'),
    ('<p>Раскрытие эмитента → понятный вывод, проверенные&nbsp;цифры и&nbsp;честная уверенность. <b>Решение — за&nbsp;вами.</b></p>',
     '<p>Issuer disclosure → a clear verdict, re-checked&nbsp;numbers and&nbsp;honest confidence. <b>The decision is&nbsp;yours.</b></p>'),
    ('<span>Попробовать</span>', '<span>Try it</span>'),
    ('aria-label="Котировки первого эшелона"', 'aria-label="Blue-chip quotes"'),
    ('<h2 class="big" data-split>Выберите новость. <em>Мани объяснит.</em></h2>', '<h2 class="big" data-split>Pick a story. <em>Mani explains.</em></h2>'),
    ('id="demoAside">Настоящие раскрытия из отчёта скоринга</p>', 'id="demoAside">Real disclosures from the scoring report</p>'),
    ('placeholder="Компания, тикер или «дефолт»" aria-label="Поиск новости"', 'placeholder="Company, ticker or “default”" aria-label="Search news"'),
    ('<p class="rail__t">Примеры</p>', '<p class="rail__t">Examples</p>'),
    ('<span>Читает · Проверяет · Объясняет · Читает · Проверяет · Объясняет · Читает · Проверяет · Объясняет ·</span>',
     '<span>Reads · Checks · Explains · Reads · Checks · Explains · Reads · Checks · Explains ·</span>'),
    ('<span>Не торгует за вас · Решение — ваше · Не торгует за вас · Решение — ваше · Не торгует за вас · Решение — ваше ·</span>',
     "<span>Doesn't trade for you · The decision is yours · Doesn't trade for you · The decision is yours · Doesn't trade for you · The decision is yours ·</span>"),
    ('<h2 class="big" data-split>Проверили <em>вслепую.</em></h2>', '<h2 class="big" data-split>Tested <em>blind.</em></h2>'),
    ('<figcaption><b>Верный знак на 44 новых новостях</b><span>доля и 95% интервал</span></figcaption>',
     '<figcaption><b>Correct sign on 44 unseen news items</b><span>share and 95% interval</span></figcaption>'),
    ('<p class="cases__t"><b>Разборы из отчёта</b><span>где Мани прав — и где ошибся</span></p>',
     '<p class="cases__t"><b>Cases from the report</b><span>where Mani was right — and where it was wrong</span></p>'),
    ('<h2 class="big" data-split>Семь шагов <em>от текста до вывода.</em></h2>', '<h2 class="big" data-split>Seven steps <em>from text to verdict.</em></h2>'),
    ('<p class="sec-head__aside">Итог считает формула, а&nbsp;не&nbsp;языковая модель. Каждое число — из&nbsp;сообщения или помечено как вычисленное.</p>',
     '<p class="sec-head__aside">A formula computes the result, not a&nbsp;language model. Every number comes from&nbsp;the notice or is marked as computed.</p>'),
    ('<p class="caps">Место в Honey Money</p>', '<p class="caps">Its place in Honey Money</p>'),
    ('<h3>Часть системы Honey Money</h3>', '<h3>Part of the Honey Money system</h3>'),
    ('<span>ML-сигналы</span>', '<span>ML signals</span>'),
    ('<span class="on">Новости</span>', '<span class="on">News</span>'),
    ('<span>Риск-гейт</span>', '<span>Risk gate</span>'),
    ('<span class="you">Вы</span>', '<span class="you">You</span>'),
    ('<p class="caps">Решение — за вами</p>', '<p class="caps">The decision is yours</p>'),
    ('<span>Спросить Мани</span>', '<span>Ask Mani</span>'),
    ('<p id="footNote">Данные — публичные раскрытия эмитентов. Оценки получены автоматически и не являются инвестиционной рекомендацией.</p>',
     '<p id="footNote">Data: public issuer disclosures. Scores are generated automatically and are not investment advice.</p>'),
    ('<p>Источник: <button', '<p>Source: <button'),
    ('>загрузить свой отчёт<input', '>upload your own report<input'),
    ('aria-label="Мани — быстрые действия: найти бумагу, терминал, свежий сигнал"', 'aria-label="Mani — quick actions: find a stock, terminal, latest signal"'),
    ('<b>Не является индивидуальной инвестиционной рекомендацией.</b><span class="iir__more"> Оценки Мани формируются автоматически и носят информационный характер. Решения и риски — ваши.</span>',
     '<b>Not individual investment advice.</b><span class="iir__more"> Mani’s scores are generated automatically and are for information only. Decisions and risks are yours.</span>'),
    ('aria-label="Мой терминал"><span class="nav__t">Терминал</span>', 'aria-label="My terminal"><span class="nav__t">Terminal</span>'),
    ('<nav class="foot__legal" aria-label="Документы">', '<nav class="foot__legal" aria-label="Documents">'),
    ('<a href="product/">О продукте</a>', '<a href="product/">Product</a>'),
    ('<a href="about/">О нас</a>', '<a href="about/">About us</a>'),
    ('<a href="/articles/">Статьи</a>', '<a href="/articles/">Articles</a>'),
    ('<a href="https://startoken.ru/" target="_blank"', '<a href="https://startoken.ru/en/" target="_blank"'),
    ('<a href="privacy/">Политика обработки персональных данных</a>', '<a href="privacy/">Privacy policy</a>'),
    ('<a href="privacy/#cookies">Cookie и хранение данных в браузере</a>', '<a href="privacy/#cookies">Cookies and browser storage</a>'),
    ('<a href="privacy/#cookies" data-consent-reset>Настройки cookie</a>', '<a href="privacy/#cookies" data-consent-reset>Cookie settings</a>'),
    ('<script src="assets/js/i18n.js" defer></script>', '<script src="assets/js/i18n.en.js" defer></script>\n<script src="assets/js/i18n.js" defer></script>'),
]
ALLOWED_RU = {'Русская версия'}                         # подпись ссылки на русскую версию


def js_keys() -> list[str]:
    keys = []
    for f in ('app.js', 'fx.js', 'report.js', 'cabinet.js', 'market.js', 'chart.js', 'tech.js'):
        src = (SITE / 'assets' / 'js' / f).read_text(encoding='utf-8')
        for m in re.finditer(r"\b(?:t|tx|tr|I18N\.t)\('((?:[^'\\]|\\.)*)'", src):
            if m.group(1) not in keys:
                keys.append(m.group(1))
    return keys


def main() -> int:
    html = (SITE / 'index.html').read_text(encoding='utf-8')
    # SEO-области (заголовки, мета, JSON-LD, текст для роботов) на английской странице
    # заполняет tools/seo_build.py — здесь оставляем пустые метки
    html = re.sub(r'(<!--seo:(\w+)-->).*?(<!--/seo:\2-->)', r'\1\3', html, flags=re.S)
    for ru, en in HTML:
        if ru not in html:
            print(f'нет в index.html: {ru[:80]}', file=sys.stderr)
            return 1
        html = html.replace(ru, en)
    html = re.sub(r'<!--(?!/?seo:).*?-->\n?', '', html, flags=re.S)  # русские комментарии разметки (метки SEO оставляем)
    html = re.sub(r'(\s(?:href|src)=")(assets/)', r'\1../\2', html)  # страница лежит в en/

    left = [w for w in re.findall(r'[А-Яа-яЁё][А-Яа-яЁё\s«»—,.-]*', html) if w.strip() not in ALLOWED_RU]
    if left:
        print('остался русский текст: ' + ' | '.join(sorted(set(left))[:20]), file=sys.stderr)
        return 1

    d = (SITE / 'assets' / 'js' / 'i18n.en.js').read_text(encoding='utf-8')
    have = set(re.findall(r"^\s*'((?:[^'\\]|\\.)*)':", d, flags=re.M))
    miss = [k for k in js_keys() if k not in have]
    if miss:
        print('нет в словаре i18n.en.js:\n  ' + '\n  '.join(miss), file=sys.stderr)
        return 1

    out = SITE / 'en' / 'index.html'
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding='utf-8')
    print(f'{out.relative_to(SITE)}: готово, {len(HTML)} подстановок, словарь — {len(have)} строк')
    return 0


if __name__ == '__main__':
    sys.exit(main())
