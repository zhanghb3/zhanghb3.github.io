// Optional, offline asset preparation. Generated WebP files ship with the static site.
// The originals are never rewritten. Rebuild with: node scripts/prepare_images.cjs
const fs = require('node:fs/promises')
const path = require('node:path')
const {createHash} = require('node:crypto')
const sharp = require('sharp')

const root = path.resolve(__dirname, '..')
const base = path.join(root, 'assets')
const folder = path.join(base, 'files')
const manifest = {}
const human = n => (n/1024/1024).toFixed(2) + ' MB'
const digest = buf => createHash('sha256').update(buf).digest('hex')

async function prepare() {
  await fs.mkdir(path.join(folder,'previews'), {recursive: true})
  const posts = JSON.parse(await fs.readFile(path.join(root,'source/metadata/article-map.json'),'utf8'))
  const profile = JSON.parse(await fs.readFile(path.join(root,'source/profile.json'),'utf8'))
  const images = Object.entries(posts.images).map(([original,name]) => ({
    original, filename: 'files/' + name, width: original.startsWith('概率论') ? 900 : 1450
  }))
  for (const p of profile.publications) {
    if (p.teaser) images.push({filename:p.teaser,width:1060})
  }
  let originalSize = 0
  let previewSize = 0
  for (const {original,filename,width} of images) {
    const dir = original ? path.join(root,'source/images') : folder
    const full = original ? path.resolve(dir, original) : path.resolve(base, filename)
    if (!full.startsWith(dir+path.sep)) throw new Error('Invalid image path')
    const source = await fs.readFile(full)
    const im = sharp(source)
    const meta = await im.metadata()
    const dims = meta.autoOrient || meta
    const record = {width:dims.width, height:dims.height, sha256:digest(source)}
    manifest[filename] = record
    originalSize += source.length
    if (source.length > 100 * 1024 || dims.width > width) {
      const out = await im.autoOrient().resize({width,withoutEnlargement:true})
        .webp({quality:85,effort:5,smartSubsample:true}).toBuffer()
      if (out.length < source.length * .85) {
        record.preview = 'files/previews/' + digest(out).slice(0,16) + '.webp'
        await fs.writeFile(path.join(base,record.preview), out)
        previewSize += out.length
        continue
      }
    }
    previewSize += source.length
  }
  await fs.writeFile(path.join(root,'source/metadata/image-sizes.json'), JSON.stringify(manifest,null,2)+'\n')
  console.log(images.length+' images, '+Object.values(manifest).filter(r=>r.preview).length+' responsive previews')
  console.log('Originals:',human(originalSize),'Inline assets:',human(previewSize))
}
prepare().catch(e=>{console.error(e);process.exitCode=1})
