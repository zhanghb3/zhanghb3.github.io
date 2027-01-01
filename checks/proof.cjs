// Test the private comparison file offline. Only an existing, public logo is used as a sample.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const pw=require('playwright')
const engine=process.argv[2]||'chromium'
const root=path.resolve(__dirname,'..')
const profile=JSON.parse(fs.readFileSync(path.join(root,'source/profile.json')))
const file=process.env.REVIEW_FILE||path.join(root,'build','首页试排.html')

async function test(){
  assert(fs.existsSync(file),'Build the review file with python3 scripts/build.py --posts --review')
  const browser=await pw[engine].launch({headless:true,...(engine==='chromium'&&process.env.CHANNEL?{channel:process.env.CHANNEL}:{})})
  try{
    const p=await browser.newPage({viewport:{width:1440,height:940}})
    const errors=[],network=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())})
    p.setDefaultTimeout(5000)
    const frame=key=>p.frameLocator('#view-'+key)
    const selected=key=>frame(key).locator('.photo img[src^="blob:"]')
    const checkSize=async key=>{
      await frame(key).locator('#publications').waitFor()
      const local=await frame(key).locator('html').evaluate(async root=>{
        await root.ownerDocument.fonts.ready
        const doc=root.ownerDocument
        await Promise.all([...doc.querySelectorAll('img[src]')].map(im=>im.decode()))
        return {w:root.clientWidth,overflow:root.scrollWidth>root.clientWidth+1,
          height:root.scrollHeight-root.clientHeight,logos:doc.querySelectorAll('.logo img').length,
          bio:doc.querySelector('h1').textContent,fonts:[...doc.fonts].filter(f=>f.status==='loaded').length}
      })
      assert.equal(local.w,{wide:1280,phone:390,tablet:768}[key])
      assert(!local.overflow,key+' internal overflow')
      assert(local.height<4,key+' footer cut off '+local.height)
      assert.equal(local.bio,[profile.name,profile.nameZh].filter(Boolean).join(' | '))
      assert.equal(local.logos,profile.experience.filter(e=>e.logo).length)
      assert(local.fonts>=2,key+' local typefaces missing')
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal page overflow')
    }
    await p.goto(pathToFileURL(file).href)
    await p.locator('html[data-ready]').waitFor()
    await checkSize('wide')
    await checkSize('phone')
    await p.locator('#proof-theme').click()
    assert.equal(await frame('phone').locator('html.dark').count(),1)
    await p.locator('#file').setInputFiles(path.join(root,'assets/files/beihang.jpg'))
    await selected('wide').waitFor()
    await selected('phone').waitFor()
    await p.locator('#focus-x').press('ArrowRight')
    const pos=await selected('wide').evaluate(n=>n.style.objectPosition)
    assert.match(pos,/51% 50%/)
    await p.locator('[data-mode="tablet"]').click()
    await checkSize('tablet')
    assert.equal(await selected('tablet').evaluate(n=>n.style.objectPosition),pos)
    await p.locator('#file').setInputFiles({name:'unreadable.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not an image')})
    await p.locator('#error:not(:empty)').waitFor()
    assert.equal(await selected('tablet').count(),1)
    await p.locator('#reset').click()
    assert.equal(await selected('tablet').count(),0)
    for(const w of [320,375,650,820,930,1024,1680]){
      await p.setViewportSize({width:w,height:800})
      await p.locator('[data-mode="phone"]').click()
      await checkSize('phone')
    }
    await p.locator('#file').setInputFiles(path.join(root,'assets/files/beihang.jpg'))
    await selected('phone').waitFor()
    await p.reload()
    await p.locator('html[data-ready]').waitFor()
    assert.equal(await selected('phone').count(),0)
    assert.deepEqual(network,[])
    assert.deepEqual(errors,[])
    console.log('PASS',engine,'local portrait preview, 3 layouts, crop, theme, invalid file, reset and no network traffic')
  }finally{await browser.close()}
}
test().catch(e=>{console.error(e.message);process.exitCode=1})
