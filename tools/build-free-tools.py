"""Regenerate site/free-tools.html with the Resources header, footer and card styles."""
from html import escape
from pathlib import Path

site = Path(__file__).resolve().parents[1] / 'site'
tools = [
    ('Rhythm generator', 'Make eight measures in 2/4, 3/4 or 4/4. Show counts or print a fresh exercise.', 'rhythm-generator', 'rhythm-counting-systems', 'Compare counting systems'),
    ('Sight-reading generator', 'Choose Rhythm or Solfège and read a short exercise together.', 'sight-reading-generator', 'sight-reading-exercises', 'Print beginner exercises'),
    ('Music worksheet generator', 'Choose a starter worksheet and customize it for your class.', 'worksheet-generator', 'music-theory-worksheets', 'Preview theory worksheets'),
    ('Online metronome', 'Set the beat, follow the visual pulse or tap along to find a tempo.', 'metronome', 'rhythm-generator', 'Generate a rhythm'),
    ('Online piano', 'Lead a vocal warm-up and move it through different keys.', 'online-piano', 'choir-warmups', 'Find choir warm-ups'),
    ('Blank staff paper', 'Print fresh manuscript paper for notation practice or composition.', 'staff-paper', 'music-theory-worksheets', 'Find theory worksheets'),
    ('Concert pitch converter', 'Convert between concert pitch and written notes for band instruments.', 'concert-pitch', 'band-transposition-chart', 'Print a transposition chart'),
    ('Band fingering charts', 'Choose an instrument and look up a fingering before rehearsal.', 'band-scales.html?tab=chart&inst=clarinet', 'fingering-charts', 'Print fingering charts'),
    ('Score playback', 'Listen to a passage before playing it as an ensemble.', 'embed-score.html', 'band-transposition-chart', 'Check concert pitch'),
    ('Rhythm Rush', 'Tap along with the beat and practice rhythmic accuracy.', 'rhythm-rush.html', 'rhythm-counting-systems', 'Compare counting systems'),
    ('Solfège Rocket', 'Use your microphone to sing pitches and guide the rocket.', 'gate-singer.html', 'solfege-hand-signs', 'Print hand signs'),
    ('Music vocabulary games', 'Review musical terms and symbols before a quiz.', 'vocab-games.html', 'music-terms-and-symbols', 'Review music symbols'),
    ('Classroom screen', 'Try a projected rehearsal display before setting up your own.', 'embed-classroom.html', 'resources', 'Browse all printables'),
]

header, body = (site / 'resources.html').read_text().split('  <main>')
footer = body.split('  </main>')[1]
header = header.replace('href="resources.html" class="active" aria-current="page"', 'href="resources.html"')
header = header.replace('href="free-tools.html"', 'href="free-tools.html" class="active" aria-current="page"')
header = header.replace('rehearsalmusic.com/resources"', 'rehearsalmusic.com/free-tools"')
title = 'Free Music Tools for Band, Choir and Orchestra'
description = 'Open a sight-reading generator, make worksheets, play piano or practice rhythm in your browser. Find related classroom activities and printables.'
for marker, value in [('<title>', title + ' — Rehearsal'), ('name="description" content="', description),
                      ('property="og:title" content="', title), ('property="og:description" content="', description)]:
    start = header.index(marker) + len(marker)
    end = header.index('<' if marker == '<title>' else '"', start)
    header = header[:start] + value + header[end:]

activities = {
    'rhythm-generator': 'Clap the first four measures with counts, then hide the counts and repeat. Hold through beats in parentheses. Ask a student to lead the final four measures.',
    'sight-reading-generator': 'Choose Solfège and sing the starting note together. Scan for the largest leap, then sing the phrase without stopping. Switch to Rhythm for a clapping exercise.',
    'worksheet-generator': 'Open Starter worksheets and choose a topic. In Print preview, turn on Answer key page if you want a key, then select Print. Choose Save as PDF in the print dialog to keep a copy.',
    'metronome': 'Set four beats per bar at 72 BPM. Clap on beats two and four. Keep the same pulse while switching to two even eighth notes per beat.',
    'online-piano': 'Play a starting pitch and have the choir hum it back. Sing a short pattern together, then move the starting pitch up a half step.',
    'staff-paper': 'Write a two-measure musical question. Trade papers and write an answer that ends on the tonic. Play both phrases together.',
    'concert-pitch': 'Start with concert B♭. A B♭ clarinet reads C and an E♭ alto saxophone reads G. Try concert F next and compare the two written notes.',
}
embeds = {'sight-reading-generator': 'embed-sight.html', 'worksheet-generator': 'worksheet-builder.html?theme=light', 'online-piano': 'embed-piano.html'}


def build_page(name, lesson, slug, resource, label):
    page = header.replace('rehearsalmusic.com/free-tools"', f'rehearsalmusic.com/{slug}"')
    page = page.replace(title, 'Free ' + name).replace(description, escape(lesson))
    page = page.replace(' aria-current="page"', '')
    if slug == 'worksheet-generator':
        page = page.replace('img/resources/clarinet-fingering-chart.png', 'img/resources/treble-clef-notes-worksheet.png')
    styles = '<link rel="stylesheet" href="free-tools.css">'
    if slug in embeds:
        src = 'https://app.rehearsalmusic.com/' + embeds[slug]
        permissions = 'microphone; autoplay' if slug == 'sight-reading-generator' else 'autoplay'
        stage = f'''<div class="demo-frame">
          <iframe title="{name}" src="{src}" allow="{permissions}"></iframe>
        </div>
        <a class="btn sm" href="{src}" target="_blank" rel="noopener">Open in a new tab</a>'''
    else:
        stage = (site.parent / 'tools/free-tools' / (slug + '.html')).read_text()
        stage += f'<script src="{slug}.js" defer></script>'
        styles += f'\n  <link rel="stylesheet" href="{slug}.css">'
    page = page.replace('</head>', '  ' + styles + '\n</head>')
    (site / (slug + '.html')).write_text(page + f'''  <main>
    <div class="wrap">
      <div class="tool-intro">
        <a href="free-tools.html">All free music tools</a>
        <h1>{name}</h1>
        <p>{lesson}</p>
      </div>
      <div class="tool-stage">{stage}</div>
      <section class="tool-next">
        <h2>{'Print a starter worksheet' if slug == 'worksheet-generator' else 'Try this in rehearsal'}</h2>
        <p>{activities[slug]}</p>
        <a href="{resource}.html">{label}</a>
        <a href="free-tools.html">Explore more tools</a>
      </section>
    </div>
  </main>''' + footer)


cards = []
for name, lesson, url, resource, label in tools:
    if url in activities:
        build_page(name, lesson, url, resource, label)
        href = url + '.html'
    else:
        href = 'https://app.rehearsalmusic.com/' + url
    cards.append(f'''          <article class="pdf-card res-hub-card">
            <h2>{escape(name)}</h2>
            <p class="pdf-meta">{escape(lesson)}</p>
            <a class="btn sm" href="{escape(href)}" aria-label="Open {escape(name)}">Open tool &rarr;</a>
            <a class="res-hub-cta" href="{resource}.html">{escape(label)}</a>
          </article>''')

(site / 'free-tools.html').write_text(header + f'''  <main>
    <section class="page-hero">
      <div class="wrap">
        <h1>{title}</h1>
        <p>Choose an activity to start in your browser. For paper copies, <a href="resources.html">browse printable charts and worksheets</a>.</p>
      </div>
    </section>
    <div class="section tight">
      <div class="wrap pdf-grid cols-3">
{chr(10).join(cards)}
      </div>
    </div>
  </main>''' + footer)
