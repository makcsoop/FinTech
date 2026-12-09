"""Проверка статей на нейрошаблоны: python3 tools/lint_articles.py [slug…]"""
import re, sys
from pathlib import Path

BAD = [r'в современном мире', r'в эпоху', r'давайте разбер', r'в этой статье', r'таким образом',
       r'подводя итог', r'в заключение', r'важно (отметить|понимать|помнить)', r'стоит отметить',
       r'следует (подчеркнуть|отметить)', r'играет (ключевую|важную) роль', r'неотъемлем',
       r'открывает (новые )?возможности', r'мощн(ый|ым) инструмент', r'комплексный подход',
       r'не просто [^.,]{1,30}, а ', r'это не магия', r'краеугольн', r'ландшафт', r'путеводител',
       r'в мире (финансов|инвестиций)', r'нельзя недооценивать', r'является ключевым']

def check(p):
    t = p.read_text(encoding='utf-8')
    body = t.split('---', 2)[-1]
    low = body.lower()
    hits = [(b, len(re.findall(b, low))) for b in BAD]
    hits = [h for h in hits if h[1]]
    bullets = len(re.findall(r'^\s*[-*] ', body, re.M))
    dashes = body.count(' — ')
    sents = max(1, len(re.findall(r'[.!?](\s|$)', body)))
    words = len(re.findall(r'\w+', body))
    return hits, bullets, round(dashes / sents, 2), words

files = [Path(f'content/articles/{s}.md') for s in sys.argv[1:]] or sorted(
    f for f in Path('content/articles').glob('*.md') if f.name != 'README.md')
bad = 0
for f in files:
    hits, bullets, dash, words = check(f)
    flag = hits or bullets > 14 or dash > .35
    bad += bool(flag)
    print(f"{'!!' if flag else 'ok'} {f.stem:40} слов {words:5} пунктов {bullets:3} тире/предл {dash}"
          + (' | ' + ', '.join(f'{b}×{n}' for b, n in hits) if hits else ''))
print(f'\nс замечаниями: {bad} из {len(files)}')
