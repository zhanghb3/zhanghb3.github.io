const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

// Start a temporary preview on the loopback interface, never on the public network.
module.exports = async function site(root) {
  const types = {'.css':'text/css','.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml',
    '.woff2':'font/woff2','.png':'image/png','.jpeg':'image/jpeg','.jpg':'image/jpeg','.webp':'image/webp'}
  const srv = http.createServer((req, res) => {
    let p
    try { p=decodeURIComponent(new URL(req.url,'http://localhost').pathname) }
    catch { res.writeHead(400); res.end(); return }
    if (p.endsWith('/')) p += 'index.html'
    const target=path.resolve(root,'.'+p)
    const type=types[path.extname(p)]
    if (!target.startsWith(root+path.sep) || !type || !fs.statSync(target,{throwIfNoEntry:false})?.isFile()) {
      res.writeHead(404); res.end(); return
    }
    res.writeHead(200,{'Content-Type':type})
    fs.createReadStream(target).pipe(res)
  })
  await new Promise(resolve => srv.listen(0,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+srv.address().port+'/', close:()=>srv.close()}
}
