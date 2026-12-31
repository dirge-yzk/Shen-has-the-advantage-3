// 戦いの計算。描画とは分けてある。同じ種と同じ入力なら、必ず同じ結果になる。
// HP は 1/10 単位の整数で持つ（表示の 100 = 内部の 1000）。削り 1/10 を整数で扱うため。

const SIM = {
  STAGE: 720, VIEW: 480, FLOOR: 228, WALL: 24,
  HP: 1000, ROUND: 99 * 60, WINS: 2,
  INTRO: 100, KO_TIME: 200,
  STOP_HIT: 8, STOP_BLOCK: 6,
  PUSH_HIT: 14, PUSH_BLOCK: 18, PUSH_T: 8,
  BUF: 4, PREJUMP: 4, LAND: 4, DOWN_TIME: 50, WAKE: 18,
}

const noInput = () => ({ l: 0, r: 0, u: 0, d: 0, a: 0, s: 0 })

function rand(G) {
  let t = G.seed = (G.seed + 0x6D2B79F5) | 0
  t = Math.imul(t ^ t >>> 15, t | 1)
  t ^= t + Math.imul(t ^ t >>> 7, t | 61)
  return ((t ^ t >>> 14) >>> 0) / 4294967296
}

function newPlayer(ch, idx) {
  return {
    idx, ch, c: CHARS[ch], x: 0, y: 0, px: 0, vx: 0, vy: 0, face: 1, hp: SIM.HP,
    st: 'idle', t: 0, mv: null, hitDone: false, stun: 0, low: false,
    pushV: 0, pushT: 0, buf: 0, jdir: 0, walkDir: 0, land: 0, landCell: -1,
    inp: noInput(), prev: noInput(), calm: 0,
  }
}

function newGame(o = {}) {
  const G = {
    seed: (o.seed ?? 1) | 0, f: 0, phase: 'intro', pt: 0, round: 1, wins: [0, 0],
    timer: SIM.ROUND, stop: 0, training: !!o.training, result: null, koBy: null,
    p: [newPlayer(o.p1 || 'shen', 0), newPlayer(o.p2 || 'shen', 1)], ev: [],
  }
  resetRound(G)
  return G
}

function resetRound(G) {
  const mid = SIM.STAGE / 2
  G.p.forEach((p, i) => {
    Object.assign(p, newPlayer(p.ch, i), { hp: SIM.HP })
    p.x = p.px = mid + (i ? 80 : -80)
    p.face = i ? -1 : 1
  })
  G.timer = SIM.ROUND
  G.phase = 'intro'; G.pt = 0; G.stop = 0; G.koBy = null
}

const onGround = p => p.y <= 0 && p.st !== 'air' && p.st !== 'airhit' && !(p.st === 'atk' && p.mv.air)
const canAct = p => p.st === 'idle' || p.st === 'walk' || p.st === 'crouch'
const isAir = p => p.st === 'air' || p.st === 'airhit' || (p.st === 'atk' && p.mv.air)
function rel(p) {
  const I = p.inp
  return { fwd: p.face > 0 ? I.r : I.l, back: p.face > 0 ? I.l : I.r, up: I.u, down: I.d }
}
function setSt(p, st) { if (p.st !== st) { p.st = st; p.t = 0 } }

function startMove(G, p, id) {
  const m = p.c.moves[id]
  p.st = 'atk'; p.mv = m; p.t = 0; p.hitDone = false; p.buf = 0
  if (!m.air) p.vx = 0
  G.ev.push({ k: 'swing', p: p.idx })
}

// 1人分の操作と状態の進行
function control(G, p, o) {
  const c = p.c, I = p.inp, P = p.prev, R = rel(p)
  if (I.a && !P.a) p.buf = SIM.BUF
  else if (p.buf > 0) p.buf--
  p.t++
  switch (p.st) {
    case 'idle': case 'walk': case 'crouch': {
      if (p.buf > 0) { startMove(G, p, pickMove(false, R.fwd, R.back, R.down)); break }
      if (R.up) { setSt(p, 'prejump'); p.vx = 0; break }
      if (R.down) { setSt(p, 'crouch'); p.vx = 0; break }
      if (R.fwd || R.back) {
        const d = R.fwd ? 1 : -1
        if (p.st !== 'walk' || p.walkDir !== d) { p.st = 'walk'; p.t = 0; p.walkDir = d }
        p.vx = d * p.face * (d > 0 ? c.walkF : c.walkB)
      } else { setSt(p, 'idle'); p.vx = 0 }
      break
    }
    case 'prejump':
      if (p.t >= SIM.PREJUMP) {
        const d = R.fwd ? 1 : R.back ? -1 : 0
        p.st = 'air'; p.t = 0; p.jdir = d
        p.vy = c.jumpV; p.vx = d * p.face * (d > 0 ? c.jumpF : c.jumpB); p.y = .01
        p.baseVx = p.vx
      }
      break
    case 'air':
      airControl(p, R)
      if (p.buf > 0) startMove(G, p, pickMove(true, R.fwd, R.back, R.down))
      break
    case 'atk': {
      const m = p.mv
      if (m.advance && p.t <= m.startup) p.vx = p.face * m.advance
      else if (!m.air) p.vx = 0
      if (m.dive && p.t === m.startup) { p.vx = p.face * m.dive.vx; p.vy = m.dive.vy }
      if (m.dive && p.t < m.startup) p.vy = Math.max(p.vy, 0) * .5
      if (m.air && !m.dive) airControl(p, R)
      if (!m.air && p.t >= m.total) { setSt(p, R.down ? 'crouch' : 'idle'); p.mv = null }
      break
    }
    case 'land':
      p.vx = 0
      if (p.t >= p.land) { setSt(p, R.down ? 'crouch' : 'idle'); p.landCell = -1 }
      break
    case 'hit': case 'block':
      p.vx = 0
      if (--p.stun <= 0) setSt(p, R.down ? 'crouch' : 'idle')
      break
    case 'airhit':
      break
    case 'down':
      p.vx = 0
      if (p.hp > 0 && p.t >= SIM.DOWN_TIME + SIM.WAKE) setSt(p, 'idle')
      break
    case 'win':
      p.vx = 0
      break
  }
}

function airControl(p, R) {
  if (p.baseVx === undefined) p.baseVx = p.vx
  const want = R.fwd ? p.face : R.back ? -p.face : 0
  p.vx += want * p.c.airCtl
  p.vx = Math.max(p.baseVx - p.c.airCtlMax, Math.min(p.baseVx + p.c.airCtlMax, p.vx))
}

// 動きと着地
function physics(G, p) {
  p.px = p.x
  if (isAir(p)) {
    p.vy -= p.c.gravity
    p.y += p.vy
    p.x += p.vx
    if (p.y <= 0) { p.y = 0; p.vy = 0; landed(G, p) }
  } else p.x += p.vx
  if (p.pushT > 0) {
    // 押し戻し。壁で止まった分は、攻撃した側が下がる
    const lo = SIM.WALL, hi = SIM.STAGE - SIM.WALL
    const nx = p.x + p.pushV, cx = Math.max(lo, Math.min(hi, nx))
    p.x = cx; p.pushT--
    const a = G.p[p.pushFrom]
    if (nx !== cx && a && onGround(a)) a.x -= nx - cx
  }
}

function landed(G, p) {
  if (p.st === 'airhit') { setSt(p, 'down'); p.vx = 0; G.ev.push({ k: 'thud', p: p.idx }); return }
  const m = p.st === 'atk' ? p.mv : null
  p.vx = 0; p.baseVx = undefined
  p.st = 'land'; p.t = 0
  p.land = m && m.landTime ? m.landTime : SIM.LAND
  p.landCell = m && m.landCell !== undefined ? m.landCell : -1
  p.landMv = m
  p.mv = null
}

// 押し合いと、ステージの端、画面の幅
function separate(G) {
  const [a, b] = G.p
  const pa = pushBox(a), pb = pushBox(b)
  if (pa && pb && pa[0] < pb[2] && pb[0] < pa[2] && pa[1] < pb[3] && pb[1] < pa[3]) {
    const s = a.x < b.x ? -1 : a.x > b.x ? 1 : (a.face > 0 ? -1 : 1)
    const ov = Math.min(pa[2], pb[2]) - Math.max(pa[0], pb[0])
    a.x += s * ov / 2; b.x -= s * ov / 2
  }
  const lo = SIM.WALL, hi = SIM.STAGE - SIM.WALL, gap = SIM.VIEW - 2 * SIM.WALL
  for (const p of G.p) p.x = Math.max(lo, Math.min(hi, p.x))
  // 画面より離れない
  const d = Math.abs(a.x - b.x)
  if (d > gap) {
    const ex = d - gap
    const away = p => { const o = G.p[1 - p.idx]; return Math.sign(p.x - p.px) === Math.sign(p.x - o.x) ? Math.abs(p.x - p.px) : 0 }
    let ea = Math.min(ex, away(a)), eb = Math.min(ex - ea, away(b))
    const left = ex - ea - eb
    a.x -= Math.sign(a.x - b.x) * (ea + left / 2); b.x -= Math.sign(b.x - a.x) * (eb + left / 2)
  }
  // まだ重なっていれば、壁にいない方を動かす
  const pa2 = pushBox(a), pb2 = pushBox(b)
  if (pa2 && pb2 && pa2[0] < pb2[2] && pb2[0] < pa2[2] && pa2[1] < pb2[3] && pb2[1] < pa2[3]) {
    const ov = Math.min(pa2[2], pb2[2]) - Math.max(pa2[0], pb2[0])
    const s = a.x < b.x ? -1 : 1
    if (a.x <= lo + .01 || a.x >= hi - .01) b.x -= s * ov; else a.x += s * ov
  }
}

function pushBox(p) {
  const k = p.c.push
  if (p.st === 'down') return null
  if (isAir(p)) return [p.x - k.w, p.y + k.airY, p.x + k.w, p.y + k.airY + k.airH]
  return [p.x - k.w, 0, p.x + k.w, k.h]
}

// 箱を世界の座標へ
function worldBox(p, b) {
  const x1 = p.face > 0 ? p.x + b[0] : p.x - b[2]
  const x2 = p.face > 0 ? p.x + b[2] : p.x - b[0]
  return [x1, p.y + b[1], x2, p.y + b[3]]
}

function hurtBoxes(p) {
  const h = p.c.hurt
  switch (p.st) {
    case 'airhit': case 'down': case 'win': return []
    case 'air': return [worldBox(p, h.air)]
    case 'crouch': return [worldBox(p, h.crouch)]
    case 'hit': case 'block': return [worldBox(p, p.low ? h.crouch : h.stand)]
    case 'atk': {
      const m = p.mv
      if (m.air) return [worldBox(p, h.air)]
      const out = [worldBox(p, m.hurt || (m.crouching ? h.crouch : h.stand))]
      if (m.ext && p.t >= m.startup) out.push(worldBox(p, m.ext))
      return out
    }
    case 'land': return [worldBox(p, p.landMv && p.landMv.dive ? h.crouch : h.stand)]
    default: return [worldBox(p, h.stand)]
  }
}

function hitBox(p) {
  if (p.st !== 'atk' || p.hitDone) return null
  const m = p.mv
  const on = m.dive ? p.t >= m.startup : p.t >= m.startup && p.t < m.startup + m.active
  return on ? worldBox(p, m.box) : null
}

const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

function airRemain(a, m) {
  let y = a.y, vy = a.vy, n = 0
  while (y > 0 && n < 300) { vy -= a.c.gravity; y += vy; n++ }
  return n + (m.landTime || SIM.LAND)
}

function canGuard(d, a, guard) {
  if (!(canAct(d) || d.st === 'block')) return false
  const I = d.inp
  const away = a.x > d.x ? I.l : a.x < d.x ? I.r : (d.face > 0 ? I.l : I.r)
  if (!away) return false
  if (guard === 'stand') return !I.d
  if (guard === 'crouch') return !!I.d
  return true
}

function checkHits(G) {
  const hits = []
  for (const a of G.p) {
    const d = G.p[1 - a.idx], hb = hitBox(a)
    if (!hb) continue
    const hurt = hurtBoxes(d).find(h => overlap(hb, h))
    if (hurt) hits.push({ a, d, hb, hurt, m: a.mv, at: a.t })
  }
  for (const h of hits) applyHit(G, h)
}

// 相打ちでも両方当たるよう、技は当たった時点のものを使う
function applyHit(G, { a, d, hb, hurt, m, at }) {
  const blocked = canGuard(d, a, m.guard)
  const dir = Math.sign(d.x - a.x) || a.face
  a.hitDone = true
  d.hp = Math.max(G.training ? 1 : 0, d.hp - (blocked ? m.dmg : m.dmg * 10))
  G.stop = blocked ? SIM.STOP_BLOCK : SIM.STOP_HIT
  const fx = (Math.max(hb[0], hurt[0]) + Math.min(hb[2], hurt[2])) / 2
  const fy = (Math.max(hb[1], hurt[1]) + Math.min(hb[3], hurt[3])) / 2
  G.ev.push({ k: blocked ? 'block' : 'hit', x: fx, y: fy, p: d.idx, dmg: m.dmg })
  if (!blocked && (isAir(d) || d.st === 'prejump' || d.hp === 0)) {
    // 空中で食らったら（または KO なら）ダウン
    d.st = 'airhit'; d.t = 0; d.mv = null
    d.vy = d.hp === 0 ? 5 : 4; d.vx = dir * 2; d.y = Math.max(d.y, .01)
    if (d.hp === 0) koStart(G)
    return
  }
  // 空中技は、攻撃した側が着地して動けるまでのフレームを先に数える。コンボにならないように
  const remain = m.air ? airRemain(a, m) : m.total - at
  d.stun = remain + (blocked ? m.onBlock : m.onHit)
  d.low = blocked ? !!d.inp.d : canAct(d) ? d.st === 'crouch' : d.st === 'hit' ? d.low : d.st === 'atk' ? !!d.mv.crouching : false
  d.st = blocked ? 'block' : 'hit'; d.t = 0; d.mv = null; d.vx = 0
  d.pushV = dir * (blocked ? SIM.PUSH_BLOCK : SIM.PUSH_HIT) / SIM.PUSH_T; d.pushT = SIM.PUSH_T
  d.pushFrom = a.idx
  if (d.hp === 0) { d.st = 'airhit'; d.vy = 5; d.vx = dir * 2; d.y = .01; koStart(G) }
}



function faceEachOther(G) {
  for (const p of G.p) {
    const o = G.p[1 - p.idx]
    if ((canAct(p) || p.st === 'land' || p.st === 'prejump') && o.x !== p.x) p.face = o.x > p.x ? 1 : -1
  }
}

function koStart(G) {
  if (G.phase !== 'fight') return
  G.phase = 'ko'; G.pt = 0; G.koBy = 'ko'
}

function roundWinner(G) {
  const [a, b] = G.p
  if (a.hp === b.hp) return -1
  return a.hp > b.hp ? 0 : 1
}

// 1フレーム進める
function step(G, i1, i2) {
  G.f++
  G.p[0].prev = G.p[0].inp; G.p[1].prev = G.p[1].inp
  const free = G.phase === 'fight' || G.phase === 'ko'
  G.p[0].inp = G.phase === 'fight' ? { ...i1 } : noInput()
  G.p[1].inp = G.phase === 'fight' ? { ...i2 } : noInput()
  if (G.phase === 'end') return
  if (G.stop > 0) {
    G.stop--
    for (const p of G.p) if (p.inp.a && !p.prev.a) p.buf = SIM.BUF
    return
  }
  G.pt++
  if (G.phase === 'intro') {
    for (const p of G.p) p.t++
    if (G.pt >= SIM.INTRO) { G.phase = 'fight'; G.pt = 0 }
    return
  }
  if (!free) return
  for (const p of G.p) control(G, p, G.p[1 - p.idx])
  for (const p of G.p) physics(G, p)
  separate(G)
  faceEachOther(G)
  if (G.phase === 'fight') checkHits(G)

  if (G.phase === 'fight') {
    if (G.training) {
      for (const p of G.p) {
        if (canAct(p)) p.calm++; else p.calm = 0
        if (p.calm > 60) p.hp = SIM.HP
        if (p.hp <= 0) p.hp = 1
      }
    } else if (--G.timer <= 0) { G.timer = 0; G.phase = 'ko'; G.pt = 0; G.koBy = 'time' }
  }
  if (G.phase === 'ko') koPhase(G)
}

function koPhase(G) {
  const w = G.koBy === 'time' ? roundWinner(G) : (G.p[0].hp === 0 && G.p[1].hp === 0 ? -1 : G.p[0].hp === 0 ? 1 : 0)
  if (G.pt === 70 && w >= 0) {
    const p = G.p[w]
    if (!isAir(p)) { p.st = 'win'; p.t = 0; p.mv = null; p.vx = 0 }
  }
  if (G.pt === 70 && w >= 0 && G.p[w].st !== 'win') G.pt--
  if (G.pt >= SIM.KO_TIME) {
    if (w < 0) { G.wins[0]++; G.wins[1]++ } else G.wins[w]++
    G.lastWinner = w
    if (G.wins[0] >= SIM.WINS || G.wins[1] >= SIM.WINS) {
      G.phase = 'end'
      G.result = G.wins[0] === G.wins[1] ? -1 : G.wins[0] > G.wins[1] ? 0 : 1
    } else { G.round++; resetRound(G) }
  }
}

// 状態の要約（同じ結果かを比べるため）
function hashGame(G) {
  let h = 2166136261
  const s = JSON.stringify([G.f, G.phase, G.round, G.wins, G.timer, G.p.map(p => [p.st, p.t, p.hp, Math.round(p.x * 100), Math.round(p.y * 100)])])
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(16)
}
