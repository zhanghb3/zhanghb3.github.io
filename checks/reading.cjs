// Browser checks for the static site. Run from the project folder with Playwright installed.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const browsers=require('playwright')
const serve=require('./serve.cjs')
const root=path.resolve(__dirname,'..')
const posts=JSON.parse(fs.readFileSync(path.join(root,'source/metadata/article-map.json'))).posts
const address=title=>'blog/'+posts.find(p=>p.title===title).slug
const files=process.env.OFFLINE==='1'
const host=process.env.PREVIEW_ROOT || path.join(root,'build/site')
const engine=process.argv[2] || 'chromium'
const failure=[]
const errs=[]
let count=0
async function check(name,run) {
  if (process.env.CASE && !name.includes(process.env.CASE)) return
  try {await run();count++;console.log('PASS',name)}
  catch(e) {failure.push(name);console.error('FAIL',name,e.message.slice(0,520))}
}
async function test(){
 const browser=await browsers[engine].launch({headless:true,...(engine==='chromium' && process.env.CHANNEL ? {channel:process.env.CHANNEL} : {})})
 const server=files||process.env.PREVIEW_URL?null:await serve(host)
 const base=files?pathToFileURL(host+'/').href:(process.env.PREVIEW_URL||server.url)
 console.log(engine,files?'file':'http')
 try {
  const p=await browser.newPage({viewport:{width:1280,height:820},hasTouch:true})
  p.setDefaultTimeout(12000)
  p.on('pageerror',err=>errs.push(err.message))
  p.on('response',res=>{if(res.status()>=400)errs.push(res.status()+' '+res.url())})
  const visit=async (url='',w=1280,h=820)=>{
    await p.setViewportSize({width:w,height:h})
    await p.goto(base+url+(files?'index.html':''))
    await p.evaluate(()=>document.fonts.ready)
  }
  const settle=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))
  const active=()=>p.locator('#primary [aria-current]').getAttribute('data-target')
  const position=selector=>p.locator(selector).evaluate(n=>n.getBoundingClientRect().top)
  await check('Entry motion is staggered and skips bookmarks and reduced motion',async()=>{
    const q=await browser.newPage({reducedMotion:'no-preference'})
    const home=base+(files?'index.html':'')
    const motion=()=>q.evaluate(()=>['.photo','.identity','.intro p','#experience','#publications'].map(s=>{
      const style=getComputedStyle(document.querySelector(s))
      return {name:style.animationName,delay:parseFloat(style.animationDelay)}
    }))
    try{
      await q.goto(home)
      const steps=await motion()
      assert(steps.every((step,i)=>step.name==='arrive' && (!i || step.delay>steps[i-1].delay)))
      await q.goto(home+'?bookmark=1#experience')
      assert((await motion()).every(step=>step.name==='none'))
      await q.emulateMedia({reducedMotion:'reduce'})
      await q.goto(home)
      assert((await motion()).every(step=>step.name==='none'))
    }finally{await q.close()}
  })
  await check('Profile and three experience logos render with links in every layout',async()=>{
    await visit()
    assert.equal(await p.title(),'Haobo Zhang｜张皓博')
    assert.equal(await p.locator('.identity h1').textContent(),'Haobo Zhang | 张皓博')
    assert.deepEqual(await p.locator('.event h3 .institution').allTextContents(),['Beihang University','Spatial Intelligence Lab','Litchi'])
    const lab=await p.locator('.event').nth(1).textContent()
    assert(lab.includes('College of AI, Tsinghua University') && lab.includes('Research Intern'))
    assert((await p.locator('.event').nth(2).textContent()).includes('Research Intern'))
    const bio=await p.locator('.intro').innerText()
    assert(bio.includes('learning from') && bio.includes('My vision') && !bio.includes('I want'))
    assert(bio.includes('in the Spatial Intelligence Lab at the College of AI (CAI), Tsinghua University.'))
    assert(bio.trim().endsWith('My vision is to bring embodied AGI into every home for the benefit of all humanity.'))
    assert.equal(await p.locator('.event').count(),3)
    await p.locator('.identity').waitFor()
    const expectedPhoto=JSON.parse(fs.readFileSync(path.join(root,'source/profile.json'))).portrait
    if(expectedPhoto) {
      assert.equal(await p.locator('.photo img').count(),1)
      const image=p.locator('.photo img')
      assert.equal(await image.getAttribute('src'),expectedPhoto)
      await image.evaluate(i=>i.decode())
      for(const width of [320,390,768,860,1280]){
        await p.setViewportSize({width,height:820})
        const cut=await image.evaluate(i=>Math.abs(i.clientWidth/i.clientHeight-i.naturalWidth/i.naturalHeight))
        assert(cut<.035,'Unexpected crop at '+width+'px')
      }
    }
    await p.locator('.logo img').evaluateAll(imgs=>Promise.all(imgs.map(x=>x.decode())))
    assert.equal(await p.locator('.logo img').evaluateAll(imgs=>imgs.filter(x=>x.clientWidth>0&&x.naturalWidth>0).length),3)
    assert.equal(await p.locator('.copy-email').innerText(),'Email')
    assert.equal(await p.locator('.links a[href^="mailto:"]').count(),0)
    for(const [label,url] of [['Beihang University','https://ev.buaa.edu.cn/'],['Spatial Intelligence Lab','https://github.com/THUSI-Lab'],['College of AI (CAI), Tsinghua University','https://collegeai.tsinghua.edu.cn/']]){
      const link=p.getByRole('link',{name:label,exact:true}).and(p.locator('.intro strong a'))
      assert.equal(await link.getAttribute('href'),url)
      assert.equal(await link.getAttribute('target'),'_blank')
      assert.equal(await p.locator('.event a[href="'+url+'"]').count(),1)
    }
    const litchi=p.locator('.intro strong a').filter({hasText:/^Litchi$/})
    assert.equal(await litchi.getAttribute('href'),await p.locator('.event .institution').filter({hasText:/^Litchi$/}).getAttribute('href'))
    assert.equal(await litchi.getAttribute('target'),'_blank')
    const mentor=p.locator('.event').nth(1).locator('.advisor')
    assert.deepEqual(await mentor.locator('span').allTextContents(),['Research Intern','Mentored by Prof. Yiming Li'])
    assert.equal(new URL(await mentor.locator('a').getAttribute('href')).host,'collegeai.tsinghua.edu.cn')
    assert.equal(await p.locator('.event').nth(2).locator('.advisor').count(),0)
    assert(await p.locator('.intro p').evaluateAll(ps=>ps.every(n=>getComputedStyle(n).textAlign==='justify')))
    assert(await p.evaluate(()=>document.querySelector('#experience').offsetTop<document.querySelector('#publications').offsetTop))
    for (const w of [320,360,375,390,430,480,600,650,651,768,820,830,831,850,920,999,1000,1001,1024,1280,1520,1920]){
      await p.setViewportSize({width:w,height:820})
      const dim=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,
        document.querySelector('.bar').scrollWidth-document.querySelector('.bar').clientWidth,
        [...document.querySelectorAll('.event')].filter(n=>n.scrollWidth>n.clientWidth+1).length])
      assert(dim.every(v=>v<=1),'overflow at '+w+' '+dim)
    }
  })
  await check('Profile contacts and SHARE-0 credits work with and without a server',async()=>{
    await visit()
    const config=JSON.parse(fs.readFileSync(path.join(root,'source/profile.json')))
    const paper=config.publications[0]
    assert.equal(await p.locator('.links a[href="'+config.github+'"]').count(),1)
    assert.equal(await p.locator('.links .scholar').count(),0)
    assert.equal(await p.locator('a[href*="new_profile"]').count(),0)
    assert.equal(await p.locator('.links .email-address').inputValue(),config.email)
    assert.equal(await p.locator('.event .role').filter({hasText:/robotics and dexterous manipulation/i}).count(),2)
    assert.equal(await p.locator('.venue').textContent(),'arXiv')
    assert.deepEqual(await p.locator('.resources a').allTextContents(),Object.keys(paper.links).filter(k=>paper.links[k]))
    assert.deepEqual(await p.locator('.resources .pending[aria-disabled="true"]').allTextContents(),Object.keys(paper.links).filter(k=>!paper.links[k]))
    for (const width of [1280,390,320]){
      await p.setViewportSize({width,height:850})
      assert.equal(await p.locator('.byline details').count(),0)
      const authors=p.locator('.author-list .author')
      assert.deepEqual(await authors.allTextContents(),paper.authors.map(a=>a.name+a.mark))
      assert.equal(await authors.locator('strong').textContent(),config.name)
      assert.equal(await p.locator('.author-list .author:visible').count(),paper.authors.length)
      const venue=await p.locator('.venue').boundingBox()
      const resources=await p.locator('.resources').boundingBox()
      assert(resources.y >= venue.y + venue.height)
      assert.deepEqual(await p.locator('.resources > *').allTextContents(),['Paper','Project','Code','Model'])
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
  })
  await check('Profile email copies without navigation and stays selectable when blocked',async()=>{
    await visit('',390,820)
    const url=p.url(),button=p.locator('.copy-email'),field=p.locator('.email-address')
    const email=JSON.parse(fs.readFileSync(path.join(root,'source/profile.json'))).email
    await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
      value:{writeText:async text=>{window.copiedEmail=text}}}))
    await button.click()
    assert.equal(await p.evaluate(()=>window.copiedEmail),email)
    assert.equal(await button.innerText(),'Copied!')
    assert.equal(p.url(),url)
    await p.waitForFunction(()=>document.querySelector('.copy-email').innerText==='Email')
    await p.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw new Error('Blocked')}})
    await button.press('Enter')
    await field.waitFor()
    assert.equal(await field.evaluate(n=>n.value.slice(n.selectionStart,n.selectionEnd)),email)
    assert.equal(p.url(),url)
    await field.press('Tab')
    assert(await button.isVisible())
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  })
  await check('Local typefaces load without duplicate or failed requests',async()=>{
    const failures=[]
    const onFailure=r=>{if (r.url().includes('.woff2'))failures.push(r.url())}
    p.on('requestfailed',onFailure)
    try{
      await visit('',320,720)
      const result=await p.evaluate(()=>{
        const loaded=[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family.replaceAll('"',''))
        const urls=performance.getEntriesByType('resource').filter(x=>x.name.includes('.woff2')).map(x=>x.name)
        return {loaded,urls}
      })
      for (const face of ['Newsreader','Source Sans 3']) assert(result.loaded.includes(face),'Font missing: '+face)
      assert.deepEqual(failures,[],'Font request failed when opening the preview')
      assert.equal(new Set(result.urls).size,result.urls.length,'Fonts fetched more than once')
      assert(await p.evaluate(()=>document.querySelector('.top').offsetHeight<69),'Unexpected second line')
    }finally{p.off('requestfailed',onFailure)}
  })
  await check('Only Home and Blog remain in the header across screen sizes',async()=>{
    await visit()
    assert.deepEqual(await p.locator('#primary a').allTextContents(),['Home','Blog'])
    for(const w of [280,320,360,375,390,480,700,759,760,768,810,820,830,831,1200]){
      await p.setViewportSize({width:w,height:900})
      const ok=await p.evaluate(()=>{
        const boxes=[...document.querySelectorAll('.brand,#primary a,#theme')].map(a=>a.getBoundingClientRect())
        return boxes.every((b,i)=>b.width>0 && b.height>0 && b.right<=innerWidth
          && (!i || (Math.abs(b.y+b.height/2-(boxes[0].top+boxes[0].height/2))<6 && b.left-boxes[i-1].right>=5)))
      })
      assert(ok,w+'px: navigation hidden, wrapped or crowded')
    }
  })
  await check('Site navigation scrolls away and returns at the top',async()=>{
    for(const url of ['', 'blog/', address('概率论')]){
      for(const width of [390,1280]){
        await visit(url,width,700)
        const bar=p.locator('.top')
        assert.equal(await bar.evaluate(n=>getComputedStyle(n).borderBottomWidth),'0px')
        assert.equal(await p.locator('#primary [aria-current]').evaluate(n=>getComputedStyle(n,'::after').content),'none')
        await p.evaluate(()=>scrollTo(0,250))
        await settle()
        assert(await bar.evaluate(n=>n.getBoundingClientRect().bottom<=0),'Header still visible on '+url)
        await p.evaluate(()=>scrollTo(0,0))
        await settle()
        assert.equal(await position('.top'),0)
      }
    }
  })
  await check('Home stays selected at Experience and Publications, including old bookmarks',async()=>{
    await visit('',390,844)
    for(const section of ['experience','publications','all']){
      await p.evaluate(id=>{location.hash=id},section)
      await settle()
      assert.equal(await active(),'home')
      const offset=await position(section==='all'?'#publications':'#'+section)
      assert(offset>=-1 && offset<700,'Section outside view')
      await p.locator('#primary [data-target="home"]').click()
      await settle()
      assert.equal(await p.evaluate(()=>scrollY),0)
    }
  })
  await check('Blog offers Learning and Life filters, and highlights Blog on posts',async()=>{
    await visit('',375,840)
    await p.locator('#primary [data-target="blog"]').click()
    for(const [name,count] of [['Learning',7],['Life',2],['All posts',9]]){
      assert.equal(await p.locator('.pagehead h1').innerText(),'Blog')
      assert.equal(await p.locator('.pagehead p').count(),0)
      assert.deepEqual(await p.locator('.filters li li a').allTextContents(),['Learning 7','Life 2'])
      const filters=p.locator('.filters a')
      assert.deepEqual(await filters.evaluateAll(ls=>ls.map(a=>a.firstChild.textContent.trim())),['All posts','Learning','Life'])
      await filters.filter({hasText:name}).click()
      assert.equal(await active(),'blog')
      assert.equal(await p.locator('.post').count(),count)
      assert.equal(await p.locator('.pagehead h1').innerText(),'Blog')
      assert.equal(await p.locator('.pagehead p').count(),0)
      assert.equal(await p.locator('.filters li li').count(),2)
      assert((await p.locator('.filters a[aria-current]').innerText()).includes(name))
      await p.locator('.post h3 a').first().click()
      assert.equal(await active(),'blog')
      assert.deepEqual(await p.locator('#primary a:visible').allTextContents(),['Home','Blog'])
      await p.locator('#primary [data-target="blog"]').click()
    }
  })
  await check('Theme links keep matching emphasis and contacts across pages',async()=>{
    const q=await browser.newPage({reducedMotion:'reduce'})
    try{
      for(const mode of ['dark','light']){
        await q.goto(base+(files?'index.html':'')+'?theme='+mode)
        const colors=await q.evaluate(()=>[...document.querySelectorAll('.intro strong,.intro strong a,.links a,.copy-email,.links svg')].map(el=>getComputedStyle(el).color))
        assert.equal(new Set(colors).size,1)
        const outside=await q.evaluate(()=>[...document.querySelectorAll('.intro p,.institution,.advisor a,.paper h3,.authors strong,.resources,#primary a')].map(el=>getComputedStyle(el).color))
        assert(!outside.includes(colors[0]),'Unexpected emphasis outside the profile or arXiv badge')
        assert.equal(await q.locator('.venue.arxiv').first().evaluate(el=>getComputedStyle(el).color),colors[0])
        assert.equal(await q.locator('.intro a').first().evaluate(el=>getComputedStyle(el).textDecorationLine),'none')
        await q.locator('#primary [data-target=blog]').click()
        assert.notEqual(await q.locator('.post h3 a').first().evaluate(el=>getComputedStyle(el).color),colors[0])
        assert.equal(await q.locator('#theme').getAttribute('aria-pressed'),String(mode==='dark'))
      }
    }finally{await q.close()}
  })
  await check('Learning article can change theme and navigate to Life and back',async()=>{
    await visit()
    await p.locator('#primary [data-target="blog"]').click()
    await p.locator('.filters a').filter({hasText:'Learning'}).click()
    assert.equal(await p.locator('.post').count(),7)
    await p.locator('.post h3 a').nth(1).click()
    assert(decodeURI(p.url()).includes('/ai agent+vla+rl+slam/'))
    await p.locator('#theme').click()
    const state=await p.locator('#theme').getAttribute('aria-pressed')
    await p.locator('#primary [data-target="blog"]').click()
    await p.locator('.filters a').filter({hasText:'Life'}).click()
    assert.equal(await p.locator('#theme').getAttribute('aria-pressed'),state)
    assert.equal(await p.locator('.post').count(),2)
    await p.locator('.post h3 a').nth(1).click()
    await p.locator('.article a').filter({hasText:'博客'}).click()
    assert.equal(await p.locator('.post').count(),9)
    await p.locator('#theme').click()
  })
  await check('Direct publication preview uses the small asset and opens the full figure',async()=>{
    await visit('',375,812)
    const preview=p.locator('.teaser')
    await preview.evaluate(n=>n.decode())
    assert((await preview.evaluate(n=>n.naturalWidth))<1920)
    await p.locator('.paper .expand').press('Enter')
    await p.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth===1920)
    assert(!await p.locator('.paging').isVisible())
    assert(!await p.locator('.viewer-description').isVisible())
    assert.equal(await p.locator('.viewport img').getAttribute('alt'),await preview.getAttribute('alt'))
    const getWidth=()=>p.locator('.viewport img').evaluate(n=>n.getBoundingClientRect().width)
    const before=await getWidth()
    await p.locator('.magnify').click()
    assert((await getWidth())>before)
    await p.locator('.magnify').click()
    assert(Math.abs((await getWidth())-before)<1)
    await p.keyboard.press('Escape')
    await p.locator('dialog').waitFor({state:'hidden'})
    assert(await p.locator('.paper .expand').evaluate(n=>n===document.activeElement))
  })
  await check('The first project link and its illustrations stay within the blog',async()=>{
    await visit()
    await p.locator('#primary [data-target="blog"]').click()
    await p.locator('.filters a').filter({hasText:'Learning'}).click()
    await p.getByRole('link',{name:/大二上项目总结/}).first().click()
    assert((await p.locator('h1').textContent()).includes('大二上项目总结'))
    assert.equal(await p.locator('.article img').count(),4)
    assert.equal(await p.locator('.article a[href*="goforitboy/Project-based-Team"]').count(),0)
  })
  await check('Notebook table of contents opens a sheet and the viewer follows each turn',async()=>{
    await visit(address('概率论'),390,844)
    assert.equal(await p.locator('.photos .expand').count(),25)
    await p.locator('summary').click()
    await p.locator('.contents a[href="#sheet-12"]').click()
    await settle()
    assert(!await p.locator('details').evaluate(n=>n.open))
    const gap=await position('#sheet-12')
    assert(gap>=-2 && gap<65,'target offset '+gap)
    await p.locator('#sheet-12').click()
    const counter=p.locator('.counter')
    assert.equal(await counter.textContent(),'12 / 25')
    await p.keyboard.press('ArrowRight')
    assert.equal(await counter.textContent(),'13 / 25')
    await p.locator('.previous').click()
    await p.locator('.previous').click()
    assert.equal(await counter.textContent(),'11 / 25')
    await p.locator('dialog[open]:not(.loading)').waitFor()
    assert((await p.locator('.viewer-description').textContent()).includes('条件期望'))
    assert((await p.locator('.viewport img').getAttribute('src')).includes('post-30.jpg'))
    await p.locator('.dismiss').click()
    await p.locator('#sheet-25').click()
    assert(await p.locator('.next').isDisabled())
    await p.keyboard.press('Escape')
  })
  await check('Narrow code blocks, tables and formulae expose any horizontal scroll to the keyboard',async()=>{
    for(const title of ['cs231n（1）','大二上项目总结','数据库agent','Agentic AI']){
      await visit(address(title),360,780)
      const bad=await p.evaluate(()=>[...document.querySelectorAll('pre,.table-scroll,.displaymath')].filter(n=>n.scrollWidth>n.clientWidth+1&&n.tabIndex<0).map(n=>n.tagName))
      assert.equal(bad.length,0,title+' has '+bad.length+' unreachable items')
    }
  })
  await check('Code is readable without horizontal scrolling when wrapping is enabled',async()=>{
    await visit(address('cs231n（1）'),375,800)
    const pre=p.locator('pre').first()
    const before=await pre.textContent()
    assert((await p.getByRole('button',{name:'自动换行'}).count())>0,'No wrapping control')
    if(await pre.evaluate(n=>n.scrollWidth>n.clientWidth+1)) await p.getByRole('button',{name:'自动换行'}).first().click()
    assert(await pre.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
    assert.equal(before,await pre.textContent())
  })
  await check('Blog is one tap away on a phone without opening a menu',async()=>{
    await visit('',390,844)
    const blogLink=p.getByRole('banner').getByRole('link',{name:'Blog',exact:true})
    assert.equal(await blogLink.count(),1,'No visible Blog link on the mobile bar')
    assert.equal(await p.locator('#menu').count(),0)
    const dest=await blogLink.evaluate(a=>a.href)
    await Promise.all([p.waitForURL(dest),blogLink.tap()])
    assert.equal(await p.locator('.post').count(),9)
    assert.equal(await p.locator('.filters a[aria-current]').count(),1)
    await p.locator('.brand').click()
    assert.equal(await p.locator('h1').textContent(),'Haobo Zhang | 张皓博')
  })
  await check('Without JavaScript, mobile navigation and original artwork work without dead buttons',async()=>{
    const q=await browser.newPage({viewport:{width:375,height:812},javaScriptEnabled:false})
    try {
      await q.goto(base+(files?'index.html':''))
      assert.equal(await q.locator('header button:visible').count(),0,'Inactive header button')
      assert.equal(await q.locator('#primary a:visible').count(),2)
      assert((await q.locator('.paper-art .expand').getAttribute('href')).endsWith('share-0-teaser.png'))
      await q.locator('#primary [data-target="blog"]').click()
      await q.locator('.filters a').filter({hasText:'Life'}).click()
      assert.equal(await q.locator('.post').count(),2)
    } finally {await q.close()}
  })
  await check('Closing the notebook after turning pages returns to the page being read',async()=>{
    await visit(address('概率论'),390,820)
    const last=p.locator('#sheet-14')
    await p.locator('#sheet-11').press('Enter')
    for(let i=0;i<3;i++)await p.keyboard.press('ArrowRight')
    assert.equal(await p.locator('.counter').textContent(),'14 / 25')
    await p.keyboard.press('Escape')
    await p.locator('dialog').waitFor({state:'hidden'})
    await settle()
    assert(await last.evaluate(n=>n===document.activeElement),'Keyboard focus was lost after paging')
    assert(await last.evaluate(n=>n.getBoundingClientRect().top>=document.querySelector('.toc summary').getBoundingClientRect().bottom&&n.getBoundingClientRect().top<=innerHeight*.65),'Wrong page is visible')
  })
  await check('A long desktop outline keeps the current heading within its own scroll area',async()=>{
    await visit(address('大二上项目总结'),1160,620)
    await p.locator('#part18').evaluate(n=>n.scrollIntoView())
    await settle()
    const row=p.locator('.contents a[aria-current="location"]')
    assert.equal(await row.count(),1)
    assert.equal(await row.getAttribute('href'),'#part18')
    assert(await row.evaluate(n=>{
      const area=n.parentElement.getBoundingClientRect(), box=n.getBoundingClientRect()
      return box.bottom<=area.bottom+1&&box.top>=area.top-1
    }),'Selected chapter is below the visible outline')
  })
  await check('Mobile readers can jump to any section without scrolling all the way back',async()=>{
    await visit(address('大二上项目总结'),375,780)
    const summary=p.locator('.toc summary')
    await p.locator('#part18').evaluate(n=>n.scrollIntoView())
    await settle()
    const offset=await position('.toc summary')
    assert(offset>=-1&&offset<30,'Menu disappeared at a lower chapter')
    await summary.click()
    assert(await p.locator('.toc details').evaluate(n=>n.open))
    await p.keyboard.press('Escape')
    assert(await p.locator('.toc details').evaluate(n=>!n.open))
    await summary.click()
    await p.locator('.contents [href="#part2"]').click()
    await settle()
    const gap=await p.evaluate(()=>document.querySelector('#part2').getBoundingClientRect().top-document.querySelector('.toc summary').getBoundingClientRect().bottom)
    assert(gap>=0 && gap<48,'Chapter under mobile bar: '+gap)
    assert.equal(await p.locator('.contents a[aria-current]').getAttribute('href'),'#part2')
    await summary.click()
    await p.locator('#primary a').first().focus()
    assert(await p.locator('.toc details').evaluate(n=>!n.open))
    await p.keyboard.press('Escape')
  })
  await check('Display titles keep old addresses and direct references connect the original posts',async()=>{
    await visit('blog/',390,844)
    const list=p.getByRole('link',{name:'AI Agent + VLA + RL + SLAM',exact:true})
    assert.equal(await list.count(),1,'Unformatted article title')
    assert(decodeURI(await list.evaluate(n=>n.href)).includes('/ai agent+vla+rl+slam/'))
    await visit(address('2025总结'))
    const articleLink=p.locator('.article a').filter({hasText:'大二上项目总结'})
    assert.equal(await articleLink.count(),1)
    await articleLink.click()
    assert.equal(await p.locator('h1').innerText(),'大二上项目总结')
    await visit(address('Agentic AI'))
    const databaseLink=p.locator('.article a').filter({hasText:/数据库\s*agent/i})
    assert.equal(await databaseLink.count(),1)
    await databaseLink.click()
    assert.equal(await p.locator('h1').innerText(),'数据库 Agent')
  })
  await check('Reading layout keeps inline formulas with their closing punctuation',async()=>{
    await visit(address('cs231n（1）'),390,844)
    for(const w of [390,320,360,414,650,930,1200]){
      await p.setViewportSize({width:w,height:844})
      const bad=await p.evaluate(()=>{
        const separated=[]
        for (const formula of document.querySelectorAll('math[display="inline"]')) {
          const tail=formula.nextSibling
          if(!tail||tail.nodeType!==Node.TEXT_NODE || !/^[），。、！：；？]/.test(tail.data))continue
          const range=document.createRange()
          range.setStart(tail,0);range.setEnd(tail,1)
          const a=formula.getBoundingClientRect(),b=range.getBoundingClientRect()
          if(b.left<a.left-2 || b.top>a.bottom+1)separated.push(formula.textContent.slice(0,16)+' '+tail.data[0])
        }
        return separated
      })
      assert.equal(bad.length,0,'Separated punctuation at '+w+' px: '+bad.join(' / '))
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Formula widened the document at '+w+' px')
    }
  })
  await check('Reading layout shows the mobile section label only once its heading scrolls away',async()=>{
    await visit(address('cs231n（1）'),390,780)
    const h=p.locator('#part7'),track=p.locator('.toc .chapter')
    await h.evaluate(n=>n.scrollIntoView())
    await settle()
    const text=await h.textContent()
    const echoed=()=>track.evaluate(n=>n.offsetWidth>0&&getComputedStyle(n).visibility==='visible'?n.textContent:'')
    assert.notEqual(await echoed(),text,'Heading repeated in the sticky bar')
    await p.evaluate(()=>scrollBy(0,90))
    await settle()
    assert.equal(await echoed(),text,'Context lost when heading was scrolled away')
    assert.equal(await p.locator('.contents [aria-current]').getAttribute('href'),'#part7')
  })
  await check('Reading layout opens a shared notebook page below the sticky controls',async()=>{
    for (const w of [375,900,1310]) {
      await p.setViewportSize({width:w,height:780})
      await p.goto(base+address('概率论')+(files?'index.html':'')+'#sheet-11')
      await p.evaluate(()=>document.fonts.ready)
      await p.locator('#sheet-11 img').evaluate(im=>im.decode())
      await settle()
      const top=await p.locator('#sheet-11').evaluate(n=>{
        const y=innerWidth<=1000?document.querySelector('.toc summary').getBoundingClientRect().bottom:0
        return n.getBoundingClientRect().top-y
      })
      assert(top>=-1 && top<=48,'Incorrect landing position '+top+' px at '+w+' px')
      assert.equal(await p.locator('.contents [aria-current]').getAttribute('href'),'#sheet-9')
    }
  })
  await check('Each post connects to its neighbors within the same category',async()=>{
    for(const current of posts){
      await visit('blog/'+current.slug,375,740)
      const name=current.cat==='Life'?'Life':'Learning'
      const group=posts.filter(item=>(item.cat==='Life'?'Life':'Learning')===name)
      const index=group.indexOf(current)
      const related=p.locator('.ending a[rel]')
      assert.equal(await related.count(),(index>0?1:0)+(index+1<group.length?1:0),current.title)
      for(const [offset,rel] of [[1,'prev'],[-1,'next']]){
        const sibling=group[index+offset]
        if(!sibling)continue
        const link=p.locator('.ending a[rel="'+rel+'"]')
        assert(decodeURI(await link.evaluate(n=>n.href)).includes('/blog/'+sibling.slug),current.title)
        assert((await link.textContent()).includes(name),name+' label is missing')
        assert((await link.locator('[lang=zh-CN]').innerText()).length>2)
      }
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Footer overflow')
    }
    await visit(address('2025总结'))
    await p.locator('.ending [rel="next"]').click()
    assert.equal(await p.locator('h1').innerText(),'本科应该如何学习（期末周有感）')
    await p.locator('.ending [rel="prev"]').click()
    assert.equal(await p.locator('h1').innerText(),'2025 总结')
  })
  await check('Video links keep their original destinations without sharing IDs',async()=>{
    for(const [title,domain,video] of [['大二上项目总结','bilibili.com','BV1N2raBiE8g'],['本科应该如何学习（期末周有感）','youtu.be','vq5WhoPCWQ8']]){
      await visit(address(title))
      const url=new URL(await p.locator('.article a[href*="'+domain+'"]').evaluate(a=>a.href))
      assert(url.pathname.includes(video),'Missing video ID')
      assert(!url.searchParams.has('si')&&!url.searchParams.has('vd_source'),'Found a personal sharing ID')
    }
  })
  if (!files) await check('Late illustrations keep their space in long notes and personal essays',async()=>{
    for(const [name,width] of [['cs231n（1）',390],['2025总结',1340],['大二上项目总结',1080],['概率论',360]]){
      const q=await browser.newPage({viewport:{width,height:812}})
      let release
      const images=new Promise(r=>{release=r})
      await q.route(/\.(jpg|jpeg|png|webp)$/i,async route=>{
        await images
        await route.continue()
      })
      const layout=()=>q.evaluate(()=>{
        const rect=n=>n.getBoundingClientRect()
        return [...document.querySelectorAll('.article .expand img')].flatMap(img=>[rect(img).width,rect(img).height]).concat(rect(document.querySelector('.ending')).y)
      })
      try{
        await q.goto(base+address(name),{waitUntil:'domcontentloaded'})
        await q.evaluate(()=>document.fonts.ready)
        const placeholder=await layout()
        release()
        await q.locator('.article img').evaluateAll(images=>Promise.all(images.map(im=>{im.loading='eager';return im.decode()})))
        const loaded=await layout()
        assert(loaded.length>1 && loaded.every(n=>n>0),name+' empty image')
        for(let i=0;i<loaded.length;i++)assert(Math.abs(loaded[i]-placeholder[i])<3,name+' moved at '+width+' px by '+(loaded[i]-placeholder[i]))
      }finally{release();await q.close()}
    }
  })
  await check('All articles can be read at phone width without document overflow',async()=>{
    let images=0
    for(const post of posts){
      await visit('blog/'+post.slug,320,748)
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),post.title)
      images+=await p.locator('.article img').count()
    }
    assert.equal(images,44)
  })
  if(errs.length)throw new Error(errs.join('\n'))
  console.log(count+' passed, '+failure.length+' failed')
  if(failure.length)process.exitCode=1
 }finally{await browser.close();server?.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
