"""Build classroom resource pages using the shared Resources navigation and footer."""
import json
import re
from html import escape
from pathlib import Path

tools = Path(__file__).resolve().parent
site = tools.parent / 'site'
practice = json.loads((tools / 'instrument-practice.json').read_text())
header, body = (site / 'resources.html').read_text().split('  <main>')
footer = body.split('  </main>')[1]
header = header.replace(' aria-current="page"', '').replace('</head>', '  <link rel="stylesheet" href="free-tools.css">\n</head>')


def page(slug, title, intro, activity, followup, assets=False):
    head = header.replace('rehearsalmusic.com/resources"', f'rehearsalmusic.com/{slug}"')
    head = re.sub('<title>.*?</title>', f'<title>Free {title} — Rehearsal</title>', head)
    for key, text in [('og:title', title), ('og:description', intro), ('description', intro)]:
        head = re.sub(f'{key}" content="[^"]*"', f'{key}" content="{escape(text)}"', head)
    preview = f'img/resources/{slug}.png'
    if not (site / preview).exists():
        preview = 'img/icon-512.png'
    head = head.replace('img/resources/clarinet-fingering-chart.png', preview)
    if assets:
        head = head.replace('</head>', f'  <link rel="stylesheet" href="{slug}.css">\n  <script defer src="{slug}.js"></script>\n</head>')
    (site / f'{slug}.html').write_text(head + f'''  <main>
    <div class="wrap">
      <div class="tool-intro">
        <a href="resources.html">Music resources</a>
        <h1>{title}</h1>
        <p>{escape(intro)}</p>
      </div>
      <div class="tool-stage">{activity}</div>
      <section class="tool-next">{followup}</section>
    </div>
  </main>''' + footer)


instruments = [
    ('flute', 'flute', 'Flute', 'B♭'),
    ('clarinet', 'clarinet', 'B♭ Clarinet', 'C'),
    ('bassclar', 'bass-clarinet', 'Bass Clarinet', 'C'),
    ('altosax', 'alto-sax', 'Alto Saxophone', 'G'),
    ('tenorsax', 'tenor-sax', 'Tenor Saxophone', 'C'),
    ('trumpet', 'trumpet', 'B♭ Trumpet', 'C'),
    ('horn', 'french-horn', 'French Horn in F', 'F'),
    ('trombone', 'trombone', 'Trombone', 'B♭'),
    ('euph', 'euphonium', 'Bass Clef Euphonium', 'B♭'),
    ('tuba', 'tuba', 'Tuba', 'B♭'),
]
scales = {'B♭': 'B♭ C D E♭ F G A B♭', 'C': 'C D E F G A B C',
          'G': 'G A B C D E F♯ G', 'F': 'F G A B♭ C D E F'}
links = []
for inst, short, name, key in instruments:
    slug = short + '-fingering-chart'
    title = name + (' Slide Position Chart' if inst == 'trombone' else ' Fingering Chart')
    url = f'https://app.rehearsalmusic.com/band-scales.html?tab=chart&amp;inst={inst}&amp;theme=light'
    pdf = f'downloads/{slug}.pdf'
    download = f'<a class="btn sm" href="{pdf}" download>Download {name} PDF</a>' if (site / pdf).exists() else ''
    links.append(f'<a class="btn sm" href="{slug}.html">{name}</a>')
    page(slug, title, f'Select a note to see how to play it on the {name}. For concert B♭ major, read the {key} major scale.',
         f'''<div class="demo-frame"><iframe title="{title}" src="{url}" allow="autoplay"></iframe></div>
        <div class="pdf-more-bar"><a href="{url}" target="_blank" rel="noopener">Open chart in a new tab</a>{download}
          <a href="fingering-charts.html">All band charts</a></div>''',
         f'''<h2>Try a three-note pattern</h2>
        <p>{escape(practice[inst])}</p>
        <h3>Concert B♭ major for {name}</h3>
        <p>Written notes · {scales[key]}</p>
        <a href="concert-pitch.html">Convert another pitch</a>
        <a href="metronome.html">Set a practice tempo</a>''')

hub = site / 'fingering-charts.html'
source = hub.read_text()
nav = '<nav aria-label="Instrument charts" class="res-utility-bar">' + '\n          '.join(links) + '</nav>'
if '<nav aria-label="Instrument charts"' in source:
    source = re.sub('<nav aria-label="Instrument charts".*?</nav>', nav, source, flags=re.S)
else:
    source = source.replace('</p>\n      </div>\n    </section>', '</p>\n        ' + nav + '\n      </div>\n    </section>', 1)
hub.write_text(source)

packs = [
    ('beginning-band', 'Beginning band', 'Flute, clarinet, alto sax and trumpet charts, a clarinet stand strip and rhythm reading.', 'flute-fingering-chart', 11),
    ('choir-starter', 'Choir starter', 'Hand signs, sight-singing, finding do, solfège and score reading.', 'curwen-hand-signs-poster', 12),
    ('music-theory', 'Music theory', 'Treble and bass clefs, note values, time signatures, major keys and a review.', 'treble-clef-notes-worksheet', 18),
]
cards = []
for slug, name, text, image, count in packs:
    cards.append(f'''<article class="pdf-card">
          <img class="pdf-thumb" src="img/resources/{image}.png" alt="{name} first page" data-zoom>
          <h2>{name}</h2><p>{text}</p>
          <a class="btn sm" download href="downloads/{slug}-pack.pdf">Download {count}-page PDF</a>
        </article>''')
page('teacher-bundles', 'Music Teacher Resource Packs',
     'Download a complete band, choir or theory pack. Preview the answer keys before choosing which pages to copy for students.',
     '<div class="pdf-grid cols-3">' + '\n'.join(cards) + '</div>',
     '<h2>Need a single activity?</h2><a href="music-theory-worksheets.html">Individual worksheets</a><a href="daily-warmup.html">Today’s warm-up</a>')
page('daily-warmup', 'Daily Music Warm-Up',
     'Choose your ensemble and level for a five-minute rehearsal starter. Return tomorrow for a new activity.',
     (tools / 'free-tools/daily-warmup.html').read_text(),
     '<h2>Keep practicing</h2><a href="rhythm-generator.html">Generate a rhythm</a><a href="online-piano.html">Play a starting pitch</a><a href="teacher-bundles.html">Print a classroom pack</a>', True)
