const html = document.documentElement
const theme = document.getElementById('theme')
const offline = location.protocol === 'file:'
const isHome = document.body.dataset.page === 'home'

function syncLinks() {
  const dark = html.classList.contains('dark')
  const explicitTheme = new URL(location.href).searchParams.has('theme')
  theme.setAttribute('aria-pressed', String(dark))
  theme.title = dark ? 'Switch to light mode' : 'Switch to dark mode'
  for (const a of document.querySelectorAll('a[href]')) {
    if (a.getAttribute('href').startsWith('#')) continue
    const url = new URL(a.href)
    if (url.origin !== location.origin || url.protocol !== location.protocol) continue
    if (!offline) url.pathname = url.pathname.replace(/\/index\.html$/, '/')
    if ((explicitTheme || offline) && /(?:\/|index\.html)$/.test(url.pathname)) {
      url.searchParams.set('theme', dark ? 'dark' : 'light')
    }
    a.href = url.href
  }
}
theme.onclick = () => {
  const dark = html.classList.toggle('dark')
  const mode = dark ? 'dark' : 'light'
  try { localStorage.setItem('hz-theme', mode) } catch {}
  const url = new URL(location.href)
  if (url.searchParams.has('theme')) {
    url.searchParams.set('theme', mode)
    try { history.replaceState(history.state, '', url) } catch {}
  }
  syncLinks()
}
syncLinks()

const copyEmail = document.querySelector('.copy-email')
if (copyEmail) {
  const address = document.querySelector('.email-address')
  const label = copyEmail.querySelector('[role="status"]')
  let reset
  copyEmail.addEventListener('click', async () => {
    clearTimeout(reset)
    label.textContent = 'Email'
    try {
      await navigator.clipboard.writeText(address.value)
    } catch {
      // Keep the address selectable if local files or browser settings block copying.
      copyEmail.hidden = true
      address.focus({preventScroll:true})
      address.select()
      let copied = false
      if (!navigator.clipboard) {
        try { copied = document.execCommand('copy') } catch {}
      }
      if (copied) {
        copyEmail.hidden = false
        copyEmail.focus({preventScroll:true})
      } else {
        address.addEventListener('blur', () => { copyEmail.hidden = false }, {once:true})
        return
      }
    }
    label.textContent = 'Copied!'
    reset = setTimeout(() => { label.textContent = 'Email' }, 800)
  })
}

// Keep bookmarks from the earlier one-file preview working.
function selectHomeSection() {
  const section = location.hash.slice(1).toLowerCase()
  const dest = new URL(document.querySelector('#primary [data-target="blog"]').href)
  if (['blog', 'life', 'learning', 'notes'].includes(section)) {
    if (section !== 'blog') {
      const category = section === 'life' ? 'Life' : 'Tech'
      dest.pathname = dest.pathname.replace(/index\.html$/, '') + 'categories/' + category + '/' + (offline ? 'index.html' : '')
    }
    location.replace(dest.href)
    return
  }
  if (section.startsWith('post/')) {
    const [slug, part] = location.hash.slice(6).split('~')
    if (/^\d{4}\/\d\d\/\d\d\/[^/]+\/?$/.test(slug)) {
      dest.pathname = dest.pathname.replace(/index\.html$/, '') + slug.replace(/\/?$/, '/') + (offline ? 'index.html' : '')
      if (part && /^\d+$/.test(part)) dest.hash = 'part' + part
      location.replace(dest.href)
      return
    }
  }
  if (section === 'all') document.getElementById('publications').scrollIntoView()
}
if (isHome) {
  window.addEventListener('hashchange', selectHomeSection)
  selectHomeSection()
}

// The same chapter links form a sidebar on wide screens and a dropdown on phones.
const outline = document.querySelector('.toc details')
if (outline) {
  const wide = window.matchMedia('(min-width:1001px)')
  const summary = outline.querySelector('summary')
  const contents = outline.querySelector('.contents')
  const links = [...contents.querySelectorAll('a')]
  const chapters = links.map(a => document.getElementById(a.hash.slice(1)))
  const title = document.createElement('span')
  title.className = 'chapter'
  title.setAttribute('aria-hidden','true')
  summary.append(title)
  let active = -1

  function revealChapter() {
    if (!outline.open || active < 0) return
    const area = contents.getBoundingClientRect()
    const row = links[active].getBoundingClientRect()
    if (row.bottom > area.bottom || row.top < area.top) {
      contents.scrollTop += row.top - area.top - (area.height-row.height)/2
    }
  }
  function markChapter() {
    const edge = wide.matches ? 0 : summary.offsetHeight
    const cut = edge + (wide.matches ? 40 : 29)
    const end = html.scrollHeight - innerHeight - scrollY <= 2 && scrollY > 0
    let index = -1
    chapters.forEach((el,i) => { if (el.getBoundingClientRect().top <= cut) index = i })
    if (end) index = chapters.length-1
    // Two sheets can share a row. A link to the left sheet should not
    // highlight a new topic starting on the right at the same height.
    const selected = document.getElementById(location.hash.slice(1))
    if (selected && selected.closest('.article')) {
      const y = selected.getBoundingClientRect().top
      if (y >= edge-1 && (y <= cut || (end && y < innerHeight))) {
        chapters.forEach((item,i) => {
          if (item === selected || item.compareDocumentPosition(selected) & Node.DOCUMENT_POSITION_FOLLOWING) index = i
        })
      }
    }
    const current = chapters[index]
    const echo = !wide.matches && current?.matches('h2,h3,h4') &&
      current.getBoundingClientRect().bottom > edge + current.offsetHeight/2
    if (title.hidden !== Boolean(echo)) title.hidden = Boolean(echo)
    if (index === active) return
    if (active >= 0) links[active].removeAttribute('aria-current')
    active = index
    if (active >= 0) links[active].setAttribute('aria-current','location')
    title.textContent = links[active]?.textContent || ''
    if (wide.matches) revealChapter()
  }
  function layoutOutline() {
    outline.open = wide.matches
    markChapter()
  }
  layoutOutline()
  wide.addEventListener('change',layoutOutline)
  outline.addEventListener('toggle',()=>{
    if (!wide.matches && outline.open) {
      contents.style.setProperty('--menu-start',Math.ceil(summary.getBoundingClientRect().bottom)+'px')
    }
    revealChapter()
  })
  for (const link of links) link.addEventListener('click', () => {
    if (!wide.matches) outline.open = false
  })
  for (const e of ['click','focusin']) document.addEventListener(e, event => {
    if (!wide.matches && outline.open && !outline.contains(event.target)) outline.open = false
  })
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !wide.matches && outline.open) {
      outline.open = false
      summary.focus({preventScroll:true})
    }
  })
  window.addEventListener('scroll',markChapter,{passive:true})
  window.addEventListener('resize',() => {markChapter();revealChapter()})
  window.addEventListener('pageshow',markChapter)
  window.addEventListener('hashchange',markChapter)
  document.fonts.ready.then(markChapter)
}

// Every image works as an ordinary full-resolution link without JavaScript.
const modal = document.getElementById('zoom')
if (modal && modal.showModal) {
  const items = [...document.querySelectorAll('main .expand')]
  const screen = modal.querySelector('.viewport')
  const current = screen.querySelector('img')
  const previous = modal.querySelector('.previous')
  const next = modal.querySelector('.next')
  const zoom = modal.querySelector('.magnify')
  const detail = modal.querySelector('.viewer-description')
  const count = modal.querySelector('.counter')
  const enlarged = () => modal.classList.contains('enlarged')
  let openedAt = 0
  let index = 0
  let revision = 0
  let gesture = null

  modal.querySelector('.paging').hidden = items.length < 2
  function magnify(on, point) {
    const box = current.getBoundingClientRect()
    const position = screen.getBoundingClientRect()
    const center = point
      ? [(point.clientX-box.x) / box.width, (point.clientY-box.y) / box.height]
      : [.5, .5]
    modal.classList.toggle('enlarged',on)
    const title = isHome ? (on ? 'Fit image' : 'Zoom in') : (on ? '适合窗口' : '放大')
    zoom.title = title
    zoom.setAttribute('aria-label',title)
    if (on) {
      const maxWidth = Math.max(2.2 * box.width, 2 * screen.clientWidth)
      current.style.width = Math.round(Math.min(Math.max(current.naturalWidth, box.width * 1.6), maxWidth)) + 'px'
      screen.scrollLeft = current.offsetWidth * center[0] - position.width / 2
      screen.scrollTop = current.offsetHeight * center[1] - position.height / 2
    } else {
      current.style.removeProperty('width')
      screen.scrollTo(0,0)
    }
  }
  function show(indexToShow) {
    if (indexToShow < 0 || indexToShow >= items.length) return
    index = indexToShow
    const ticket = ++revision
    const link = items[index]
    const thumb = link.querySelector('img')
    modal.querySelector('.original').href = link.href
    previous.disabled = index === 0
    next.disabled = index === items.length-1
    current.alt = thumb.alt
    detail.hidden = thumb.classList.contains('teaser')
    detail.textContent = detail.hidden ? '' : thumb.alt
    count.textContent = (index+1) + ' / ' + items.length
    current.src = thumb.currentSrc || thumb.src
    magnify(false)
    if (current.src !== link.href) {
      modal.classList.add('loading')
      const full = new Image()
      full.decoding = 'async'
      full.src = link.href
      full.decode().then(() => {
        if (ticket === revision) current.src = link.href
      }).catch(() => {
        if (ticket === revision) detail.textContent += isHome ? ' · Preview only' : ' · 暂时只能显示预览图'
      }).finally(() => {
        if (ticket === revision) modal.classList.remove('loading')
      })
    } else modal.classList.remove('loading')
  }
  for (const [i,link] of items.entries()) {
    link.setAttribute('aria-haspopup','dialog')
    link.title = isHome ? 'View larger image' : '查看大图'
    link.addEventListener('click', e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return
      e.preventDefault()
      openedAt = i
      show(i)
      modal.showModal()
      modal.querySelector('.dismiss').focus({preventScroll:true})
    })
    link.addEventListener('keydown', e => {
      if (e.key === ' ') { e.preventDefault(); link.click() }
    })
  }
  previous.onclick = () => show(index-1)
  next.onclick = () => show(index+1)
  zoom.onclick = () => magnify(!enlarged())
  modal.querySelector('.dismiss').onclick = () => modal.close()
  current.addEventListener('click', event => {
    if (!gesture?.dragged) magnify(!enlarged(),event)
    gesture = null
  })
  modal.addEventListener('click', e => {
    if (e.target === modal || e.target === screen) modal.close()
  })
  modal.addEventListener('keydown', e => {
    if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault()
      magnify(e.key !== '-')
    } else if (!enlarged() && ['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      show(index + (e.key === 'ArrowRight' ? 1 : -1))
    }
  })
  // At full size the phone scrolls natively. The mouse can drag the same surface.
  current.addEventListener('pointerdown', e => {
    gesture = {x:e.clientX, y:e.clientY, left:screen.scrollLeft, top:screen.scrollTop, dragged:false}
    if (e.pointerType === 'mouse' && enlarged()) current.setPointerCapture(e.pointerId)
  })
  current.addEventListener('pointermove', e => {
    if (!gesture || !e.buttons || e.pointerType !== 'mouse' || !enlarged()) return
    const dx = e.clientX - gesture.x
    const dy = e.clientY - gesture.y
    if (Math.abs(dx)+Math.abs(dy)>5) gesture.dragged = true
    screen.scrollTo(gesture.left-dx,gesture.top-dy)
  })
  current.addEventListener('pointercancel', () => { gesture = null })
  current.addEventListener('pointerup', e => {
    if (!gesture || e.pointerType !== 'touch' || enlarged() || items.length < 2) return
    const dx = e.clientX - gesture.x
    if (Math.abs(dx)>48 && Math.abs(dx)>Math.abs(e.clientY-gesture.y)*1.5) {
      gesture.dragged = true
      show(index + (dx<0 ? 1 : -1))
    }
  })
  modal.addEventListener('close', () => {
    // An earlier close event can arrive just after a new thumbnail was selected.
    if (modal.open) return
    revision++
    gesture = null
    current.removeAttribute('src')
    modal.classList.remove('loading')
    if (openedAt !== index) {
      const page = items[index]
      page.scrollIntoView({block:'start'})
      if (page.id && location.hash.startsWith('#sheet-') && !offline) {
        history.replaceState(history.state,'','#'+page.id)
      }
    }
    items[index].focus({preventScroll:true})
  })
  window.addEventListener('resize', () => { if (modal.open) magnify(false) })
}

// A single article-level switch keeps short examples free of repeated controls.
const reading = document.querySelector('.reading')
if (reading) {
  const scrollers = [...reading.querySelectorAll('pre, .table-scroll, .displaymath')]
  const syncFocus = () => {
    for (const item of scrollers) {
      if (item.scrollWidth > item.clientWidth+1) item.tabIndex = 0
      else item.removeAttribute('tabindex')
    }
  }
  if (reading.querySelector('pre')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.lang = 'zh-CN'
    button.className = 'line-wrap'
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h14a3.5 3.5 0 1 1 0 7h-6m3-3-3 3 3 3M3 19h3"/></svg>自动换行'
    const wrap = enabled => {
      button.setAttribute('aria-pressed',String(enabled))
      reading.classList.toggle('wrapped',enabled)
      syncFocus()
    }
    button.onclick = () => wrap(!reading.classList.contains('wrapped'))
    reading.querySelector('.sub').append(button)
    wrap(window.matchMedia('(max-width:650px)').matches)
  }
  if (scrollers.length) {
    syncFocus()
    document.fonts.ready.then(syncFocus)
    if ('ResizeObserver' in window) {
      const resize = new ResizeObserver(syncFocus)
      for (const item of scrollers) resize.observe(item)
    } else window.addEventListener('resize',syncFocus)
  }
}
