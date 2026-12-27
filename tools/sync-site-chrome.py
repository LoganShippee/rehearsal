"""Copy the homepage navigation into public pages. Run with --check to detect drift."""
import html
import json
import re
import sys
from pathlib import Path

site = Path(__file__).resolve().parents[1] / 'site'
home = (site / 'index.html').read_text()
header = r'(?:<a class="skip-link" href="#main">.*?</a>\s*)?<header class="site-header">.*?</header>'
footer = r'<footer class="site-footer">.*?</footer>'
shared_header = re.search(header, home, re.S).group()
shared_footer = re.search(footer, home, re.S).group()
css = re.search(r'styles\.css\?v=\d+', home).group()
tools = {'concert-pitch', 'metronome', 'online-piano', 'rhythm-generator',
         'sight-reading-generator', 'staff-paper', 'worksheet-generator'}
resources = {'band-transposition-chart', 'choir-warmups', 'fingering-charts',
             'music-terms-and-symbols', 'music-theory-worksheets', 'rhythm-counting-systems',
             'sight-reading-exercises', 'solfege-hand-signs', 'teacher-bundles'}
def breadcrumbs(path, section, markup):
    """Use the same section and page names for search engines and readers."""
    base = 'https://rehearsalmusic.com/'
    trail = [('Rehearsal', ''), ('Free tools' if section == 'free-tools' else 'Resources', section)]
    if path.stem.endswith('-fingering-chart'):
        trail.append(('Band fingering charts', 'fingering-charts'))
    trail.append((html.unescape(re.search(r'<h1>(.*?)</h1>', markup).group(1)), path.stem))
    items = [{'@type': 'ListItem', 'position': i, 'name': name, 'item': base + slug}
             for i, (name, slug) in enumerate(trail, 1)]
    data = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': items}
    return json.dumps(data, ensure_ascii=False).replace('<', r'\u003c')


changed = []
for path in sorted(site.glob('*.html')):
    old = path.read_text()
    if path.stem == 'index' or '<header class="site-header">' not in old:
        continue
    section = path.stem
    if section in tools:
        section = 'free-tools'
    elif section in resources or section.endswith('-fingering-chart'):
        section = 'resources'
    href = f'href="{section}.html"'
    current = 'page' if section == path.stem else 'location'
    head = shared_header.replace(href, f'{href} class="active" aria-current="{current}"')
    foot = shared_footer
    if path.stem == '404':
        # The error page may be served at any directory depth.
        def absolute(markup):
            return re.sub(r'(href|src)="(?!https?:|#|/)', r'\1="/', markup)
        head, foot = absolute(head), absolute(foot)
    new = re.sub(header, lambda _: head, old, count=1, flags=re.S)
    new = re.sub(footer, lambda _: foot, new, count=1, flags=re.S)
    new = new.replace('<main>', '<main id="main" tabindex="-1">', 1)
    if section != path.stem:
        new = re.sub(r'  <script type="application/ld\+json" id="breadcrumbs">.*?</script>\n', '', new)
        tag = '  <script type="application/ld+json" id="breadcrumbs">'
        new = new.replace('</head>', tag + breadcrumbs(path, section, new) + '</script>\n</head>')
    new = re.sub(r'(?<=/)styles\.css\?v=\d+|(?<=")styles\.css\?v=\d+', css, new)
    if new != old:
        changed.append(path.name)
        if '--check' not in sys.argv:
            path.write_text(new)
if changed and '--check' in sys.argv:
    sys.exit('Run python3 tools/sync-site-chrome.py for ' + ', '.join(changed))
