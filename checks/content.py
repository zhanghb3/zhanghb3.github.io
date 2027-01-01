"""Exercise the next blog and profile update in a temporary directory."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

BASE = Path(__file__).resolve().parents[1]

class FutureChanges(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)/'site'
        self.posts=self.root/'source/_posts'
        self.assets=self.root/'source/images'
        for folder in (self.posts,self.assets,self.root/'scripts',self.root/'source/metadata',self.root/'build'):
            folder.mkdir(parents=True)
        for name in ('scripts/build.py','scripts/prepare_review.py','source/metadata/tree.json',
                     'source/profile.json','source/blog-details.json'):
            shutil.copyfile(BASE/name,self.root/name)
        shutil.copytree(BASE/'templates',self.root/'templates')
        shutil.copytree(BASE/'assets',self.root/'assets',ignore=shutil.ignore_patterns('previews'))
        self.write('source/metadata/article-map.json',{'posts':[], 'images':{}})

    def read(self,name):
        return json.loads((self.root/name).read_text())

    def write(self,name,value):
        (self.root/name).write_text(json.dumps(value,ensure_ascii=False))

    def article(self,title,body,cat='Notes'):
        (self.posts/(title+'.md')).write_text('---\ntitle: '+title+'\ndate: 2026/08/09\ncategories: '+cat+'\n---\n'+body+'\n')

    def build(self,script='prepare_review.py'):
        result=subprocess.run([sys.executable,str(self.root/'scripts'/script)],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr[-650:])

    def test_new_post_keeps_old_photo_at_the_same_address(self):
        for title in ('B','A'):
            shutil.copyfile(BASE/'assets/files/beihang.jpg', self.assets/(title+'.jpg'))
            self.article(title,'<img src="{% site_url /images/'+title+'.jpg %}" alt="A logo">')
            self.build()
            photos=self.read('source/metadata/article-map.json')['images']
            if title=='B': original=photos['B.jpg']
        self.assertEqual(photos['B.jpg'],original)
        self.assertNotEqual(photos['A.jpg'],photos['B.jpg'])

    def test_ordinary_markdown_images_accept_spaces_and_unicode(self):
        shutil.copyfile(BASE/'assets/files/beihang.jpg',self.assets/'照片 1.jpg')
        self.article('Photo','![图一](<../images/照片 1.jpg>)\n\n![图二](</images/照片 1.jpg>)','Life')
        self.build()
        text=self.read('build/article-data.json')[0]['body']
        self.assertIn('alt="图一"',text)
        self.assertIn('alt="图二"',text)
        photos=self.read('source/metadata/article-map.json')['images']
        self.assertEqual(len(photos),1)
        self.assertEqual(text.count('src="files/'+photos['照片 1.jpg']+'"'),2)

    def test_material_inside_code_examples_is_not_interpreted_as_math_or_images(self):
        code=r's = "\(\alpha\)"; cost = "$$x$$"; tag = "<img>"'
        self.article('Formula','~~~text\n'+code+'\n~~~\n\n'+r'\(\alpha\)'+'\n\n$$\nx\n$$')
        self.build()
        text=self.read('build/article-data.json')[0]['body']
        self.assertEqual(text.count('<math '),2)
        self.assertIn(r'\(\alpha\)',text)
        self.assertIn('$$x$$',text)
        self.assertIn('&lt;img&gt;',text)

    def test_existing_article_typography(self):
        old=json.loads((BASE/'build/article-data.json').read_text())
        for article in old:
            text=article['body']
            titles=re.findall(r'<h([2-6])>',text)
            if titles:
                self.assertEqual(titles[0],'2',article['title'])
            self.assertNotRegex(text,r'<(?:ol|ul)>\s*<li>1\.[^\d]',article['title'])
            self.assertNotIn('**不依赖任何单一输入维度**',text)
        self.assertIn('<strong>不依赖任何单一输入维度</strong>',next(x['body'] for x in old if x['title']=='cs231n（1）'))

    def test_portrait_can_reuse_the_position_from_the_local_preview(self):
        profile=self.read('source/profile.json')
        profile.update(bio=['Portrait test.'],portrait='files/portrait.jpg',portraitFocus=[20,64],experience=[],publications=[])
        shutil.copyfile(BASE/'assets/files/beihang.jpg',self.root/'assets/files/portrait.jpg')
        self.write('source/profile.json',profile)
        self.write('build/article-data.json',[])
        self.build('build.py')
        home=(self.root/'build/site/index.html').read_text()
        self.assertIn('object-position:20% 64%',home)
        self.assertNotIn('class="photo plate"',home)
        profile['portraitFocus']=[0,130]
        self.write('source/profile.json',profile)
        result=subprocess.run([sys.executable,str(self.root/'scripts/build.py')],capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn('portraitFocus',result.stderr)


    def test_all_papers_and_only_available_resources_are_linked(self):
        profile=self.read('source/profile.json')
        profile.update(bio=['A short profile.'],portrait=None,experience=[
            {'place':'Institute','role':'Intern','start':'2024-01','end':'2024-04'}],
            publications=[
            {'title':'Paper one','links':{'Paper':'https://example.org/paper'},'authors':'A, '+profile['name']+'*, B'},
            {'title':'Paper two','links':{'Code':'https://example.org/code','Project':'https://example.org/project'}}
        ])
        self.write('source/profile.json',profile)
        self.write('build/article-data.json',[])
        self.build('build.py')
        home=(self.root/'build/site/index.html').read_text()
        self.assertEqual(home.count('class="paper"'),2)
        self.assertIn('<strong>'+profile['name']+'</strong>*',home)
        self.assertEqual(home.count('https://example.org/'),3)
        self.assertNotIn('class="paper-art"',home)
        self.assertIn('Jan 2024 – Apr 2024',re.sub(r'<[^>]+>','',home))

if __name__=='__main__':
    unittest.main()
