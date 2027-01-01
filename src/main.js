// 画面の切り替え、キー入力、ループ。

const cv = document.getElementById('cv'), ctx = cv.getContext('2d')
const Q = new URLSearchParams(location.search), help = document.getElementById('help')

let noFit = false
function fit() {
  if (noFit) return
  const s = Math.max(1, Math.floor(Math.min(innerWidth / SIM.VIEW, (innerHeight - 24) / 270)))
  cv.style.width = SIM.VIEW * s + 'px'; cv.style.height = 270 * s + 'px'
}
addEventListener('resize', fit); fit()

// キー
const KEYS = {
  l: ['KeyA', 'ArrowLeft'], r: ['KeyD', 'ArrowRight'], u: ['KeyW', 'ArrowUp'], d: ['KeyS', 'ArrowDown'],
  a: ['KeyJ', 'KeyZ'], s: ['KeyK', 'KeyX'],
}
const down = new Set(), tapped = new Set()  // tapped: フレームの間に押して離したキーも拾う
addEventListener('keydown', e => {
  if (!AC) { try { AC = new AudioContext() } catch (_) { } }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault()
  if (!e.repeat) onKey(e.code)
  down.add(e.code); tapped.add(e.code)
})
addEventListener('keyup', e => down.delete(e.code))
addEventListener('blur', () => down.clear())
function readPad() {
  const o = noInput()
  for (const k in KEYS) if (KEYS[k].some(c => down.has(c) || tapped.has(c))) o[k] = 1
  tapped.clear()
  return o
}

// 画面
let scene = 'menu', menuSel = 0, G = null, cpus = [null, null], boxes = false, paused = false, mode = null
const MENU = [
  { label: '1P 対 CPU', mode: 'vs' },
  { label: 'CPU 対 CPU（観戦）', mode: 'watch' },
  { label: 'トレーニング', mode: 'training' },
]
const LEVELS = ['easy', 'normal', 'hard'], LEVEL_NAME = { easy: 'やさしい', normal: 'ふつう', hard: 'つよい' }
let level = 1
// キャラ選び（1P 側と 2P 側）
const ROSTER = ['shen', 'olaf', 'thresh']
let pick = [0, 0]
// メニューの下の行：1P のキャラ、2P のキャラ、CPU の強さ
const OPTS = 3
function changeOpt(i, d) {
  if (i === 0 || i === 1) pick[i] = (pick[i] + ROSTER.length + d) % ROSTER.length
  else level = (level + 3 + d) % 3
}

function startMatch(m) {
  mode = m
  const seed = (Date.now() & 0x7fffffff) | 1
  G = newGame({ seed, training: m === 'training', p1: ROSTER[pick[0]], p2: ROSTER[pick[1]] })
  cpus = [m === 'watch' ? makeCpu(seed * 3 + 1, LEVELS[level]) : null, m === 'training' ? null : makeCpu(seed * 5 + 2, LEVELS[level])]
  boxes = m === 'training'
  paused = false; scene = 'fight'; FX.length = 0
}

// トレーニングの相手：T で「立っているだけ」「攻撃してくる」「CPU」を切り替える
const DUMMY = ['立っているだけ', '攻撃してくる', 'CPU（ふつう）']
let dummy = 0, dummyCpu = null
function dummyInput(G) {
  if (dummy === 2) return cpuInput(G, 1, dummyCpu || (dummyCpu = makeCpu(99)))
  if (dummy !== 1) return noInput()
  const me = G.p[1], o = G.p[0], toward = o.x > me.x ? 'r' : 'l', back = toward === 'r' ? 'l' : 'r'
  const t = G.f % 80, kind = Math.floor(G.f / 80) % 5
  const dist = Math.abs(o.x - me.x)
  if (t < 40) return dist > 110 ? { [toward]: 1 } : {}
  if (kind === 4) return { u: t < 43 ? 1 : 0, [toward]: t < 48 ? 1 : 0, a: t === 56 ? 1 : 0 }
  if (t !== 41) return {}
  return [{ a: 1 }, { d: 1, a: 1 }, { [toward]: 1, a: 1 }, { [back]: 1, a: 1 }][kind]
}

function onKey(code) {
  if (code === 'KeyT' && mode === 'training' && scene === 'fight') dummy = (dummy + 1) % DUMMY.length
  if (code === 'KeyH') boxes = !boxes
  if (code === 'KeyM') muted = !muted
  if (scene === 'menu') {
    const N = MENU.length + OPTS
    if (code === 'ArrowUp' || code === 'KeyW') menuSel = (menuSel + N - 1) % N
    if (code === 'ArrowDown' || code === 'KeyS') menuSel = (menuSel + 1) % N
    if (menuSel >= MENU.length && (code === 'ArrowLeft' || code === 'KeyA')) changeOpt(menuSel - MENU.length, -1)
    if (menuSel >= MENU.length && (code === 'ArrowRight' || code === 'KeyD')) changeOpt(menuSel - MENU.length, 1)
    if (code === 'KeyJ' || code === 'KeyZ' || code === 'Enter' || code === 'Space') {
      if (menuSel < MENU.length) startMatch(MENU[menuSel].mode); else changeOpt(menuSel - MENU.length, 1)
    }
    return
  }
  if (scene === 'fight') {
    if (code === 'Escape') paused = !paused
    if (paused && code === 'KeyQ') { scene = 'menu'; paused = false }
    if (G && G.phase === 'end' && (code === 'KeyJ' || code === 'Enter' || code === 'Space')) scene = 'menu'
  }
}

function drawMenu() {
  const bg = SHEETS['stage/desert']
  ctx.imageSmoothingEnabled = false
  if (bg) ctx.drawImage(bg.img, -120, 0)
  ctx.fillStyle = 'rgba(20,10,30,.45)'; ctx.fillRect(0, 0, SIM.VIEW, 270)
  const ch1 = ROSTER[pick[0]], ch2 = ROSTER[pick[1]]
  drawCell(ctx, ch1 + '/idle', Math.floor(performance.now() / 160) % 4, 100, 236, 1, false)
  drawCell(ctx, ch2 + '/idle', (Math.floor(performance.now() / 160) + 2) % 4, 380, 236, -1, ch1 === ch2)
  txt(ctx, 'シェン有利3', SIM.VIEW / 2, 54, { align: 'center', size: 34, color: '#ffe9a8', shadowColor: '#5a1838' })
  const items = [...MENU.map(m => m.label),
    '1P：◀ ' + CHARS[ch1].name + ' ▶', '2P：◀ ' + CHARS[ch2].name + ' ▶', 'CPU の強さ：◀ ' + LEVEL_NAME[LEVELS[level]] + ' ▶']
  items.forEach((s, i) => {
    const y = 100 + i * 20 + (i >= MENU.length ? 6 : 0), on = i === menuSel
    if (on) { ctx.fillStyle = 'rgba(255,90,140,.55)'; ctx.fillRect(SIM.VIEW / 2 - 90, y - 9, 180, 18) }
    txt(ctx, s, SIM.VIEW / 2, y, { align: 'center', size: 12, color: on ? '#fff' : '#e9dcff' })
  })
  txt(ctx, '↑↓ で選ぶ　←→ で変える　J で決定', SIM.VIEW / 2, 250, { align: 'center', size: 10, color: '#cbbfe0' })
}

function drawOverlay() {
  if (paused) {
    ctx.fillStyle = 'rgba(10,5,20,.6)'; ctx.fillRect(0, 0, SIM.VIEW, 270)
    txt(ctx, 'ポーズ', SIM.VIEW / 2, 110, { align: 'center', size: 22 })
    txt(ctx, 'Esc：つづける　Q：メニューへ　H：当たり判定', SIM.VIEW / 2, 140, { align: 'center', size: 11 })
  }
  if (G.phase === 'end') {
    ctx.fillStyle = 'rgba(10,5,20,.55)'; ctx.fillRect(0, 80, SIM.VIEW, 90)
    const s = G.result < 0 ? '引き分け' : playerName(G, G.result) + ' の勝利'
    txt(ctx, s, SIM.VIEW / 2, 115, { align: 'center', size: 24, color: '#ffe9a8' })
    txt(ctx, 'J でメニューへ', SIM.VIEW / 2, 148, { align: 'center', size: 11 })
  }
  if (mode === 'training') txt(ctx, 'トレーニング　相手：' + DUMMY[dummy] + '（T で切替）　H：当たり判定　Esc：ポーズ', 8, 262, { size: 9, color: '#e9dcff' })
}

let last = 0, acc = 0
function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min(250, now - (last || now)); last = now
  help.style.display = scene === 'menu' ? '' : 'none'
  if (scene === 'menu') { drawMenu(); return }
  if (!paused) {
    acc += dt
    let n = 0
    while (acc >= 1000 / 60 && n < 15) {
      const pad = readPad()
      const i1 = cpus[0] ? cpuInput(G, 0, cpus[0]) : pad
      const i2 = cpus[1] ? cpuInput(G, 1, cpus[1]) : mode === 'training' ? dummyInput(G) : noInput()
      step(G, i1, i2)
      takeEvents(G)
      acc -= 1000 / 60; n++
    }
    if (n === 15) acc = 0
  }
  drawGame(ctx, G, { boxes })
  drawOverlay()
}

loadSheets().then(() => {
  if (Q.has('test')) {
    let r
    try { r = runTests() } catch (e) { r = { ok: false, cases: [{ name: 'crash: ' + e.message, pass: false, stack: e.stack }] } }
    document.getElementById('out').textContent = JSON.stringify(r, null, 1)
    // 失敗したときは、失敗した試験の名前を題に書く（画面なしの実行で、すぐわかるように）
    document.title = r.ok ? 'PASS' : 'FAIL: ' + r.cases.filter(c => !c.pass).map(c => c.name).join(' / ')
    return
  }
  if (Q.has('shot')) { shot(Q.get('shot')); return }
  // 先を読む CPU の表（重い）：?bench=bots.12.2 など
  if (Q.has('bench')) {
    let r
    try { r = runBench(Q.get('bench')) } catch (e) { r = { crash: e.message, stack: e.stack } }
    document.getElementById('out').textContent = JSON.stringify(r, null, 1)
    document.title = r.crash ? 'CRASH' : 'DONE'
    return
  }
  requestAnimationFrame(frame)
})

// 確認用の静止画：?shot=場面 で、その場面まで計算を進めて1枚描く
function shot(kind) {
  if (kind === 'menu') { drawMenu(); return }
  if (kind === 'scenes') {
    // set=olaf2 はオラフの場面の後ろ半分（1枚に入らないため）
    const set = Q.get('set') || location.hash.slice(1) // #olaf2 でも選べる
    const from = /^(olaf|thresh)@(\d+)$/.exec(set) // #olaf@16 なら 16 番目から
    const SETS = { olaf: OLAF_SCENES, thresh: THRESH_SCENES }
    const LIST = SETS[set] || (set === 'olaf2' ? OLAF_SCENES.slice(10) : from ? SETS[from[1]].slice(+from[2]) : SCENES)
    const cols = 2, rows = Math.ceil(LIST.length / cols)
    cv.width = SIM.VIEW * cols; cv.height = 290 * rows; noFit = true
    cv.style.cssText = 'width:' + cv.width * 2 + 'px;height:' + cv.height * 2 + 'px'
    document.getElementById('wrap').style.cssText = 'position:static'
    LIST.forEach(([name, make], i) => {
      ctx.save(); ctx.translate((i % cols) * SIM.VIEW, Math.floor(i / cols) * 290)
      ctx.beginPath(); ctx.rect(0, 0, SIM.VIEW, 290); ctx.clip()
      const g = make(); if (g) drawGame(ctx, g, { boxes: Q.has('boxes') })
      ctx.fillStyle = '#000'; ctx.fillRect(0, 270, SIM.VIEW, 20)
      txt(ctx, (i + 1) + '. ' + name, 6, 280, { size: 11 })
      ctx.restore()
    })
    help.style.display = 'none'
    return
  }
  help.style.display = 'none'
  const seed = +(Q.get('seed') || 3)
  G = newGame({ seed })
  const c1 = makeCpu(seed * 3 + 1), c2 = makeCpu(seed * 5 + 2)
  const until = +(Q.get('f') || 400)
  for (let f = 0; f < until; f++) { step(G, cpuInput(G, 0, c1), cpuInput(G, 1, c2)); G.ev.length = 0 }
  drawGame(ctx, G, { boxes: Q.has('boxes') })
  drawOverlay()
}
