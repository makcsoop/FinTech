#!/usr/bin/env python3
"""Сообщить поисковикам об обновлении сайта по протоколу IndexNow (Яндекс, Bing и через него поиск ChatGPT / Copilot).

    python3 tools/indexnow.py

Запускать ПОСЛЕ выкладки (иначе робот придёт за старой версией). Адреса — из sitemap.xml,
ключ — seo.config.json (indexnowKey); файл <ключ>.txt в корне сайта кладёт tools/seo_build.py,
по нему поисковик проверяет, что уведомление шлёт владелец.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
CFG = json.loads((SITE / 'seo.config.json').read_text(encoding='utf-8'))
host = CFG['site'].split('//', 1)[1].rstrip('/')
key = CFG['indexnowKey']
urls = re.findall(r'<loc>([^<]+)</loc>', (SITE / 'sitemap.xml').read_text(encoding='utf-8'))
if not urls:
    sys.exit('в sitemap.xml нет адресов — сначала python3 tools/seo_build.py')

body = json.dumps({'host': host, 'key': key, 'keyLocation': f'https://{host}/{key}.txt', 'urlList': urls}).encode()
# api.indexnow.org пересылает уведомление всем участникам; Яндекс — ещё и напрямую (главная сеть для российской аудитории)
for endpoint in ('https://api.indexnow.org/indexnow', 'https://yandex.com/indexnow'):
    req = urllib.request.Request(endpoint, data=body, headers={'Content-Type': 'application/json; charset=utf-8'})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            print(f'{endpoint}: {r.status} — {len(urls)} адресов')
    except Exception as e:  # noqa: BLE001
        print(f'{endpoint}: ошибка — {e}')
