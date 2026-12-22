import { trackPanel } from "./panel.ts"
import {projectGraph} from './projection.js'
import {createEditor} from './editor.ts'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string) {
  const item = document.createElement(tag)
  if (cls) item.className = cls
  if (text) item.textContent = text
  return item
}
function button(text: string, action: () => void, cls = '', title = '') {
  const b = el('button', cls, text)
  b.type = 'button'
  b.onclick = action
  if (title) { b.title = title; b.setAttribute('aria-label', title) }
  return b
}
const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches
const byPosition = (a: any, b: any) => a.row - b.row || a.column - b.column
const rangeLabel = (b: any) => !b ? '' : `${b.start.line + 1}` + (b.start.line === b.end.line ? '' : `–${b.end.line + 1}`)
function matches(b: any, line: number, character: number) {
  const compare = (p: any) => line - p.line || character - p.character
  return b && compare(b.start) >= 0 && compare(b.end) < 0
}
function pseudo(parent: HTMLElement, text: string) {
  const words = new Set('если иначе то для каждого каждой пока повторяй верни вернуть перейди перейти продолжи прерви вызови'.split(' '))
  for (const word of text.split(/([\p{L}\p{M}\p{N}_]+)/gu)) {
    if (words.has(word.toLowerCase())) parent.append(el('b', '', word))
    else if (/^\d+$/.test(word)) parent.append(el('span', 'number', word))
    else if (word) parent.append(word)
  }
}

// Coordinates are in unscaled grid pixels. Separate tracks outside the grid carry
// cycles and long jumps; the drawing never infers edges from card positions.
function draw(grid: HTMLElement, model: any, cards: Map<string, HTMLElement>, select: (node: any) => void) {
  const ns = 'http://www.w3.org/2000/svg'
  function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
    const item = document.createElementNS(ns, tag)
    for (const [k,v] of Object.entries(attrs)) item.setAttribute(k, String(v))
    return item
  }
  const layer = svg('svg', {class:'edges', width:'100%', height:'100%'})
  grid.append(layer)
  const nodes: any[] = model.nodes
  const edges: any[] = model.edges
  const rows = [...new Set(nodes.map(n => n.row))].sort((a,b) => a-b)
  const columns = [...new Set(nodes.map(n => n.column))].sort((a,b) => a-b)
  grid.style.gridTemplateColumns = `repeat(${columns.length}, 264px)`
  const lookup = new Map(nodes.map(n => [n.id, n]))
  for (const n of nodes) {
    const card = cards.get(n.id)!
    card.style.gridColumn = String(columns.indexOf(n.column)+1)
    card.style.gridRow = String(rows.indexOf(n.row)+1)
  }
  let left = 0, right = 0, gap = 74
  const routes = edges.map(edge => {
    const from = lookup.get(edge.from), to = lookup.get(edge.to)
    const back = from.row >= to.row
    const lane = back ? -(++left) : rows.indexOf(to.row) === rows.indexOf(from.row)+1 ? 0 : ++right
    const outgoing = edges.filter(e => e.from === from.id).sort((a,b) => lookup.get(a.to).column - lookup.get(b.to).column)
    const incoming = edges.filter(e => e.to === to.id).sort((a,b) => lookup.get(a.from).column - lookup.get(b.from).column)
    const i = outgoing.indexOf(edge), j = incoming.indexOf(edge)
    const start = cards.get(from.id)!, end = cards.get(to.id)!
    const title = `${from.title} → ${to.title}${edge.label ? ': ' + edge.label : ''}`
    const g = svg('g', {class:back ? 'back' : '', tabindex:0, role:'button', 'aria-label':title})
    const name = svg('title'); name.textContent = title
    const path = svg('path', {class:'wire'}), hit = svg('path', {class:'hit'})
    const dot = svg('circle', {r:3}), tip = svg('polygon')
    g.append(name, path, hit, dot, tip); layer.append(g)
    const label = el('div', 'edge-text', (back ? '↶ ' : '') + (edge.label || ''))
    const box = svg('foreignObject', {width:Math.max(52, 256/outgoing.length),height:100})
    if (edge.label || back) { box.append(label); g.append(box) }
    const hover = (active: boolean) => {
      start.classList.toggle('related', active); end.classList.toggle('related', active)
    }
    g.onpointerenter = g.onfocus = () => hover(true)
    g.onpointerleave = g.onblur = () => hover(false)
    g.onclick = () => select(to)
    g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(to) } }
    return {
      measure() { gap = Math.max(gap, 54 + label.offsetHeight + i*11 + j*9) },
      layout() {
        const x = start.offsetLeft + start.offsetWidth*(i+.5)/outgoing.length
        const y = start.offsetTop + start.offsetHeight
        const tx = end.offsetLeft + end.offsetWidth*(j+.5)/incoming.length, ty = end.offsetTop-2
        const mid = y + gap-29-i*11
        const side = lane < 0 ? grid.clientLeft + 16*(left+lane+1) : grid.offsetWidth-16*(right-lane+1)
        const d = `M${x} ${y} V${mid}` + (lane ? ` H${side} V${ty-18-j*9}` : '') + ` H${tx} V${ty-7}`
        hit.setAttribute('d', d); path.setAttribute('d', d)
        dot.setAttribute('cx', String(x)); dot.setAttribute('cy', String(y))
        tip.setAttribute('points', `${tx-5},${ty-9} ${tx},${ty} ${tx+5},${ty-9}`)
        box.setAttribute('x', String(x - Number(box.getAttribute('width'))/2))
        box.setAttribute('y', String(y+8)); box.setAttribute('height', String(label.offsetHeight+1))
      }
    }
  })
  grid.style.padding = `${32+edges.length*9}px ${32+right*16}px ${gap}px ${32+left*16}px`
  return () => {
    for (const route of routes) route.measure()
    grid.style.rowGap = grid.style.paddingBottom = `${gap}px`
    for (const route of routes) route.layout()
  }
}

type Route = {kind: 'overview'|'section'|'files'|'program', item?: any, selected?: string, expanded: Set<string>, zoom: number, manual?:boolean}
export function mount(root: HTMLElement, snapshot: any, ask: (message:string)=>void): ()=>void {
  const stopTracking = trackPanel(root)
  const {data, files, freshness} = snapshot
  const sections: any[] = data.sections, entries: any[] = data.entries
  const app = el('div', 'algo'), top = el('nav','bar'), work = el('div','work')
  const main = el('div','visual'), splitter = el('div','split'), code = el('div','source')
  const filebar = el('div','bar'), status = el('div','status'), container = el('div','editor')
  const picker = el('select'), search = el('input'), results = el('div','results')
  code.append(filebar,status,container); work.append(main,splitter,code); app.append(top,results,work); root.replaceChildren(app)
  let route: Route = {kind:'overview', expanded:new Set(), zoom:1}
  const history: Route[] = []
  let file = '', locked = false, disposed = false
  let cards = new Map<string, HTMLElement>()
  let view: HTMLElement, detail: HTMLElement, model: any, tools: HTMLElement
  let observer: ResizeObserver | undefined, zoom: ((z:number,x?:number,y?:number)=>void) | undefined
  const editor = createEditor(container, reverse)
  const section = (id: string) => sections.find(s => s.id === id)
  const entry = (path: string) => entries.find(e => e.path === path)
  const inside = (e:any, dir:string) => dir === '.' || e.path.startsWith(dir+'/')
  const available = (path:string) => Object.hasOwn(files,path) && typeof files[path] === 'string'
  const allFiles = entries.filter(e => e.kind === 'file')
  const warnings = allFiles.filter(e => freshness[e.path] !== 'same')
  function whole(path: string) {
    if (!available(path)) return {file:path, bindingError:'Файл недоступен', binding:undefined}
    const lines = files[path].split(/\r\n?|\n/)
    return {file:path, binding:{start:{line:0, character:0}, end:{line:lines.length-1,character:lines.at(-1).length}}}
  }
  const sources = new Map<string, any[]>()
  for (const node of data.overview.nodes) {
    const {path, section:id} = node.target
    sources.set(node.id, id ? [section(id)] : allFiles.filter(e => path === e.path || (entry(path).kind === 'directory' && inside(e,path))).map(e => whole(e.path)))
  }
  function show(path:string, binding?:any, scroll = true) {
    file = picker.value = path
    status.textContent = !available(path) ? 'Файл недоступен' : freshness[path] === 'changed' ? 'Файл изменился после анализа' : ''
    editor.show(path,available(path) ? files[path] : '',binding,scroll)
  }
  function reverse(line:number, character:number, keyboard:boolean) {
    if (disposed || !model) return
    const candidates: {node:any, binding:any}[] = []
    const sameLine: typeof candidates = []
    for (const node of model.nodes) {
      for (const src of sources.get(node.id) && route.kind === 'overview' ? sources.get(node.id)! : [node]) {
        const b=src.binding
        if ((src.file ?? route.item?.file) !== file || !b) continue
        if (matches(b,line,character)) candidates.push({node,binding:b})
        else if (keyboard && line>=b.start.line && (line<b.end.line || (line===b.end.line && b.end.character>0))) sameLine.push({node,binding:b})
      }
    }
    // Indentation is often outside the anchor. Never guess between overlapping steps.
    const hits = candidates.length ? candidates : sameLine
    const match = hits.length === 1 ? hits[0] : undefined
    mark(match?.node, true, keyboard)
    show(file,match?.binding,false)
  }
  function toggleCode(on:boolean) {
    app.classList.toggle('no-code',!on)
    codeToggle.setAttribute('aria-pressed',String(on))
  }
  function reveal(src:any) { toggleCode(true); show(src.file || route.item.file,src.binding) }
  function go(kind:Route['kind'],item?:any,selected?:string) {
    history.push(route)
    const expanded = new Set<string>()
    if (kind === 'section' && !locked) for (const group of item.groups || []) if (group.id) expanded.add(group.id)
    route = {kind,item,expanded,selected,zoom:1}
    closeSearch(); render()
  }
  function open(node:any) {
    const target = node.target
    if (target.section) go('section',section(target.section))
    else go('files',entry(target.path))
  }
  const back = button('←',()=> { if(history.length) {route=history.pop()!; closeSearch(); render()} },'', 'Назад')
  const home = button('Обзор',()=>go('overview'))
  const paths = button('Файлы',()=>go('files'))
  const authored = Array.isArray(data.pseudocode) ? data.pseudocode.length > 0 : !!data.pseudocode?.trim()
  const program = button('Псевдокод',()=>{
    toggleCode(true)
    if(route.kind==='program') return
    const item = route.kind==='section' ? route.item : sections.find(s=>s.file===file && s.layout==='graph') || sections.find(s=>s.layout==='graph') || sections[0]
    const id = route.kind==='section' ? route.selected : undefined
    go('program',authored ? undefined : item,authored ? undefined : id)
  })
  const codeToggle = button('Код',()=>toggleCode(app.classList.contains('no-code')))
  const chat = button('Спросить Pi',()=> {
    const node = model?.nodes.find((n:any) => n.id === route.selected)
    const context = [data.title,route.item?.title,route.item?.path,node?.title || node?.id,file && `файл ${file}`].filter(Boolean).join(' → ')
    ask(`Объясни подробнее этот участок анализа: ${context}. Как он работает и зачем нужен?`)
  },'accent')
  search.type='search'; search.placeholder='Найти раздел, блок, файл…'; search.setAttribute('aria-label','Поиск по анализу')
  top.append(back,home,paths)
  if (authored || sections.length) top.append(program)
  top.append(search,codeToggle,chat)
  function closeSearch() { results.replaceChildren(); search.value='' }
  function find() {
    const query = search.value.toLowerCase().trim()
    results.replaceChildren()
    if (!query) return
    function result(label:string,n:any,action:()=>void) {
      if ([label,n.summary,n.detail,n.pseudocode,n.file].join(' ').toLowerCase().includes(query)) results.append(button(label,action))
    }
    for (const n of data.overview.nodes) result('Обзор · '+n.title,n,()=>go('overview',undefined,n.id))
    for (const s of sections) {
      result(s.title,s,()=>go('section',s))
      for (const n of s.nodes) result(s.title+' · '+n.title,n,()=>go('section',s,n.id))
    }
    for (const e of entries) result(e.path,e,()=>go('files',e))
    if (!results.childElementCount) results.append(el('p','','Совпадений нет'))
  }
  search.oninput=find
  search.onkeydown=e=>{if(e.key==='Enter') results.querySelector('button')?.click()}
  app.onkeydown=e=>{if(e.key==='Escape'){closeSearch(); detail.replaceChildren()}}
  picker.setAttribute('aria-label','Исходный файл')
  for (const e of allFiles) picker.append(new Option((freshness[e.path]==='same'?'':'⚠ ')+e.path,e.path))
  picker.onchange=()=>{
    const path=picker.value
    if(route.kind==='program' && !authored){
      const target=sections.find(s=>s.file===path)
      if(target){go('program',target);return}
    }
    show(path); mark(undefined)
    if(route.kind==='program'){
      const first=model?.nodes.find((n:any)=>n.file===path)
      if(first) mark(first,true)
    }
  }
  filebar.append(picker,button('×',()=>toggleCode(false),'','Скрыть код'))
  splitter.onpointerdown=e=>{splitter.setPointerCapture(e.pointerId)}
  splitter.onpointermove=e=>{
    if (!splitter.hasPointerCapture(e.pointerId)) return
    const r=work.getBoundingClientRect()
    const direction=getComputedStyle(work).flexDirection
    const ratio = direction==='row-reverse' ? (r.right-e.clientX)/r.width : direction==='row' ? (e.clientX-r.left)/r.width : (e.clientY-r.top)/r.height
    main.style.flexBasis=Math.max(22,Math.min(80,ratio*100))+'%'
  }
  function properties(parent:HTMLElement,node?:any) {
    const labels:Record<string,string> = {precondition:'Предусловие',postcondition:'Постусловие',invariant:'Инвариант','data-contract':'Контракт данных'}
    const props = (data.properties || []).filter((p:any)=>p.section===route.item?.id && p.node===node?.id && p.text.trim())
    if (!props.length) return
    parent.append(el('h4','','Свойства · утверждения агента'))
    for (const p of props) parent.append(el('strong','',labels[p.kind]+' · '+p.subject),el('p','',p.text))
  }
  function sourceLink(parent:HTMLElement,src:any,text:string) {
    if (src.binding) parent.append(button(text+' :'+rangeLabel(src.binding),()=>reveal(src)))
    else parent.append(el('p','warning',text+' · '+(src.bindingError||'Нет привязки')))
  }
  function inspect(n:any) {
    detail.replaceChildren(button('×',()=>detail.replaceChildren(),'close','Скрыть подробности'),el('h3','',n.title),el('p','',n.detail?.trim() || n.summary))
    if (n.target) {
      for (const src of sources.get(n.id)!) sourceLink(detail,src,src.file)
      detail.append(button('Открыть →',()=>open(n)))
    } else {
      if(n.pseudocode?.trim()) {const pre=el('pre','pseudo');pseudo(pre,n.pseudocode);detail.append(pre)}
      sourceLink(detail,n,route.item.file)
      if (n.callee) {
        sourceLink(detail,n.callee,'Вызов · '+n.callee.file)
        if(n.callee.section) detail.append(button('К объяснению вызова →',()=>go('section',section(n.callee.section))))
      }
      properties(detail,n)
    }
    for (const edge of model.edges || []) {
      const outgoing=edge.from===n.id
      if (!outgoing && edge.to!==n.id) continue
      const other=model.nodes.find((x:any)=>x.id===(outgoing?edge.to:edge.from))
      detail.append(button((outgoing?'→ ':'← ')+(edge.label ? edge.label+' · ':'')+other.title,()=>{select(other,true);inspect(other)},'relation'))
    }
    detail.scrollTop=0
  }
  function mark(n?:any,scroll=false,keyboard=false) {
    cards.get(route.selected!)?.classList.remove('selected')
    route.selected=n?.id
    const card=cards.get(route.selected!)
    card?.classList.add('selected')
    if (card && scroll && !view.classList.contains('dragging')) {
      const box=card.getBoundingClientRect(), r=view.getBoundingClientRect()
      function shift(a:number,b:number,size:number) {return a<0?a-10:b>size?Math.min(a,b-size+10):0}
      const left=shift(box.left-r.left,box.right-r.left,view.clientWidth),top=shift(box.top-r.top,box.bottom-r.top,view.clientHeight)
      if (left || top) view.scrollBy({top,left,behavior:!keyboard && motion()?'smooth':'instant'})
    }
  }
  function select(n:any,scroll=false) {
    const srcs=n.target?sources.get(n.id)!:[n]
    if (srcs.length===1) reveal(srcs[0]); else {show(file,undefined,false);inspect(n)}
    mark(n,scroll)
  }
  function card(n:any) {
    const article=el('article','card '+(n.collapsed?'group':n.kind||''))
    const group=model.groups?.find((g:any)=>g.nodes.includes(n.id))
    const title=n.target ? n.target.section?'Раздел':entry(n.target.path).kind==='file'?'Файл':'Каталог' : n.collapsed?'Смысловой блок':n.kind==='condition'?'Условие':n.kind==='exit'?'Выход':n.callee?'Вызов':n.kind?'Действие':'Операция'
    const head=button('',()=>select(n),'head')
    const tag=el('span','tag',(model.entry===n.id?'Вход · ':'')+title)
    if (n.binding) tag.append(el('span','lines',':'+rangeLabel(n.binding)))
    head.append(tag,el('strong','',n.title),el('span','',n.summary))
    if(group) head.prepend(el('small','',group.title))
    if(n.bindingError) head.append(el('small','warning','Привязка недоступна'))
    const actions=el('div','actions')
    actions.append(button('Подробнее',()=>{select(n);inspect(n)}))
    if(n.target) actions.append(button('Открыть →',()=>open(n)))
    if(n.collapsed) actions.append(button('Раскрыть',()=>changeGroups(n,true)))
    if(group?.id) actions.append(button('Свернуть блок',()=>changeGroups(group,false)))
    if(n.callee?.section) actions.append(button('Вызов →',()=>go('section',section(n.callee.section))))
    article.append(head,actions);cards.set(n.id,article)
    return article
  }
  function changeGroups(group:any,expand:boolean) {
    const previous=new Map([...cards].map(([id,c])=>[id,c.getBoundingClientRect()]))
    for(const g of route.item.groups) if(g.id && (!group || g.id===group.id)) {
      if(expand) route.expanded.add(g.id); else route.expanded.delete(g.id)
      if(expand && (group || route.selected===g.id)) route.selected=g.nodes[0]
      if(!expand && (group || g.nodes.includes(route.selected))) route.selected=g.id
    }
    render()
    if(!motion()) return
    for(const [id,c] of cards) {
      const old=previous.get(id) || previous.get(route.item.groups.find((g:any)=>g.nodes.includes(id))?.id)
      if(!old)continue
      const dest=c.getBoundingClientRect()
      c.animate([{transform:`translate(${(old.left-dest.left)/route.zoom}px,${(old.top-dest.top)/route.zoom}px)`,opacity:.45},{transform:'none',opacity:1}],{duration:200,easing:'ease-out'})
    }
    view.querySelector('.edges')?.animate([{opacity:0},{opacity:0,offset:.7},{opacity:1}],250)
  }
  function graph() {
    const world=el('div','world'),grid=el('div','grid')
    view.classList.add('graph'); view.tabIndex=0
    view.append(world);world.append(grid)
    for(const n of [...model.nodes].sort(byPosition)) grid.append(card(n))
    const layout=draw(grid,model,cards,n=>select(n,true))
    const value=button('',()=>zoom!(1),'','Сбросить масштаб')
    let width=0,height=0, left=0, top=0
    const size=()=>{
      width=view.clientWidth; height=view.clientHeight
      if(!width || !height) return
      if(!route.manual && grid.offsetWidth && grid.offsetHeight) route.zoom=Math.min(1,Math.max(1,width-2)/grid.offsetWidth,Math.max(1,height-2)/grid.offsetHeight)
      const w=grid.offsetWidth*route.zoom,h=grid.offsetHeight*route.zoom
      left=Math.max(0,(width-w)/2);top=Math.max(0,(height-h)/2)
      grid.style.transform='scale('+route.zoom+')';grid.style.left=left+'px';grid.style.top=top+'px'
      world.style.width=Math.max(width,Math.ceil(w))+'px'
      world.style.height=Math.max(height,Math.ceil(h))+'px'
      value.textContent=Math.round(100*route.zoom)+'%'
    }
    zoom=(z,x=width/2,y=height/2)=>{
      route.manual=true
      const old=route.zoom
      route.zoom=Math.min(2,Math.max(Math.min(old,.05),z))
      const ratio=route.zoom/old
      const dx=(view.scrollLeft+x-left)*ratio-x,dy=(view.scrollTop+y-top)*ratio-y
      size();view.scrollTo(dx+left,dy+top)
    }
    function center() {
      const c=cards.get(route.selected || model.entry) || cards.values().next().value
      if(!c)return
      view.scrollTo(left+(c.offsetLeft+c.offsetWidth/2)*route.zoom-width/2,top+(c.offsetTop-20)*route.zoom)
    }
    const fit=()=>{
      route.manual=false;size();view.scrollTo(0,0)
    }
    tools.append(button('−',()=>zoom!(route.zoom-.1),'','Уменьшить'),value,button('+',()=>zoom!(route.zoom+.1),'','Увеличить'),button('Вписать',fit),button('◎',center,'','Вернуться к текущему узлу'))
    const lock=button('Фиксировать детали',()=>{locked=!locked;lock.setAttribute('aria-pressed',String(locked))},'','Открывать разделы со свёрнутыми блоками')
    lock.setAttribute('aria-pressed',String(locked));tools.append(lock)
    if (model.groups?.some((g:any)=>g.id)) {
      tools.append(button('Все подробно',()=>changeGroups(null,true)),button('Свернуть все',()=>changeGroups(null,false)))
      if(model.nodes.some((n:any)=>n.collapsed)) tools.append(el('small','','Внутренние ветви скрыты'))
    }
    view.onwheel=e=>{
      if(!e.ctrlKey && !e.metaKey)return
      e.preventDefault(); const r=view.getBoundingClientRect()
      zoom!(route.zoom*Math.exp(-e.deltaY*.002),(e.clientX-r.left)*view.offsetWidth/r.width,(e.clientY-r.top)*view.offsetHeight/r.height)
    }
    view.onpointerdown=e=>{
      if(e.button!==1)return
      e.preventDefault();const x=e.clientX+view.scrollLeft,y=e.clientY+view.scrollTop
      view.setPointerCapture(e.pointerId);view.classList.add('dragging')
      view.onpointermove=p=>view.scrollTo(x-p.clientX,y-p.clientY)
    }
    view.onmousedown=e=>{if(e.button===1)e.preventDefault()}
    view.onlostpointercapture=stopDrag
    layout();size();center()
    observer=new ResizeObserver(()=>{
      if(!grid.isConnected)return
      const wasHidden=!width || !height
      layout();size()
      if(wasHidden && width && height)center()
    })
    observer.observe(view);observer.observe(grid)
  }
  function stopDrag() {view.classList.remove('dragging');view.onpointermove=null}
  window.addEventListener('blur',stopDrag)
  function render() {
    observer?.disconnect();cards=new Map();model=null;zoom=undefined
    back.disabled=!history.length
    for(const [item,kind] of [[home,'overview'],[paths,'files'],[program,'program']] as const) item.setAttribute('aria-pressed',String(route.kind===kind))
    view=el('div','viewport');detail=el('div','detail');tools=el('div','tools')
    const {item,kind}=route
    work.classList.toggle('compare',kind==='program')
    if(kind==='program')toggleCode(true)
    for(const option of picker.options) option.disabled=kind==='program' && !authored && !sections.some(s=>s.file===option.value)
    const title=el('details','intro')
    const label=kind==='overview'?'Обзор · '+data.title:kind==='program'?(item?'Псевдокод · '+item.title:'Псевдокод программы'):kind==='files'?item?.path||'Описанные файлы и каталоги':(item.scope==='fragment'?'Фрагмент · ':'')+item.title
    title.append(el('summary','',label),el('p','',item?.summary || data.summary))
    main.replaceChildren(title,tools,detail,view)
    if(kind==='files') {
      view.classList.add('list')
      if(item) view.append(el('p','',item.summary))
      const items=item ? item.kind==='file'?[item]:entries.filter(e=>e!==item&&inside(e,item.path)):entries
      for (const e of items) {
        const box=el('div','entry')
        box.append(button((e.kind==='directory'?'▸ ':'')+e.path,()=>go('files',e)))
        if(item!==e)box.append(el('p','',e.summary))
        if(e.kind==='file') {
          if(freshness[e.path]!=='same')box.append(el('p','warning',available(e.path)?'Файл изменился':'Файл недоступен'))
          box.append(button('Код',()=>show(e.path)))
          for(const s of sections.filter(s=>s.file===e.path))box.append(button(s.title+' →',()=>go('section',s)))
        }
        view.append(box)
      }
      if(item?.kind==='file')show(item.path)
      return
    }
    if(kind==='program') {
      view.classList.add('list')
      if(item){
        // Numbered basic blocks retain branch destinations, including back edges.
        const choose=el('select');choose.setAttribute('aria-label','Раздел псевдокода')
        for(const s of sections) choose.append(new Option(s.title+' · '+s.file.split('/').pop(),s.id))
        choose.value=item.id;choose.onchange=()=>go('program',section(choose.value))
        tools.append(choose,button(item.layout==='graph'?'Граф':'Операции',()=>go('section',item,route.selected)))
        const graph=item.layout==='graph'
        view.append(el('p','note',graph?'По графу раздела · номера обозначают шаги, стрелки — переходы.':'Независимые операции · порядок не задан.'))
        const nodes=graph?[...item.nodes].sort(byPosition):item.nodes
        model={nodes}
        const numbers=new Map(nodes.map((n:any,i:number)=>[n.id,i+1]))
        for(const n of nodes){
          const block=button('',()=>select(n),'pseudo step')
          const num=numbers.get(n.id)
          const head=el('span','step-label',(graph?num+' · ':'')+n.title+(n.id===item.entry?' · Вход':''))
          block.append(head)
          const prefix=n.kind==='condition'?'Проверка: ':n.kind==='exit'?'Выход: ':''
          pseudo(block,n.pseudocode || prefix+n.summary)
          cards.set(n.id,block);view.append(block)
          if(n.bindingError)view.append(el('small','warning',n.bindingError))
          const links=el('div','jumps')
          for(const edge of item.edges||[]) if(edge.from===n.id){
            const dest=nodes.find((other:any)=>other.id===edge.to)
            links.append(button((edge.label||'')+' → '+numbers.get(edge.to),()=>select(dest,true),'',dest.title))
          }
          if(links.childElementCount)view.append(links)
        }
        show(item.file,item.binding)
        const initial=nodes.find((n:any)=>n.id===route.selected) || nodes.find((n:any)=>n.id===item.entry) || nodes[0]
        if(initial)select(initial,true)
        return
      }
      for(const term of data.pseudocodeGlossary || [])view.append(el('strong','',term.term),el('p','',term.definition))
      if(typeof data.pseudocode==='string') {const pre=el('pre','pseudo');pseudo(pre,data.pseudocode);view.append(pre);return}
      model={nodes:data.pseudocode}
      if(data.pseudocode[0])show(data.pseudocode[0].file,data.pseudocode[0].binding)
      let previous=''
      for(const n of model.nodes){
        if(previous!==n.file)view.append(el('h4','',n.file))
        previous=n.file
        const block=button('',()=>select(n),'pseudo');pseudo(block,n.text)
        if(n.blankLines)block.style.marginTop=n.blankLines+'lh'
        cards.set(n.id,block);view.append(block)
        if(n.bindingError)view.append(el('small','warning',n.bindingError))
      }
    } else {
      if(kind==='section') {
        model=item.layout==='graph'?projectGraph(item,route.expanded):item
        properties(title);sourceLink(tools,item,'Код раздела')
        show(item.file,item.binding)
      } else {
        model=data.overview
        title.append(el('p','','Покрытие выборочное. Стрелки показывают описанные связи, а не обязательно порядок выполнения. Нажмите на стрелку, чтобы перейти к её цели. Масштаб: Ctrl + колесо. Перемещение: средняя кнопка мыши.'))
        if(warnings.length)tools.append(button('⚠ Изменено или недоступно: '+warnings.length,()=>go('files'),'warning'))
      }
      if(model.layout==='list') {view.classList.add('list');for(const n of model.nodes)view.append(card(n))}
      else graph()
    }
    const selected=model.nodes.find((n:any)=>n.id===route.selected)
    if(selected)select(selected,true)
  }
  if(allFiles.length) show((allFiles.find(e=>available(e.path))||allFiles[0]).path)
  render()
  return ()=>{disposed=true;stopTracking();observer?.disconnect();window.removeEventListener('blur',stopDrag);editor.destroy();app.remove()}
}
