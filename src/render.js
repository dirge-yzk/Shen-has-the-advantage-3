// 描画。戦いの計算（sim.js）の状態を読むだけで、書き換えない。

const SHEETS = {}
function loadSheets() {
  const keys = Object.keys(ASSETS.img)
  return Promise.all(keys.map(k => new Promise(res => {
    const im = new Image()
    im.onload = () => {
      const m = ASSETS.meta[k] || (k === 'shen/sheet' ? { cell: [248, 172], anchor: [72, 166] } : { cell: [im.width, im.height], anchor: [0, 0] })
      SHEETS[k] = { key: k, img: im, w: m.cell[0], h: m.cell[1], ax: m.anchor[0], ay: m.anchor[1], cols: Math.max(1, Math.round(im.width / m.cell[0])), n: m.frames ? m.frames.length : 12, alt: null }
      res()
    }
    im.src = ASSETS.img[k]
  })))
}

// 2人目が同じキャラのときの色違い
function altSheet(s) {
  if (s.alt) return s.alt
  const c = document.createElement('canvas'); c.width = s.img.width; c.height = s.img.height
  const x = c.getContext('2d'); x.drawImage(s.img, 0, 0)
  // 紫と青は赤茶に、ピンクは金色に。肌と銀はそのまま
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, ch = mx - mn
    if (ch < .08) continue
    let h = mx === r ? ((g - b) / ch) % 6 : mx === g ? (b - r) / ch + 2 : (r - g) / ch + 4
    h = (h * 60 + 360) % 360
    const sat = ch / (1 - Math.abs(2 * l - 1))
    let nh, boost = 1.05
    if (s.key.startsWith('thresh/')) {
      // スレッシュ：緑の霊の炎とランタンを、赤むらさきに
      if (h >= 85 && h < 185) { nh = 330 + (h - 135) * .3; boost = 1.2 }
      else continue
    } else if (s.key.startsWith('olaf/')) {
      // オラフ：青緑のズボンと宝石を、はっきりした紫に。あごひげ・肌・毛皮はそのまま
      if (h >= 150 && h < 235) { nh = 280 + (h - 190) * .3; boost = 1.9 }
      else continue
    } else if (h >= 200 && h < 315) nh = 8 + (h - 260) * .2
    else if (h >= 315 && h < 352) nh = 44
    else continue
    const C = (1 - Math.abs(2 * l - 1)) * Math.min(1, sat * boost), X = C * (1 - Math.abs((nh / 60) % 2 - 1)), m = l - C / 2
    const k = Math.floor(((nh % 360) + 360) % 360 / 60)
    const [rr, gg, bb] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][k]
    d[i] = (rr + m) * 255; d[i + 1] = (gg + m) * 255; d[i + 2] = (bb + m) * 255
  }
  x.putImageData(im, 0, 0)
  return s.alt = c
}

function drawCell(ctx, key, cell, x, y, face, alt) {
  const s = SHEETS[key]; if (!s) return
  cell = Math.max(0, Math.min(cell, s.n - 1))
  const sx = cell % s.cols * s.w, sy = Math.floor(cell / s.cols) * s.h
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(face, 1)
  ctx.drawImage(alt ? altSheet(s) : s.img, sx, sy, s.w, s.h, -s.ax, -s.ay, s.w, s.h)
  ctx.restore()
}

function cellOfMove(m, t) {
  let acc = 0
  for (let i = 0; i < m.dur.length; i++) { acc += m.dur[i]; if (t < acc) return m.cells[i] }
  return m.cells[m.cells.length - 1]
}

// オラフの地上の斧投げ。振りかぶりは共通。溜めて歩く間は、歩きの絵（olaf/hold-walk）があればそれを、なければ振りかぶりのまま上下に揺らす。
// 投げる動きは、山なりは olaf/toss-lob
function tossPose(p, m, t) {
  if (t < m.startup) {
    const walking = p.holdT > 0 && p.vx !== 0
    if (walking && m.holdWalkSheet && SHEETS[m.holdWalkSheet]) {
      const i = Math.floor(p.holdT / 8) % 6
      return [m.holdWalkSheet, p.walkDir > 0 ? i : 5 - i]
    }
    return [m.sheet, cellOfMove(m, t), 0, walking ? Math.round(Math.abs(Math.sin(p.holdT * .2)) * 3) : 0]
  }
  const i = t < m.startup + m.dur[m.hitCell] ? 0 : 1
  if (m.lobSheet && SHEETS[m.lobSheet]) return [m.lobSheet, m.lobCells[i]]
  return [m.sheet, cellOfMove(m, t)]
}

// 状態から、使う絵とコマを選ぶ
function pose(p) {
  const A = p.c.anim, t = p.t
  switch (p.st) {
    case 'idle': return [A.idle.sheet, A.idle.cells[Math.floor(t / A.idle.each) % 4]]
    case 'walk': {
      const i = Math.floor(t / A.walk.each) % 6
      return [A.walk.sheet, A.walk.cells[p.walkDir > 0 ? i : 5 - i]]
    }
    case 'crouch': return [A.crouch.sheet, t < 3 ? 0 : 1 + Math.floor(t / 16) % 2]
    case 'prejump': return [A.jump.sheet, 0]
    case 'air': if (p.helpless) return [A.jump.sheet, 3]
      return [A.jump.sheet, p.vy > 1.5 ? 1 : p.vy < -1.5 ? 3 : 2]
    case 'land':
      if (p.landCell >= 0 && p.landMv) return [p.landMv.sheet, p.landCell]
      return [A.jump.sheet, 4]
    case 'atk': {
      const m = p.mv
      if (m.kind === 'rush') return [m.sheet, p.t < m.moveFrom ? 0 : p.t < m.moveTo ? Math.floor(p.t / 4) % 4 : 0]
      if (m.kind === 'leap') return [m.sheet, { crouch: 0, rise: 1, apex: 2, dive: 3 }[p.leapPh] ?? 0]
      if (m.kind === 'toss' && m.holdMax) return tossPose(p, m, t)
      if (m.kind === 'spin') {
        if (p.vx !== 0 && m.walkSheet && SHEETS[m.walkSheet]) { const i = Math.floor(t / 6) % 6; return [m.walkSheet, p.walkDir > 0 ? i : 5 - i] }
        return [m.sheet, m.cells[Math.floor(t / 5) % m.cells.length]]
      }
      if (m.kind === 'airhook') { const ph = p.chain ? p.chain.ph : 'done'; return [m.sheet, ph === 'out' ? 0 : ph === 'pull' ? 1 : 2] }
      if (m.kind === 'chain') {
        const ph = p.chain ? p.chain.ph : 'wind'
        return [m.sheet, ph === 'wind' ? (t < m.wind0 ? 0 : m.mode === 'hook' ? 1 : 0) : ph === 'pull' ? m.pullCell : ph === 'done' ? m.recCell : m.outCell]
      }
      if (m.kind === 'dash' && p.dashDir < 0 && m.backSheet && SHEETS[m.backSheet]) return [m.backSheet, cellOfMove({ ...m, cells: m.backCells }, t)]
      return [m.sheet, cellOfMove(m, t)]
    }
    case 'hit':
      if (p.low) return [A.crouchHit.sheet, t < 6 ? 0 : 1]
      return [A.hit.sheet, t < 4 ? 0 : p.stun > 6 ? 1 : 2]
    case 'block': return [p.low ? A.crouchGuard.sheet : A.guard.sheet, p.stun > 3 ? 1 : 0]
    case 'airhit': return [A.airHit.sheet, p.vy > 2 ? 0 : p.vy > -2 ? 1 : 2]
    case 'down': {
      if (t < 6) return [A.down.sheet, 1]
      if (p.hp === 0 || t < SIM.DOWN_TIME) return [A.down.sheet, 2]
      return [A.down.sheet, 3 + Math.min(2, Math.floor((t - SIM.DOWN_TIME) / (SIM.WAKE / 3)))]
    }
    case 'win': return [A.win.sheet, Math.min(3, Math.floor(t / A.win.each))]
    case 'parried': return p.y > 0 ? [A.airHit.sheet, 0] : [A.hit.sheet, 1]
    case 'thrown': return [A.thrown.sheet, p.thrownCell, p.thrownFace]
  }
  return [A.idle.sheet, 0]
}

// 効果（火花など）
const FX = []
let shake = 0
function takeEvents(G) {
  for (const e of G.ev) {
    if (e.k === 'armor' || e.k === 'clash') { FX.push({ k: e.k, x: e.x, y: e.y, t: 0, life: 14 }); sfx(e.k) }
    else if (e.k === 'parry' || e.k === 'tech') {
      FX.push({ k: e.k, x: e.x, y: e.y, t: 0, life: 16 }); sfx(e.k)
      // 取った瞬間：シールドが光ってはじける
      const p = G.p[e.p]
      if (e.k === 'parry' && p && p.mv) { const g = barrierGeom(p.mv.id); FX.push({ k: 'shield', x: p.x + p.face * 12, y: p.y + g.cy, face: p.face, s: g.s, t: 0, life: 12 }) }
    }
    else if (e.k === 'hit' || e.k === 'block') {
      FX.push({ k: e.k, x: e.x, y: e.y, t: 0, life: e.k === 'hit' ? 12 : 9 })
      if (e.k === 'hit') shake = 6
      sfx(e.k)
    } else sfx(e.k)
  }
  G.ev.length = 0
}

function drawFx(ctx, cam) {
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.t++
    if (f.t > f.life) { FX.splice(i, 1); continue }
    const x = Math.round(f.x - cam), y = Math.round(SIM.FLOOR - f.y), k = f.t / f.life
    ctx.save(); ctx.globalAlpha = 1 - k
    if (f.k === 'hit') {
      ctx.fillStyle = '#fff6c8'
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4 + .3, r = 6 + k * 22
        ctx.fillRect(Math.round(x + Math.cos(a) * r) - 1, Math.round(y + Math.sin(a) * r) - 1, 3, 3)
      }
      ctx.fillStyle = '#ffd15a'; const s = Math.round(10 * (1 - k)) + 2; ctx.fillRect(x - s / 2, y - s / 2, s, s)
    } else if (f.k === 'shield') {
      drawShield(ctx, x, y, f.face, f.s, 5 + Math.min(2, Math.floor(k * 3)), 1, f.t)
    } else if (f.k === 'dust') {
      f.x += f.vx; f.y += f.vy
      ctx.globalAlpha = .55 * (1 - k); ctx.fillStyle = '#e8c9a0'
      ctx.beginPath(); ctx.arc(x, y, f.r + k * 6, 0, Math.PI * 2); ctx.fill()
    } else if (f.k === 'parry') {
      // バリアが光ってはじける
      ctx.fillStyle = 'rgba(160,220,255,.5)'
      ctx.beginPath(); ctx.ellipse(x, y, 10 + k * 30, 30 + k * 30, 0, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = '#dff4ff'; ctx.lineWidth = 3
      ctx.beginPath(); ctx.arc(x, y, 4 + k * 36, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 12 - k * 24, y - 1, 24 + k * 48, 2)
    } else if (f.k === 'armor') {
      // スーパーアーマー：赤い光が体を包む
      ctx.strokeStyle = '#ff7a3a'; ctx.lineWidth = 3
      ctx.beginPath(); ctx.ellipse(x, y, 14 + k * 26, 26 + k * 30, 0, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = 'rgba(255,140,60,.35)'; ctx.beginPath(); ctx.ellipse(x, y, 10 + k * 18, 20 + k * 20, 0, 0, Math.PI * 2); ctx.fill()
    } else if (f.k === 'clash') {
      ctx.fillStyle = '#fff'
      for (let j = 0; j < 6; j++) { const a = j * Math.PI / 3, r = 4 + k * 18; ctx.fillRect(Math.round(x + Math.cos(a) * r) - 1, Math.round(y + Math.sin(a) * r) - 1, 3, 3) }
    } else if (f.k === 'tech') {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3
      ctx.beginPath(); ctx.arc(x, y, 4 + k * 30, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 12 - k * 20, y - 1, 24 + k * 40, 2)
    } else {
      ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, 5 + k * 14, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.restore()
  }
}

function camOf(G) {
  const mid = (G.p[0].x + G.p[1].x) / 2
  return Math.max(0, Math.min(SIM.STAGE - SIM.VIEW, mid - SIM.VIEW / 2))
}

// ---- ダッシュの残像と土ぼこり ----
const TRAIL = [[], []]
let trailF = -1, trailG = null
function dashing(p) {
  if (p.st !== 'atk') return false
  const m = p.mv
  if (m.kind === 'dash' || m.kind === 'airdash' || m.kind === 'rush') return p.t >= m.moveFrom - 1 && p.t < m.moveTo + 2
  return m.id === 'dashSlash' && p.t < 6
}
// 1フレームに1回、今の姿を残す（描く回数がフレームと合わなくてもよいように）
function recordTrails(G) {
  if (trailG !== G) { trailG = G; trailF = -1; TRAIL[0].length = TRAIL[1].length = 0 }
  if (G.f === trailF) return
  trailF = G.f
  for (const p of G.p) {
    const T = TRAIL[p.idx]
    if (dashing(p)) {
      const [key, cell, face] = pose(p)
      T.push({ key, cell, face: face || p.face, x: p.x, y: p.y })
      const m = p.mv
      if ((m.kind === 'dash' || m.kind === 'rush') && G.stop === 0) {
        const back = -p.face * (m.kind === 'rush' ? 1 : p.dashDir)
        if (p.t === m.moveFrom) for (let i = 0; i < 4; i++) FX.push({ k: 'dust', x: p.x + back * (6 + i * 5), y: 2, vx: back * (.4 + i * .3), vy: .3 + i * .1, t: 0, life: 18 + i * 3, r: 3 + i })
        else if (p.t % 3 === 0 && p.t < m.moveTo) FX.push({ k: 'dust', x: p.x + back * 10, y: 2, vx: back * .5, vy: .25, t: 0, life: 16, r: 3 })
        if (p.t === m.moveTo) for (let i = 0; i < 3; i++) FX.push({ k: 'dust', x: p.x - back * (14 + i * 4), y: 2, vx: -back * (.5 + i * .3), vy: .35, t: 0, life: 18, r: 3 + i })
      }
    } else T.push(null)
    if (T.length > 14) T.shift()
  }
}
// 青い影の絵（残像用）。シートごとに1回だけ作る
function ghostSheet(s) {
  if (s.ghost) return s.ghost
  const c = document.createElement('canvas'); c.width = s.img.width; c.height = s.img.height
  const g = c.getContext('2d')
  g.drawImage(s.img, 0, 0)
  // シェンは青、オラフ（突進）は赤
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = s.key && s.key.startsWith('olaf/') ? 'rgb(255,110,60)' : 'rgb(110,170,255)'; g.fillRect(0, 0, c.width, c.height)
  return (s.ghost = c)
}
function drawTrail(ctx, idx, cam) {
  const T = TRAIL[idx]
  // オラフの突進は、残像どうしの間を広めに取る（重なって、ただのもやに見えないように）
  const last = T[T.length - 1], wide = last && last.key.startsWith('olaf/')
  for (let age = 8; age >= 2; age -= 2) {
    const e = T[T.length - 1 - (wide ? age + (age >> 1) : age)]
    if (!e) continue
    const s = SHEETS[e.key]; if (!s) continue
    const cell = Math.max(0, Math.min(e.cell, s.n - 1))
    const sx = cell % s.cols * s.w, sy = Math.floor(cell / s.cols) * s.h
    // オラフの突進の残像は、体が大きく色も暗いので濃いめに
    ctx.save(); ctx.globalAlpha = (e.key.startsWith('olaf/') ? .75 : .5) - age * .05
    ctx.translate(Math.round(e.x - cam), Math.round(SIM.FLOOR - e.y)); ctx.scale(e.face, 1)
    ctx.drawImage(ghostSheet(s), sx, sy, s.w, s.h, -s.ax, -s.ay, s.w, s.h)
    ctx.restore()
  }
}

// ---- 当身の六角形のバリア ----
// 絵（fx/barrier）があればそれを使い、なければ六角形をゲームで描く。上段・下段・空中で同じ絵を使い、位置と大きさだけ変える
function barrierGeom(id) {
  if (id === 'parryLow' || id === 'parryLowCounter') return { cy: 32, s: .65 }
  return { cy: id === 'airParry' || id === 'airParryCounter' ? 66 : 82, s: 1 }
}
function drawShield(ctx, x, y, face, s, cell, alpha, f) {
  const sh = SHEETS['fx/barrier']
  ctx.save(); ctx.translate(x, y); ctx.scale(face * s, s); ctx.globalAlpha = alpha
  if (sh) {
    const c = Math.max(0, Math.min(cell, sh.n - 1))
    ctx.drawImage(sh.img, c % sh.cols * sh.w, Math.floor(c / sh.cols) * sh.h, sh.w, sh.h, -sh.ax, -sh.ay, sh.w, sh.h)
  } else drawHexShield(ctx, cell, f)
  ctx.restore()
}
// 仮の絵：前へふくらんだ縦長の形を、六角形の網で埋める。cell は絵のコマ番号（0〜1 出現、2〜4 持続、5〜7 取った）
function drawHexShield(ctx, cell, f) {
  const rx = 26, ry = 56
  const grow = cell === 0 ? .45 : cell === 1 ? .8 : 1
  const hit = cell >= 5
  ctx.save()
  ctx.beginPath(); ctx.ellipse(-8, 0, rx, ry * grow, 0, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.clip()
  const g = ctx.createLinearGradient(-8, 0, rx - 8, 0)
  g.addColorStop(0, hit ? 'rgba(200,235,255,.25)' : 'rgba(50,120,255,.12)'); g.addColorStop(1, hit ? 'rgba(235,250,255,.75)' : 'rgba(110,190,255,.5)')
  ctx.fillStyle = g; ctx.fillRect(-10, -ry, rx + 4, ry * 2)
  // 六角形の網
  const r = 7, w = r * Math.sqrt(3)
  ctx.lineWidth = 1
  let n = 0
  for (let row = -9; row <= 9; row++) for (let col = -1; col <= 3; col++) {
    const cx = -8 + col * w + (row & 1 ? w / 2 : 0), cy = row * r * 1.5
    const lit = ((row * 7 + col * 13 + Math.floor(f / 6)) % 9 + 9) % 9 === 0
    ctx.strokeStyle = lit || hit ? 'rgba(235,250,255,.95)' : 'rgba(150,215,255,.7)'
    ctx.beginPath()
    for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) }
    ctx.closePath(); ctx.stroke()
    if (lit) { ctx.fillStyle = 'rgba(170,225,255,.45)'; ctx.fill() }
    n++
  }
  ctx.restore()
  // 縁の光
  ctx.strokeStyle = 'rgba(80,170,255,.5)'; ctx.lineWidth = 5
  ctx.beginPath(); ctx.ellipse(-8, 0, rx, ry * grow, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke()
  ctx.strokeStyle = 'rgba(215,242,255,1)'; ctx.lineWidth = 2
  ctx.beginPath(); ctx.ellipse(-8, 0, rx, ry * grow, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke()
}
function drawBarrier(ctx, p, cam, f) {
  if (p.st !== 'atk' || p.mv.kind !== 'parry') return
  const m = p.mv, end = m.startup + m.active
  if (p.t >= end) return
  const { cy, s } = barrierGeom(m.id)
  // 押し続けて上限が近いときは点滅させる
  const left = (m.holdMax - m.active) - p.holdT
  const blink = p.holdT > 0 && left < 12 && f % 4 < 2
  const cell = p.t < m.startup ? (p.t < 2 ? 0 : 1) : 2 + Math.floor(f / 6) % 3
  drawShield(ctx, Math.round(p.x - cam + p.face * 12), Math.round(SIM.FLOOR - p.y - cy), p.face, s, cell, blink ? .45 : 1, f)
}

// 斧を溜めている間は、手の斧が光る（溜めるほど大きく）
function drawAxeGlow(ctx, p, cam, f) {
  if (p.st !== 'atk' || p.mv.kind !== 'toss' || !p.mv.glow || !p.holdT || p.t >= p.mv.startup) return
  const m = p.mv, k = Math.min(1, p.holdT / m.holdMax)
  const x = Math.round(p.x - cam + p.face * m.glow[0]), y = Math.round(SIM.FLOOR - p.y - m.glow[1])
  const r = 8 + k * 14 + (f % 4 < 2 ? 1 : 0)
  ctx.save(); ctx.globalCompositeOperation = 'lighter'
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, 'rgba(255,240,180,' + (.5 + k * .4) + ')'); g.addColorStop(.5, 'rgba(255,150,60,' + (.3 + k * .3) + ')'); g.addColorStop(1, 'rgba(255,90,30,0)')
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
  // 溜めきったら、火花
  if (p.holdT >= m.holdMax - 1 || k > .95) for (let j = 0; j < 4; j++) { const a = f * .7 + j * Math.PI / 2; ctx.fillStyle = '#fff'; ctx.fillRect(x + Math.round(Math.cos(a) * r * .8), y + Math.round(Math.sin(a) * r * .8), 2, 2) }
  ctx.restore()
}

// 飛んでいる斧。回しながら描く。溜めて投げた斧は、赤い尾を引く
function drawAxeTail(ctx, x, cam) {
  if (!x.hold) return
  const k = Math.min(1, x.hold / 30)
  ctx.save(); ctx.globalCompositeOperation = 'lighter'
  for (let i = 1; i <= 3; i++) {
    ctx.fillStyle = 'rgba(255,120,50,' + (.5 * k / i) + ')'
    ctx.beginPath(); ctx.arc(Math.round(x.x - cam - x.vx * i * 2.5), Math.round(SIM.FLOOR - x.y + x.vy * i * 2.5), 14 - i * 3, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}
// スレッシュの鎖：輪の絵を線に沿って並べ、先にフックを描く
// 見せるだけの鎖（当たりには使わない）：頭の上で回す鎖、フックの振りかぶり、コマ投げの鎖
function chainVis(G, p) {
  const s = chainSeg(p); if (s) return s
  if (p.st !== 'atk') return null
  const m = p.mv, t = p.t, f = p.face
  const from = h => [p.x + f * h[0], p.y + h[1]]
  if (m.kind === 'spin') {
    // 水平な輪を横から見る：前後に大きく、上下は少しだけ動く
    const [hx, hy] = from(m.hand), a = t * Math.PI * 2 / m.lap
    return { x0: hx, y0: hy, x1: hx + f * m.radius * Math.cos(a), y1: hy + 10 + 8 * Math.sin(a) }
  }
  if (m.kind === 'chain' && m.mode === 'hook' && p.chain && p.chain.ph === 'wind') {
    // 下の後ろ → 真後ろ → 頭の上 → 前の上、と体の後ろを回す
    const [hx, hy] = from(m.windHand[t < m.wind0 ? 0 : 1]), k = Math.min(1, t / m.startup)
    const th = (250 - 190 * k) * Math.PI / 180
    return { x0: hx, y0: hy, x1: hx + f * 56 * Math.cos(th), y1: hy + 56 * Math.sin(th) }
  }
  if (m.kind === 'grab' && m.hands) {
    // つかみに行く鎖：発生までに 120 まで伸び、外れたら戻る
    const [hx, hy] = from(m.hands[0]), end = m.startup + m.active
    const k = t < m.startup ? t / m.startup : t < end ? 1 : Math.max(0, 1 - (t - end) / 10)
    if (k <= 0) return null
    const len = (grabRange(p, m) - m.hands[0][0]) * k
    return { x0: hx, y0: hy, x1: hx + f * len, y1: hy }
  }
  if (m.kind === 'throw' && p.c.moves.chainGrab && m.sheet === p.c.moves.chainGrab.sheet) {
    // コマ投げ：手から、掛かった相手までの鎖
    const d = G.p[1 - p.idx]
    if (d.st !== 'thrown' || d.thrownBy !== p.idx) return null
    let acc = 0, cell = 0
    for (let i = 0; i < m.dur.length; i++) { cell = i; if (t < acc + m.dur[i]) break; acc += m.dur[i] }
    const [hx, hy] = from(p.c.moves.chainGrab.hands[cell])
    return { x0: hx, y0: hy, x1: d.x, y1: d.y + 60 }
  }
  return null
}
function drawChain(ctx, G, p, cam, alt) {
  const c = chainVis(G, p); if (!c) return
  const L = SHEETS['thresh/chain-link'], H = SHEETS['thresh/hook']
  const x0 = c.x0 - cam, y0 = SIM.FLOOR - c.y0, x1 = c.x1 - cam, y1 = SIM.FLOOR - c.y1
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy)
  const flip = dx < 0 || (dx === 0 && p.face < 0), ang = Math.atan2(dy, flip ? -dx : dx)
  const put = (s, cell, x, y) => {
    const sx = cell % s.cols * s.w, sy = Math.floor(cell / s.cols) * s.h
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); if (flip) ctx.scale(-1, 1); ctx.rotate(ang)
    ctx.drawImage(alt ? altSheet(s) : s.img, sx, sy, s.w, s.h, -s.ax, -s.ay, s.w, s.h)
    ctx.restore()
  }
  if (L) for (let d = 0, i = 0; d < len - 8; d += 9, i++) put(L, i % 2, x0 + dx * d / len, y0 + dy * d / len)
  else { ctx.strokeStyle = '#6a8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke() }
  if (H) put(H, 0, x1, y1)
}
function drawAxes(ctx, G, cam) {
  const s = SHEETS['olaf/axe-projectile']
  for (const x of G.proj) {
    drawAxeTail(ctx, x, cam)
    ctx.save(); ctx.translate(Math.round(x.x - cam), Math.round(SIM.FLOOR - x.y))
    ctx.rotate(Math.sign(x.vx || 1) * x.t * .45); if (x.vx < 0) ctx.scale(-1, 1)
    if (s) ctx.drawImage(s.img, 0, 0, s.w, s.h, -s.ax, -s.ay, s.w, s.h)
    else { ctx.fillStyle = '#ccc'; ctx.fillRect(-8, -8, 16, 16) }
    ctx.restore()
  }
}

function drawGame(ctx, G, opt = {}) {
  let cam = Math.round(camOf(G))
  ctx.imageSmoothingEnabled = false
  let sx = 0, sy = 0
  if (shake > 0) { sx = (shake % 2 ? 2 : -2); sy = (shake % 2 ? -1 : 1); if (G.stop === 0) shake-- }
  ctx.save(); ctx.translate(sx, sy)
  const bg = SHEETS['stage/desert']
  if (bg) ctx.drawImage(bg.img, -cam, 0)
  // 影
  for (const p of G.p) {
    ctx.fillStyle = 'rgba(40,10,30,.28)'
    const w = Math.max(14, 30 - p.y / 6)
    ctx.beginPath(); ctx.ellipse(Math.round(p.x - cam), SIM.FLOOR + 1, w, 4, 0, 0, Math.PI * 2); ctx.fill()
  }
  recordTrails(G)
  // 攻撃している側を手前に
  const order = [...G.p].sort((a, b) => (a.st === 'atk') - (b.st === 'atk'))
  for (const p of order) {
    const [key, cell, face, dy] = pose(p)
    const alt = p.idx === 1 && G.p[0].ch === G.p[1].ch
    drawTrail(ctx, p.idx, cam)
    drawCell(ctx, key, cell, p.x - cam, SIM.FLOOR - p.y - (dy || 0), face || p.face, alt)
    if (p.ch === 'thresh') drawChain(ctx, G, p, cam, alt)
    drawBarrier(ctx, p, cam, G.f)
    drawAxeGlow(ctx, p, cam, G.f)
  }
  drawAxes(ctx, G, cam)
  drawFx(ctx, cam)
  if (opt.boxes) drawBoxes(ctx, G, cam)
  ctx.restore()
  drawHud(ctx, G)
}

function drawBoxes(ctx, G, cam) {
  const rect = (b, c) => { ctx.strokeStyle = c; ctx.strokeRect(Math.round(b[0] - cam) + .5, Math.round(SIM.FLOOR - b[3]) + .5, Math.round(b[2] - b[0]), Math.round(b[3] - b[1])) }
  ctx.lineWidth = 1
  for (const p of G.p) {
    const pb = pushBox(p); if (pb) rect(pb, 'rgba(255,255,255,.5)')
    for (const h of hurtBoxes(p)) rect(h, '#4f9dff')
    const hb = hitBox(p); if (hb) rect(hb, '#ff3b3b')
    ctx.fillStyle = '#7f7'; ctx.fillRect(Math.round(p.x - cam) - 2, Math.round(SIM.FLOOR - p.y), 5, 1)
  }
}

function txt(ctx, s, x, y, o = {}) {
  ctx.font = `${o.bold === false ? '' : 'bold '}${o.size || 10}px 'Yu Gothic UI',Meiryo,sans-serif`
  ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'middle'
  if (o.shadow !== false) { ctx.fillStyle = o.shadowColor || '#1a1020'; ctx.fillText(s, x + 1, y + 1) }
  ctx.fillStyle = o.color || '#fff'; ctx.fillText(s, x, y)
}

function drawHud(ctx, G) {
  const W = SIM.VIEW
  for (let i = 0; i < 2; i++) {
    const p = G.p[i], bw = 180, x = i ? W - 12 - bw : 12, y = 10
    const r = p.hp / SIM.HP
    ctx.fillStyle = '#1a1020'; ctx.fillRect(x - 1, y - 1, bw + 2, 10)
    ctx.fillStyle = '#5a2030'; ctx.fillRect(x, y, bw, 8)
    ctx.fillStyle = r > .3 ? '#ffd44a' : '#ff7a3a'
    const w = Math.ceil(bw * r)
    ctx.fillRect(i ? x + bw - w : x, y, w, 8)
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(i ? x + bw - w : x, y, w, 2)
    // オラフの白い体力（体力のすぐ先に白く）
    if (p.white > 0) {
      const ww = Math.max(1, Math.round(bw * p.white / SIM.HP))
      ctx.fillStyle = '#f2eef8'; ctx.fillRect(i ? x + bw - w - ww : x + w, y, ww, 8)
    }
    txt(ctx, p.c.name + (G.p[0].ch === G.p[1].ch ? (i ? ' 2' : ' 1') : ''), i ? x + bw : x, y + 17, { align: i ? 'right' : 'left', size: 10 })
    txt(ctx, String(Math.ceil(p.hp / 10)), i ? x : x + bw, y + 17, { align: i ? 'left' : 'right', size: 9, color: '#ffe9a8' })
    // スレッシュの鎖のゲージ（半分の所に目盛り）
    if (p.ch === 'thresh') {
      const gw = 70, gx = i ? x + bw - gw : x, gy = y + 24, k = p.gauge / SIM.GAUGE
      ctx.fillStyle = '#1a1020'; ctx.fillRect(gx - 1, gy - 1, gw + 2, 6)
      ctx.fillStyle = '#20302a'; ctx.fillRect(gx, gy, gw, 4)
      ctx.fillStyle = p.gauge >= SIM.GAUGE ? '#aaffd0' : p.gauge >= SIM.GAUGE_HALF ? '#4fe09a' : '#2f8a60'
      const w = Math.round(gw * k); ctx.fillRect(i ? gx + gw - w : gx, gy, w, 4)
      ctx.fillStyle = '#1a1020'; ctx.fillRect(gx + gw / 2, gy, 1, 4)
    }
    for (let k = 0; k < SIM.WINS; k++) {
      const cx = i ? x + bw - 60 - k * 10 : x + 60 + k * 10
      ctx.fillStyle = '#1a1020'; ctx.fillRect(cx - 4, y + 13, 8, 8)
      ctx.fillStyle = G.wins[i] > k ? '#ff5d8f' : '#4a3a55'; ctx.fillRect(cx - 3, y + 14, 6, 6)
    }
  }
  const sec = G.training ? '∞' : String(Math.ceil(G.timer / 60))
  ctx.fillStyle = '#1a1020'; ctx.fillRect(W / 2 - 15, 4, 30, 22)
  txt(ctx, sec, W / 2, 15, { align: 'center', size: 16, color: G.timer < 600 && !G.training ? '#ff8a6a' : '#fff' })

  if (G.phase === 'intro') {
    const s = G.pt < 60 ? 'ROUND ' + G.round : 'FIGHT!'
    txt(ctx, s, W / 2, 110, { align: 'center', size: 28, color: G.pt < 60 ? '#ffe9a8' : '#ff7aa8' })
  }
  if (G.phase === 'ko' && G.pt > 10) {
    const s = G.koBy === 'time' ? 'TIME UP' : (G.p[0].hp === 0 && G.p[1].hp === 0 ? 'DOUBLE K.O.' : 'K.O.')
    txt(ctx, s, W / 2, 100, { align: 'center', size: 30, color: '#ff7aa8' })
    if (G.pt > 70) {
      const w = G.koBy === 'time' ? roundWinner(G) : (G.p[0].hp === 0 && G.p[1].hp === 0 ? -1 : G.p[0].hp === 0 ? 1 : 0)
      txt(ctx, w < 0 ? '引き分け' : playerName(G, w) + ' の勝ち', W / 2, 132, { align: 'center', size: 14 })
    }
  }
}

function playerName(G, i) {
  const p = G.p[i]
  return p.c.name + (G.p[0].ch === G.p[1].ch ? (i ? ' 2' : ' 1') : '')
}

// 音（Web Audio で作る短い音）
let AC = null, muted = false
function sfx(k) {
  if (muted || !AC) return
  const t = AC.currentTime
  const tone = (f1, f2, d, type, vol) => {
    const o = AC.createOscillator(), g = AC.createGain()
    o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d)
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d)
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d)
  }
  const noise = (d, vol, hp) => {
    const n = AC.sampleRate * d, b = AC.createBuffer(1, n, AC.sampleRate), a = b.getChannelData(0)
    for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter()
    f.type = 'highpass'; f.frequency.value = hp; s.buffer = b; g.gain.value = vol
    s.connect(f).connect(g).connect(AC.destination); s.start(t)
  }
  if (k === 'swing') noise(.09, .12, 2500)
  if (k === 'hit') { noise(.12, .35, 300); tone(180, 60, .12, 'square', .12) }
  if (k === 'block') tone(900, 600, .06, 'triangle', .12)
  if (k === 'thud') tone(120, 40, .18, 'sine', .25)
  if (k === 'parry') { tone(1400, 2200, .12, 'triangle', .14); tone(700, 1100, .2, 'sine', .1) }
  if (k === 'tech') tone(600, 300, .1, 'square', .1)
  if (k === 'grab') tone(220, 160, .08, 'square', .1)
  if (k === 'dash') noise(.14, .1, 1200)
  if (k === 'toss') noise(.12, .08, 2400)
  if (k === 'armor') tone(180, 90, .16, 'sawtooth', .14)
  if (k === 'clash') tone(1600, 900, .1, 'square', .1)
}
