"""Refresh only SHARE-0 authors from the project page. Keep a local snapshot for offline builds."""
from html import unescape
from pathlib import Path
from urllib.request import urlopen
import os
import json
import re

def read_credits(html):
    box = html.split('<div class="hero-authors">', 1)[1].split('</div>', 1)[0]
    names = re.findall(r'<span>([^<>]+)<sup>([\d,]+)([*†]*)</sup></span>', box)
    authors = [dict(name=unescape(name).strip(), affiliation=aff, mark=mark)
               for name, aff, mark in names]
    citations = [unescape(name).strip() for name in re.findall(
        r'<meta name="citation_author" content="([^"]+)">', html)]
    affiliations = {key: unescape(value) for key,value in re.findall(
        r'<span><sup>(\d+)</sup>([^<>]+)</span>', box)}
    if (not authors or citations != [a['name'] for a in authors] or
            not all(i in affiliations for a in authors for i in a['affiliation'].split(',')) or
            'Equal contribution' not in box or 'Corresponding author' not in box):
        raise ValueError('The project page credits have changed format or disagree. Check before updating.')
    return authors, affiliations

def sync():
    path = Path(__file__).resolve().parents[1]/'source/profile.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    paper = next(p for p in data['publications'] if p['title'].startswith('SHARE-0:'))
    url = os.environ.get('SHARE0_AUTHORS_URL') or paper['links'].get('Project')
    if not url:
        raise ValueError('Provide SHARE0_AUTHORS_URL or a public Project link to refresh credits.')
    with urlopen(url, timeout=12) as response:
        html = response.read(2_000_000).decode('utf-8')
    authors, affiliations = read_credits(html)
    if data['name'] not in [a['name'] for a in authors] or paper['title'] not in html:
        raise ValueError('Unexpected paper or author list. No profile update.')
    if (paper.get('authors'),paper.get('affiliations')) != (authors,affiliations):
        paper.update(authors=authors, affiliations=affiliations)
        new = path.with_suffix('.json.tmp')
        new.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        new.replace(path)
    print('SHARE-0 project page checked:',len(authors),'authors')

if __name__ == '__main__':
    sync()
