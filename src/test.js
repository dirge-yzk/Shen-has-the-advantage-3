// 試験。?test を付けて開くと、戦いの計算だけを速く回して、結果を #out に書く。

function testGame(seed = 1) {
  const G = newGame({ seed })
  G.phase = 'fight'; G.pt = 0
  return G
}
function place(G, x1, x2) {
  G.p[0].x = G.p[0].px = x1; G.p[1].x = G.p[1].px = x2
  G.p[0].face = 1; G.p[1].face = -1
}
// 守りの入力（P2 は右にいて左を向く。後ろ＝右）
const GUARD = { none: {}, stand: { r: 1 }, crouch: { r: 1, d: 1 } }

// 地上技を当てて、当たったか・ガードされたか・何フレーム有利かを測る
function measureGround(id, dist, guard) {
  const G = testGame()
  place(G, 300, 300 + dist)
  const dir = { slash: {}, thrust: { r: 1 }, antiAir: { l: 1 }, lowSlash: { d: 1 } }[id]
  let res = null, tA = -1, tD = -1, f = 0
  for (; f < 200; f++) {
    const i1 = { ...dir, a: f === 1 ? 1 : 0 }
    step(G, i1, GUARD[guard])
    for (const e of G.ev) if (e.k === 'hit' || e.k === 'block') res = e.k
    G.ev.length = 0
    if (res && G.stop === 0) {
      if (tA < 0 && canAct(G.p[0])) tA = f
      if (tD < 0 && canAct(G.p[1])) tD = f
      if (tA >= 0 && tD >= 0) break
    }
  }
  return { res: res || 'miss', adv: tA >= 0 && tD >= 0 ? tD - tA : null }
}

// 跳び込みの空中技。押す時と間合いを変えて、当たったものすべての有利を測る
function measureAir(id, guard) {
  const found = []
  for (let when = 4; when < 40; when += 2) {
    for (const dist of [100, 130, 160, 190]) {
      const G = testGame()
      place(G, 300, 300 + dist)
      let res = null, tA = -1, tD = -1
      for (let f = 0; f < 200; f++) {
        const i1 = { u: f < 3 ? 1 : 0, r: f < 8 ? 1 : 0, a: f === 6 + when ? 1 : 0, d: id === "dive" && f >= 6 + when ? 1 : 0 }
        step(G, i1, GUARD[guard])
        for (const e of G.ev) if (!res && (e.k === "hit" || e.k === "block") && e.p === 1) res = e.k
        G.ev.length = 0
        if (res && G.stop === 0) {
          if (tA < 0 && canAct(G.p[0])) tA = f
          if (tD < 0 && canAct(G.p[1])) tD = f
          if (tA >= 0 && tD >= 0) break
        }
      }
      if (res) found.push({ res, adv: tD - tA, when, dist, y: 0 })
    }
  }
  return found
}

// 前ジャンプの空中 N 攻撃に、対空を早め〜遅めで出す
function antiAirTable() {
  const tally = { aa: 0, jumper: 0, trade: 0, none: 0 }
  for (const dist of [120, 150, 180]) for (const when of [6, 10, 14, 18]) for (let aaAt = 8; aaAt <= 40; aaAt += 2) {
    const G = testGame()
    place(G, 300, 300 + dist)
    let p1hit = false, p2hit = false
    for (let f = 0; f < 120; f++) {
      const i2 = { u: f < 3 ? 1 : 0, l: f < 8 ? 1 : 0, a: f === 6 + when ? 1 : 0 }
      const i1 = { l: 1, a: f === aaAt ? 1 : 0 }
      step(G, i1, i2)
      for (const e of G.ev) if (e.k === "hit") { if (e.p === 1) p1hit = true; else p2hit = true }
      G.ev.length = 0
    }
    tally[p1hit && p2hit ? "trade" : p1hit ? "aa" : p2hit ? "jumper" : "none"]++
  }
  return tally
}

function runTests() {
  const out = { ok: true, cases: [] }
  const check = (name, pass, info) => { out.cases.push({ name, pass, ...info }); if (!pass) out.ok = false }
  const M = CHARS.shen.moves
  const dists = { slash: 100, thrust: 110, antiAir: 40, lowSlash: 90 }
  for (const id of ['slash', 'thrust', 'antiAir', 'lowSlash']) {
    const m = M[id]
    for (const g of ['none', 'stand', 'crouch']) {
      const r = measureGround(id, dists[id], g)
      let want = 'hit'
      if (g !== 'none' && (m.guard === 'any' || (m.guard === 'stand') === (g === 'stand'))) want = 'block'
      if (id === 'antiAir' && g === 'crouch' && r.res === 'miss') want = 'miss' // しゃがみには当たらない
      const adv = want === 'hit' ? m.onHit : m.onBlock
      check(`${id} vs ${g}`, r.res === want && (want === 'miss' || r.adv === adv), { got: r.res, want, adv: r.adv, wantAdv: want === 'miss' ? null : adv })
    }
  }
  for (const id of ['airSlash', 'dive']) {
    for (const g of ['none', 'stand', 'crouch']) {
      const rs = measureAir(id, g)
      const want = g === 'stand' ? 'block' : 'hit'
      const adv = want === 'hit' ? M[id].onHit : M[id].onBlock
      const advs = [...new Set(rs.map(r => r.adv))]
      check(`${id} vs ${g}`, rs.length > 0 && rs.every(r => r.res === want && r.adv === adv), { got: [...new Set(rs.map(r => r.res))], want, n: rs.length, advs, wantAdv: adv })
    }
  }
  out.antiAir = antiAirTable()
  // 空中で食らうとダウン
  {
    const G = testGame(); place(G, 300, 345)
    let down = false
    for (let f = 0; f < 200; f++) {
      const i2 = { u: f < 3 ? 1 : 0 }
      const i1 = { l: 1, a: G.p[1].y > 25 && !G.p[0].mv ? 1 : 0 }
      step(G, i1, i2); G.ev.length = 0
      if (G.p[1].st === 'down') down = true
    }
    check('air hit knocks down', down, { st: G.p[1].st })
  }
  // 削りで KO
  {
    const G = testGame(); place(G, 300, 400); G.p[1].hp = 5
    for (let f = 0; f < 60; f++) { step(G, { a: f === 1 ? 1 : 0 }, GUARD.stand); G.ev.length = 0 }
    check('chip KO', G.p[1].hp === 0 && G.phase === 'ko', { hp: G.p[1].hp, phase: G.phase })
  }
  // 時間切れは残り HP で決まる
  {
    const G = testGame(); place(G, 300, 500); G.timer = 3; G.p[0].hp = 600; G.p[1].hp = 500
    for (let f = 0; f < SIM.KO_TIME + 30; f++) { step(G, {}, {}); G.ev.length = 0 }
    check('time over by HP', G.wins[0] === 1 && G.wins[1] === 0, { wins: G.wins, koBy: G.koBy })
  }
  // 同じ種なら同じ結果
  {
    const a = cpuMatch(7), b = cpuMatch(7)
    check('deterministic', a.hash === b.hash && a.frames === b.frames, { a: a.hash, b: b.hash })
  }
  // CPU 同士で何試合も回す
  {
    const S = { matches: 0, wins: [0, 0, 0], rounds: 0, timeups: 0, frames: 0, bad: 0, maxRound: 0, hits: {}, blocks: {}, stuck: 0 }
    for (let s = 1; s <= 60; s++) {
      const r = cpuMatch(s * 7919)
      S.matches++; S.wins[r.result < 0 ? 2 : r.result]++; S.rounds += r.rounds; S.timeups += r.timeups; S.frames += r.frames
      S.maxRound = Math.max(S.maxRound, r.maxRound)
      if (r.bad) S.bad++
      if (!r.ended) S.stuck++
      for (const k in r.hits) S.hits[k] = (S.hits[k] || 0) + r.hits[k]
      for (const k in r.blocks) S.blocks[k] = (S.blocks[k] || 0) + r.blocks[k]
    }
    S.avgRoundSec = +(S.frames / S.rounds / 60).toFixed(1)
    check('cpu soak', S.bad === 0 && S.stuck === 0 && S.maxRound <= SIM.INTRO + SIM.ROUND + SIM.KO_TIME + 400, S)
  }
  return out
}

function cpuMatch(seed, lv1 = 'normal', lv2 = 'normal') {
  const G = newGame({ seed })
  const c1 = makeCpu(seed * 3 + 1, lv1), c2 = makeCpu(seed * 5 + 2, lv2)
  const r = { hits: {}, blocks: {}, rounds: 0, timeups: 0, bad: false, ended: false, maxRound: 0 }
  let roundStart = 0, round = 1
  const limit = 60 * 60 * 12
  for (let f = 0; f < limit; f++) {
    const i1 = cpuInput(G, 0, c1), i2 = cpuInput(G, 1, c2)
    step(G, i1, i2)
    for (const e of G.ev) {
      if (e.k === 'hit' || e.k === 'block') {
        const a = G.p[1 - e.p], id = a.mv ? a.mv.id : (a.landMv ? a.landMv.id : '?')
        const t = e.k === 'hit' ? r.hits : r.blocks; t[id] = (t[id] || 0) + 1
      }
    }
    G.ev.length = 0
    for (const p of G.p) if (!isFinite(p.x) || !isFinite(p.y) || p.hp < 0) r.bad = true
    if (G.koBy === 'time' && G.pt === 1) r.timeups++
    if (G.round !== round || G.phase === 'end') {
      r.rounds++; r.maxRound = Math.max(r.maxRound, f - roundStart); roundStart = f; round = G.round
    }
    if (G.phase === 'end') { r.ended = true; break }
  }
  r.result = G.result; r.frames = G.f; r.hash = hashGame(G)
  return r
}
