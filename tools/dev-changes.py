#!/usr/bin/env python3
"""Writes the Rehearsal Test app's "Recent changes" list (dev-changes.json) from git history.

./build.sh --test runs it and puts the file inside the Test app only, never in web/ or a release.
The dev menu (web/dev-menu.js) shows it: what hasn't been released yet, then the last few releases.
"Save:" checkpoint commits and "Release v…" commits are left out. Each line is the commit's first
sentence, so it stays short.

Usage: python3 tools/dev-changes.py OUTPUT.json
"""
import json
import subprocess
import sys
import time

RELEASES_SHOWN = 3
SKIP_PREFIXES = ('save:', 'save ', 'release v', 'merge ')


def git(*args):
    # rstrip only: `git status --porcelain` lines start with a meaningful space.
    return subprocess.run(['git', *args], capture_output=True, text=True, check=False).stdout.rstrip()


def short(subject):
    # The first clause is enough to jog the memory; the rest is in git.
    text = subject.split('; ')[0].strip()
    return text if len(text) <= 150 else text[:147].rstrip() + '…'


def commits(rev_range):
    out = git('log', '--no-merges', '--format=%h%x1f%cs%x1f%s', rev_range)
    items = []
    for line in out.splitlines():
        sha, date, subject = (line.split('\x1f') + ['', ''])[:3]
        if not subject or subject.lower().startswith(SKIP_PREFIXES):
            continue
        items.append({'sha': sha, 'date': date, 'text': short(subject)})
    return items


def main():
    out_path = sys.argv[1]
    tags = [t for t in git('tag', '--list', 'v*', '--sort=-creatordate').splitlines() if t]
    last = tags[0] if tags else ''
    unreleased = commits(f'{last}..HEAD' if last else 'HEAD~30..HEAD')
    # Edits not committed yet still show up in the Test app, so list which areas they touch.
    dirty = [p for p in git('status', '--porcelain', '--', 'web', 'native', 'windows', 'tools', 'site').splitlines() if p]
    releases = []
    for i, tag in enumerate(tags[:RELEASES_SHOWN]):
        prev = tags[i + 1] if i + 1 < len(tags) else ''
        releases.append({
            'tag': tag,
            'date': git('log', '-1', '--format=%cs', tag),
            'items': commits(f'{prev}..{tag}' if prev else tag),
        })
    data = {
        'built': time.strftime('%b %-d, %-I:%M %p'),
        'commit': git('rev-parse', '--short', 'HEAD'),
        'lastRelease': last,
        'lastReleaseDate': git('log', '-1', '--format=%cs', last) if last else '',
        'unreleased': unreleased,
        'uncommitted': [p[3:] for p in dirty][:40],
        'releases': releases,
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
