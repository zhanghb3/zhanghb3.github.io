"""Build static pages and a shareable ZIP from the profile and the imported posts."""
from datetime import datetime
from hashlib import sha256
from html import escape as esc, unescape
from pathlib import Path
from string import Template
from urllib.parse import quote
from zipfile import ZIP_DEFLATED, ZipFile
import json
import posixpath
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

scripts = Path(__file__).resolve().parent
root = scripts.parent
source = root/'source'
metadata = source/'metadata'
static = root/'assets'
build = root/'build'
destination = build/'site'
if '--posts' in sys.argv:
    subprocess.run([sys.executable, str(scripts/'prepare_review.py')], check=True)
if '--sync-authors' in sys.argv:
    from sync_share0 import sync
    sync()
data = json.loads((source/'profile.json').read_text())
posts = json.loads((build/'article-data.json').read_text())
notes = json.loads((source/'blog-details.json').read_text())
source_names = {'files/'+v:k for k,v in json.loads((metadata/'article-map.json').read_text())['images'].items()}
image_file = metadata/'image-sizes.json'
image_info = json.loads(image_file.read_text()) if image_file.exists() else {}
template = Template((root/'templates/framework.html').read_text())
icon_version = sha256((static/'mark.svg').read_bytes()).hexdigest()[:12]
css_version = sha256((static/'site.css').read_bytes()).hexdigest()[:12]
js_version = sha256((static/'site.js').read_bytes()).hexdigest()[:12]
site = 'https://zhanghb3.github.io/'
paths = {'Home':'index.html','Blog':'blog/index.html',
         'Learning':'blog/categories/Tech/index.html','Life':'blog/categories/Life/index.html'}
category = {'Life':'Life','Tech':'Learning','Notes':'Learning','Learning':'Learning'}
assets = {'site.css', 'site.js', '.nojekyll', 'mark.svg',
          'fonts/newsreader.woff2', 'fonts/source-sans-3.woff2',
          'fonts/OFL-Newsreader.txt', 'fonts/OFL-Source-Sans-3.txt'}

def output(path, text):
    dest = staging/path
    if not dest.resolve().is_relative_to(staging):
        raise ValueError('Unexpected page path: '+path)
    dest.parent.mkdir(exist_ok=True,parents=True)
    dest.write_text(text, encoding='utf-8')

def page(path, key, title, body, description='', dialogue=False):
    root = posixpath.relpath('.', posixpath.dirname(path))
    def navitem(name, dest):
        href = '#top' if path==dest=='index.html' else root+'/'+dest
        active = 'Home' if key=='Home' else 'Blog'
        current = ' aria-current="page"' if active==name else ''
        return f'<a href="{href}" data-target="{name.lower()}"{current}>{name}</a>'
    markup = template.substitute(
        icon_version=icon_version, css_version=css_version, js_version=js_version,
        root=root, title=esc(title), description=esc(description or title),
        name=esc(data['name']), page=key.lower(), canonical=site+quote(path.removesuffix('index.html'),safe='/+'),
        nav='\n'.join(navitem(name, paths[name]) for name in ('Home','Blog')),
        content=body.replace('__ROOT__',root),
        dialog=viewer(key=='Home') if dialogue else '')
    output(path, markup)

def extern(label, url, *, icon='', css=''):
    class_attr = f' class="{esc(css)}"' if css else ''
    return (f'<a href="{esc(url)}"{class_attr} target="_blank" rel="noopener noreferrer">'
            f'{icon}{esc(label)}</a>')

def dated(value):
    if not value:
        return 'Present'
    label = value if len(value)==4 else datetime.strptime(value,'%Y-%m').strftime('%b %Y')
    return f'<time datetime="{esc(value)}">{esc(label)}</time>'

def asset_path(name):
    # Keep the published aliases stable without storing a second copy of each post image.
    if name in source_names:
        folder = source/'images'
        path = (folder/source_names[name]).resolve()
    else:
        folder = static
        path = (folder/name).resolve()
    if not path.is_relative_to(folder) or not path.is_file():
        raise ValueError('Unexpected site asset: '+name)
    return path

def local_image(filename):
    if not filename.startswith('files/') or '..' in Path(filename).parts:
        raise ValueError('Image must exist in files/')
    asset_path(filename)
    assets.add(filename)
    return esc(filename)

def picture(src, text, *, paper=False, number=None):
    """Use an optional lightweight preview. Fallback and full-size link point to the original."""
    filename = local_image(src)
    rel = '' if paper else '__ROOT__/'
    url = rel+filename
    source, dimensions, frame = '', '', ''
    record = image_info.get(src)
    if record and sha256(asset_path(src).read_bytes()).hexdigest()==record['sha256']:
        width, height = int(record['width']), int(record['height'])
        dimensions = f' width="{width}" height="{height}"'
        if not paper:
            frame = f' style="--image-width:{width}px;--image-ratio:{width}/{height}"'
        preview = record.get('preview')
        if preview and (static/preview).is_file():
            source = f'<source type="image/webp" srcset="{rel}{local_image(preview)}">'
    size = ' class="teaser"' if paper else ' loading="lazy"'
    caption = ''
    alt = esc(text)
    if number:
        caption = f'<span class="caption"><span>{number:02d}</span> {alt}</span>'
        alt = f'手写笔记第 {number} 页，{alt}'
    mark = f' id="sheet-{number}"' if number else ''
    css = 'expand sized' if frame else 'expand'
    return (f'<a class="{css}" href="{url}"{mark}{frame}>'
            f'<picture>{source}<img{size} decoding="async" src="{url}" alt="{alt}"{dimensions}></picture>'
            f'{caption}</a>')

def viewer(home):
    names = (['Image viewer','Previous image','Next image','Zoom in','Open original','Close']
             if home else ['查看大图','上一张','下一张','放大','打开原图','关闭'])
    dialog, prev, following, zoom, original, close = names
    lang = 'en' if home else 'zh-CN'
    return f'''<dialog id="zoom" aria-label="{dialog}" lang="{lang}">
      <div class="viewer-tools">
        <div class="paging">
          <button type="button" class="previous" aria-label="{prev}" title="{prev}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
          <span class="counter"></span>
          <button type="button" class="next" aria-label="{following}" title="{following}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
        </div>
        <button type="button" class="magnify" aria-label="{zoom}" title="{zoom}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/>
          <path d="m15 15 6 6M7 10h6"/><path class="plus" d="M10 7v6"/></svg></button>
        <a class="original" href="#" target="_blank" rel="noopener noreferrer" title="{original}" aria-label="{original}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M21 3 10 14M10 4H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1v-6"/></svg></a>
        <button type="button" class="dismiss" aria-label="{close}" title="{close}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M5 19 19 5"/></svg></button>
      </div>
      <div class="viewport"><img alt="" draggable="false"></div>
      <p class="viewer-description" aria-live="polite"></p>
    </dialog>'''

def event(row):
    logo = ''
    if row.get('logo'):
        src = local_image(row['logo'])
        brand = esc(row.get('mark','other'))
        logo = f'<div class="logo {brand}"><img src="{src}" alt=""></div>'
    place = extern(row['place'], row['url'], css='institution') if row.get('url') else esc(row['place'])
    affiliation = row.get('affiliation')
    role = esc(affiliation or row['role'])
    if affiliation and row.get('affiliationUrl'):
        role = extern(affiliation, row['affiliationUrl'])
    if row.get('detail'):
        role = f'<span>{role}</span> <span>{esc(row["detail"])}</span>'
    secondary = []
    if affiliation and row.get('role'):
        secondary.append(esc(row['role']))
    if advisor := row.get('advisor'):
        secondary.append('Mentored by ' + extern(advisor['name'], advisor['url']))
    items = ' '.join(f'<span>{item}</span>' for item in secondary)
    mentor = f'<p class="advisor">{items}</p>' if items else ''
    dates = dated(row['start'])+' – '+dated(row.get('end'))
    return f'''<article class="event">
      {logo}
      <div class="position"><h3>{place}</h3><p class="role">{role}</p>{mentor}</div>
      <div class="range">{dates}</div>
    </article>'''

RESOURCE_LABELS = ('Paper', 'Project', 'Code', 'Model')

def author_list(row):
    authors = row.get('authors')
    if not authors:
        return ''
    if isinstance(authors,str):
        name = r'(?<!\w)(' + re.escape(data['name']) + r')(?!\w)'
        parts = re.split(name, authors)
        byline = ''.join('<strong>'+esc(x)+'</strong>' if i%2 else esc(x) for i,x in enumerate(parts))
        return f'<p class="authors">{byline}</p>'
    names = []
    for a in authors:
        name = esc(a['name'])
        if a['name']==data['name']:
            name = f'<strong>{name}</strong>'
        mark = esc(a.get('mark',''))
        if mark:
            name += f'<sup>{mark}</sup>'
        names.append(f'<span class="author">{name}</span>')
    notes = []
    for mark, note in [('*','Equal contribution'), ('†','Corresponding author')]:
        if any(mark in a.get('mark','') for a in authors):
            notes.append(f'<span><sup>{mark}</sup> {note}</span>')
    return ('<div class="byline"><p class="authors author-list">'+''.join(names)+'</p>'
            '<div class="author-notes">'+''.join(notes)+'</div></div>')

def paper(row):
    info = author_list(row)
    if row.get('summary'):
        info += f'<p class="summary">{esc(row["summary"])}</p>'
    venue = ''
    if label := row.get('venue'):
        style = 'venue arxiv' if label.casefold() == 'arxiv' else 'venue'
        venue = f'<span class="{style}">{esc(label)}</span>'
    figure = ''
    if row.get('teaser'):
        alt = row.get('teaserAlt', row['title'] + ' overview')
        art = picture(row['teaser'],alt,paper=True)
        figure = f'''<figure class="paper-art">
        {art}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6m0-6-8 8M9 21H3v-6m0 6 8-8"/></svg>
      </figure>'''
    refs = []
    for label in RESOURCE_LABELS:
        url = row.get('links', {}).get(label)
        if url:
            refs.append(extern(label, url))
        else:
            refs.append(f'<span class="pending" aria-disabled="true" title="Coming soon">{label}</span>')
    resources = ''.join(refs)
    return f'''<article class="paper">
      {figure}<div class="info"><h3>{esc(row['title'])}</h3>{info}
      {venue}<div class="resources">{resources}</div></div>
    </article>'''

def biography(text):
    # A small, escaped subset of Markdown. Links follow a post even if its slug changes.
    def post_link(match):
        label, title = match.groups()
        post = next((p for p in posts if p['title']==unescape(title)), None)
        if post is None:
            raise ValueError(f'Profile references a missing post: {title}')
        return anchor(postpath(post), unescape(label))
    markup = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', esc(text))
    def contact_link(match):
        label, target = match.groups()
        if target=='contact:email':
            return '<a href="mailto:'+esc(data['email'])+'">'+label+'</a>'
        kind, mark = target.split(':')
        experience = next(e for e in data['experience'] if e.get('mark')==mark)
        if kind == 'advisor':
            url = experience['advisor']['url']
        elif kind == 'affiliation':
            url = experience['affiliationUrl']
        else:
            url = experience['url']
        return extern(unescape(label),url)
    markup = re.sub(r'\[([^\]]+)\]\((contact:email|(?:advisor|place|affiliation):[a-z]+)\)',contact_link,markup)
    markup = re.sub(r'\[([^\]]+)\]\(post:([^)]+)\)', post_link, markup)
    return re.sub(r'\[([^\]]+)\]\(#(experience|publications)\)', r'<a href="#\2">\1</a>', markup)

def homepage():
    if data.get('portrait'):
        img = local_image(data['portrait'])
        point = data.get('portraitFocus',[50,50])
        if not isinstance(point,list) or len(point)!=2 or any(type(v)!=int or not 0<=v<=100 for v in point):
            raise ValueError('portraitFocus must be [x,y] in whole percentages from 0 to 100.')
        photo = (f'<div class="photo"><img src="{img}" alt="{esc(data["name"])}" '
                 f'style="object-position:{point[0]}% {point[1]}%"></div>')
    else:
        assets.update(('files/plate.svg','files/plate-small.svg'))
        photo = f'<div class="photo plate" aria-hidden="true"><strong>{esc(data["initials"])}</strong></div>'
    contact = []
    if data.get('email'):
        address = esc(data['email'])
        contact.append(
            f'<button class="copy-email" type="button" title="Copy email address" aria-label="Copy email address">'
            f'{MAIL}<span role="status">Email</span></button>'
            f'<input class="email-address" aria-label="Email address" value="{address}" readonly>'
        )
    if data.get('github'):
        contact.append(extern('GitHub', data['github'], icon=GITHUB))
    if data.get('scholar'):
        contact.append(extern('Google Scholar', data['scholar'],icon=CAP,css='scholar'))
    intro = ''.join(f'<p>{biography(t)}</p>' for t in data['bio'])
    name = esc(data['name'])
    if other := data.get('nameZh'):
        name += f'<span class="native" lang="zh-CN"><span aria-hidden="true"> | </span>{esc(other)}</span>'
    lead = f'''<section class="lead" id="profile" aria-label="Profile">
      {photo}<div class="identity"><h1>{name}</h1>
      <div class="links">{''.join(contact)}</div></div>
      <div class="intro">{intro}</div>
    </section>'''
    def block(label,items):
        return (f'<section class="block" id="{label.lower()}" aria-labelledby="{label.lower()}-title">'
                f'<div class="heading"><h2 id="{label.lower()}-title">{label}</h2></div>'
                +'\n'.join(items)+'</section>')
    title = data['name'] + (f'｜{other}' if other else '')
    page(paths['Home'],'Home',title,
         lead+block('Experience',map(event,data['experience']))+block('Publications',map(paper,data['publications'])),
         data['description'], dialogue=any(p.get('teaser') for p in data['publications']))

def postpath(post):
    return 'blog/'+post['slug']+'index.html'

def anchor(path, label, cls='', current=False, count=None):
    extra = ' aria-current="page"' if current else ''
    attr = f' class="{cls}"' if cls else ''
    suffix = f' <span>{count}</span>' if count is not None else ''
    return f'<a href="__ROOT__/{quote(path,safe="/+")}"{attr}{extra}>{esc(label)}{suffix}</a>'

def display_title(post):
    return notes['posts'].get(post['title'],{}).get('displayTitle',post['title'])

def archive(label,path,items,scope=None):
    filters = []
    for key in ('Blog','Learning','Life'):
        count = sum(key=='Blog' or category[p['cat']]==key for p in posts)
        filters.append(anchor(paths[key],'All posts' if key=='Blog' else key,
                              current=label==key and not scope, count=count))
    children = ''.join(f'<li>{link}</li>' for link in filters[1:])
    categories = ('<nav class="filters" aria-label="Blog categories">'
                  f'<ul><li>{filters[0]}<ul>{children}</ul></li></ul></nav>')
    rows = []
    year = None
    for p in items:
        when = datetime.fromisoformat(p['date'])
        if year != when.year:
            year = when.year
            rows.append(f'<h2 class="year" id="year-{year}">{year}</h2>')
        name = category[p['cat']]
        date = esc(p['date'])
        desc = notes['posts'].get(p['title'],{}).get('summary')
        summary = f'<p>{esc(desc)}</p>' if desc else ''
        link = anchor(postpath(p),display_title(p))
        tag = anchor(paths[name],name,'type') if label=='Blog' else ''
        rows.append(f'''<article class="post">
          <time datetime="{date}">{when:%b} {when.day}</time>
          <div class="outline" lang="zh-CN"><h3>{link}</h3>{summary}</div>
          {tag}</article>''')
    heading = label if not scope else 'Blog · '+scope
    title = 'Blog' if not scope else heading
    page(path,label,heading+' · '+data['name'],
         '<div class="archive"><div class="pagehead"><h1>'+esc(title)+'</h1>'+categories+'</div>'
         +'<div class="posts">'+'\n'.join(rows)+'</div></div>')

def neighbors(current):
    """Two chronological directions within the same category, newest posts sorted first."""
    name = category[current['cat']]
    entries = [p for p in posts if category[p['cat']]==name]
    index = entries.index(current)
    links = []
    for idx, rel, label in [(index+1,'prev','← Older in '+name),(index-1,'next','Newer in '+name+' →')]:
        if not 0 <= idx < len(entries):
            continue
        entry = entries[idx]
        url = quote(postpath(entry),safe='/+')
        links.append(f'<a href="__ROOT__/{url}" rel="{rel}"><span>{label}</span>'
                     f'<strong lang="zh-CN">{esc(display_title(entry))}</strong></a>')
    if not links:
        return ''
    return f'<nav class="ending" aria-label="More in {name}">' + ''.join(links) + '</nav>'

def article(p):
    name = category[p['cat']]
    details = notes['posts'].get(p['title'],{})
    body = p['body'].replace('href="#blog"','href="__ROOT__/blog/index.html"')
    # Link the first explicit mention of a companion post, keeping the writer's wording.
    for other in details.get('references',[]):
        post = next((item for item in posts if item['title']==other),None)
        if post is not None:
            body = body.replace(esc(other),anchor(postpath(post),other),1)
    # Retain the visible wording of the archived post's defunct code link.
    body = re.sub(r'<a [^>]*href="https://github\.com/goforitboy/Project-based-Team/tree/vision-1"[^>]*>(.*?)</a>',r'\1',body)
    # CJK line-breaking rules do not always cover the boundary after a MathML box.
    # Preserve the original characters inside one unbroken inline span.
    def math_phrase(match):
        equation, trailing = match.groups()
        return f'<span class="math-phrase">{equation}{trailing}</span>' if trailing else equation
    body = re.sub(r'([（【“《]?<math\b[^>]*\bdisplay="inline"[^>]*>.*?</math>)([），。！？：；、”】》]*)',
                  math_phrase,body,flags=re.S)
    headings = []
    def title(m):
        level,inner = m.groups()
        target = 'part'+str(len(headings))
        indent = {'2':'','3':'indent','4':'deeper'}[level]
        text = esc(unescape(re.sub('<[^>]+>','',inner)))
        headings.append(f'<a class="{indent}" href="#{target}">{text}</a>')
        return f'<h{level} id="{target}">{inner}</h{level}>'
    body = re.sub(r'<h([234])>(.*?)</h\1>',title,body,flags=re.S)
    gallery = details.get('sections')
    index = 0
    def illustration(m):
        nonlocal index
        index += 1
        src,old_alt = m.groups()
        label = notes['images'].get(source_names.get(src),unescape(old_alt))
        if gallery and str(index) in gallery:
            section = esc(gallery[str(index)])
            headings.append(f'<a href="#sheet-{index}"><span>{index:02d}</span> {section}</a>')
        return picture(src,label,number=index if gallery else None)
    body = re.sub(r'<img [^>]*src="(files/[^"]+)" alt="([^"]*)"[^>]*>',illustration,body)
    if '<img ' in body and index != body.count('<img '):
        raise ValueError('Unexpected illustration in '+p['title'])
    toc = ''
    if len(headings)>2:
        caption = '按主题翻看' if gallery else '文章目录'
        toc = ('<aside class="toc" lang="zh-CN"><details><summary>'+caption+'</summary>'
               '<div class="contents">'+''.join(headings)+'</div></details></aside>')
    back = anchor(paths[name],'← '+name,'back')
    date = datetime.fromisoformat(p['date'])
    date_html = f'<time datetime="{date:%Y-%m-%d}">{date:%b} {date.day}, {date.year}</time>'
    extra = ' photos' if gallery else ''
    layout = ' with-toc' if toc else ''
    text = (f'<article class="reading essay{layout}">'
            f'<header class="opening"><div class="sub">{back}{date_html}</div>'
            f'<h1 lang="zh-CN">{esc(display_title(p))}</h1></header>{toc}'
            f'<div class="article{extra}" lang="zh-CN">{body}</div>{neighbors(p)}</article>')
    page(postpath(p),name,display_title(p)+' · '+data['name'],text,details.get('summary'),dialogue=index>0)

CAP = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 9l10-5 10 5-10 5zM6 11v6q6 5 12 0v-6M22 9v7"/></svg>'
MAIL = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="4.5" width="20" height="15" rx="2"/><path d="m3 6 9 7 9-7"/></svg>'
GITHUB = '''<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 22v-3.5c-4.6 1.4-4.6-2.3-6-2.7M15 22v-4c0-1-.3-1.7-.9-2.1 3.1-.4 6.4-1.5 6.4-6.8 0-1.2-.4-2.3-1.4-3.6.4-1.2.4-2.5-.1-3.5-1.7 0-3.2.9-4.1 1.6-1.9-.5-3.9-.5-5.8 0C8.1 2.9 6.7 2 5 2c-.5 1-.5 2.3-.1 3.5C4 6.4 3.5 7.6 3.5 9.1c0 5.3 3.3 6.4 6.4 6.8-.6.4-.9 1.1-.9 2.1v1.3"/></svg>'''
# Build from scratch so removed posts and old assets cannot leak into a later release.
with TemporaryDirectory(dir=build) as tmp:
    staging = Path(tmp)/'site'
    homepage()
    output('blog/about/index.html', '<!doctype html><html lang="en"><meta charset="utf-8">'
           '<title>Haobo Zhang</title><meta http-equiv="refresh" content="0;url=../../index.html">'
           '<link rel="canonical" href="https://zhanghb3.github.io/">'
           '<a href="../../index.html">Haobo Zhang</a></html>')
    for key in ('Blog','Learning','Life'):
        archive(key,paths[key],[p for p in posts if key=='Blog' or category[p['cat']]==key])
    for scope in sorted({p['date'][:n] for p in posts for n in (0,4,7)}):
        archive('Blog','blog/archives/'+(scope.replace('-','/')+'/' if scope else '')+'index.html',
                [p for p in posts if p['date'].startswith(scope)],scope)
    for post in posts:
        article(post)
    for name in sorted(assets):
        target = staging/name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(asset_path(name), target)
    if destination.exists():
        destination.rename(Path(tmp)/'previous')
    staging.rename(destination)

if '--review' in sys.argv:
    from review import make_preview, make_personal_copy
    make_preview(destination, image_info)
    make_personal_copy(destination, data)
files = sorted(p for p in destination.rglob('*') if p.is_file())
if '--zip' in sys.argv:
    with ZipFile(build/'B版学术主页与博客预览.zip','w',ZIP_DEFLATED,compresslevel=3) as z:
        for path in files:
            z.write(path,'academic-b/'+path.relative_to(destination).as_posix())
print(len(posts),'posts,',len(files),'site files')
