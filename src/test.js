// 試験。?test を付けて開くと、戦いの計算だけを速く回して、結果を #out に書く。

function testGame(seed = 1, p1 = 'shen', p2 = 'shen') {
  const G = newGame({ seed, p1, p2 })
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
function measureGround(id, dist, guard, ch = 'shen', vs = 'shen') {
  const G = testGame(1, ch, vs)
  place(G, 300, 300 + dist)
  const dir = { slash: {}, thrust: { r: 1 }, antiAir: { l: 1 }, lowSlash: { d: 1 }, axe: {}, doubleAxe: { r: 1 }, bigSwing: { l: 1 }, lowAxe: { d: 1 }, jab: {}, wideSwing: { r: 1 }, chainUp: { l: 1 }, lowChain: { d: 1 } }[id]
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
function measureAir(id, guard, ch = 'shen') {
  const found = []
  for (let when = 4; when < 40; when += 2) {
    for (const dist of [100, 130, 160, 190]) {
      const G = testGame(1, ch)
      place(G, 300, 300 + dist)
      let res = null, tA = -1, tD = -1
      for (let f = 0; f < 200; f++) {
        const i1 = { u: f < 3 ? 1 : 0, r: f < 8 ? 1 : 0, a: f === 6 + when ? 1 : 0, d: id === "dive" && f >= 6 + when ? 1 : 0 }
        step(G, i1, GUARD[guard])
        for (const e of G.ev) if (!res && (e.k === "hit" || e.k === "block") && e.p === 1 && G.p[0].mv && G.p[0].mv.air) res = e.k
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
  skillTests(check)
  olafTests(check)
  threshTests(check)
  searchTests(check)
  changeTests(check)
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
    const S = { matches: 0, wins: [0, 0, 0], rounds: 0, timeups: 0, frames: 0, bad: 0, maxRound: 0, hits: {}, blocks: {}, ev: {}, stuck: 0 }
    for (let s = 1; s <= 60; s++) {
      const r = cpuMatch(s * 7919)
      S.matches++; S.wins[r.result < 0 ? 2 : r.result]++; S.rounds += r.rounds; S.timeups += r.timeups; S.frames += r.frames
      S.maxRound = Math.max(S.maxRound, r.maxRound)
      if (r.bad) S.bad++
      if (!r.ended) S.stuck++
      for (const k in r.hits) S.hits[k] = (S.hits[k] || 0) + r.hits[k]
      for (const k in r.blocks) S.blocks[k] = (S.blocks[k] || 0) + r.blocks[k]
      for (const k in r.ev) S.ev[k] = (S.ev[k] || 0) + r.ev[k]
    }
    const used = ['parry', 'grab', 'tech', 'dash'].every(k => S.ev[k] > 0) && S.hits.dashSlash > 0 && S.hits.parryHighCounter + (S.hits.parryLowCounter || 0) > 0
    S.avgRoundSec = +(S.frames / S.rounds / 60).toFixed(1)
    check('cpu soak', S.bad === 0 && S.stuck === 0 && S.maxRound <= SIM.INTRO + SIM.ROUND + SIM.KO_TIME + 400, S)
  }
  return out
}

function cpuMatch(seed, lv1 = 'normal', lv2 = 'normal', p1 = 'shen', p2 = 'shen') {
  const G = newGame({ seed, p1, p2 })
  const c1 = makeCpu(seed * 3 + 1, lv1), c2 = makeCpu(seed * 5 + 2, lv2)
  const r = { hits: {}, blocks: {}, ev: {}, rounds: 0, timeups: 0, bad: false, ended: false, maxRound: 0 }
  const same = [0, 0], lastSt = ['', '']
  let roundStart = 0, round = 1
  const limit = 60 * 60 * 12
  for (let f = 0; f < limit; f++) {
    const i1 = cpuInput(G, 0, c1), i2 = cpuInput(G, 1, c2)
    step(G, i1, i2)
    for (const e of G.ev) {
      r.ev[e.k] = (r.ev[e.k] || 0) + 1
      if (e.k === 'hit' || e.k === 'block') {
        const a = G.p[1 - e.p], id = e.src ? e.src : a.mv ? a.mv.id : (a.landMv ? a.landMv.id : '?')
        const t = e.k === 'hit' ? r.hits : r.blocks; t[id] = (t[id] || 0) + 1
      }
    }
    G.ev.length = 0
    for (const p of G.p) {
      if (!isFinite(p.x) || !isFinite(p.y) || p.hp < 0) r.bad = true
      // 同じ状態のまま動けなくなっていないか
      const k = p.st + (p.mv ? p.mv.id : '')
      same[p.idx] = k === lastSt[p.idx] && !['idle', 'walk', 'crouch', 'down', 'win'].includes(p.st) && G.phase === 'fight' ? same[p.idx] + 1 : 0
      lastSt[p.idx] = k
      if (same[p.idx] > 400) { r.bad = true; r.badSt = k }
    }
    if (G.koBy === 'time' && G.pt === 1) r.timeups++
    if (G.round !== round || G.phase === 'end') {
      r.rounds++; r.maxRound = Math.max(r.maxRound, f - roundStart); roundStart = f; round = G.round
    }
    if (G.phase === 'end') { r.ended = true; break }
  }
  r.result = G.result; r.frames = G.f; r.hash = hashGame(G)
  return r
}

// ---- スキルの試験 ----
// P1（左、右向き）と P2（右、左向き）。入力は関数でフレームごとに返す
function runSim(G, n, f1, f2, stopIf) {
  const ev = []
  for (let f = 0; f < n; f++) {
    step(G, f1(f, G) || {}, f2(f, G) || {})
    for (const e of G.ev) ev.push({ ...e, f })
    G.ev.length = 0
    if (stopIf && stopIf(G, ev)) break
  }
  return ev
}
// P2 の技の入力（P2 は左向き：前 = 左、後ろ = 右）
const P2MOVE = { slash: {}, thrust: { l: 1 }, antiAir: { r: 1 }, lowSlash: { d: 1 } }

function skillTests(check) {
  const M = CHARS.shen.moves
  // 1. 当身：6つの通常技に対して、取れるか取れないか。斬り返しは当たってダウン
  const parryCase = (parry, move) => {
    const air = move === 'airSlash' || move === 'dive'
    for (let pf = 0; pf < (air ? 40 : 1); pf++) for (const dist of air ? [110, 140, 170] : [move === 'antiAir' ? 45 : 100]) {
      const G = testGame(); place(G, 300, 300 + dist)
      const pIn = parry === 'parryLow' ? { s: 1, d: 1 } : { s: 1 }
      const ev = runSim(G, 160,
        f => (f === (air ? pf : 4) ? pIn : parry === 'parryLow' && f > (air ? pf : 4) && f < (air ? pf : 4) + 30 ? { d: 1 } : {}),
        f => air ? { u: f < 3 ? 1 : 0, l: f < 8 ? 1 : 0, a: f === 14 ? 1 : 0, d: move === 'dive' && f >= 14 ? 1 : 0 } : { ...P2MOVE[move], a: f === 1 ? 1 : 0 })
      const parried = ev.some(e => e.k === 'parry'), hitP2 = ev.some(e => e.k === 'hit' && e.p === 1), hitP1 = ev.some(e => e.k === 'hit' && e.p === 0)
      if (parried || hitP1) return { parried, countered: parried && hitP2 && G.p[1].hp === SIM.HP - M[M[parry].counter].dmg * 10, down: ['airhit', 'down', 'idle'].includes(G.p[1].st), hitP1 }
    }
    return { parried: false, hitP1: false }
  }
  for (const parry of ['parryHigh', 'parryLow']) for (const move of ['slash', 'thrust', 'antiAir', 'lowSlash', 'airSlash', 'dive']) {
    const r = parryCase(parry, move)
    const want = M[parry].catches.includes(M[move].guard)
    check(`${parry} vs ${move}`, want ? r.parried && r.countered : !r.parried && r.hitP1, { want: want ? 'parry' : 'hit', ...r })
  }
  // 斬り返しは、N 攻撃の先端で取っても届く
  {
    const G = testGame(); place(G, 300, 468)
    const ev = runSim(G, 120, f => (f === 4 ? { s: 1 } : {}), f => ({ a: f === 1 ? 1 : 0 }))
    check('counter reaches from tip range', ev.some(e => e.k === 'parry') && ev.some(e => e.k === 'hit' && e.p === 1), { dist: 168 })
  }
  // 2. 当身は投げに負ける
  {
    const G = testGame(); place(G, 300, 360)
    const ev = runSim(G, 60, f => (f === 0 ? { s: 1 } : {}), f => (f === 4 ? { a: 1, s: 1 } : {}))
    check('parry loses to grab', ev.some(e => e.k === 'grab' && e.p === 0), {})
  }
  // 3. 空振りした当身は、見てから（15 フレーム後に）歩いて投げられる
  {
    const G = testGame(); place(G, 300, 420)
    let thrown = false
    runSim(G, 90, f => (f === 0 ? { s: 1 } : {}), (f, G) => {
      if (f < 15) return {}
      if (Math.abs(G.p[1].x - G.p[0].x) > 75) return { l: 1 }
      return { a: 1, s: 1 }
    }, (G, ev) => (thrown = ev.some(e => e.k === 'grab' && e.p === 0)))
    check('whiffed parry is punishable by throw', thrown, { dist: 120 })
  }
  // 4. 攻撃+スキル：3 フレーム以内ならつかみ、4 フレーム離れたらつかみではない
  for (const first of ['a', 's']) for (const gap of [0, 1, 2, 3, 4]) {
    const G = testGame(); place(G, 300, 450)
    const other = first === 'a' ? 's' : 'a'
    let grabbed = false
    runSim(G, 30, f => ({ [first]: f === 1 ? 1 : 0, [other]: f === 1 + gap ? 1 : 0, ...(gap === 0 && f === 1 ? { a: 1, s: 1 } : {}) }), () => ({}),
      G => (grabbed = grabbed || (G.p[0].st === 'atk' && G.p[0].mv.kind === 'grab')) && false)
    check(`A+S ${first} first, gap ${gap}`, grabbed === gap <= SIM.GRAB_WIN, { grabbed })
  }
  // 5. 投げ抜け：5 フレーム目までなら抜ける、6 フレーム目は投げられる
  for (const k of [1, 5, 6]) {
    const G = testGame(); place(G, 300, 360)
    let gf = -1
    const ev = runSim(G, 90, (f, G) => (gf >= 0 && f === gf + k ? { a: 1, s: 1 } : {}), f => (f === 2 ? { a: 1, s: 1 } : {}),
      (G, ev) => { if (gf < 0 && ev.some(e => e.k === 'grab')) gf = ev.find(e => e.k === 'grab').f; return false })
    const teched = ev.some(e => e.k === 'tech')
    let regrab = null
    const hp0 = G.p[0].hp
    if (teched) {
      // 抜けたあとは両方とも地面にいて、もう一度つかめる
      const ground = G.p.every(p => p.y === 0)
      runSim(G, 60, () => ({}), () => ({}))
      place(G, 300, 360)
      const ev2 = runSim(G, 40, () => ({}), f => (f === 1 ? { a: 1, s: 1 } : {}))
      regrab = ground && ev2.some(e => e.k === 'grab' && e.p === 0)
    }
    check(`throw tech at ${k}F`, teched === (k <= M.throw.tech) && (teched ? hp0 === SIM.HP && regrab : hp0 === SIM.HP - M.throw.dmg * 10), { teched, hp: hp0, regrab })
  }
  // 6. ガードさせた直後のつかみ：守る側がどの通常技で暴れても打撃が勝ち、ガードを続ければ投げられる
  {
    const P1 = { slash: {}, thrust: { r: 1 }, lowSlash: { d: 1 } }
    const DEF = { slash: {}, thrust: { l: 1 }, antiAir: { r: 1 }, lowSlash: { d: 1 }, guard: null }
    const table = {}
    let ok = true
    for (const atk in P1) for (const dm in DEF) {
      const G = testGame(); place(G, 300, 345)
      const low = atk === 'lowSlash'
      let grabbed = false, go = -1
      const ev = runSim(G, 120, (f, G) => {
        if (f === 1) return { ...P1[atk], a: 1 }
        if (f > 1 && canAct(G.p[0]) && !grabbed) { grabbed = true; return { a: 1, s: 1 } }
        return {}
      }, (f, G) => {
        const p = G.p[1], guard = { r: 1, d: low ? 1 : 0 }
        if (!DEF[dm]) return { r: 1, d: 1 } // しゃがみガードを続ける（立ちガードだと後ろへ歩いてしまう）
        if (go < 0 && p.st === 'block' && p.stun <= 1) go = f
        if (go >= 0) return f < go + 6 ? { ...DEF[dm], a: 1 } : {}
        return guard
      })
      const r = ev.some(e => e.k === 'grab' && e.p === 1) ? 'throw' : ev.some(e => e.k === 'hit' && e.p === 0) ? 'strike' : 'none'
      table[atk + '>' + dm] = r
      if (r !== (DEF[dm] ? 'strike' : 'throw')) ok = false
    }
    check('tick throw vs mashing / guarding', ok, table)
  }
  // 7. ダッシュは相手をすり抜ける
  {
    const G = testGame(); place(G, 300, 400)
    runSim(G, 40, f => (f === 0 ? { r: 1, s: 1 } : {}), () => ({}))
    check('dash passes through', G.p[0].x > G.p[1].x, { x1: Math.round(G.p[0].x), x2: Math.round(G.p[1].x) })
  }
  // 8. ダッシュ斬り：通り抜ける前は表（右を押せばガード）、通り抜けた後は裏（右ではガードできない）
  for (const [when, want] of [[11, 'block'], [17, 'hit']]) {
    const G = testGame(); place(G, 300, 440)
    const ev = runSim(G, 60, f => (f === 0 ? { r: 1, s: 1 } : f === when ? { a: 1 } : {}), () => ({ r: 1 }))
    const got = ev.find(e => (e.k === 'hit' || e.k === 'block') && e.p === 1)
    check(`dash slash at ${when}F is ${want}`, got && got.k === want, { got: got && got.k, crossed: G.p[0].x > G.p[1].x })
  }
  // 9. ダッシュ中は打撃が当たり、投げられる
  {
    let hit = false, thrown = false
    for (let pf = 0; pf < 20 && !hit; pf++) {
      const G = testGame(); place(G, 200, 470)
      const ev = runSim(G, 60, f => (f === 0 ? { r: 1, s: 1 } : {}), f => ({ a: f === pf ? 1 : 0 }))
      hit = ev.some(e => e.k === 'hit' && e.p === 0)
    }
    for (let pf = 0; pf < 20 && !thrown; pf++) {
      const G = testGame(); place(G, 200, 470)
      const ev = runSim(G, 60, f => (f === 0 ? { r: 1, s: 1 } : {}), f => (f === pf ? { a: 1, s: 1 } : {}))
      thrown = ev.some(e => e.k === 'grab' && e.p === 0)
    }
    check('dash is hittable and throwable', hit && thrown, { hit, thrown })
  }
  // 10. 画面端の相手へダッシュしても、相手の手前で止まる
  {
    const G = testGame(); place(G, 500, SIM.STAGE - SIM.WALL)
    runSim(G, 50, f => (f === 0 ? { r: 1, s: 1 } : {}), () => ({}))
    const gap = G.p[1].x - G.p[0].x
    check('dash into cornered opponent', gap >= 2 * CHARS.shen.push.w - 1, { gap: Math.round(gap) })
  }
  // 11. 空中ダッシュは1回のジャンプで1回。着地で戻る
  {
    const G = testGame(); place(G, 200, 600)
    const k = f => f === 12 || f === 34 || f === 84 ? 1 : 0
    const ev = runSim(G, 140, f => ({ u: f < 3 || (f >= 70 && f < 73) ? 1 : 0, s: k(f), r: k(f) }), () => ({}))
    const dashes = ev.filter(e => e.k === 'dash' && e.p === 0).map(e => e.f)
    check('air dash once per jump', dashes.length === 2 && dashes[0] < 20 && dashes[1] > 80, { dashes })
  }
  // 11b. 空中の N スキルは空中当身、真上・真下のスキルは何も出ない。空中ダッシュのあとは空中攻撃が出せる
  {
    const first = (extra, later) => {
      const G = testGame(); place(G, 200, 600)
      const ids = []
      runSim(G, 90, f => ({ u: f < 3 ? 1 : 0, s: f === 12 ? 1 : 0, ...(f === 12 ? extra : {}), ...(later ? later(f) : {}) }), () => ({}), G => {
        const p = G.p[0]; if (p.st === 'atk' && ids[ids.length - 1] !== p.mv.id) ids.push(p.mv.id); return false
      })
      return ids.join()
    }
    check('air N skill -> air parry', first({}) === 'airParry', { ids: first({}) })
    check('air up / down skill -> nothing', first({ u: 1 }) === '' && first({ d: 1 }) === '', { up: first({ u: 1 }), down: first({ d: 1 }) })
    const after = first({ r: 1 }, f => ({ a: f === 34 ? 1 : 0 }))
    check('air dash, then air attack (no recovery)', after === 'airDash,airSlash', { ids: after })
  }
  // 12. 空中当身は対空を取って、追いかけて斬る
  {
    let ok = false, info = {}
    for (let aa = 10; aa < 40 && !ok; aa++) for (const dist of [140, 170, 200]) {
      const G = testGame(); place(G, 300, 300 + dist)
      const ev = runSim(G, 140, f => ({ u: f < 3 ? 1 : 0, r: f < 8 || f === 10 ? 1 : 0, s: f === 10 || f === 16 ? 1 : 0 }), f => ({ r: 1, a: f === aa ? 1 : 0 }))
      if (ev.some(e => e.k === 'parry' && e.p === 0) && ev.some(e => e.k === 'hit' && e.p === 1)) { ok = true; info = { aa, dist }; break }
    }
    check('air parry catches anti-air', ok, info)
  }
  // 14. 当身の長押し：押し続けると持続が延びる。上限を過ぎたら取れない
  for (const [hold, atkAt, want] of [[1, 30, 'hit'], [50, 30, 'parry'], [120, 75, 'hit']]) {
    const G = testGame(); place(G, 300, 400)
    const ev = runSim(G, 140, f => ({ s: f < hold ? 1 : 0 }), f => ({ a: f === atkAt ? 1 : 0 }))
    const got = ev.some(e => e.k === 'parry') ? 'parry' : ev.some(e => e.k === 'hit' && e.p === 0) ? 'hit' : 'none'
    check(`parry hold ${hold}F, attack at ${atkAt}F -> ${want}`, got === want, { got })
  }
  // 15. 当身の間に左右を押すと、その向きのダッシュに移る
  for (const [key, dir] of [['r', 1], ['l', -1]]) {
    const G = testGame(); place(G, 300, 470)
    let st = null
    runSim(G, 30, f => ({ s: f === 0 ? 1 : 0, [key]: f >= 8 ? 1 : 0 }), () => ({}), G => {
      if (!st && G.p[0].mv && G.p[0].mv.kind === 'dash') st = { dashDir: G.p[0].dashDir, t: G.f }
      return false
    })
    check(`parry -> ${dir > 0 ? 'forward' : 'back'} dash`, st && st.dashDir === dir, st || {})
  }
  // 15b. ダッシュから出した当身は、左右を押してもダッシュに戻らない
  {
    const G = testGame(); place(G, 200, 600)
    const ids = []
    runSim(G, 40, f => ({ r: f < 2 || f >= 12 ? 1 : 0, s: f === 0 || f === 8 ? 1 : 0 }), () => ({}), G => {
      const id = G.p[0].mv ? G.p[0].mv.id : G.p[0].st
      if (ids[ids.length - 1] !== id) ids.push(id)
      return false
    })
    check('parry from dash cannot dash again', ids.join(',').startsWith('dash,parryHigh') && ids.filter(i => i === 'dash').length === 1, { ids })
  }
  // 16. ダッシュのスキルを押したまま攻撃を押すとつかみ、離してから押すと斬り
  for (const held of [true, false]) {
    const G = testGame(); place(G, 300, 600)
    const ids = new Set()
    runSim(G, 30, f => ({ r: f < 2 ? 1 : 0, s: f === 0 || (held && f < 12) ? 1 : 0, a: f === 10 ? 1 : 0 }), () => ({}), G => { if (G.p[0].mv) ids.add(G.p[0].mv.id); return false })
    const want = held ? 'grab' : 'dashSlash'
    check(`dash, K ${held ? 'held' : 'released'} + J -> ${want}`, ids.has(want) && !ids.has(held ? 'dashSlash' : 'grab'), { ids: [...ids] })
  }
  // 17. 当身のスキルを押したまま攻撃を押すとつかみ
  {
    const G = testGame(); place(G, 300, 600)
    const ids = new Set()
    runSim(G, 30, f => ({ s: f < 14 ? 1 : 0, a: f === 10 ? 1 : 0 }), () => ({}), G => { if (G.p[0].mv) ids.add(G.p[0].mv.id); return false })
    check('parry, K held + J -> grab', ids.has('grab'), { ids: [...ids] })
  }
  // 18. 地上ダッシュは前 240・後ろ 160 ドット。空中ダッシュも同じくらい進む
  {
    const groundDash = (key, x1, x2, hold = 0) => {
      const G = testGame(); place(G, x1, x2)
      const x0 = G.p[0].x
      runSim(G, 50, f => ({ [key]: f === 0 ? 1 : 0, s: f === 0 || f < hold ? 1 : 0 }), () => ({}))
      return Math.round(G.p[0].x - x0)
    }
    const airDash = (key, x1, x2) => {
      const H = testGame(); place(H, x1, x2) // 2 人の間は画面の幅より狭く
      let xs = null, xe = null
      runSim(H, 80, f => ({ u: f < 3 ? 1 : 0, s: f === 10 ? 1 : 0, [key]: f === 10 ? 1 : 0 }), () => ({}), H => {
        const p = H.p[0]
        if (p.mv && p.mv.kind === 'airdash') { if (xs === null) xs = p.x; xe = p.x }
        return false
      })
      return Math.round(xe - xs)
    }
    const gf = groundDash('r', 150, 560), gb = -groundDash('l', 450, 560), af = airDash('r', 150, 560), ab = -airDash('l', 450, 560)
    check('dash distances', gf >= 230 && gf <= 250 && gb >= 150 && gb <= 170 && Math.abs(af - gf) <= 25 && Math.abs(ab - gb) <= 25, { gf, gb, af, ab })
    // K を押したまま走り、離したら止まる。走り出してすぐに離したとき（軽く押した）は、最後まで走る
    const stop = groundDash('r', 150, 560, 7 + SIM.STOP_GRACE + 3), tap = groundDash('r', 150, 560, 7 + SIM.STOP_GRACE - 1), held = groundDash('r', 150, 560, 40)
    check('dash: release K to stop, a quick tap still dashes fully', stop >= 60 && stop <= 130 && tap === gf && held === gf, { stop, tap, held })
    // 止まってすぐ K を押し直すと当身、J でダッシュ斬り
    const deriv = key => {
      const G = testGame(); place(G, 150, 700)
      const ids = new Set()
      runSim(G, 50, f => ({ r: f === 0 ? 1 : 0, s: f < 12 || (key === 's' && f === 13) ? 1 : 0, a: key === 'a' && f === 13 ? 1 : 0 }), () => ({}), G => { if (G.p[0].mv) ids.add(G.p[0].mv.id); return false })
      return [...ids].join()
    }
    check('dash stop, then K -> parry / J -> slash', deriv('s') === 'dash,parryHigh' && deriv('a') === 'dash,dashSlash', { s: deriv('s'), a: deriv('a') })
  }
  // 18b. 左右を同時に押したら止まる（歩かない。ガードにもならない）
  {
    const G = testGame(); place(G, 300, 500)
    const x0 = G.p[0].x
    runSim(G, 30, () => ({ l: 1, r: 1 }), () => ({}))
    const H = testGame(); place(H, 300, 400)
    const ev = runSim(H, 40, () => ({ l: 1, r: 1 }), f => ({ a: f === 1 ? 1 : 0 }))
    check('left + right = neutral (no walk, no guard)', G.p[0].x === x0 && ev.some(e => e.k === 'hit' && e.p === 0), { dx: G.p[0].x - x0 })
  }
  // 19. 同じフレームの相打ちで両方倒れたら、両方に1本
  {
    const G = testGame(); place(G, 300, 400); G.training = false
    G.p[0].hp = G.p[1].hp = 30
    runSim(G, SIM.KO_TIME + 40, f => ({ a: f === 1 ? 1 : 0 }), f => ({ a: f === 1 ? 1 : 0 }))
    check('lethal trade is a double KO', G.wins[0] === 1 && G.wins[1] === 1, { wins: G.wins, hp: G.p.map(p => p.hp) })
  }
  // 20. 空中ダッシュから空中当身を出すと、その場で止まる（横に流れない）
  {
    const G = testGame(); place(G, 150, 560)
    let x0 = null, x1 = null
    runSim(G, 60, f => ({ u: f < 3 ? 1 : 0, s: f === 10 || f === 18 ? 1 : 0 }), () => ({}), G => {
      const p = G.p[0]
      if (p.mv && p.mv.id === 'airParry') { if (x0 === null) x0 = p.x; x1 = p.x }
      return false
    })
    check('air parry stops in place', x0 !== null && Math.abs(x1 - x0) < 1, { drift: x0 === null ? null : Math.round(x1 - x0) })
  }
  // 13. 投げの位置：壁際でも相手が画面の外に出ない
  for (const [x1, x2] of [[300, 360], [SIM.STAGE - SIM.WALL - 60, SIM.STAGE - SIM.WALL], [SIM.WALL + 60, SIM.WALL]]) {
    const G = testGame(); place(G, x1, x2)
    if (x2 < x1) { G.p[0].face = -1; G.p[1].face = 1 }
    let maxOut = 0
    runSim(G, 80, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), G => { for (const p of G.p) maxOut = Math.max(maxOut, SIM.WALL - p.x, p.x - (SIM.STAGE - SIM.WALL)); return false })
    check(`throw stays in stage (${x1}->${x2})`, maxOut <= 0 && G.p[1].hp === SIM.HP - M.throw.dmg * 10, { maxOut, hp: G.p[1].hp })
  }
}

// ---- 確認用の場面（?shot=scenes）----
function sceneAfter(setup, f1, f2, until, extra = 0, stopAt = 0) {
  const G = testGame(); setup(G)
  if (typeof FX !== 'undefined') FX.length = 0
  let left = -1
  for (let f = 0; f < 300; f++) {
    step(G, f1(f, G) || {}, f2(f, G) || {})
    if (typeof recordTrails === 'function') recordTrails(G)
    const hit = G.ev.some(until)
    if (typeof takeEvents === 'function') { const mu = muted; muted = true; takeEvents(G); muted = mu }
    G.ev.length = 0
    if (hit && left < 0) left = extra
    if (left >= 0 && left-- === 0) break
    if (stopAt && f + 1 >= stopAt) break
  }
  return G
}
const SCENES = [
  ['当身が取った瞬間', () => sceneAfter(G => place(G, 330, 450), f => (f === 4 ? { s: 1 } : {}), f => ({ a: f === 1 ? 1 : 0 }), e => e.k === 'parry', 0)],
  ['斬り返しが当たる', () => sceneAfter(G => place(G, 330, 450), f => (f === 4 ? { s: 1 } : {}), f => ({ a: f === 1 ? 1 : 0 }), e => e.k === 'hit', 0)],
  ...[0, 1, 2, 3].map(c => [`投げ ${c + 1}コマ目`, () => sceneAfter(G => place(G, 330, 390), f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), e => e.k === 'grab', [0, 9, 19, 30][c])]),
  ['壁際で投げ（右向き）', () => sceneAfter(G => place(G, SIM.STAGE - SIM.WALL - 60, SIM.STAGE - SIM.WALL), f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), e => e.k === 'grab', 19)],
  ['左向きで投げ（2P が投げる）', () => sceneAfter(G => place(G, 330, 390), () => ({}), f => (f === 1 ? { a: 1, s: 1 } : {}), e => e.k === 'grab', 9)],
  ['ダッシュですり抜ける', () => sceneAfter(G => place(G, 300, 420), f => (f === 0 ? { r: 1, s: 1 } : {}), () => ({}), e => e.k === 'dash', 9)],
  ['通り抜けてから斬る（裏）', () => sceneAfter(G => place(G, 300, 440), f => (f === 0 ? { r: 1, s: 1 } : f === 17 ? { a: 1 } : {}), () => ({ r: 1 }), e => e.k === 'hit', 0)],
  ['当身のバリア（押し続けている）', () => sceneAfter(G => place(G, 300, 470), f => ({ s: f < 40 ? 1 : 0 }), () => ({}), () => false, 0, 34)],
  ['下段当身のバリア', () => sceneAfter(G => place(G, 300, 470), f => ({ s: f < 40 ? 1 : 0, d: 1 }), () => ({}), () => false, 0, 12)],
  ['ダッシュの残像と土ぼこり', () => sceneAfter(G => place(G, 200, 560), f => (f === 0 ? { r: 1, s: 1 } : {}), () => ({}), () => false, 0, 12)],
  ['後ろダッシュ', () => sceneAfter(G => place(G, 400, 560), f => (f === 0 ? { l: 1, s: 1 } : {}), () => ({}), () => false, 0, 12)],
  ['空中ダッシュ', () => sceneAfter(G => place(G, 260, 520), f => ({ u: f < 3 ? 1 : 0, r: f < 8 ? 1 : 0, s: f === 10 ? 1 : 0 }), () => ({}), e => e.k === 'dash', 8)],
  ['空中当身が対空を取る', () => {
    for (let aa = 10; aa < 40; aa++) for (const dist of [140, 170, 200]) {
      const G = sceneAfter(G => place(G, 300, 300 + dist), f => ({ u: f < 3 ? 1 : 0, r: f < 8 ? 1 : 0, s: f === 10 || f === 16 ? 1 : 0 }), f => ({ r: 1, a: f === aa ? 1 : 0 }), e => e.k === 'hit' && e.p === 1, 0)
      if (G.p[1].st === 'airhit') return G
    }
  }],
]

// ---- オラフの試験 ----
function firstMove(G, idx, f1, f2, n) {
  let id = null
  runSim(G, n, f1, f2, G => { const p = G.p[idx]; if (!id && p.mv) id = p.mv.id; return false })
  return id
}
function olafTests(check) {
  const O = CHARS.olaf.moves
  // 1. 通常技の有利（相手はシェン）
  const dists = { axe: 90, doubleAxe: 110, bigSwing: 60, lowAxe: 80 }
  for (const id of Object.keys(dists)) for (const g of ['none', 'stand', 'crouch']) {
    const m = O[id], r = measureGround(id, dists[id], g, 'olaf')
    let want = 'hit'
    if (g !== 'none' && (m.guard === 'any' || (m.guard === 'stand') === (g === 'stand'))) want = 'block'
    const adv = want === 'hit' ? m.onHit : m.onBlock
    check(`olaf ${id} vs ${g}`, r.res === want && r.adv === adv, { got: r.res, want, adv: r.adv, wantAdv: adv })
  }
  for (const g of ['none', 'stand', 'crouch']) {
    const rs = measureAir('airAxe', g, 'olaf'), want = g === 'stand' ? 'block' : 'hit'
    const adv = want === 'hit' ? O.airAxe.onHit : O.airAxe.onBlock
    check(`olaf airAxe vs ${g}`, rs.length > 0 && rs.every(r => r.res === want && r.adv === adv), { n: rs.length, got: [...new Set(rs.map(r => r.res))], advs: [...new Set(rs.map(r => r.adv))], wantAdv: adv })
  }
  // 2. 斧
  {
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 460)
    const ev = runSim(G, 120, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}))
    const h = ev.find(e => e.k === 'hit' && e.p === 1)
    check('arc axe hits, no knockdown', h && h.src === 'axe' && G.p[1].hp === SIM.HP - O.tossArc.dmg * 10 && !ev.some(e => e.k === 'thud'), { hp: G.p[1].hp, src: h && h.src })
  }
  {
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    const ev = runSim(G, 120, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({ r: 1 }))
    check('straight axe blocked with chip', ev.some(e => e.k === 'block' && e.src === 'axe') && G.p[1].hp === SIM.HP - O.tossStraight.dmg, { hp: G.p[1].hp })
  }
  {
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450); G.p[1].hp = 5
    runSim(G, 120, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({ r: 1 }))
    check('axe chip KO', G.p[1].hp === 0 && G.phase === 'ko', { hp: G.p[1].hp, phase: G.phase })
  }
  {
    // 空中で当たると、はたき落とされて足から着地する（ダウンしない）
    let got = null
    for (let jf = 20; jf < 60 && !got; jf += 2) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
      let airhit = false, down = false
      const ev = runSim(G, 160, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ u: f === jf ? 1 : 0 }), G => { if (G.p[1].st === 'airhit') airhit = true; if (G.p[1].st === 'down') down = true; return false })
      if (airhit) got = { jf, down, st: G.p[1].st, hp: G.p[1].hp, src: (ev.find(e => e.k === 'hit' && e.p === 1) || {}).src }
    }
    check('axe knocks jumper out, no down', got && !got.down && got.src === 'axe' && ['idle', 'crouch', 'walk'].includes(got.st), got || {})
  }
  {
    // 当身では取れない
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    const ev = runSim(G, 120, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ s: f >= 40 && f < 95 ? 1 : 0 }))
    check('parry does not catch axe', !ev.some(e => e.k === 'parry') && ev.some(e => e.k === 'hit' && e.p === 1 && e.src === 'axe'), {})
  }
  {
    // ダッシュはすり抜ける
    let ok = false, info = {}
    for (let df = 4; df < 30 && !ok; df++) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 200, 470)
      const ev = runSim(G, 100, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ l: f === df ? 1 : 0, s: f === df ? 1 : 0 }))
      const crossed = G.p[1].x < 300
      if (crossed && !ev.some(e => e.p === 1 && (e.k === 'hit' || e.k === 'block'))) { ok = true; info = { df } }
    }
    check('dash passes through axe', ok, info)
  }
  {
    const G = testGame(1, 'olaf', 'olaf'); place(G, 250, 470)
    const ev = runSim(G, 100, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ l: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }))
    check('axes cancel each other', ev.some(e => e.k === 'clash') && !ev.some(e => e.k === 'hit' || e.k === 'block'), {})
  }
  {
    // 種類ごとに1本まで。まっすぐが飛んでいる間に前スキルを押すと、山なりを投げる。両方飛んでいれば何も出ない
    const G = testGame(1, 'olaf', 'shen'); place(G, 100, 520)
    let maxS = 0, maxAll = 0, n = 0
    const kinds = []
    const ev = runSim(G, 90, f => ({ r: f === 1 || f === 45 ? 1 : 0, s: f === 1 || f === 45 || f === 60 ? 1 : 0 }), () => ({}), G => {
      maxS = Math.max(maxS, G.proj.filter(x => x.kind === 'straight').length); maxAll = Math.max(maxAll, G.proj.length)
      if (G.proj.length > n) kinds.push(G.proj[G.proj.length - 1].kind); n = G.proj.length
      return false
    })
    check('one axe of each kind, busy kind falls back', maxS === 1 && maxAll === 2 && ev.filter(e => e.k === 'toss').length === 2 && kinds.join() === 'straight,arc', { maxS, maxAll, kinds, tosses: ev.filter(e => e.k === 'toss').length })
  }
  {
    // しゃがんだシェンにも、まっすぐの斧が当たる
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    const ev = runSim(G, 120, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({ d: 1 }))
    check('straight axe hits crouching', ev.some(e => e.k === 'hit' && e.p === 1 && e.src === 'axe'), {})
  }
  {
    // 空中ダッシュも斧をすり抜ける
    let ok = false, info = {}
    for (let jf = 0; jf < 40 && !ok; jf++) for (const df of [8, 10, 12, 14]) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 200, 470)
      const ev = runSim(G, 110, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ u: f >= jf && f < jf + 3 ? 1 : 0, l: f === jf + df ? 1 : 0, s: f === jf + df ? 1 : 0 }))
      if (ev.some(e => e.k === 'dash' && e.p === 1) && G.p[1].x < 300 && !ev.some(e => e.p === 1 && (e.k === 'hit' || e.k === 'block'))) { ok = true; info = { jf, df }; break }
    }
    check('air dash passes through axe', ok, info)
  }
  {
    // 攻撃で弾を撃ち落とせる（シェンの N 攻撃で、まっすぐの斧を消す）
    let got = null
    for (let af = 10; af < 80 && !got; af++) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 250, 470)
      const ev = runSim(G, 120, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ a: f === af ? 1 : 0 }))
      if (ev.some(e => e.k === 'clash' && e.src === 'shoot') && !ev.some(e => e.p === 1 && e.src === 'axe')) got = { af, hp: G.p[1].hp }
    }
    check('strike shoots down axe', got && got.hp === SIM.HP, got || {})
    // 自分の弾は落とさない（オラフの N 攻撃の判定に、止まった自分の斧を置く）
    const G = testGame(1, 'olaf', 'shen'); place(G, 300, 600)
    G.phase = 'fight'
    G.proj.push({ o: 0, kind: 'straight', dmg: 7, dmg10: 70, t: 0, hold: 0, x: 300 + 60, y: 80, vx: 0, vy: 0, g: 0 })
    let kept = true
    runSim(G, 14, f => ({ a: f === 1 ? 1 : 0 }), () => ({}), G => { for (const x of G.proj) x.vx = x.vy = 0; if (!G.proj.length) kept = false; return false })
    check('own axe is not shot down', kept, {})
  }
  {
    // 山なりの斧を投げてからつかむ。投げの間に斧が落ちてきても、投げは最後まで続く
    let tried = 0, bad = 0
    for (let gf = 26; gf <= 60; gf += 2) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 250, 330)
      let thrown = false
      runSim(G, 160, f => ({ s: f === 1 ? 1 : 0, d: f === 1 ? 1 : 0, r: f > 20 && f < gf ? 1 : 0, a: f === gf ? 1 : 0, ...(f === gf ? { s: 1 } : {}) }), () => ({}), G => {
        if (G.p[1].st === 'thrown') thrown = true
        if (thrown && G.p[1].st === 'hit') bad++
        return false
      })
      if (thrown) tried++
    }
    check('axe does not break a throw', tried > 0 && bad === 0, { tried, bad })
  }
  // 3. タメ：41 フレームでは溜まらない、42 フレームで溜まる
  for (const [k, back, down] of [[40, 'tossArc', 'tossShort'], [41, 'rush', 'leap']]) {
    const G1 = testGame(1, 'olaf', 'shen'); place(G1, 400, 700)
    const a = firstMove(G1, 0, f => ({ l: 1, s: f === k ? 1 : 0 }), () => ({}), k + 4)
    const G2 = testGame(1, 'olaf', 'shen'); place(G2, 300, 700)
    const b = firstMove(G2, 0, f => ({ d: 1, s: f === k ? 1 : 0 }), () => ({}), k + 4)
    check(`charge ${k + 1}F: back -> ${back}, down -> ${down}`, a === back && b === down, { back: a, down: b })
  }
  // 4. 突進
  const rushIn = k => (f => ({ l: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0, ...(k ? k(f) : {}) }))
  {
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    let down = false
    const ev = runSim(G, 160, rushIn(), () => ({}), G => { if (G.p[1].st === 'airhit' || G.p[1].st === 'down') down = true; return false })
    check('rush hits and knocks down', ev.some(e => e.k === 'hit' && e.p === 1) && down, {})
  }
  {
    // スーパーアーマー：シェンの N 攻撃を耐えて、そのまま叩きつける
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    let pressed = false
    const ev = runSim(G, 160, rushIn(), (f, G) => {
      if (!pressed && G.p[0].st === 'atk' && G.p[0].mv.kind === 'rush' && Math.abs(G.p[0].x - G.p[1].x) < 175) { pressed = true; return { a: 1 } }
      return {}
    })
    check('armor absorbs one hit', ev.some(e => e.k === 'armor') && ev.some(e => e.k === 'hit' && e.p === 1) && G.p[0].hp === SIM.HP - CHARS.shen.moves.slash.dmg * 10, { olafHp: G.p[0].hp, armor: ev.some(e => e.k === 'armor') })
  }
  {
    // 斧はアーマーで耐えない
    let ok = false
    for (let tf = 30; tf < 70 && !ok; tf += 2) {
      const G = testGame(1, 'olaf', 'olaf'); place(G, 200, 470)
      const ev = runSim(G, 120, f => ({ r: f === tf ? 1 : 0, s: f === tf ? 1 : 0 }), f => ({ r: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }))
      if (ev.some(e => e.k === 'hit' && e.p === 1 && e.src === 'axe')) ok = !ev.some(e => e.k === 'armor')
    }
    check('armor does not absorb axes', ok, {})
  }
  {
    // シェンの当身は叩きつけを取れる
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    const ev = runSim(G, 160, rushIn(), (f, G) => ({ s: G.p[0].st === 'atk' && Math.abs(G.p[0].x - G.p[1].x) < 200 ? 1 : 0 }))
    check('parry catches charge hit', ev.some(e => e.k === 'parry'), {})
  }
  {
    // 突進をつかみで止められるフレームは少ない
    const res = []
    for (let pf = 30; pf <= 75; pf++) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
      const ev = runSim(G, 160, rushIn(), f => (f === pf ? { a: 1, s: 1 } : {}))
      res.push(ev.some(e => e.k === 'grab' && e.p === 0) ? 'T' : ev.some(e => e.k === 'hit' && e.p === 1) ? 'H' : '-')
    }
    const throws = res.filter(x => x === 'T').length
    check('grab can stop rush, but rarely', throws >= 1 && throws <= 5, { throws, table: res.join('') })
  }
  {
    // 突進中にシェンがダッシュで裏へ回ると、オラフはそのまま走り抜ける
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 450)
    let dashed = false, kept = true
    const ev = runSim(G, 160, rushIn(), (f, G) => {
      if (G.p[0].st === 'atk' && G.p[0].mv.kind === 'rush' && G.p[0].face !== 1) kept = false
      if (!dashed && G.p[0].st === 'atk' && G.p[0].mv.kind === 'rush' && G.p[0].t > 8) { dashed = true; return { l: 1, s: 1 } }
      return {}
    })
    check('dash through rush: slam whiffs', G.p[1].x < G.p[0].x && !ev.some(e => e.k === 'hit' && e.p === 1) && kept, { x0: Math.round(G.p[0].x), x1: Math.round(G.p[1].x), kept })
  }
  // 5. 跳び込み：上がりが当たれば下りまでつながる（4 + 10）。ガードされたら、そこで終わり
  {
    const rows = []
    for (let dist = 20; dist <= 170; dist += 10) {
      const G = testGame(1, 'olaf', 'shen'); place(G, 300, 300 + dist)
      let downAtRise = false, ks = []
      const ev = runSim(G, 140, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), G => {
        if (G.p[0].st === 'atk' && G.p[0].mv.kind === 'leap' && G.p[0].leapPh !== 'dive' && (G.p[1].st === 'airhit' || G.p[1].st === 'down')) downAtRise = true
        return false
      })
      ks = ev.filter(e => e.k === 'hit' && e.p === 1)
      if (ks.length) rows.push({ dist, n: ks.length, hp: G.p[1].hp, downAtRise, st: G.p[1].st })
    }
    const combos = rows.filter(r => r.n === 2)
    check('leap rise hit links into dive', combos.length > 0 && rows.every(r => !r.downAtRise && (r.n === 2 ? r.hp === SIM.HP - 140 : r.hp === SIM.HP - 100)) && rows.every(r => r.st === 'down' || r.st === 'airhit'), { rows: rows.map(r => r.dist + ':' + r.n + ':' + r.hp + (r.downAtRise ? 'D' : '')).join(' ') })
  }
  {
    const G = testGame(1, 'olaf', 'shen'); place(G, SIM.STAGE - SIM.WALL - 60, SIM.STAGE - SIM.WALL)
    const ev = runSim(G, 140, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => GUARD.stand)
    const n = ev.filter(e => (e.k === 'hit' || e.k === 'block') && e.p === 1)
    check('leap blocked ends it', n.length === 1 && n[0].k === 'block', { n: n.map(e => e.k) })
  }
  {
    // 上がりで固まった相手は、オラフが着地すればすぐ動ける（固まったまま残らない）
    const G = testGame(1, 'olaf', 'shen'); place(G, 300, 340)
    let stunned = 0
    runSim(G, 160, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), G => { if (G.p[1].leapStun) stunned++; return false })
    check('leap stun is released', !G.p[1].leapStun && stunned < 60, { stunned, st: G.p[1].st })
  }
  // 斧の溜め：長く押すほど速い。30 フレームで 1.8 倍。それ以上溜めても速さは同じ
  for (const [hold, want] of [[0, 5], [15, 7], [30, 9], [80, 9]]) {
    const G = testGame(1, 'olaf', 'shen'); place(G, 200, 620)
    let vx = null, at = -1
    runSim(G, 140, f => ({ r: f === 1 ? 1 : 0, s: f >= 1 && f <= 1 + 13 + hold ? 1 : 0 }), () => ({}), (G, ev) => {
      const x = G.proj.find(x => x.kind === 'straight'); if (x && vx === null) { vx = x.vx; at = G.f }
      return vx !== null
    })
    check(`axe hold ${hold}F -> speed ${want}`, vx !== null && Math.abs(vx - want) < .3, { vx, at })
  }
  // ダメージも溜めで増える：溜めなし 7、30 フレームで 10（それ以上は同じ）。ガードの削りは 1/10
  for (const [hold, want] of [[0, 70], [15, 85], [30, 100], [80, 100]]) for (const g of [0, 1]) {
    const G = testGame(1, 'olaf', 'shen'); place(G, 300, 560)
    runSim(G, 200, f => ({ s: f >= 1 && f <= 13 + hold ? 1 : 0 }), () => ({ r: g }), G => G.p[1].hp < SIM.HP) // 14 フレーム目から溜める
    const lost = SIM.HP - G.p[1].hp, exp = g ? Math.round(want / 10) : want
    check(`axe hold ${hold}F -> damage ${want / 10}${g ? ' (blocked chip)' : ''}`, lost === exp, { lost, exp })
  }
  {
    // 後ろ（溜めなし）は山なりの斧
    const G = testGame(1, 'olaf', 'shen'); place(G, 300, 600)
    const id = firstMove(G, 0, f => ({ l: f < 10 ? 1 : 0, s: f === 9 ? 1 : 0 }), () => ({}), 12)
    check('back skill uncharged -> arc axe', id === 'tossArc', { id })
  }
  {
    // 投げ分け。溜めなしは押した時の向き、溜めたら離した時の向き（離した時に向きがなければ直前の向き）
    const kindOf = (inp, n = 260) => {
      const G = testGame(1, 'olaf', 'shen'); place(G, 300, 620)
      let kind = null, x0 = null, xMax = 0, xMin = 0, at = -1
      runSim(G, n, inp, () => ({}), G => {
        if (x0 === null) x0 = xMax = xMin = G.p[0].x
        xMax = Math.max(xMax, G.p[0].x); xMin = Math.min(xMin, G.p[0].x)
        if (!kind && G.proj.length) { kind = G.proj[0].kind; at = G.f }
        return !!kind
      })
      return { kind, fwd: xMax - x0, back: x0 - xMin, at }
    }
    const H = 40 // 溜める長さ
    const cases = [
      ['tap N -> straight', f => ({ s: f === 1 ? 1 : 0 }), 'straight'],
      ['tap fwd -> straight', f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), 'straight'],
      ['tap down -> arc', f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), 'arc'],
      ['tap back -> arc', f => ({ l: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), 'arc'],
      ['hold from down, release N -> straight', f => ({ d: f <= 20 ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'straight'],
      ['hold, release with down -> arc', f => ({ d: f === 15 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'arc'],
      ['hold down, release both together -> arc', f => ({ d: f >= 20 && f <= 14 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'arc'],
      ['hold down, lift 1F before K -> arc', f => ({ d: f >= 20 && f <= 13 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'arc'],
      ['hold down, lift 2F before K -> arc', f => ({ d: f >= 20 && f <= 12 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'arc'],
      ['hold down, lift 6F before K -> straight', f => ({ d: f >= 20 && f <= 8 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'straight'],
      ['hold walking back, release -> arc', f => ({ l: f >= 20 && f <= 14 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'arc'],
      ['hold walking fwd, release -> straight', f => ({ r: f >= 20 && f <= 14 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }), 'straight'],
    ]
    for (const [name, inp, want] of cases) { const r = kindOf(inp); check('olaf axe ' + name, r.kind === want, r) }
    // 溜めたまま歩ける（前へ 1.0、後ろへ 0.8）。下では止まる
    const wf = kindOf(f => ({ r: f >= 14 && f <= 14 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }))
    const wb = kindOf(f => ({ l: f >= 14 && f <= 14 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }))
    const wd = kindOf(f => ({ d: f >= 14 && f <= 14 + H ? 1 : 0, r: f >= 14 && f <= 14 + H ? 1 : 0, s: f <= 14 + H ? 1 : 0 }))
    check('olaf walks while holding axe', wf.fwd >= 30 && wf.fwd <= 45 && wb.back >= 24 && wb.back <= 36 && wd.fwd === 0 && wd.back === 0, { fwd: wf.fwd, back: wb.back, down: [wd.fwd, wd.back] })
    // 最大 120 フレーム持てる。過ぎたら自動で投げる
    const lim = kindOf(f => ({ s: 1 }), 300)
    check('axe hold limit 120F then auto throw', lim.kind === 'straight' && lim.at >= 130 && lim.at <= 140, lim)
    // 溜めている間に相手が裏へ回ったら、振り向いて相手の方へ投げる
    {
      const G = testGame(1, 'olaf', 'shen'); place(G, 400, 600)
      let vx = null, face = 0
      runSim(G, 120, f => ({ s: f <= 50 ? 1 : 0 }), () => ({}), G => {
        if (G.f === 30) G.p[1].x = G.p[0].x - 150
        if (G.f === 40) face = G.p[0].face
        if (vx === null && G.proj.length) vx = G.proj[0].vx
        return vx !== null
      })
      check('olaf turns while holding axe', face === -1 && vx < 0, { face, vx })
    }
  }
  {
    // 溜めたまま後ろへ歩くと後ろも溜まるので、投げたあとすぐ突進が出る
    const G = testGame(1, 'olaf', 'shen'); place(G, 250, 700)
    const ids = []
    runSim(G, 160, f => ({ l: f <= 110 ? 1 : 0, s: f <= 64 || f === 100 ? 1 : 0 }), () => ({}), G => {
      const p = G.p[0]; if (p.st === 'atk' && ids[ids.length - 1] !== p.mv.id) ids.push(p.mv.id); return false
    })
    check('hold axe walking back, then rush', ids.includes('rush') && ids.indexOf('rush') > ids.indexOf('tossArc'), { ids })
  }
  // 6. 空中のスキル
  {
    // 空中のスキルは、どの向きでも空中からの斧
    const G = testGame(1, 'olaf', 'shen'); place(G, 200, 500)
    const id = firstMove(G, 0, f => ({ u: f < 3 ? 1 : 0, d: f === 14 ? 1 : 0, l: f === 14 ? 1 : 0, s: f === 14 ? 1 : 0 }), () => ({}), 20)
    check('air skill any direction -> air toss', id === 'airToss', { id })
  }
  {
    const G = testGame(1, 'olaf', 'shen'); place(G, 200, 500)
    let maxP = 0
    const ev = runSim(G, 90, f => ({ u: f < 3 ? 1 : 0, s: f === 14 || f === 24 ? 1 : 0 }), () => ({}), G => { maxP = Math.max(maxP, G.proj.length); return false })
    check('air toss once per jump', maxP === 1 && ev.filter(e => e.k === 'toss').length === 1, { maxP })
  }
  // 7. 投げ：4 つの組み合わせで、壁際でも画面に収まり、ダメージが入る
  const PAIRS = [['olaf', 'shen'], ['shen', 'olaf'], ['olaf', 'olaf'], ['shen', 'shen'], ['thresh', 'shen'], ['shen', 'thresh'], ['thresh', 'olaf'], ['olaf', 'thresh'], ['thresh', 'thresh']]
  for (const [c1, c2] of PAIRS) for (const [x1, x2] of [[300, 360], [SIM.STAGE - SIM.WALL - 60, SIM.STAGE - SIM.WALL], [SIM.WALL, SIM.WALL + 60]]) {
    const G = testGame(1, c1, c2); place(G, x1, x2)
    let maxOut = 0
    runSim(G, 80, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), G => { for (const p of G.p) maxOut = Math.max(maxOut, SIM.WALL - p.x, p.x - (SIM.STAGE - SIM.WALL)); return false })
    check(`throw ${c1}->${c2} at ${x1}`, maxOut <= 0 && G.p[1].hp === SIM.HP - CHARS[c1].moves.throw.dmg * 10, { maxOut, hp: G.p[1].hp })
  }
  // 8. CPU 同士：3 つの組み合わせ
  for (const [c1, c2, n] of [['olaf', 'shen', 20], ['shen', 'olaf', 10], ['olaf', 'olaf', 12]]) {
    const S = { wins: [0, 0, 0], bad: 0, stuck: 0, timeups: 0, rounds: 0, frames: 0, hits: {}, ev: {} }
    for (let s = 1; s <= n; s++) {
      const r = cpuMatch(s * 104729, 'normal', 'normal', c1, c2)
      S.wins[r.result < 0 ? 2 : r.result]++; S.rounds += r.rounds; S.timeups += r.timeups; S.frames += r.frames
      if (r.bad) { S.bad++; S.badSt = r.badSt } if (!r.ended) S.stuck++
      for (const k in r.hits) S.hits[k] = (S.hits[k] || 0) + r.hits[k]
      for (const k in r.ev) S.ev[k] = (S.ev[k] || 0) + r.ev[k]
    }
    S.avgRoundSec = +(S.frames / S.rounds / 60).toFixed(1)
    const used = S.ev.toss > 0 && (S.hits.chargeHit || 0) + (S.ev.armor || 0) > 0
    check(`cpu soak ${c1} vs ${c2}`, used && S.bad === 0 && S.stuck === 0 && S.timeups <= S.rounds * .2, S)
  }
}

// ---- スレッシュ ----
// ---- 2027-01-02 の修正（投げる向き・オラフの突進と白い体力・スレッシュのゲージなど）----
function changeTests(check) {
  // 1. 投げる向き：押している向きへ投げる。何も押さなければ、その投げのふつうの向き
  {
    const side = (ch, hold) => {
      const G = testGame(1, ch, 'shen'); place(G, 300, 370)
      runSim(G, 90, f => ({ a: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0, ...(f > 1 ? hold : {}) }), () => ({}))
      return G.p[1].st === 'down' ? Math.sign(G.p[1].x - G.p[0].x) : 0
    }
    const r = { shenN: side('shen', {}), shenB: side('shen', { l: 1 }), threshN: side('thresh', {}), threshF: side('thresh', { r: 1 }), olafB: side('olaf', { l: 1 }) }
    check('throw goes the way you hold (none = usual way)', r.shenN === 1 && r.shenB === -1 && r.threshN === -1 && r.threshF === 1 && r.olafB === -1, r)
    // 背中が壁でも、後ろへ投げた相手は画面に収まる
    let maxOut = 0
    const G = testGame(1, 'shen', 'shen'); place(G, SIM.WALL + 5, SIM.WALL + 75)
    runSim(G, 90, f => ({ a: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0, l: f > 1 ? 1 : 0 }), () => ({}), G => { for (const p of G.p) maxOut = Math.max(maxOut, SIM.WALL - p.x, p.x - (SIM.STAGE - SIM.WALL)); return false })
    check('back throw with your back to the wall stays on screen', maxOut <= 0 && G.p[1].st === 'down' && G.p[1].hp === SIM.HP - 120, { maxOut, hp: G.p[1].hp })
  }
  // 2. オラフの突進：K を離すと止まる。叩きつけのダメージは走った距離で増える。J を押していれば投げ
  {
    const O = CHARS.olaf.moves.rush
    const rush = (dist, sHold, extra = () => ({})) => {
      const G = testGame(1, 'olaf', 'shen'); place(G, SIM.WALL, SIM.WALL + dist) // 溜める間に後ろへ歩くので、壁から
      const x0 = G.p[0].x
      const ev = runSim(G, 140, f => ({ l: f <= 44 ? 1 : 0, s: f === 44 || (f > 44 && f < 44 + sHold) ? 1 : 0, ...extra(f) }), () => ({}))
      return { dx: Math.round(G.p[0].x - x0), hp: G.p[1].hp, ev }
    }
    const full = rush(420, 1), stop = rush(420, O.moveFrom + SIM.STOP_GRACE + 6)
    check('olaf rush: longer, and release K to stop', full.dx >= 255 && full.dx <= 275 && stop.dx > 20 && stop.dx < 100, { full: full.dx, stop: stop.dx })
    const near = rush(150, 1), far = rush(330, 1)
    const dn = (SIM.HP - near.hp) / 10, df = (SIM.HP - far.hp) / 10
    check('olaf rush damage grows with distance (10..16)', dn >= O.dmg[0] && df <= O.dmg[1] && df > dn, { near: dn, far: df })
    const gr = rush(330, 1, f => ({ a: f >= 52 ? 1 : 0 }))
    check('olaf rush + J -> throw at the smash range', gr.ev.some(e => e.k === 'grab' && e.p === 1) && gr.hp === SIM.HP - 140, { hp: gr.hp, ks: [...new Set(gr.ev.map(e => e.k))] })
  }
  // 3. オラフの下スキル（溜めなし）は、山なりより手前に落ちる
  {
    const land = key => {
      const G = testGame(1, 'olaf', 'shen'); place(G, 100, 700)
      let last = null
      runSim(G, 120, f => ({ [key]: f <= 2 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), G => { if (G.proj[0]) last = G.proj[0].x; return false })
      return Math.round(last - 100)
    }
    const arc = land('l'), short = land('d')
    check('olaf down skill: a shorter lob', short > 60 && short < arc - 40, { arc, short })
  }
  // 4. オラフの跳び込み：上がりが速い。地上の相手に上がりが当たれば、どの間合いでも下りまで当たる（合わせて 14）
  {
    const res = []
    for (const dist of [-20, 20, 50, 80]) { // 裏（-20）と、上がりの判定の端（80）も
      const G = testGame(1, 'olaf', 'shen'); place(G, 300, 300 + dist)
      let apex = -1
      runSim(G, 120, f => ({ d: f <= 44 ? 1 : 0, s: f === 44 ? 1 : 0 }), () => ({}), G => { if (apex < 0 && G.p[0].leapPh === 'apex') apex = G.p[0].apexT - CHARS.olaf.moves.leap.crouch; return false })
      res.push({ dist, dmg: (SIM.HP - G.p[1].hp) / 10, rise: apex })
    }
    check('olaf leap: fast rise, rise hit always leads to the dive', res.every(r => r.dmg === 14 || r.dmg === 0) && res.some(r => r.dmg === 14) && res.every(r => r.rise <= 18), { res })
  }
  // 5. オラフの白い体力
  {
    const G = testGame(1, 'olaf', 'shen'); const o = G.p[0], s = G.p[1]
    o.hp = 500; dealDamage(G, o, 100)
    const w1 = o.white // 100 × 0.5 = 50
    dealDamage(G, s, 30)
    const hp2 = o.hp, w2 = o.white // 30 戻る
    for (let f = 0; f < 60; f++) { step(G, {}, {}); G.ev.length = 0 }
    const w3 = o.white
    const H = testGame(1, 'olaf', 'shen'); H.p[0].hp = 990; dealDamage(H, H.p[0], 100)
    check('olaf white health: gain, heal by hitting, fade 1 per second', w1 === 50 && hp2 === 430 && w2 === 20 && w3 === 10 && H.p[0].white === 1, { w1, hp2, w2, w3, cap: H.p[0].white })
  }
  // 6. スレッシュ：下 K はゲージがあれば使って間合いが延びる
  {
    const cg = (dist, gauge) => {
      const G = testGame(1, 'thresh', 'shen'); place(G, 300, 300 + dist); G.p[0].gauge = gauge
      const ev = runSim(G, 60, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}))
      return { got: ev.some(e => e.k === 'grab' && e.p === 1), g: G.p[0].gauge }
    }
    const a = cg(150, 0), b = cg(150, 40), c = cg(190, 80), d = cg(190, 40)
    check('thresh command grab: gauge extends range and is used', !a.got && b.got && b.g === 0 && c.got && !d.got, { a, b, c, d })
  }
  // 7. スレッシュ：J の攻撃が当たるとゲージ +8（ガードでは増えない）
  {
    const g = guard => { const G = testGame(1, 'thresh', 'shen'); place(G, 300, 370); runSim(G, 30, f => ({ a: f === 1 ? 1 : 0 }), () => guard); return G.p[0].gauge }
    check('thresh J hit adds gauge, block does not', g({}) === 8 && g(GUARD.stand) === 0, { hit: g({}), block: g(GUARD.stand) })
  }
  // 8. シェンの当身の空振りの隙は 28
  check('shen parry whiff recovery 28', CHARS.shen.moves.parryHigh.total - CHARS.shen.moves.parryHigh.startup - CHARS.shen.moves.parryHigh.active === 28 && CHARS.shen.moves.parryLow.dur[2] === 28, {})
}

// ---- 先を読む CPU（search.js）----
function searchTests(check) {
  // 1. 写した状態から、同じ入力で進めると、元と全く同じになる（全部の組み合わせ、いろいろなフレームで）
  {
    const ser = G => JSON.stringify(G, (k, v) => (v && typeof v === 'object' && STATIC_OBJ.has(v) ? '#' + (v.id || k) : v))
    const bad = []
    for (const a of ['shen', 'olaf', 'thresh']) for (const b of ['shen', 'olaf', 'thresh']) {
      const G = newGame({ seed: 17, p1: a, p2: b }), c1 = makeCpu(5, 'hard'), c2 = makeCpu(9, 'hard')
      let S = null, left = 0
      for (let f = 0; f < 4000 && G.phase !== 'end'; f++) {
        // 写しを取り、元と同じ入力で 60 フレーム進めて、元と写しを比べる
        if (f % 97 === 0 && G.phase === 'fight') { S = cloneGame(G); left = 60 }
        const x = cpuInput(G, 0, c1), y = cpuInput(G, 1, c2)
        step(G, x, y); G.ev.length = 0
        if (S) { step(S, x, y); S.ev.length = 0; if (--left === 0) { if (ser(S) !== ser(G)) bad.push(a + '/' + b + '@' + f); S = null } }
      }
    }
    check('search: a cloned state replays exactly', bad.length === 0, { bad: bad.slice(0, 5) })
  }
  // 2. 同じ種なら同じ動き。前 攻撃の連打に負けない（短く：1 ラウンドの途中まで）
  {
    const run = () => {
      const G = newGame({ seed: 3, p1: 'shen', p2: 'olaf' }), m = makeSearchCpu(11, 12)
      for (let f = 0; f < 1800; f++) { const b = BENCH_BOTS.fwdMash(G.p[1], G.p[0], f); step(G, cpuInput(G, 0, m), b); G.ev.length = 0 }
      return G
    }
    const A = run(), B = run()
    check('search: deterministic and beats forward mash', hashGame(A) === hashGame(B) && A.p[0].hp > A.p[1].hp, { a: hashGame(A), b: hashGame(B), hp: [A.p[0].hp, A.p[1].hp] })
  }
}

function threshTests(check) {
  const T = CHARS.thresh.moves
  // 1. 通常技の有利（相手はシェン）。後ろ攻撃（振り上げ）は高いので、しゃがんだ相手には当たらない
  const dists = { jab: 100, wideSwing: 190, chainUp: 110, lowChain: 180 }
  for (const id of Object.keys(dists)) for (const g of ['none', 'stand', 'crouch']) {
    const m = T[id], r = measureGround(id, dists[id], g, 'thresh')
    let want = 'hit'
    if (g !== 'none' && (m.guard === 'any' || (m.guard === 'stand') === (g === 'stand'))) want = 'block'
    if (id === 'chainUp' && g === 'crouch') { check('thresh chainUp misses crouching', r.res === 'miss', r); continue }
    const adv = want === 'hit' ? m.onHit : m.onBlock
    check(`thresh ${id} vs ${g}`, r.res === want && r.adv === adv, { got: r.res, want, adv: r.adv, wantAdv: adv })
  }
  for (const g of ['none', 'stand', 'crouch']) {
    const rs = measureAir('airChain', g, 'thresh'), want = g === 'stand' ? 'block' : 'hit'
    const adv = want === 'hit' ? T.airChain.onHit : T.airChain.onBlock
    check(`thresh airChain vs ${g}`, rs.length > 0 && rs.every(r => r.res === want && r.adv === adv), { n: rs.length, got: [...new Set(rs.map(r => r.res))], advs: [...new Set(rs.map(r => r.adv))], wantAdv: adv })
  }
  {
    // 空中攻撃：鎖を戻す前に着地すると、大きな着地の隙。戻してからなら、ふつうの着地
    const landOf = at => {
      const G = testGame(1, 'thresh', 'shen'); place(G, 200, 600)
      let land = 0
      runSim(G, 120, f => ({ u: f < 3 ? 1 : 0, a: f === at ? 1 : 0 }), () => ({}), G => { if (G.p[0].st === 'land') { land = G.p[0].land; return true } return false })
      return land
    }
    const late = landOf(36), early = landOf(8)
    check('thresh air chain: late = long landing', late === T.airChain.landLong && early === SIM.LAND, { late, early })
  }
  // 3. 鎖回しとゲージ
  // 押した次のフレームからゲージが増える：n+1 フレーム押すと n
  const spinFor = (G, n, extra = {}) => runSim(G, n + 4, f => ({ s: f >= 1 && f <= n + 1 ? 1 : 0, ...extra }), () => ({}))
  {
    const G = testGame(1, 'thresh', 'shen'); place(G, 300, 600)
    spinFor(G, 30); const g1 = G.p[0].gauge, st1 = G.p[0].st
    spinFor(G, 30); const g2 = G.p[0].gauge
    spinFor(G, 25); const g3 = G.p[0].gauge
    check('thresh gauge: half + half, kept after N release, max 80', g1 === 30 && st1 !== 'atk' && g2 === 60 && g3 === SIM.GAUGE, { g1, st1, g2, g3 })
    // 攻撃を受けても減らない
    place(G, 300, 390)
    runSim(G, 60, () => ({}), f => ({ a: f === 1 ? 1 : 0 }))
    check('thresh gauge is kept after being hit', G.p[0].hp < SIM.HP && G.p[0].gauge === SIM.GAUGE, { hp: G.p[0].hp, g: G.p[0].gauge })
    resetRound(G)
    check('thresh gauge resets each round', G.p[0].gauge === 0, { g: G.p[0].gauge })
  }
  {
    // ゲージ半分未満で前に離しても、何も出ない（ゲージは残る）
    const G = testGame(1, 'thresh', 'shen'); place(G, 300, 600)
    const ids = []
    runSim(G, 40, f => ({ s: f >= 1 && f <= 31 ? 1 : 0, r: f === 32 ? 1 : 0 }), () => ({}), G => { const p = G.p[0]; if (p.st === 'atk' && ids[ids.length - 1] !== p.mv.id) ids.push(p.mv.id); return false })
    check('thresh: below half gauge, release fwd does nothing', ids.join() === 'spin' && G.p[0].gauge === 30, { ids, g: G.p[0].gauge })
  }
  {
    // 離したフレームの向きだけで決める：後ろを押したまま離すとフック、1 フレーム前に後ろを離すと何も出ない
    const idsOf = lift => {
      const G = testGame(1, 'thresh', 'shen'); place(G, 300, 600)
      const ids = []
      runSim(G, 70, f => ({ s: f >= 1 && f <= 46 ? 1 : 0, l: f >= 20 && f <= 47 - lift ? 1 : 0 }), () => ({}), G => { const p = G.p[0]; if (p.st === 'atk' && ids[ids.length - 1] !== p.mv.id) ids.push(p.mv.id); return false })
      return { ids: ids.join(), g: G.p[0].gauge }
    }
    const a = idsOf(0), b = idsOf(1)
    check('thresh: back on release frame -> hook; lifted 1F before -> nothing', a.ids === 'spin,hookThrow' && a.g === 0 && b.ids === 'spin' && b.g === 45, { a, b })
  }
  {
    // N で離して、次のフレームから後ろを入れればガードできる（K を押したままではガードにならない）
    let blockAfter = null, hitHolding = null
    for (let af = 14; af < 40; af++) {
      for (const rel of [true, false]) {
        const G = testGame(1, 'thresh', 'shen'); place(G, 300, 390)
        let res = null, at = -1
        runSim(G, 70, f => rel ? ({ s: f >= 1 && f <= 30 ? 1 : 0, l: f >= 32 ? 1 : 0 }) : ({ s: 1, l: f >= 32 ? 1 : 0 }), f => ({ a: f === af ? 1 : 0 }), (G, ev) => {
          const e = ev.find(e => e.p === 0 && (e.k === 'hit' || e.k === 'block')); if (e) { res = e.k; at = e.f; return true } return false
        })
        if (rel && at >= 33 && blockAfter === null) blockAfter = { af, at, res }
        if (!rel && at >= 33 && hitHolding === null) hitHolding = { af, at, res }
      }
    }
    check('thresh: release N then guard', blockAfter && blockAfter.res === 'block' && hitHolding && hitHolding.res === 'hit', { blockAfter, hitHolding })
  }
  {
    // ゲージが半分以上なら、前・後ろ＋K ですぐ出る。半分より少なければ回す。出てすぐ（3 フレーム以内）つかみに変えると、ゲージは減らない
    const first = (g, inp, f1) => {
      const G = testGame(1, 'thresh', 'shen'); place(G, 300, 700); G.p[0].gauge = g
      const ids = []
      runSim(G, 30, f1 || (f => (f === 1 ? { s: 1, ...inp } : {})), () => ({}), G => { const p = G.p[0]; if (p.st === 'atk' && ids[ids.length - 1] !== p.mv.id) ids.push(p.mv.id); return false })
      return { ids: ids.join(), g: G.p[0].gauge }
    }
    const a = first(40, { r: 1 }), b = first(80, { l: 1 }), c = first(30, { r: 1 }), d = first(40, {})
    const e = first(40, {}, f => (f === 1 ? { s: 1, r: 1 } : f === 2 ? { a: 1, s: 1 } : {}))
    check('thresh: with half gauge, fwd/back + K fires at once', a.ids === 'chainThrow' && a.g === 0 && b.ids === 'hookThrow' && b.g === 0, { a, b })
    check('thresh: below half, fwd + K spins; N + K spins', c.ids === 'spin' && d.ids === 'spin', { c, d })
    check('thresh: instant chain turned into a grab keeps the gauge', e.ids === 'chainThrow,grab' && e.g === 40, e)
  }
  {
    // 頭の上の鎖：跳んできた相手に当たる。立っている相手（オラフでも）には当たらない
    const jump = vs => {
      const G = testGame(1, 'thresh', vs); place(G, 300, 450)
      const ev = runSim(G, 90, f => ({ s: f >= 1 ? 1 : 0 }), f => ({ u: f < 3 ? 1 : 0, l: f < 30 ? 1 : 0 }))
      return { hit: ev.some(e => e.k === 'hit' && e.p === 1), st: G.p[1].st, hp: G.p[1].hp }
    }
    const sj = jump('shen'), oj = jump('olaf')
    check('thresh spin hits a jumping foe (anti-air)', sj.hit && oj.hit && sj.hp === SIM.HP - 40, { sj, oj })
    let standHit = false
    for (const vs of ['shen', 'olaf', 'thresh']) for (const x2 of [330, 370, 410]) {
      const G = testGame(1, 'thresh', vs); place(G, 300, x2)
      const ev = runSim(G, 90, f => ({ s: f >= 1 ? 1 : 0 }), () => ({}))
      if (ev.some(e => (e.k === 'hit' || e.k === 'block') && e.p === 1)) standHit = true
    }
    check('thresh spin does not hit standing foes', !standHit, {})
    // 一度当たると 20 フレームは当たらない。そのあと、また当たる
    const G = testGame(1, 'thresh', 'shen'); place(G, 300, 300)
    G.p[1].st = 'air'; G.p[1].y = 60; G.p[1].vy = 0
    const hits = []
    runSim(G, 60, f => ({ s: 1 }), () => ({}), (G, ev) => { for (const e of ev) if (e.k === 'hit' && e.p === 1 && !hits.includes(e.f)) hits.push(e.f); const q = G.p[1]; q.st = 'air'; q.mv = null; q.y = 60; q.vy = 0; q.vx = 0; q.hp = SIM.HP; return false })
    check('thresh spin re-hits after 20 frames', hits.length >= 2 && hits[1] - hits[0] >= CHARS.thresh.moves.spin.rehit, { hits })
    // 頭の上に来たオラフの山なりの斧を撃ち落とす
    const H = testGame(1, 'thresh', 'olaf'); place(H, 300, 560)
    const ev = runSim(H, 120, f => ({ s: f >= 1 ? 1 : 0 }), f => ({ r: f <= 2 ? 1 : 0, s: f === 1 ? 1 : 0 }))
    check('thresh spin shoots down a lobbed axe', ev.some(e => e.k === 'clash' && e.src === 'shoot' && e.p === 0) && H.p[0].hp === SIM.HP, { hp: H.p[0].hp, ks: [...new Set(ev.map(e => e.k + (e.src || '')))] })
  }
  // 4. 鎖を伸ばす
  const chainAt = (dist, gauge, g, vs = 'shen', f2) => {
    const G = testGame(1, 'thresh', vs); place(G, 250, 250 + dist); G.p[0].gauge = gauge
    const ev = runSim(G, 90, f => ({ s: f === 1 ? 1 : 0, r: f === 2 ? 1 : 0 }), f2 || (() => GUARD[g]))
    return { G, ev, hp: G.p[1].hp, st: G.p[1].st }
  }
  {
    const a = chainAt(180, 40, 'none'), b = chainAt(240, 80, 'none'), c = chainAt(60, 80, 'none') // 1 ストックは 173 まで
    const down = r => r.ev.some(e => e.k === 'thud' && e.p === 1)
    check('thresh chain: tip hits far, knocks down; damage 9 / 12', a.hp === SIM.HP - 90 && b.hp === SIM.HP - 120 && down(a) && down(b), { a: a.hp, b: b.hp })
    check('thresh chain: only the tip hurts (too close misses)', c.hp === SIM.HP, { c: c.hp })
  }
  {
    // ガードされた：スレッシュが 6 フレーム不利
    const G = testGame(1, 'thresh', 'shen'); place(G, 250, 420); G.p[0].gauge = 40
    let tA = -1, tD = -1, blocked = false
    runSim(G, 120, f => ({ s: f === 1 ? 1 : 0, r: f === 2 ? 1 : 0 }), () => ({ r: 1 }), (G, ev) => {
      if (ev.some(e => e.k === 'block')) blocked = true
      if (blocked && G.stop === 0) { if (tA < 0 && canAct(G.p[0])) tA = G.f; if (tD < 0 && canAct(G.p[1])) tD = G.f }
      return tA >= 0 && tD >= 0
    })
    check('thresh chain blocked: -6', blocked && tD - tA === CHARS.thresh.moves.chainThrow.onBlock, { adv: tD - tA })
  }
  {
    // 鎖の途中に攻撃が当たると、止まって戻る（どちらもダメージなし）
    let got = null
    for (let af = 1; af < 30 && !got; af++) {
      const r = chainAt(250, 40, 'none', 'shen', f => ({ a: f === af ? 1 : 0 }))
      if (r.ev.some(e => e.k === 'clash' && e.src === 'chain') && r.hp === SIM.HP && r.G.p[0].hp === SIM.HP) got = { af }
    }
    check('thresh chain is stopped by a strike on the chain', !!got, got || {})
    // オラフの斧が鎖に触れても止まる（斧も消える）
    const G = testGame(1, 'thresh', 'olaf'); place(G, 250, 520); G.p[0].gauge = 40
    const ev = runSim(G, 80, f => ({ s: f === 14 ? 1 : 0, r: f === 15 ? 1 : 0 }), f => ({ l: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }))
    check('thresh chain is stopped by an axe', ev.some(e => e.k === 'clash' && e.src === 'chain') && !G.proj.length && G.p[0].hp === SIM.HP && G.p[1].hp === SIM.HP, { hp: [G.p[0].hp, G.p[1].hp] })
  }
  {
    // 当身で先を取れる。遠くから取っても、シェンはスレッシュのところまで詰めて斬り返す
    const G = testGame(1, 'thresh', 'shen'); place(G, 250, 425); G.p[0].gauge = 40
    let near = null
    const ev = runSim(G, 120, f => ({ s: f === 1 ? 1 : 0, r: f === 2 ? 1 : 0 }), f => ({ s: f >= 2 && f < 40 ? 1 : 0 }), (G, ev) => {
      const h = ev.find(e => e.k === 'hit' && e.p === 0); if (h && near === null) near = Math.abs(G.p[0].x - G.p[1].x); return false
    })
    check('thresh chain: parried at long range, counter reaches', ev.some(e => e.k === 'parry') && G.p[0].hp < SIM.HP && near !== null && near < 130, { near, hp: G.p[0].hp })
  }
  {
    // 届く距離の境目：鎖は体から 260、フックは 2 ストックで 220・1 ストックで 147 まで（相手の体の幅のぶん、少し遠くまで当たる）
    const reachOf = (dir, g) => { let best = 0; for (let d = 100; d <= 340; d += 5) { const G = testGame(1, 'thresh', 'shen'); place(G, 100, 100 + d); G.p[0].gauge = g; const ev = runSim(G, 90, f => ({ s: f === 1 ? 1 : 0, [dir]: f === 1 ? 1 : 0 }), () => ({})); if (ev.some(e => e.k === 'hit' && e.p === 1)) best = d } return best }
    // 鎖とフックは、ゲージの段ごとに同じ長さ（1 ストック 173、2 ストック 260）
    const rc1 = reachOf('r', 40), rc2 = reachOf('r', 80), rh1 = reachOf('l', 40), rh2 = reachOf('l', 80), T = CHARS.thresh.moves, [t1, t2] = T.hookThrow.tipLv
    const near = (x, tp) => x > tp && x <= tp + 45
    check('thresh chain/hook reach from the body = tip (+ foe width)', String(T.chainThrow.tipLv) === String(T.hookThrow.tipLv) && near(rc1, t1) && near(rc2, t2) && near(rh1, t1) && near(rh2, t2), { rc1, rc2, rh1, rh2 })
    // 地上のフックは真横（手の高さ）に飛ぶので、しゃがんだ相手には当たらない。鎖を伸ばすのは当たる
    const vsCrouch = dir => { const G = testGame(1, 'thresh', 'shen'); place(G, 250, 380); G.p[0].gauge = 40; const ev = runSim(G, 90, f => ({ s: f === 1 ? 1 : 0, [dir]: f === 1 ? 1 : 0 }), () => ({ d: 1 })); return ev.some(e => (e.k === 'hit' || e.k === 'block') && e.p === 1) }
    check('thresh hook flies level: a crouching foe ducks it, the chain still hits', !vsCrouch('l') && vsCrouch('r'), { hook: vsCrouch('l'), chain: vsCrouch('r') })
  }
  // 5. フック
  const hookAt = (dist, f2, vs = 'shen', gauge = 40) => {
    const G = testGame(1, 'thresh', vs); place(G, 250, 250 + dist); G.p[0].gauge = gauge
    let tA = -1, tD = -1, got = null
    const ev = runSim(G, 160, f => ({ s: f === 1 ? 1 : 0, l: f === 2 ? 1 : 0 }), f2, (G, ev) => {
      for (const e of ev) if ((e.k === 'hit' || e.k === 'block') && e.p === 1 && !got) got = e.k
      if (got && G.stop === 0 && !G.p[1].pulled) { if (tA < 0 && canAct(G.p[0])) tA = G.f; if (tD < 0 && canAct(G.p[1])) tD = G.f }
      return tA >= 0 && tD >= 0
    })
    return { got, adv: tD - tA, d: Math.abs(G.p[0].x - G.p[1].x), hp: G.p[1].hp, ev }
  }
  {
    const h = hookAt(130, () => ({})), b = hookAt(130, () => ({ r: 1 }))
    check('thresh hook hits: pulls in, +8', h.got === 'hit' && h.adv === CHARS.thresh.moves.hookThrow.adv && h.d <= 75 && h.hp === SIM.HP - 50, h)
    check('thresh hook blocked: still pulls, +4, chip', b.got === 'block' && b.adv === CHARS.thresh.moves.hookThrow.blockAdv && b.d <= 75 && b.hp === SIM.HP - 5, b)
  }
  {
    // 当身では取れない。シェンのダッシュはすり抜ける
    const p = hookAt(130, f => ({ s: f >= 2 && f < 40 ? 1 : 0 }))
    check('thresh hook: parry does not catch', p.got === 'hit' && !p.ev.some(e => e.k === 'parry'), { got: p.got })
    let ok = null
    // フックが伸びている間にダッシュで進んでいて、当たらなかった
    for (let df = 2; df < 30 && !ok; df++) {
      const G = testGame(1, 'thresh', 'shen'); place(G, 250, 390); G.p[0].gauge = 40
      let over = 0
      const ev = runSim(G, 80, f => ({ s: f === 1 ? 1 : 0, l: f === 2 ? 1 : 0 }), f => ({ l: f === df ? 1 : 0, s: f === df ? 1 : 0 }), G => {
        const c = G.p[0].chain, q = G.p[1]
        if (c && c.ph === 'out' && c.len > 0 && passesAxes(q)) over++
        return false
      })
      if (over > 0 && !ev.some(e => e.p === 1 && e.src === 'hook')) ok = { df, over }
    }
    check('thresh hook: Shen dash passes through', !!ok, ok || {})
  }
  {
    // 跳んでいる相手にフック：地上へ下ろして、動けるようになる（固まらない）
    let got = null
    for (let jf = 1; jf < 20 && !got; jf += 2) {
      const G = testGame(1, 'thresh', 'shen'); place(G, 250, 380); G.p[0].gauge = 40
      let hit = false, tA = -1, tD = -1
      runSim(G, 160, f => ({ s: f === 1 ? 1 : 0, l: f === 2 ? 1 : 0 }), f => ({ u: f === jf ? 1 : 0 }), (G, ev) => {
        if (!hit && ev.some(e => e.src === 'hook' && e.k === 'hit' && e.p === 1)) { hit = G.p[1].y > 0 ? 'air' : 'ground' }
        if (hit && G.stop === 0 && !G.p[1].pulled) { if (tA < 0 && canAct(G.p[0])) tA = G.f; if (tD < 0 && canAct(G.p[1])) tD = G.f }
        return tA >= 0 && tD >= 0
      })
      if (hit === 'air') got = { jf, adv: tD - tA, y: G.p[1].y }
    }
    check('thresh hook on a jumping foe: pulled down, +8', got && got.adv === CHARS.thresh.moves.hookThrow.adv && got.y === 0, got || {})
  }
  {
    // スレッシュ同士：同じフレームに鎖の先が当たったら、両方当たる（1P だけが勝たない）
    const G = testGame(1, 'thresh', 'thresh'); place(G, 200, 380); G.p[0].gauge = G.p[1].gauge = 40
    runSim(G, 90, f => ({ s: f === 1 ? 1 : 0, r: f === 2 ? 1 : 0 }), f => ({ s: f === 1 ? 1 : 0, l: f === 2 ? 1 : 0 }))
    check('thresh mirror: same-frame chains both hit', G.p[0].hp === SIM.HP - 90 && G.p[1].hp === SIM.HP - 90, { hp: [G.p[0].hp, G.p[1].hp] })
  }
  // 6. コマ投げ：120 まで届く。ダメージ 16。投げ抜けできる。外すと通常のつかみより隙が大きい
  {
    const grabAt = (dist, f2 = () => ({})) => {
      const G = testGame(1, 'thresh', 'shen'); place(G, 250, 250 + dist)
      const ev = runSim(G, 90, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f2)
      return { G, ev, hp: G.p[1].hp, d: Math.abs(G.p[1].x - G.p[0].x) }
    }
    const a = grabAt(115), far = grabAt(135), tech = grabAt(100, f => ({ a: f === 14 ? 1 : 0, s: f === 14 ? 1 : 0 }))
    check('thresh command grab: reach 120, dmg 16, throws forward', a.hp === SIM.HP - 160 && a.d > 170 && a.G.p[1].st === 'down' || a.hp === SIM.HP - 160 && a.d > 170, { hp: a.hp, d: a.d })
    check('thresh command grab: misses at 135', far.hp === SIM.HP, { hp: far.hp })
    check('thresh command grab can be teched', tech.hp === SIM.HP && tech.ev.some(e => e.k === 'tech'), { hp: tech.hp })
    const recov = id => { const G = testGame(1, 'thresh', 'shen'); place(G, 200, 600); let n = 0; runSim(G, 80, f => (f === 1 ? (id === 'grab' ? { a: 1, s: 1 } : { d: 1, s: 1 }) : {}), () => ({}), G => { if (canAct(G.p[0]) && n > 0) return true; n++; return false }); return n }
    const rg = recov('grab'), rc = recov('chainGrab')
    check('thresh command grab whiff is longer than normal grab', rc >= rg + 10, { rg, rc })
    // 壁際（前が壁）でも、投げた相手は画面に収まる
    const G = testGame(1, 'thresh', 'shen'); place(G, SIM.STAGE - SIM.WALL - 110, SIM.STAGE - SIM.WALL)
    let maxOut = 0
    runSim(G, 90, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), G => { for (const p of G.p) maxOut = Math.max(maxOut, SIM.WALL - p.x, p.x - (SIM.STAGE - SIM.WALL)); return false })
    check('thresh command grab at wall stays on screen', maxOut <= 0 && G.p[1].hp === SIM.HP - 160, { maxOut, hp: G.p[1].hp })
  }
  // 7. 空中フック：前（または後ろ）の斜め上へ約 150 動く。1 回のジャンプで 1 回。壁際から相手を越えて逃げられる
  {
    const hookJump = (x1, x2, f1, f2 = () => ({})) => {
      const G = testGame(1, 'thresh', 'shen'); place(G, x1, x2)
      const ids = [], x0 = G.p[0].x
      let maxY = 0
      const ev = runSim(G, 120, f1, f2, G => { const p = G.p[0]; maxY = Math.max(maxY, p.y); if (p.st === 'atk' && ids[ids.length - 1] !== p.mv.id) ids.push(p.mv.id); return false })
      return { G, ev, ids: ids.join(), dx: G.p[0].x - x0, maxY }
    }
    const fwd = hookJump(300, 700, f => ({ u: f < 3 ? 1 : 0, s: f === 12 ? 1 : 0 }))
    const back = hookJump(500, 800, f => ({ u: f < 3 ? 1 : 0, s: f === 12 ? 1 : 0, l: f === 12 ? 1 : 0 }))
    check('thresh air hook: forward ~150', fwd.ids === 'airHook' && fwd.dx > 150 && fwd.dx < 200, { ids: fwd.ids, dx: fwd.dx })
    check('thresh air hook: back ~150', back.ids === 'airHook' && back.dx < -150 && back.dx > -200, { ids: back.ids, dx: back.dx })
    const twice = hookJump(300, 700, f => ({ u: f < 3 ? 1 : 0, s: f === 12 || f === 40 ? 1 : 0 }))
    check('thresh air hook once per jump', twice.ids === 'airHook', { ids: twice.ids })
    // 画面の外へ向かってフック移動しても止まらない（画面の幅で止められたら、そこで終える）
    for (const [x1, x2] of [[330, 700], [SIM.WALL + 20, 420]]) {
      const G = testGame(1, 'thresh', 'shen'); place(G, x1, x2)
      let freeAt = -1
      runSim(G, 150, f => ({ u: f < 3 ? 1 : 0, l: f === 12 ? 1 : 0, s: f === 12 ? 1 : 0 }), () => ({}), G => { if (G.f > 14 && freeAt < 0 && canAct(G.p[0])) freeAt = G.f; return false })
      check(`thresh air hook toward the screen edge does not hang (${x1}, ${x2})`, freeAt > 0 && freeAt < 110, { freeAt })
    }
    // 当たったら：ダメージ 6、スレッシュは動かない。空中の相手は足から着地（ダウンしない）
    const air = hookJump(300, 420, f => ({ u: f < 3 ? 1 : 0, s: f === 16 ? 1 : 0 }), f => ({ u: f < 3 ? 1 : 0 }))
    const airHit = air.ev.some(e => e.src === 'airHook' && e.k === 'hit' && e.p === 1)
    check('thresh air hook hits an air foe: damage, no move, no knockdown', airHit && air.G.p[1].hp === SIM.HP - 60 && Math.abs(air.dx) < 5 && !air.ev.some(e => e.k === 'thud'), { airHit, hp: air.G.p[1].hp, dx: air.dx })
    // 届く距離の境目：伸びきったフレームでも当たる。境目より遠ければ当たらずに移動する
    let edge = 0
    for (let d = 150; d <= 300; d += 5) {
      const e = hookJump(300, 300 + d, f => ({ u: f < 3 ? 1 : 0, s: f === 16 ? 1 : 0 }), f => ({ u: f < 3 ? 1 : 0 }))
      if (e.ev.some(x => x.src === 'airHook' && x.k === 'hit')) edge = d
    }
    const A = CHARS.thresh.moves.airHook, tip = A.from[0] + A.reach
    check('thresh air hook reaches its full length', edge >= tip && edge <= tip + 45, { edge, tip })
    // 地上の相手に当たったら、スレッシュが着地して動けるのと、相手が動けるのは、相手が 2 フレーム遅い（連続技にならない）
    let gr = null
    for (let sf = 5; sf <= 9 && !gr; sf++) {
      const G = testGame(1, 'thresh', 'shen'); place(G, 300, 400)
      let hit = false, tA = -1, tD = -1
      runSim(G, 120, f => ({ u: f < 3 ? 1 : 0, s: f === sf ? 1 : 0 }), () => ({}), (G, ev) => {
        if (!hit && ev.some(e => e.src === 'airHook' && e.k === 'hit' && e.p === 1)) hit = true
        if (hit && G.stop === 0) { if (tA < 0 && canAct(G.p[0])) tA = G.f; if (tD < 0 && canAct(G.p[1])) tD = G.f }
        return tA >= 0 && tD >= 0
      })
      if (hit) gr = { sf, adv: tD - tA }
    }
    check('thresh air hook on a grounded foe: +2 after landing', gr && gr.adv === CHARS.thresh.moves.airHook.hitAdv, gr || {})
    // 鎖に攻撃が当たると止まって落ちる（オラフの対空の振り上げで試す）
    let stop = null
    for (let af = 4; af < 24 && !stop; af++) for (const x2 of [380, 420, 460]) {
      if (stop) break
      const G = testGame(1, 'thresh', 'olaf'); place(G, 250, x2)
      const ev = runSim(G, 120, f => ({ u: f < 3 ? 1 : 0, s: f === 10 ? 1 : 0 }), f => ({ r: f === af ? 1 : 0, a: f === af ? 1 : 0 }))
      if (ev.some(e => e.k === 'clash' && e.src === 'chain')) stop = { af, x: G.p[0].x }
    }
    check('thresh air hook is stopped by an attack on the chain', !!stop, stop || {})
  }
  // 空中鎖の連打（跳ぶたびに 攻撃）に CPU が負け続けないか。前へ跳ぶ連打は着地を叩いて勝つ。
  // 真上・後ろへの連打は、倒されるラウンドが半分を超えず、試合も半分は勝つ（シェンは当身、オラフは斧、スレッシュは鎖で返す）
  {
    const bot = dir => (me, o, f) => {
      const b = noInput(), tw = o.x > me.x ? 1 : -1, d = dir * tw
      if (canAct(me) || me.st === 'prejump') { if (canAct(me)) b.u = 1; if (d) b[d > 0 ? 'r' : 'l'] = 1 } else if (me.y > 30) b.a = f % 2
      return b
    }
    const spam = (dir, foe, lv, seed, side) => {
      const G = newGame({ seed, p1: side ? foe : 'thresh', p2: side ? 'thresh' : foe })
      const bi = side ? 1 : 0, c = makeCpu(seed * 5 + 2, lv), B = bot(dir)
      const r = { rounds: 0, cpuKo: 0, cpuWon: false }
      for (let f = 0; f < 60 * 60 * 12 && G.phase !== 'end'; f++) {
        const b = B(G.p[bi], G.p[1 - bi], f), ci = cpuInput(G, 1 - bi, c)
        step(G, bi ? ci : b, bi ? b : ci); G.ev.length = 0
        if (G.phase === 'ko' && G.pt === 1) { r.rounds++; if (G.p[1 - bi].hp === 0) r.cpuKo++ }
      }
      r.cpuWon = G.result === 1 - bi
      return r
    }
    for (const lv of ['normal', 'hard']) for (const [name, dir] of [['forward', 1], ['up', 0], ['back', -1]]) {
      const S = { rounds: 0, cpuKo: 0, cpuWins: 0, matches: 0 }
      for (const foe of ['shen', 'olaf', 'thresh']) for (let s = 1; s <= 2; s++) {
        const r = spam(dir, foe, lv, s * 7 + 1, s % 2)
        S.rounds += r.rounds; S.cpuKo += r.cpuKo; S.cpuWins += r.cpuWon ? 1 : 0; S.matches++
      }
      const ok = dir > 0 ? S.cpuWins === S.matches : S.cpuKo <= S.rounds / 2 && S.cpuWins >= S.matches / 2
      check(`${lv} CPU is not shut out by jump ${name} + air chain spam`, ok, S)
    }
  }
  // 2. CPU 同士
  const ALL = {}
  for (const [c1, c2, n] of [['thresh', 'shen', 6], ['shen', 'thresh', 4], ['thresh', 'olaf', 4], ['olaf', 'thresh', 4], ['thresh', 'thresh', 4]]) {
    const S = { wins: [0, 0, 0], bad: 0, stuck: 0, timeups: 0, rounds: 0, hits: {} }
    for (let s = 1; s <= n; s++) {
      const r = cpuMatch(s * 7919, 'normal', 'normal', c1, c2)
      S.wins[r.result < 0 ? 2 : r.result]++; S.rounds += r.rounds; S.timeups += r.timeups
      if (r.bad) { S.bad++; S.badSt = r.badSt } if (!r.ended) S.stuck++
      for (const k in r.hits) S.hits[k] = (S.hits[k] || 0) + r.hits[k]
    }
    for (const k in S.hits) ALL[k] = (ALL[k] || 0) + S.hits[k]
    check(`cpu soak ${c1} vs ${c2}`, S.hits.chain > 0 && S.bad === 0 && S.stuck === 0 && S.timeups <= S.rounds * .25, S)
  }
  check('thresh CPU uses chain, hook, command grab and spin', ['chain', 'hook', 'chainSlam', 'spin'].every(k => ALL[k] > 0), ALL)
}

// ---- オラフの確認用の場面（?shot=scenes&set=olaf）----
function olafScene(c1, c2, x1, x2, f1, f2, stopAt, setup) {
  return () => sceneAfter(G => { G.p = [newPlayer(c1, 0), newPlayer(c2, 1)]; place(G, x1, x2); if (setup) setup(G) }, f1, f2, () => false, 0, stopAt)
}
const OLAF_SCENES = [
  ['オラフ対シェン', olafScene('olaf', 'shen', 280, 420, () => ({}), () => ({}), 20)],
  ['オラフ同士（2P の色）', olafScene('olaf', 'olaf', 280, 420, () => ({}), () => ({}), 20)],
  ['N 攻撃', olafScene('olaf', 'shen', 300, 390, f => ({ a: f === 1 ? 1 : 0 }), () => ({}), 11)],
  ['前 攻撃', olafScene('olaf', 'shen', 300, 410, f => ({ r: 1, a: f === 1 ? 1 : 0 }), () => ({}), 16)],
  ['後ろ 攻撃（対空）', olafScene('olaf', 'shen', 300, 380, f => ({ l: f < 3 ? 1 : 0, a: f === 1 ? 1 : 0 }), () => ({}), 14)],
  ['下 攻撃', olafScene('olaf', 'shen', 300, 380, f => ({ d: 1, a: f === 1 ? 1 : 0 }), () => ({}), 11)],
  ['空中攻撃', olafScene('olaf', 'shen', 300, 420, f => ({ u: f < 3 ? 1 : 0, r: f < 8 ? 1 : 0, a: f === 16 ? 1 : 0 }), () => ({}), 30)],
  ['山なりの斧', olafScene('olaf', 'shen', 200, 460, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 40)],
  ['まっすぐの斧', olafScene('olaf', 'shen', 200, 460, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 30)],
  ['斧どうしがぶつかる', olafScene('olaf', 'olaf', 250, 470, f => ({ r: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), f => ({ l: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), 37)],
  ['突進', olafScene('olaf', 'shen', 250, 470, f => ({ l: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 62)],
  ['突進の叩きつけ', olafScene('olaf', 'shen', 250, 450, f => ({ l: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 80)],
  ['跳び込み（上がり）', olafScene('olaf', 'shen', 300, 420, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 60)],
  ['跳び込み（急降下）', olafScene('olaf', 'shen', 300, 420, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 82)],
  ['斧を溜める（溜めきり）', olafScene('olaf', 'shen', 200, 460, f => ({ r: f === 1 ? 1 : 0, s: f >= 1 && f < 60 ? 1 : 0 }), () => ({}), 42)],
  ['溜めた斧', olafScene('olaf', 'shen', 150, 520, f => ({ r: f === 1 ? 1 : 0, s: f >= 1 && f < 60 ? 1 : 0 }), () => ({}), 60)],
  ['溜めたまま歩く', olafScene('olaf', 'shen', 150, 520, f => ({ r: f >= 14 ? 1 : 0, s: f >= 1 && f < 90 ? 1 : 0 }), () => ({}), 50)],
  ['溜めて山なりを投げる', olafScene('olaf', 'shen', 150, 520, f => ({ d: f >= 30 && f <= 50 ? 1 : 0, s: f >= 1 && f <= 50 ? 1 : 0 }), () => ({}), 54)],
  ['溜めてまっすぐを投げる', olafScene('olaf', 'shen', 150, 520, f => ({ s: f >= 1 && f <= 50 ? 1 : 0 }), () => ({}), 54)],
  ['突進の残像', olafScene('olaf', 'shen', 100, 530, f => ({ l: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 72)],
  ['跳び込みの上がりが当たる', olafScene('olaf', 'shen', 300, 340, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 62)],
  ['下りがつながる', olafScene('olaf', 'shen', 300, 340, f => ({ d: f < 44 ? 1 : 0, s: f === 43 ? 1 : 0 }), () => ({}), 90)],
  ['空中からの斧', olafScene('olaf', 'shen', 250, 500, f => ({ u: f < 3 ? 1 : 0, s: f === 14 ? 1 : 0 }), () => ({}), 30)],
  ...[0, 1, 2, 3].map(c => [`オラフの投げ ${c + 1}コマ目`, olafScene('olaf', 'shen', 330, 390, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), 10 + [0, 9, 19, 30][c])]),
  ['シェンがオラフを投げる（2コマ目）', olafScene('shen', 'olaf', 330, 390, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), 19)],
  ['シェンがオラフを投げる（3コマ目）', olafScene('shen', 'olaf', 330, 390, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), 29)],
  ['オラフがオラフを投げる（2コマ目）', olafScene('olaf', 'olaf', 330, 390, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), 19)],
  ['オラフのダウン', olafScene('shen', 'olaf', 330, 390, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), 60)],
]

// ---- スレッシュの確認用の場面（?shot=scenes#thresh、#thresh@6 なら 6 番目から）----
const THRESH_SCENES = [
  ['スレッシュ対シェン', olafScene('thresh', 'shen', 280, 420, () => ({}), () => ({}), 20)],
  ['スレッシュ同士（2P の色）', olafScene('thresh', 'thresh', 280, 420, () => ({}), () => ({}), 20)],
  ['N 攻撃', olafScene('thresh', 'shen', 300, 420, f => ({ a: f === 1 ? 1 : 0 }), () => ({}), 7)],
  ['前 攻撃（横なぎ）', olafScene('thresh', 'shen', 250, 450, f => ({ r: 1, a: f === 1 ? 1 : 0 }), () => ({}), 17)],
  ['後ろ 攻撃（振り上げ）', olafScene('thresh', 'shen', 300, 420, f => ({ l: f < 3 ? 1 : 0, a: f === 1 ? 1 : 0 }), () => ({}), 18)],
  ['下 攻撃', olafScene('thresh', 'shen', 250, 450, f => ({ d: 1, a: f === 1 ? 1 : 0 }), () => ({}), 13)],
  ['空中攻撃（鎖）', olafScene('thresh', 'shen', 250, 420, f => ({ u: f < 3 ? 1 : 0, a: f === 14 ? 1 : 0 }), () => ({}), 20)],
  ['投げ', olafScene('thresh', 'shen', 300, 360, f => (f === 1 ? { a: 1, s: 1 } : {}), () => ({}), 30)],
  ['鎖を回す（ゲージ半分）', olafScene('thresh', 'shen', 250, 450, f => ({ s: f >= 1 ? 1 : 0 }), () => ({}), 42)],
  ['回しながら歩く', olafScene('thresh', 'shen', 250, 450, f => ({ s: f >= 1 ? 1 : 0, r: f >= 20 ? 1 : 0 }), () => ({}), 50)],
  ['鎖を伸ばす（伸びている所）', olafScene('thresh', 'shen', 200, 480, f => ({ s: f >= 1 && f <= 45 ? 1 : 0, r: f === 46 ? 1 : 0 }), () => ({}), 64)],
  ['鎖を伸ばす（当たった）', olafScene('thresh', 'shen', 200, 450, f => ({ s: f >= 1 && f <= 45 ? 1 : 0, r: f === 46 ? 1 : 0 }), () => ({}), 80)],
  ['フック（振りかぶり）', olafScene('thresh', 'shen', 200, 440, f => ({ s: f >= 1 && f <= 45 ? 1 : 0, l: f === 46 ? 1 : 0 }), () => ({}), 52)],
  ['フック（伸びている所）', olafScene('thresh', 'shen', 200, 440, f => ({ s: f >= 1 && f <= 45 ? 1 : 0, l: f === 46 ? 1 : 0 }), () => ({}), 64)],
  ['フック（引き寄せ）', olafScene('thresh', 'shen', 200, 420, f => ({ s: f >= 1 && f <= 45 ? 1 : 0, l: f === 46 ? 1 : 0 }), () => ({}), 80)],
  ['コマ投げ（つかんだ）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 18)],
  ['コマ投げ（頭上で回す）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 32)],
  ['コマ投げ（投げる）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 40)],
  ['コマ投げ（投げた後）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 52)],
  ['空中フック（投げる）', olafScene('thresh', 'shen', 150, 300, f => ({ u: f < 3 ? 1 : 0, s: f === 10 ? 1 : 0 }), () => ({}), 14)],
  ['空中フック（引き寄せられる）', olafScene('thresh', 'shen', 150, 300, f => ({ u: f < 3 ? 1 : 0, s: f === 10 ? 1 : 0 }), () => ({}), 22)],
  ['空中フック（体を起こす）', olafScene('thresh', 'shen', 150, 300, f => ({ u: f < 3 ? 1 : 0, s: f === 10 ? 1 : 0 }), () => ({}), 30)],
  ['頭上の鎖回し（対空が当たる）', olafScene('thresh', 'shen', 300, 420, f => ({ s: f >= 1 ? 1 : 0 }), f => ({ u: f < 3 ? 1 : 0, l: f < 30 ? 1 : 0 }), 30)],
  ['頭上の鎖回し（別の向き）', olafScene('thresh', 'shen', 300, 450, f => ({ s: f >= 1 ? 1 : 0 }), () => ({}), 24)],
  ['フックの振りかぶり 1（体の後ろ）', olafScene('thresh', 'shen', 250, 450, f => ({ s: f === 1 ? 1 : 0, l: f === 1 ? 1 : 0 }), () => ({}), 5, G => { G.p[0].gauge = 40 })],
  ['フックの振りかぶり 2（頭の上）', olafScene('thresh', 'shen', 250, 450, f => ({ s: f === 1 ? 1 : 0, l: f === 1 ? 1 : 0 }), () => ({}), 10, G => { G.p[0].gauge = 40 })],
  ['コマ投げ（鎖が伸びる）', olafScene('thresh', 'shen', 250, 450, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 9)],
  ['コマ投げ（引き寄せ・鎖が掛かる）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 22)],
  ['コマ投げ（頭上で回す・鎖）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 32)],
  ['コマ投げ（放り投げる・鎖）', olafScene('thresh', 'shen', 250, 360, f => ({ d: f === 1 ? 1 : 0, s: f === 1 ? 1 : 0 }), () => ({}), 40)],
  ['N 攻撃（鉤爪・代わりの絵）', olafScene('thresh', 'shen', 300, 390, f => ({ a: f === 1 ? 1 : 0 }), () => ({}), 7)],
  ['ゲージ満タン', olafScene('thresh', 'thresh', 250, 450, f => ({ s: f >= 1 && f <= 85 ? 1 : 0 }), f => ({ s: f >= 1 && f <= 50 ? 1 : 0 }), 95)],
]
