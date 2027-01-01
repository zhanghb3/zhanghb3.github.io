"""Build local, portable articles from the original archive and new Markdown."""
from datetime import datetime
from hashlib import sha256
from html import escape, unescape
from pathlib import Path
from urllib.parse import unquote
import json
import re

from latex2mathml.converter import convert
from markdown_it import MarkdownIt
from pygments import highlight
from pygments.formatters.html import HtmlFormatter
from pygments.lexers import get_lexer_by_name
from pygments.util import ClassNotFound

base = Path(__file__).resolve().parents[1]
source = base/'source'
build = base/'build'
build.mkdir(exist_ok=True)
md = MarkdownIt("commonmark",{"html":True,"breaks":True}).enable(["table","strikethrough"])
image_root = source/'images'
map_file = source/'metadata/article-map.json'
previous = json.loads(map_file.read_text())['images'] if map_file.exists() else {}
descriptions = json.loads((source/'blog-details.json').read_text())['posts']
images = {}

def format_code(fragment, post):
    # Render highlighting once, preserving the exact text, indentation and newlines.
    overrides=descriptions.get(post,{}).get('syntax',{})
    if isinstance(overrides,list):
        overrides={str(i):lang for i,lang in enumerate(overrides,1)}
    number=0
    def snippet(match):
        nonlocal number
        number+=1
        original, escaped=match.groups()
        language=overrides.get(str(number),original or 'text')
        if language=='text':
            return '<pre><code>'+escaped+'</code></pre>'
        try:
            lexer=get_lexer_by_name(language,stripnl=False,ensurenl=False)
        except ClassNotFound:
            return match[0]
        raw=unescape(escaped)
        rendered=highlight(raw,lexer,HtmlFormatter(nowrap=True))
        if unescape(re.sub(r'<[^>]+>','',rendered))!=raw:
            return match[0]
        return f'<pre><code class="language-{escape(language,quote=True)}">{rendered}</code></pre>'
    return re.sub(r'<pre><code(?: class="language-([^"]+)")?>(.*?)</code></pre>',snippet,fragment,flags=re.S)

def math_expression(state, silent):
    """Parse the archive's two math delimiters, outside Markdown code spans."""
    delimiter = state.src[state.pos:state.pos+2]
    if delimiter not in (r'\(', '$$'):
        return False
    block = delimiter == '$$'
    end = state.src.find('$$' if block else r'\)', state.pos+2, state.posMax)
    if end < 0:
        return False
    expression = state.src[state.pos+2:end].strip()
    if not expression:
        return False
    if not silent:
        math = convert(expression, display='block' if block else 'inline')
        token = state.push('html_inline','',0)
        token.content = '<span class="displaymath">'+math+'</span>' if block else math
    state.pos = end+2
    return True

md.inline.ruler.before('escape','math_expression',math_expression)


def asset(path):
    """Keep existing file URLs stable when a new post sorts ahead of older ones."""
    raw = image_root/path
    if not path or raw.resolve().parent != image_root.resolve() or not raw.is_file():
        raise ValueError('Photo must be in source/images: '+path)
    if raw.suffix.lower() not in {'.jpg','.jpeg','.png','.webp','.avif','.gif','.svg'}:
        raise ValueError('Unexpected image type: '+path)
    if path not in images:
        alias = previous.get(path) or ('photo-'+sha256(path.encode()).hexdigest()[:16]+raw.suffix.lower())
        if Path(alias).name != alias or alias in images.values() or not alias.startswith(('post-','photo-')):
            raise ValueError('Unexpected or duplicate photo name: '+alias)
        images[path] = alias
    return images[path]


def images_for(article, title):
    """Accept Hexo images and ordinary Markdown images. Keep the full image locally."""
    number = 0
    def photo(match):
        nonlocal number
        number += 1
        attrs = match[0]
        src = re.search(r'\bsrc="([^"]+)"',attrs)
        path = unescape(src[1]) if src else ''
        legacy = re.fullmatch(r'{%\s*site_url /images/(.+?)\s*%}',path)
        modern = re.fullmatch(r'(?:\.\./|/|(?:\./)?)images/([^/]+)',path)
        if legacy:
            filename = legacy[1]
        elif modern:
            filename = unquote(modern[1])
        else:
            raise ValueError(f'{title} — store images locally and use ../images/filename.jpg')
        dest = asset(filename)
        alt = re.search(r'\balt="([^"]+)"',attrs)
        label = unescape(alt[1]) if alt else title+' · 图 '+str(number)
        return f'<img loading="lazy" decoding="async" src="files/{escape(dest)}" alt="{escape(label)}">'
    return re.sub(r'<img\b[^>]*>',photo,article)


def clean_lists(m):
    """Several imported lists have both Markdown markers and handwritten numbers."""
    numbered = re.fullmatch(r'<[ou]l>\s*((?:<li>\d+[.、][^\d<][^<]*</li>\s*)+)</[ou]l>',m[0])
    if not numbered:
        return m[0]
    content = numbered[1]
    numbers = [int(n) for n in re.findall(r'<li>(\d+)',content)]
    if numbers != list(range(1,len(numbers)+1)):
        return m[0]
    return '<ol>\n'+re.sub(r'<li>\d+[.、]\s*','<li>',content)+'</ol>'


def compile_post(path):
    _,meta,source = path.read_text().split('---',2)
    fields = {k:v.strip() for k,v in re.findall(r'^([a-z]+):[ \t]*(.*?)(?:[ \t]+#.*)?$',meta,re.M)}
    title, cat = fields['title'], fields['categories']
    date = datetime.strptime(fields['date'].replace('-','/'),'%Y/%m/%d')
    slug = date.strftime('%Y/%m/%d/')+path.stem+'/'

    # Start at h2 regardless of whether the source began at # or ##. Never alter code.
    tokens = md.parse(source)
    first = min((int(t.tag[1:]) for t in tokens if t.type=='heading_open'),default=1)
    for token in tokens:
        if token.type in ('heading_open','heading_close'):
            token.tag = 'h'+str(min(6,int(token.tag[1:])+2-first))
        # Old Hexo image divs sometimes ran straight into a Markdown paragraph.
        # Parse that paragraph too, preserving its math, emphasis and line breaks.
        if token.type=='html_block' and 'site_url /images/' in token.content:
            block, end, tail = token.content.rpartition('</div>')
            if end and tail.strip() and not tail.lstrip().startswith('<'):
                token.content = block+end+'\n'+md.render(tail)

    article = md.renderer.render(tokens,md.options,{})
    article = images_for(article,title)
    article = re.sub(r'<div\b[^>]*>', '<div class="post-picture">',article)
    article = article.replace('href="{% site_url / %}"','href="#blog"')
    article = re.sub(r'<[ou]l>.*?</[ou]l>',clean_lists,article,flags=re.S)
    article = format_code(article,title)
    article = article.replace('<table>','<div class="table-scroll"><table>').replace('</table>','</table></div>')
    # Keep the linked videos, dropping only the standalone sharing token from each old URL.
    article = re.sub(r'href="(https://(?:www\.bilibili\.com/video/|youtu\.be/)[^?"#]+)\?(?:vd_source|si)=[^&#"]*"',
                     r'href="\1"',article)
    article = article.replace('<a href="http','<a rel="noopener noreferrer" target="_blank" href="http')
    if re.search(r'<(?:script|iframe|object|style|form|link|embed|meta|base)\b|<[^>]+\son\w+\s*=|(?:src|href)="(?:javascript|data):|{%\s*site_url',article,re.I):
        raise ValueError('Check unsupported markup in '+title)
    return dict(title=title,cat=cat,date=date.date().isoformat(),slug=slug,body=article)


posts = [compile_post(p) for p in sorted((source/'_posts').glob('*.md'))]
for post in posts:
    body = post['body']
    print(post['title'],body.count('<img '),'images',body.count('<pre>'),'code',body.count('<table>'),'tables',body.count('<math '),'math')
posts.sort(key=lambda p:(p['date'],p['cat']),reverse=True)
if not posts or len(posts) != len({p['slug'] for p in posts}):
    raise ValueError('Expected posts with unique paths')
if any(p['cat'] not in ('Life', 'Tech', 'Notes', 'Learning') for p in posts):
    raise ValueError('Choose Life or Learning for each entry')
content=json.dumps(posts,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
(build/'article-data.json').write_text(content)
map_file.write_text(json.dumps({'snapshot':json.loads((source/'metadata/tree.json').read_text())['sha'],'posts':[{k:v for k,v in p.items() if k!='body'} for p in posts],'images':images},indent=2,ensure_ascii=False))
