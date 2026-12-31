// CPU。相手の様子は少し遅れて見る（反応の遅れ）。乱数は自分の種から作るので、結果は毎回同じ。

const CPU_LEVEL = {
  easy: { delay: 18, guard: .45, read: .5, aa: .25, poke: .05, jump: .008, punish: .3 },
  normal: { delay: 13, guard: .7, read: .7, aa: .55, poke: .08, jump: .01, punish: .6 },
  hard: { delay: 9, guard: .88, read: .85, aa: .8, poke: .1, jump: .012, punish: .85 },
}

function makeCpu(seed, level = 'normal') {
  return { seed: seed | 0, k: CPU_LEVEL[level], hist: [], plan: null, until: 0, seen: null, guardAs: null }
}

function cpuRand(m) {
  let t = m.seed = (m.seed + 0x6D2B79F5) | 0
  t = Math.imul(t ^ t >>> 15, t | 1)
  t ^= t + Math.imul(t ^ t >>> 7, t | 61)
  return ((t ^ t >>> 14) >>> 0) / 4294967296
}

// 相手の様子の写し
function snap(o) {
  return { st: o.st, t: o.t, x: o.x, y: o.y, vx: o.vx, mv: o.mv, face: o.face }
}

function cpuInput(G, idx, m) {
  const me = G.p[idx], foe = G.p[1 - idx], k = m.k
  m.hist.push(snap(foe))
  if (m.hist.length > k.delay) m.hist.shift()
  const o = m.hist[0]
  const dist = Math.abs(o.x - me.x)
  const toward = o.x > me.x ? 1 : -1
  const out = noInput()
  const hold = dir => { if (dir > 0) out.r = 1; else if (dir < 0) out.l = 1 }
  if (G.phase !== 'fight') return out

  // 相手の攻撃が見えたら、一度だけガードするかを決める
  const threat = o.st === 'atk' && o.mv && dist < reachOf(o.mv) + 40
  const air = o.st === 'air' || (o.st === 'atk' && o.mv && o.mv.air)
  if (threat) {
    if (m.seen !== o.mv || m.seenEnd < G.f) {
      m.seen = o.mv; m.seenEnd = G.f + o.mv.total + 10
      const g = cpuRand(m) < k.guard
      let as = null
      if (g) {
        const right = o.mv.guard === 'crouch' ? 'low' : o.mv.guard === 'stand' ? 'high' : (cpuRand(m) < .5 ? 'low' : 'high')
        as = cpuRand(m) < k.read ? right : (right === 'low' ? 'high' : 'low')
      }
      m.guardAs = as
    }
    if (m.guardAs && (canAct(me) || me.st === 'block')) {
      hold(-toward)
      if (m.guardAs === 'low') out.d = 1
      return out
    }
  } else if (me.st !== 'block') m.seen = null

  if (me.st === 'block') { hold(-toward); if (me.low) out.d = 1; return out }

  // 続けている動きがあれば続ける
  if (m.plan && G.f < m.until) { Object.assign(out, m.plan(me, toward)); return out }
  m.plan = null

  if (!canAct(me)) {
    if (me.st === 'air' && dist < 110 && cpuRand(m) < .15) { out.a = 1; if (cpuRand(m) < .3) out.d = 1 }
    return out
  }

  // 相手が飛んで近づいてくるなら対空
  if (air && o.y > 15 && (dist < 70 || (dist < 120 && Math.sign(o.vx) === -toward))) {
    if (cpuRand(m) < k.aa / 8) { hold(-toward); out.a = 1; return out }
  }
  // 相手の隙に反撃
  const recovering = (o.st === 'atk' && o.mv && !o.mv.air && o.t > o.mv.startup + o.mv.active) || o.st === 'land'
  if (recovering && dist < 140 && cpuRand(m) < k.punish / 4) {
    out.a = 1; if (dist > 115) hold(toward); return out
  }
  // 間合いに入っていれば技を振る
  if (dist < 150 && cpuRand(m) < k.poke) {
    const r = cpuRand(m)
    if (dist < 120 && r < .3) out.d = 1
    else if (r < .6) hold(toward)
    out.a = 1
    return out
  }
  // ときどき飛び込む
  if (dist > 110 && dist < 230 && cpuRand(m) < k.jump) {
    m.plan = (me, t) => ({ u: 1, ...(t > 0 ? { r: 1 } : { l: 1 }) }); m.until = G.f + 6
    return out
  }
  // 間合いの近くでは、先にガードを固めることもある（見てからでは間に合わない技があるため）
  const r = cpuRand(m)
  if (dist < 175 && canAct(foe) && r < k.guard * .18) {
    const low = cpuRand(m) < .45
    m.plan = (me, t) => ({ ...(t > 0 ? { l: 1 } : { r: 1 }), d: low ? 1 : 0 })
    m.until = G.f + 8 + Math.floor(cpuRand(m) * 10)
    Object.assign(out, m.plan(me, toward))
    return out
  }
  // 歩いて間合いを調整する
  const want = 150 + (cpuRand(m) - .5) * 60
  if (dist > want + 10) m.plan = (me, t) => (t > 0 ? { r: 1 } : { l: 1 })
  else if (dist < want - 40 && r < .4) m.plan = (me, t) => (t > 0 ? { l: 1 } : { r: 1 })
  else if (r < .2) m.plan = () => ({ d: 1 })
  else m.plan = () => ({})
  m.until = G.f + 8 + Math.floor(cpuRand(m) * 16)
  Object.assign(out, m.plan(me, toward))
  return out
}

function reachOf(mv) { return mv.box[2] }
