"""Run from the site folder after building. The checks need only the Python standard library."""
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urlsplit
import hashlib
import json
import re
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT/'build/site'

def source(filename):
    return json.loads((ROOT/filename).read_text(encoding='utf-8'))

class StaticSite(unittest.TestCase):
    def test_imported_sources_not_rewritten(self):
        archive=source("source/metadata/tree.json")["tree"]
        count=0
        for entry in archive:
            src=ROOT/entry['path']
            if entry['type']!='blob' or not entry['path'].startswith('source/') or not src.is_file():
                continue
            content=src.read_bytes()
            sha = hashlib.sha1(b'blob '+str(len(content)).encode()+b'\0'+content).hexdigest()
            self.assertEqual(entry['sha'],sha,entry['path'])
            count+=1
        self.assertGreaterEqual(count,53)

    def test_syntax_styling_preserves_code_and_indentation(self):
        samples={'cs231n（1）':5,'数据库agent':10,'大二上项目总结':23}
        for title,total in samples.items():
            note=next(p for p in source('build/article-data.json') if p['title']==title)
            md=(ROOT/'source/_posts'/(title+'.md')).read_text(encoding='utf-8')
            expected=re.findall(r'^'+'```'+r'[^\n]*\n(.*?)^'+'```'+r'\s*$',md,re.M|re.S)
            published=SITE/'blog'/note['slug']/'index.html'
            snippets=re.findall(r'<pre\b[^>]*><code[^>]*>(.*?)</code></pre>',published.read_text(),re.S)
            self.assertEqual(len(expected),total,title)
            self.assertEqual(len(snippets),total,title)
            for code,sample in zip(snippets,expected):
                self.assertEqual(unescape(re.sub(r'<[^>]+>','',code)),sample,title)
            self.assertTrue(any('<span' in s for s in snippets),f'{title} lacks syntax highlighting')

    def test_all_photos_have_working_relative_high_res_links(self):
        journal=source('build/article-data.json')
        for note in journal:
            published=SITE/'blog'/note['slug']/'index.html'
            page=published.read_text(encoding='utf-8')
            imgs=re.findall('<img [^>]*src="([^"]+)"',page)
            self.assertEqual(len(imgs),note['body'].count('<img '))
            for ref in imgs:
                self.assertIn('href="'+ref+'"',page)
                self.assertTrue((published.parent/unquote(ref)).is_file(),ref)

    def test_release_omits_drafts_and_includes_every_linked_file(self):
        archive=ROOT/'build'/'B版学术主页与博客预览.zip'
        with zipfile.ZipFile(archive) as z:
            self.assertIsNone(z.testzip())
            paths={n.removeprefix('academic-b/') for n in z.namelist()}
            pages={n:z.read('academic-b/'+n).decode('utf-8') for n in paths if n.endswith('.html')}
            self.assertEqual(paths,{p.relative_to(SITE).as_posix() for p in SITE.rglob('*') if p.is_file()})
            self.assertIn('index.html',pages)
            self.assertIn('blog/index.html',pages)
            for path in paths:
                self.assertNotIn(Path(path).suffix,{'.py','.pdf','.md','.json','.docx','.cjs'})
                self.assertNotIn('source/',path)
                self.assertEqual(z.read('academic-b/'+path),(SITE/path).read_bytes(),path)
            for path,text in pages.items():
                for raw in re.findall(r'\b(?:href|src|srcset)="([^"]*)"',text):
                    link=urlsplit(unescape(raw))
                    if link.scheme or link.netloc: continue
                    file=((SITE/path).parent/unquote(link.path)).resolve().relative_to(SITE).as_posix() if link.path else path
                    self.assertIn(file,paths,f'{path}: {raw}')
                    if link.fragment:
                        self.assertIn('id="'+unquote(link.fragment)+'"',pages[file],f'{path}: {raw}')

if __name__=='__main__':
    unittest.main()
