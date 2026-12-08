# SEO и аналитика ciolkovsky.ru — как устроено и что подключить

Схема та же, что у startoken.ru, но под сайт без сборщика (чистый HTML).

## Как устроено

| Что | Где |
|---|---|
| Тексты: title, description, keywords, OG, FAQ, блок «Что такое Мани» (ru/en) | `docs/seo/copy.json` |
| Семантическое ядро, кластеры, что куда | `docs/seo/keywords.md` |
| Номера счётчиков и коды подтверждения | `seo.config.json` |
| Сборка: мета, canonical, hreflang, OG/Twitter, JSON-LD (Organization, WebSite, SoftwareApplication, FAQPage), видимый FAQ, sitemap.xml, robots.txt, llms.txt, ключ IndexNow | `tools/seo_build.py` |
| Счётчики (GTM → GA4, Яндекс Метрика) и баннер согласия | `assets/js/analytics.js` |
| CSP под Метрику/GTM (и обновление на рабочем сервере) | `deploy/setup.sh` |
| Уведомление поисковиков после выкладки | `tools/indexnow.py` |
| OG-картинка 1200×630 | `assets/img/og-image.png` (`tools/og_image.mjs`) |

Пересборка после любой правки текстов или `seo.config.json`:

```bash
python3 tools/build_en.py && python3 tools/seo_build.py
```

`deploy/deploy.sh` делает это сам перед выкладкой.

Правила работы счётчиков:
- только на боевом домене (`hostPattern`) — localhost и GitHub Pages в статистику не попадают;
- только после «Принять» в баннере (152-ФЗ; Google — трансграничная передача). «Настройки cookie» в подвале открывают баннер снова;
- GTM грузится отложенно (load + 3 с), как на startoken.ru, — из России googletagmanager.com часто висит;
- цели: `analyze` (открыл разбор), `watch` (взял бумагу под наблюдение), `decide`, `cabinet` — в Метрике `reachGoal`, в dataLayer события `hm_analyze`, `hm_watch`, …

Поменяли состав счётчиков — поднимите `VERSION` в `assets/js/analytics.js` (баннер покажется всем заново) и поправьте Политику (`privacy/`, `en/privacy/`, раздел «Аналитика»).

## Что нужно от вас (в конце, одним списком)

1. **Яндекс Метрика** — создать счётчик для `ciolkovsky.ru` (Вебвизор, карта кликов включить). Номер → `seo.config.json` → `ymId`.
   Цели в Метрике: «JavaScript-событие» с идентификаторами `analyze`, `watch`, `cabinet`.
2. **Google Tag Manager** — контейнер Web для `ciolkovsky.ru`, ID `GTM-…` → `gtmId`.
   Внутри: тег «Google Analytics: GA4 Configuration / Google tag» с ID потока `G-…`, триггер All Pages; при желании события GA4 по Custom Event `hm_analyze`, `hm_watch`. Теги «Custom HTML» не используйте — их заблокирует CSP.
3. **Google Search Console** — ресурс «Домен» (DNS TXT, лучше) или «Префикс URL» `https://ciolkovsky.ru/`.
   Способ «HTML-тег»: значение `content` → `googleVerification`. Способ «HTML-файл»: положите файл `googleXXXX.html` в корень сайта.
   Потом: Файлы Sitemap → `https://ciolkovsky.ru/sitemap.xml`.
4. **Яндекс Вебмастер** — добавить сайт, подтверждение мета-тегом → `yandexVerification` (или файл `yandex_XXXX.html` в корень).
   Потом: Индексирование → Файлы Sitemap → `https://ciolkovsky.ru/sitemap.xml`; Регион сайта; связать с Метрикой.
5. *(по желанию)* **Bing Webmaster Tools** (на нём поиск ChatGPT и Copilot) — импорт из Search Console или мета-тег → `bingVerification`.
6. Выложить: `deploy/deploy.sh root@<сервер> ciolkovsky.ru`, затем `python3 tools/indexnow.py`.

Проверка после выкладки: в браузере нажать «Принять» → во вкладке Network должны пойти запросы к `mc.yandex.ru` и (через ~3 с) `googletagmanager.com`; в консоли — без ошибок CSP. Метрика: «Проверить счётчик»; GTM: режим Preview.

## Следующий шаг для роста (вне этой задачи)

Главный рычаг длинного хвоста — отдельные страницы бумаг `/stocks/{TICKER}/` с пререндером карточки Мани (см. `keywords.md`, кластер C).
