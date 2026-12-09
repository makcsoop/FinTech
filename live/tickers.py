"""Какие акции Мосбиржи упомянуты в заголовке — по словам, а не по подстрокам.

Сборщик новостной части отмечает тикеры поиском подстроки: «сбер» находится в «сбережениях», «пик» —
в «пикете», «магнит» — в «магнитной буре». Агент новостей видит такую метку в промпте ([SBER]),
ссылается на заголовок — и в карточке Сбербанка оказывается новость про мужчину во Вьетнаме.

Здесь — строгий словарь: название компании целым словом в любом падеже («Сбербанка», «Сберу»),
тикер латиницей целым словом (SBER, #SBER), а для слов, которые бывают обычными
(«Магнит», «Полюс», «Озон», «ПИК», «МТС»), — только с заглавной буквы. Для бумаг без ручного
словаря имя берётся из каталога Мосбиржи (T-Invest или ISS).

Синтаксис записи словаря: регулярное выражение без учёта регистра; «!» в начале — с учётом регистра.
Границы слова добавляются сами. Буква «ё» заменяется на «е» и в заголовке, и в словаре.
"""
from __future__ import annotations

import re
import threading
from typing import Dict, Iterable, List, Optional

E = r"(?:а|у|ом|е|ы|ов|ам|ами|ах|ой|ою|ей|и|ю|я|ь)?"   # падежные окончания существительных
Q, QE = r"[«\"„“]", r"[»\"“”]"                      # название в кавычках — это компания, а не слово

_NOT_VENUE = "".join(f"(?<!{w} )" for w in ("индекс", "индекса", "индексу", "индексе", "индексом", "индексы", "индексов",
                                                 "индексам", "индексах", "на", "НА", "На")) + "(?<!индексам МосБиржи и )"

# привилегированные и другие выпуски одной компании — название компании относится ко всем
SAME = {"FIXP": "FIXR", "HEAD": "HHRU", "SBERP": "SBER", "SNGSP": "SNGS", "TATNP": "TATN", "RTKMP": "RTKM", "BANEP": "BANE",
        "MTLRP": "MTLR", "LSNGP": "LSNG", "NKNCP": "NKNC", "KZOSP": "KZOS", "MGTSP": "MGTS",
        "TRNFP": "TRNF", "CNTLP": "CNTL", "RTSBP": "RTSB", "KRKNP": "KRKN", "SAGOP": "SAGO",
        "YRSBP": "YRSB", "VJGZP": "VJGZ", "PMSBP": "PMSB", "KAZTP": "KAZT", "TGKBP": "TGKB",
        "NNSBP": "NNSB", "STSBP": "STSB", "VRSBP": "VRSB", "KGKCP": "KGKC", "MISBP": "MISB",
        "LNZLP": "LNZL", "IGSTP": "IGST", "KCHEP": "KCHE", "TORSP": "TORS", "WTCMP": "WTCM",
        "MFGSP": "MFGS", "RTGZ": "RTGZ"}

ALIASES: Dict[str, List[str]] = {
    "SBER": [r"сбербанк" + E, r"!Сбер(?:а|у|ом|е)?", r"!СБЕР", r"sber(?:bank)?"],
    "GAZP": [r"газпром" + E + r"(?!\s+нефт)(?!\s*[-‑]\s*медиа)", r"gazprom(?!\s+neft)"],
    "SIBN": [r"газпром\s+нефт\w*", r"gazprom\s+neft"],
    "LKOH": [r"лукойл\w*", r"lukoil"],
    "ROSN": [r"роснефт\w*", r"rosneft"],
    "VTBR": [r"!ВТБ", r"vtb"],
    "YDEX": [r"яндекс\w*", r"yandex"],
    "PLZL": [r"!Полюс" + E + r"(?!\s+(?:холод|недоступност))", r"!ПОЛЮС", r"polyus"],
    "NVTK": [r"новатэк\w*", r"novatek"],
    "X5": [r"!(?<!BMW )X5(?!\d)", r"икс\s*5", r"!Пят[её]рочк\w*", r"!Перекр[её]ст(?:ок|ка|ку|ке|ком)\b"],
    "GMKN": [r"норникел\w*", r"норильск\w*\s+никел\w*", r"nornickel", r"norilsk\s+nickel"],
    "MGNT": [r"!Магнит" + E, r"!МАГНИТ", r"magnit"],
    "ALRS": [r"алрос\w*", r"alrosa"],
    "AFLT": [r"аэрофлот\w*", r"aeroflot"],
    "CHMF": [r"северстал\w*", r"severstal"],
    "NLMK": [r"!НЛМК", r"nlmk", r"новолипецк\w*\s+металлург\w*"],
    "MAGN": [r"!ММК", r"магнитогорск\w*\s+металлург\w*", r"mmk"],
    # «индекс Мосбиржи», «торги на Мосбирже» — про рынок, а не про компанию
    "MOEX": [_NOT_VENUE + r"мосбирж\w*", _NOT_VENUE + r"московск\w*\s+бирж\w*", r"moscow\s+exchange(?!\s+index)"],
    "SNGS": [r"сургутнефтегаз\w*", r"surgutneftegas"],
    "MTSS": [r"!МТС(?!\s*[-‑]?\s*Банк)", r"!(?<![\w-])MTS(?!\s*Bank)"],
    "MBNK": [r"!МТС\s*[-‑]?\s*Банк" + E],
    "T": [r"т[-‑]банк" + E, r"т[-‑]технологи\w*", r"тинькофф\w*", r"tinkoff", r"t[-‑]bank"],
    "PIKK": [r"!ПИК(?![-‑])", r"!ГК\s+ПИК"],
    "TATN": [r"татнефт\w*", r"tatneft"],
    "OZON": [r"!Озон" + E, r"!OZON", r"!Ozon"],
    "RUAL": [r"русал\w*", r"rusal"],
    "IRAO": [r"интер\s+рао", r"inter\s+rao"],
    "HYDR": [r"русгидро\w*", r"rushydro"],
    "FEES": [r"россети\s+(?:фск|еэс)", r"!ФСК(?:\s+ЕЭС)?"],
    "RTKM": [r"ростелеком\w*", r"rostelecom"],
    "PHOR": [r"фосагро\w*", r"phosagro"],
    "SMLT": [Q + r"Самол[её]т" + E + QE, r"!Самол[её]т" + E + r"(?=\W*(?:ГК|девелопер|застройщик|акци|продаж|облигац|выручк|отч[её]т|компани))",
             r"!ГК\s+[«\"]?Самол[её]т\w*", r"девелопер\w*\s+[«\"]?Самол[её]т\w*"],
    "POSI": [r"позитив\s+текнолоджиз", r"positive\s+technologies", r"!Группа\s+Позитив"],
    "HHRU": [r"hh\.ru", r"head\s?hunter\w*", r"хедхантер\w*", r"!МКПАО\s+[«\"]?ХХ"],
    "VKCO": [r"!VK(?![\w-])", r"!ВК(?![\w-])", r"вконтакт\w*"],
    "AFKS": [r"афк\s+[«\"]?систем\w*", r"!АФК", r"sistema"],
    "MTLR": [r"мечел\w*", r"mechel"],
    "SELG": [r"селигдар\w*", r"seligdar"],
    "UPRO": [r"юнипро\w*", r"unipro"],
    "TRNF": [r"транснефт\w*", r"transneft"],
    "BSPB": [r"банк\w*\s+[«\"]?санкт[-‑]петербург\w*", r"!БСПБ"],
    "CBOM": [r"!МКБ(?![-‑]?\s*\d)", r"московск\w*\s+кредитн\w*\s+банк\w*"],
    "SVCB": [r"совкомбанк\w*", r"sovcombank"],
    "FLOT": [r"совкомфлот\w*", r"sovcomflot"],
    "SGZH": [r"сегеж\w*", r"segezha"],
    "ENPG": [r"эн\+", r"en\+"],
    "LSRG": [r"!ЛСР", r"lsr\s+group"],
    "MVID": [r"м\.?\s?видео\w*", r"m\.?\s?video"],
    # «Лента» в кавычках — компания; без кавычек только рядом со словами о ритейле («лента новостей» — нет)
    "LENT": [Q + r"Лент(?:а|ы|е|у|ой)" + QE, r"!Лент(?:а|ы|е|у|ой)(?=\W*(?:ритейл|ретейл|сет[ьи]|магазин|гипермаркет|выручк|акци|отч[её]т|LENT))", r"!LENT"],
    "FIXR": [r"fix\s*price", r"фикс\s*прайс\w*"],
    "ASTR": [Q + r"Астр(?:а|ы|е|у|ой)" + QE, r"!АСТРА", r"!Астр(?:а|ы|е|у|ой)(?=\W*(?:ПО|софт|разработчик|операционн|акци|выручк|отч[её]т|ASTR))", r"группа\s+[«\"]?астра", r"astra\s+linux"],
    "WUSH": [r"вуш\w*", r"whoosh"],
    "MDMG": [r"мать\s+и\s+дитя", r"!MD\s+Medical"],
    "SOFL": [r"софтлайн\w*", r"softline"],
    "DELI": [r"делимобил\w*", r"delimobil"],
    "BELU": [r"новабев\w*", r"белуга\w*", r"beluga"],
    "AQUA": [r"инарктик\w*", r"inarctica"],
    "RENI": [r"ренессанс\s+страховани\w*"],
    "LEAS": [r"европлан\w*", r"europlan"],
    "ELFV": [r"эл5[-‑]энерго\w*"],
    "OGKB": [r"!ОГК[-‑]2"],
    "MSNG": [r"мосэнерго\w*", r"mosenergo"],
    "UGLD": [r"южуралзолот\w*", r"!ЮГК"],
    "VSMO": [r"всмпо[-‑]ависма\w*", r"!ВСМПО"],
    "RASP": [r"распадск\w*", r"raspadskaya"],
    "CIAN": [r"!Циан\w*", r"!CIAN", r"!Cian"],
    "AKRN": [r"акрон\w*", r"acron"],
    "NMTP": [r"новороссийск\w*\s+морск\w*\s+торгов\w*\s+порт\w*", r"!НМТП"],
    "FESH": [r"!ДВМП", r"!FESCO", r"!Fesco"],
    "GCHE": [r"черкизов\w*", r"cherkizovo"],
    "KMAZ": [r"камаз\w*", r"kamaz"],
    "SVAV": [r"соллерс\w*", r"sollers"],
    "BANE": [r"башнефт\w*", r"bashneft"],
    "NKNC": [r"нижнекамскнефтехим\w*"],
    "KZOS": [r"казаньоргсинтез\w*"],
    "TGKA": [r"!ТГК[-‑]1(?!\d)"],
    "MRKC": [r"россети\s+центр(?!\s+и\s+приволж)"],
    "MRKP": [r"россети\s+центр\s+и\s+приволжь\w*"],
    "MSRS": [r"россети\s+московск\w*\s+регион\w*"],
    "LSNG": [r"россети\s+ленэнерго", r"ленэнерго\w*"],
    "DIAS": [r"диасофт\w*", r"diasoft"],
    "PRMD": [r"промомед\w*", r"promomed"],
    "OZPH": [r"озон\s+фармацевтик\w*"],
    "GEMC": [r"!ЕМС", r"!United\s+Medical"],
    "HNFG": [r"хэндерсон\w*", r"henderson"],
    "SFIN": [r"!ЭсЭфАй", r"!SFI"],
    "EUTR": [r"евротранс\w*"],
    "IVAT": [r"!ИВА\s+Технолоджи\w*", r"iva\s+technologies"],
    "DATA": [r"аренадат\w*", r"arenadata"],
    "VSEH": [r"!ВсеИнструменты\.?ру", r"vseinstrumenti"],
    "ZAYM": [r"!Займер\w*"],
    "CARM": [r"!КарМани"],
    "APTK": [r"аптечн\w*\s+сет\w*\s+36,6", r"!Аптеки\s+36,6"],
    "TRMK": [r"!ТМК(?![-‑\w])", r"трубн\w*\s+металлургическ\w*\s+компани\w*"],
    "ABRD": [r"абрау[-‑\s]?дюрсо\w*"],
    "GTRK": [r"глобалтрак\w*", r"!ГТМ(?![-‑\w])"],
    "MGKL": [r"!МГКЛ", r"мосгорломбард\w*"],
    "UNAC": [r"!ОАК(?![\w-])", r"объедин[её]нн\w*\s+авиастроительн\w*\s+корпораци\w*"],
}

# тикеры латиницей, которые бывают обычными словами в английских заголовках
TICKER_STOP = {"HEAD", "LIFE", "DATA", "GOLD", "CARM", "FLOT", "LENT", "AQUA", "RENI", "DELI", "SOFL",
               "WUSH", "DIAS", "ABIO", "GEMA", "KLVZ", "MAGE", "NAUK", "ROST", "TORS", "VGSB", "ROLO"}

# юридические формы и служебные слова в названиях каталога
LEGAL = re.compile(r"\b(?:ПАО|ОАО|АО|МКПАО|ао|ап|ап\.|ао\.|\(ПАО\)|ПК|СЗ|ГК|Групп?а?|Group|Holding|Холдинг|"
                   r"Компания|Корпорация|Банк|акци\w*|привилегированн\w*|обыкновенн\w*|-\s*ао|-\s*п|"
                   r"inc|plc|ltd|PJSC|МКАО)\b\.?", re.I)
GENERIC = {"санкт", "петербург", "технологии", "россия", "российская", "российские", "национальная", "первая",
           "объединенная", "московская", "новая", "инвест", "финанс", "энерго", "система", "центр", "group",
           "холдинг", "нефть", "газ", "банк", "россети", "тгк", "мрск", "ростов", "сибирь", "урал", "кубань"}


def norm(text: str) -> str:
    return (text or "").replace("ё", "е").replace("Ё", "Е")


def _compile(alts: Iterable[str]) -> Optional[re.Pattern]:
    parts = []
    for a in alts:
        if not a:
            continue
        a = norm(a)
        parts.append(a[1:] if a.startswith("!") else "(?i:" + a + ")")
    if not parts:
        return None
    return re.compile(r"(?<![\w$#@])(?:#|\$)?(?:" + "|".join(parts) + r")(?!\w)")


def _auto(name: str) -> List[str]:
    """Имя из каталога («Аэрофлот», «Россети Центр», «Интер РАО ЕЭС ао») → словоформы.

    Первое значимое слово — с заглавной буквы и падежными окончаниями; если в имени два слова —
    второе тоже должно стоять рядом («Россети Центр», а не любые «Россети»)."""
    name = LEGAL.sub(" ", re.sub(r"[\"«»“”()]", " ", norm(name)))
    words = [w for w in re.split(r"[\s,]+", name) if w]
    sig = [w for w in words if len(w) >= 3 and w.lower() not in GENERIC]
    if not sig:
        return []

    def form(w: str) -> str:
        if w.isupper() or not re.search("[а-яa-z]", w):            # аббревиатура: «ЛСР», «НКХП» — как написано
            return re.escape(w)
        stem = w[:-2] if len(w) >= 7 else w[:-1] if len(w) >= 5 else w
        tail = r"\w{0,4}" if len(w) >= 7 else r"\w{0,3}" if len(w) >= 5 else ""
        return re.escape(stem[0].upper()) + "(?i:" + re.escape(stem[1:]) + tail + ")"

    first = words.index(sig[0])
    adj = re.compile(r"(?:ая|ый|ий|ое|ие|ой|ые|ых)$", re.I)
    if adj.search(sig[0]) and first + 1 < len(words):              # «Трубная Металлургическая…» — два слова подряд
        return ["!" + form(sig[0]) + r"\s+" + form(words[first + 1])]
    if first > 0 and words[first - 1].lower() in GENERIC:          # «Россети Центр»: родовое слово + имя
        return ["!" + form(words[first - 1]) + r"\s+" + form(sig[0])]
    if len(sig) >= 2 and words.index(sig[1]) == first + 1 and len(sig[0]) < 6:
        return ["!" + form(sig[0]) + r"\s+" + form(sig[1])]
    if len(sig[0]) < 4 and not sig[0].isupper():                  # «Ока», «Мир» — слишком общо
        return []
    return ["!" + form(sig[0])]


class Lexicon:
    """Словарь упоминаний: ручные записи + имена каталога Мосбиржи. Потокобезопасный, с кэшем."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.names: Dict[str, str] = {}
        self.cache: Dict[str, Optional[re.Pattern]] = {}

    def set_names(self, names: Dict[str, str]) -> None:
        with self.lock:
            if names != self.names:
                self.names = dict(names)
                self.cache = {}

    def aliases(self, t: str) -> List[str]:
        base = SAME.get(t, t)
        out = list(ALIASES.get(t) or ALIASES.get(base) or [])
        if not out:
            out = _auto(self.names.get(t) or self.names.get(base) or "")
        for sym in dict.fromkeys((t, base)):
            if len(sym) >= 3 and sym not in TICKER_STOP:              # тикер латиницей: SBER, #SBER, $SBER
                out.append("!" + re.escape(sym))
        return out

    @staticmethod
    def curated(t: str) -> bool:
        """Есть ручная запись словаря (иначе — имя из каталога, точность ниже)."""
        return bool(ALIASES.get(t) or ALIASES.get(SAME.get(t, t)))

    def pattern(self, t: str) -> Optional[re.Pattern]:
        with self.lock:
            if t not in self.cache:
                self.cache[t] = _compile(self.aliases(t))
            return self.cache[t]

    def mentions(self, t: str, title: str) -> bool:
        p = self.pattern(t)
        return bool(p and p.search(norm(title)))

    def detect(self, title: str, tickers: Iterable[str]) -> List[str]:
        text = norm(title)
        out = []
        for t in tickers:
            p = self.pattern(t)
            if p and p.search(text):
                out.append(t)
        return out

    def retag(self, claims: Iterable, universe: List[str]) -> None:
        """Тикеры утверждения — заново по заголовку (метки сборщика по подстроке не используем).

        Агент видит только заголовок, поэтому и бумага должна быть названа в заголовке."""
        for c in claims:
            if getattr(c, "_lex", None) is not None:
                continue
            c.tickers = self.detect(c.title, universe)
            c._lex = True


# ---------- достоверность упоминания: новость про компанию или компания лишь названа ----------
# Трейдер следит за Яндексом — а в ленте «по данным Яндекс Погоды», «"Яндекс": фильмам стало сложнее…».
# relevance() делит совпадения словаря на «core» (новость про бизнес или бумагу) и «mention» (компания —
# источник данных, сервис, продукт, место покупки). Финансовый маркер перебивает «продуктовость»:
# «Яндекс Маркет увеличил выручку» — core. Всё правила — по одному заголовку, без LLM.

# финансовые маркеры: бумага, отчётность, сделки, корпоративные события, регуляторы, прогнозы аналитиков
FIN = re.compile(
    r"финанс\w*\s+(?:результат|показател|отчет)|отчетност|\bотчет\w*\s+(?:за|по)\s|мсфо|рсбу|us\s?gaap|"
    r"выручк|прибыл|\bубыт|ebitda|оибда|\bдивиденд|\bакци(?:и|й|ям|ями|ях)\b|акционер|ценн\w*\s+бумаг|\bбумаг|"
    r"котировк|капитализаци|индекс\w*\s+(?:мосбирж|moex|imoex|ртс|rts|голуб)|мосбирж|байб[еэ]к|buy\s?back|"
    r"обратн\w*\s+выкуп|выкуп\w*\s+акци|облигаци|\bбонд|\bкупон|кредитн\w*\s+рейтинг|рейтинг\w*\s+(?:на\s+уровне|ааа|aaa|ru)|"
    r"\bакра\b|эксперт\s+ра\b|\bнкр\b|\bсделк|\bдол(?:я|ю|и|ей|ям|ях)\b|пакет\w*\s+акци|m&a|слияни|поглощени|"
    r"приобрет|покупк\w*\s+(?:компани|актив|доли|бизнес)|продаж\w*\s+(?:доли|актив|бизнес|компани)|\bipo\b|\bspo\b|"
    r"допэмисси|доп\.?\s?эмисси|\bэмисси|размещени\w*\s+(?:акци|облигац|бумаг)|совет\w*\s+директоров|\bсд\b|\bгоса\b|"
    r"собрани\w*\s+акционер|гендиректор|генеральн\w*\s+директор|\bceo\b|председател\w*\s+правлени|назначен|назначил|"
    r"отставк|покин\w*\s+пост|\bсуд(?:а|у|ом|е|ы|ов|ам|ами|ах)?\b|судеб|арбитраж|\bиск(?:а|у|ом|е|и|ов)?\b|штраф|"
    r"\bфас\b|антимонопол|прокуратур|уголовн|банкрот|санкци|налог|\bндс\b|ндпи|целев\w*\s+цен|таргет|апсайд|upside|"
    r"рекомендаци\w*\s+[«\"]?(?:покупать|продавать|держать)|"
    r"(?:повысил|понизил|подтвердил|сохранил|ухудшил|улучшил|снизил|пересмотрел)\w*\s+(?:\w+\s+)?прогноз|"
    r"прогноз\w*\s+(?:по\s+)?(?:выручк|прибыл|дивиденд|ebitda|добыч|капзатрат|цен\w*\s+(?:акци|бумаг))|"
    r"\bдобыч|производств|выпуск\w*\s+(?:продукци|стали|автомоб)|экспорт|отгрузк|стратеги|инвестиц|capex|капзатрат|"
    r"капвложени|\bдолг(?:а|у|ом|е|и|ов|овой|овая|овую|овые|овых)?\b|кредитн\w*\s+(?:портфел|лини|ставк)|выдач\w*\s+кредит|"
    r"\bзайм|выплат|оферт|делистинг|листинг|реорганизац|редомициляц|консолидац|сплит|\bкварта(?:л|ла|ле|лы|лов)\b|"
    r"полугоди|9\s+месяцев|эмитент|существенн\w*\s+факт|обвал|(?:рост|падени|снижени|подорожани|подешевени)\w*\s+(?:акци|бумаг|котировок)|"
    r"\bторг(?:и|ов|ах|ам)\b|revenue|profit|dividend|\bshares?\b|\bstake\b|\bbonds?\b|lawsuit|\bcourt\b|sanction|"
    r"\bfined?\b|acquisi|merger|earnings|guidance", re.I)

# «бытовые» слова: компания как сервис для людей (без финансового маркера — упоминание)
CONSUMER = re.compile(
    r"пользовател|россиян|\bопрос|исследовани|выяснил|рассказал|назвал\w*\s+(?:самы|топ|лучш)|самы[ейхм]\s+популярн|"
    r"чаще\s+всего|погод|пробк|синоптик|нейросет|соцсет|приложени|\bфункци|обновлени|\bсбо[йяюе]|\bзапрос|\bпоиск|"
    r"фильм|сериал|музык|\bкино|рецепт|турист|путешеств|школьник|студент|\bмем|тренд|ии[-‑]ассистент|"
    r"голосов\w*\s+помощник|умн\w*\s+колонк|абонент|покупател|скидк|подписк", re.I)

# продукты и сервисы: слово сразу после названия компании («Яндекс Погода», «Сбер ID», «VK Видео»)
# или перед ним («Алиса от Яндекса», «Кинопоиск и Яндекс»)
PRODUCTS: Dict[str, List[str]] = {
    "YDEX": [r"погод", r"карт", r"навигатор", r"ед(?:а|ы|е|у|ой)\b", r"лавк", r"go\b", r"такси", r"музык", r"алис",
             r"браузер", r"кинопоиск", r"дзен", r"вордстат", r"wordstat", r"путешеств", r"маркет", r"доставк", r"плюс",
             r"диск", r"почт", r"переводчик", r"афиш", r"станци", r"практикум", r"учебник", r"директ", r"метрик",
             r"недвижимост", r"драйв", r"пэй", r"pay\b", r"банк", r"cloud", r"облак", r"gpt", r"гпт", r"шедеврум",
             r"услуг", r"поиск", r"новост", r"weather", r"maps", r"taxi", r"music", r"market", r"browser", r"eats",
             r"lavka", r"здоровь", r"образовани", r"360", r"телемост", r"мессенджер", r"автопилот", r"роверы?\b"],
    "SBER": [r"id\b", r"здоровь", r"маркет", r"мегамаркет", r"онлайн", r"спасибо", r"прайм", r"prime", r"еаптек",
             r"звук", r"мобайл", r"pay\b", r"пэй", r"гигачат", r"gigachat", r"салют", r"окко", r"самокат", r"бизнес\s+онлайн",
             r"кассир", r"автоподписк", r"страховани", r"лизинг", r"девайс", r"бокс", r"портал", r"\d{3}\b"],
    "VKCO": [r"видео", r"музык", r"мессенджер", r"max\b", r"макс\b", r"play\b", r"клип", r"знакомств", r"почт",
             r"teams", r"cloud", r"облак", r"pay\b", r"id\b", r"мини[-‑]приложени", r"добро", r"мессенджер",
             r"звонк", r"дзен", r"одноклассник", r"сферум", r"workspace", r"tech\b"],
    "OZON": [r"банк", r"fresh", r"фреш", r"express", r"экспресс", r"travel", r"трэвел", r"job", r"глобал", r"global",
             r"карт", r"селлер", r"seller", r"пункт", r"пвз", r"доставк", r"premium", r"премиум", r"рассрочк"],
    "MTSS": [r"urent", r"юрент", r"music", r"музык", r"кион", r"kion", r"строки", r"premium", r"премиум", r"live",
             r"линк", r"link", r"ads?\b", r"мобайл", r"связ", r"тариф", r"роуминг", r"умный\s+дом", r"ai\b"],
    "T": [r"пульс", r"мобайл", r"журнал", r"путешеств", r"бизнес\s+секрет", r"pay\b", r"пэй", r"город", r"pro\b",
          r"премиум", r"premium", r"карт", r"касс"],
    "X5": [r"клуб", r"доставк", r"чижик", r"много\s+лосося", r"vprok", r"впрок", r"экспресс", r"пакет"],
    "MGNT": [r"косметик", r"аптек", r"маркет", r"доставк", r"плюс", r"семейн", r"экстра", r"вечерок"],
}
# название, которое само по себе — продукт или магазин («ВКонтакте», «Пятёрочка»): без финансового маркера — упоминание
SELF_PRODUCT = {"VKCO": re.compile(r"вконтакт", re.I), "X5": re.compile(r"пят[её]рочк|перекр[её]ст", re.I)}
# площадка, где что-то продают: «на Ozon подорожали…»
VENUE = {"OZON", "X5", "MGNT"}

_B = r"\s+(?:\w+\s+)?[«\"„“]?$"                       # перед названием: «по данным [сервиса] «Яндекса»
SRC_BEFORE = re.compile(
    r"(?:по\s+данным|по\s+оценк\w*|по\s+подсч[её]т\w*|по\s+информации|по\s+версии|по\s+мнению|согласно(?:\s+данным)?|"
    r"данны[ем]\w*|исследовани\w*|опрос\w*|аналитик\w*|эксперт\w*|экономист\w*|специалист\w*|прогноз\w*|"
    r"(?:сообщил|рассказал|заявил|выяснил|подсчитал|отметил|пояснил|сказал|считают|оценил)\w*\s+в)" + _B, re.I)
SRC_AFTER = re.compile(r"^[»\"“”]?\s*(?:инвестици\w*|investments|cib\b|research|аналитик\w*|индекс\w*|исследовани\w*|"
                       r"private\s+banking|про\b)", re.I)
PROD_BEFORE = re.compile(
    r"(?:сервис\w*|приложени\w*|поисков\w*|в\s+поиске|поисковик\w*|браузер\w*|платформ\w*|соцсет\w*|маркетплейс\w*|"
    r"магазин\w*|мессенджер\w*|на\s+сайте|на\s+площадке|экосистем\w*|навигатор\w*|умн\w*\s+колонк\w*|"
    r"голосов\w*\s+помощник\w*|нейросет\w*|подписк\w*|кэшбэк\w*|бонус\w*)" + _B, re.I)
VENUE_BEFORE = re.compile(r"\b(?:на|в)\s+[«\"„“]?$", re.I)
_LEAD = re.compile(r"^[\W\d_]*$")                       # перед названием только кавычки, эмодзи, знаки
_COLON = re.compile(r"^[»\"“”]?\s*:")
_prod_cache: Dict[str, tuple] = {}


def _products(t: str) -> tuple:
    if t not in _prod_cache:
        words = PRODUCTS.get(t) or []
        alt = "|".join(words)
        after = re.compile(r"^[»\"“”]?[\s.\-‑]*[«\"]?(?:" + alt + ")", re.I) if alt else None
        before = re.compile(r"(?:" + alt + r")\w*\s+(?:(?:от|из|в|и)\s+)?[«\"„“]?$", re.I) if alt else None
        _prod_cache[t] = (after, before)
    return _prod_cache[t]


_DEFAULT_LEX: Optional[Lexicon] = None


def relevance(t: str, title: str, kind: str = "news", lex: Optional[Lexicon] = None) -> str:
    """«core» — заголовок про компанию как бизнес или бумагу; «mention» — компания лишь источник данных или продукт.

    Официальные раскрытия (kind == "official") — всегда core. Для каждого совпадения словаря смотрим соседние слова:
    «по данным X», «аналитики X», «X Инвестиции» — источник (mention, даже с цифрами о рынке); «X Погода», «сервис X»,
    «Алиса от X», «"X": …» в начале — продукт или реплика (mention без финансового маркера, иначе core).
    Есть «голое» упоминание — core, если только заголовок не «бытовой» (пользователи, опрос, поиск…) без финансов."""
    if kind == "official":
        return "core"
    global _DEFAULT_LEX
    if lex is None:
        _DEFAULT_LEX = _DEFAULT_LEX or Lexicon()
        lex = _DEFAULT_LEX
    text = norm(title)
    base = SAME.get(t, t)
    pat = lex.pattern(t)
    hits = list(pat.finditer(text)) if pat else []
    if not hits:
        return "mention"                                    # название не встретилось целым словом
    p_after, p_before = _products(base)
    selfp = SELF_PRODUCT.get(base)
    plain = product = weak = strong = 0
    for m in hits:
        before, after = text[max(0, m.start() - 48):m.start()], text[m.end():m.end() + 48]
        if SRC_BEFORE.search(before) or SRC_AFTER.search(after):
            strong += 1
        elif ((p_after and p_after.search(after)) or (p_before and p_before.search(before))
              or PROD_BEFORE.search(before) or (selfp and selfp.search(m.group(0)))
              or (base in VENUE and VENUE_BEFORE.search(before))):
            product += 1
        elif _LEAD.match(text[:m.start()]) and _COLON.search(after):
            weak += 1                                       # «"Яндекс": …» — реплика или данные компании
        else:
            plain += 1
    fin = bool(FIN.search(text))
    if plain:
        return "core" if fin or not CONSUMER.search(text) else "mention"
    if product or weak:
        return "core" if fin else "mention"
    return "mention"                                        # только источник: «по данным Сбербанка, …»
