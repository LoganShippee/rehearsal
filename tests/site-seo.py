"""Check the deployable site, including routes, crawlability and previews.
Run bash site/build-pages.sh first. No network access required.
"""
from html.parser import HTMLParser
import json
from pathlib import Path
import xml.etree.ElementTree as ET
from urllib.parse import urljoin, urlsplit

root = Path(__file__).resolve().parents[1] / 'site' / 'dist'
origin = 'https://rehearsalmusic.com'
sitemap = [e.text for e in ET.parse(root / 'sitemap.xml').findall('.//{*}loc')]
assert len(sitemap) == len(set(sitemap)), 'Duplicate sitemap URL'
assert 'Sitemap: ' + origin + '/sitemap.xml' in (root / 'robots.txt').read_text()


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.tags = []
        self.title = ''
        self.schema = []
        self.section = ''
        self.feed(path.read_text())

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        self.tags.append((tag, fields))
        if tag == 'title' or fields.get('type') == 'application/ld+json':
            self.section = tag

    def handle_endtag(self, tag):
        if tag == self.section:
            self.section = ''

    def handle_data(self, data):
        if self.section == 'title':
            self.title += data
        elif self.section == 'script':
            self.schema.append(json.loads(data))

    def meta(self, name):
        return [a['content'] for tag, a in self.tags if tag == 'meta'
                and name in (a.get('name'), a.get('property'))]


pages = {('/' if p.stem == 'index' else '/' + p.stem): Page(p) for p in root.glob('*.html')}
assert 'noindex' in pages.pop('/404').meta('robots')
assert set(sitemap) == {origin + route for route in pages}, 'Sitemap does not match published pages'
links = {}
titles, descriptions = set(), set()
for route, page in pages.items():
    assert page.title and page.title not in titles, route
    titles.add(page.title)
    desc = page.meta('description')
    assert len(desc) == 1 and desc[0] and desc[0] not in descriptions, route
    descriptions.add(desc[0])
    assert sum(tag == 'h1' for tag, _ in page.tags) == 1, route
    assert not any('noindex' in value for value in page.meta('robots')), route
    assert [a['href'] for tag, a in page.tags if tag == 'link' and a.get('rel') == 'canonical'] == [origin + route], route
    if page.meta('og:url'):
        assert page.meta('og:url') == [origin + route], route
        assert (root / urlsplit(page.meta('og:image')[0]).path.lstrip('/')).is_file(), route
    for data in page.schema:
        if data.get('@type') == 'BreadcrumbList':
            trail = data['itemListElement']
            assert trail[-1]['item'] == origin + route, route
            assert all(item['item'] in sitemap and item['position'] == i
                       for i, item in enumerate(trail, 1)), route
    links[route] = set()
    for tag, attrs in page.tags:
        if tag != 'a' or not attrs.get('href'):
            continue
        url = urlsplit(urljoin(origin + route, attrs['href']))
        if url.netloc != 'rehearsalmusic.com':
            continue
        if url.path in pages:
            links[route].add(url.path)
            if url.fragment:
                assert any(a.get('id') == url.fragment for _, a in pages[url.path].tags), (route, url)
        else:
            assert not url.path.endswith('.html') and (root / url.path.lstrip('/')).is_file(), (route, url.path)

seen, pending = set(), ['/']
while pending:
    route = pending.pop()
    if route not in seen:
        seen.add(route)
        pending.extend(links[route] - seen)
assert seen == pages.keys(), ('Unreachable from homepage', pages.keys() - seen)
print(f'{len(seen)} pages reachable. Sitemap, metadata, internal links and social previews passed.')
