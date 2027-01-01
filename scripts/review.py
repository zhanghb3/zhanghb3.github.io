"""Create an optional, local comparison of the actual generated homepage."""
import base64
import json
import mimetypes
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]

@lru_cache(maxsize=32)
def embed(path):
    content_type = 'font/woff2' if path.suffix=='.woff2' else mimetypes.guess_type(path.name)[0]
    if not content_type or not content_type.startswith(('image/', 'font/')):
        raise ValueError('Expected a typeface or an image')
    return 'data:'+content_type+';base64,'+base64.b64encode(path.read_bytes()).decode('ascii')

def css_asset(name):
    # The preview also embeds the portrait placeholders omitted from a release.
    assets = ROOT/'assets'
    file = (assets/name).resolve()
    if not file.is_relative_to(assets):
        raise ValueError('Unexpected stylesheet asset: '+name)
    return embed(file)

def make_preview(folder,images):
    # Embed only the homepage. Never read a photo chosen in the browser.
    root = Path(folder).resolve()
    def media(name):
        file = (root/name).resolve()
        if not any(file.is_relative_to(root/sub) for sub in ('files','fonts')):
            raise ValueError('Unexpected local path: '+name)
        return embed(file)
    def photo(m):
        path=m[1]
        thumb=images.get(path,{}).get('preview')
        if thumb and f'srcset="{thumb}"' in original:
            path=thumb
        return 'src="'+media(path)+'"'
    original=(root/'index.html').read_text(encoding='utf-8')
    capture=original[original.index('<div id="stage">'):].split('<dialog',1)[0]
    capture=capture.split('</body>',1)[0]
    capture=re.sub(r'<source [^>]*>','',capture)
    capture=re.sub(r'\bsrc="(files/[^"]+)"',photo,capture)
    css=(root/'site.css').read_text(encoding='utf-8')
    css=re.sub(r'''url\(["']?((?:fonts|files)/[^)"']+)["']?\)''',lambda m:'url('+css_asset(m[1])+')',css)
    frame=('<!doctype html><html lang="en" class="js"><head><meta charset="utf-8">'
           '<style>'+css+'</style></head><body data-page="home" inert>'+capture+'</body></html>')
    shell=(ROOT/'templates/review.html.in').read_text(encoding='utf-8')
    result=shell.replace('@@HOME@@',quote(root.name)+'/index.html')
    result=result.replace('@@FRAME@@',json.dumps(frame,ensure_ascii=False).replace('<','\\u003c'))
    (root.parent/'首页试排.html').write_text(result,encoding='utf-8')


def make_personal_copy(folder, data):
    """Embed local assets in the personal, file-based homepage next to the site."""
    root = Path(folder).resolve()
    def media(name):
        path = (root/name).resolve()
        if not path.is_relative_to(root):
            raise ValueError('Unexpected local path: '+name)
        return embed(path)
    page = (root/'index.html').read_text(encoding='utf-8')
    css = (root/'site.css').read_text(encoding='utf-8')
    script = (root/'site.js').read_text(encoding='utf-8')
    css = re.sub(r'''url\(["']?((?:files|fonts)/[^)"']+)["']?\)''',lambda m:'url("'+css_asset(m[1])+'")',css)
    page = re.sub(r'(\./(?:site\.(?:css|js)|mark\.svg))\?v=[0-9a-f]+',r'\1',page)
    page = re.sub(r'\b(src|srcset|href)="(files/[^"]+|\./mark.svg)"',
                  lambda m:m[1]+'="'+media(m[2])+'"',page)
    page = page.replace('href="./index.html"','href="#top"')
    page = page.replace('href="./blog/','href="./'+quote(root.name)+'/blog/')
    page = page.replace('<link rel="stylesheet" href="./site.css">','<style>'+css+'</style>')
    page = page.replace('<script src="./site.js" defer></script>','')
    page = page.replace('</body>','<script>'+script+'</script>\n</body>')
    page = re.sub(r'  // Local files use the stylesheet.*?  const root = document.documentElement',
                  '  const root = document.documentElement',page,flags=re.S)
    (root.parent/(Path(data['name']).name+' 个人主页.html')).write_text(page,encoding='utf-8')
