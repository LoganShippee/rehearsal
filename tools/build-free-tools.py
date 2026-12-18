"""Regenerate site/free-tools.html with the Resources header, footer and card styles."""
from html import escape
from pathlib import Path

site = Path(__file__).resolve().parents[1] / 'site'
tools = [
    ('Sight-reading generator', 'Choose Rhythm or Solfège and read a short exercise together.', 'embed-sight.html', 'sight-reading-exercises', 'Print beginner exercises'),
    ('Worksheet builder', 'Pick a starter worksheet and customize it for your class.', 'worksheet-builder.html', 'music-theory-worksheets', 'Preview theory worksheets'),
    ('Classroom piano', 'Lead a vocal warm-up and move it through different keys.', 'embed-piano.html', 'choir-warmups', 'Find choir warm-ups'),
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
description = 'Open a sight-reading generator, make worksheets, play piano or practice rhythm in your browser. Each tool includes a related printable resource.'
for marker, value in [('<title>', title + ' — Rehearsal'), ('name="description" content="', description),
                      ('property="og:title" content="', title), ('property="og:description" content="', description)]:
    start = header.index(marker) + len(marker)
    end = header.index('<' if marker == '<title>' else '"', start)
    header = header[:start] + value + header[end:]

cards = []
for name, lesson, url, resource, label in tools:
    cards.append(f'''          <article class="pdf-card res-hub-card">
            <h2>{escape(name)}</h2>
            <p class="pdf-meta">{escape(lesson)}</p>
            <a class="btn sm" href="https://app.rehearsalmusic.com/{escape(url)}" aria-label="Open {escape(name)}">Open tool &rarr;</a>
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
