// キャラのデータ。数値はすべて 1/60 秒（フレーム）とドット。
// 箱は [左, 下, 右, 上]。足元の基準点から測り、右向きのときの値。y は上が正。
// 技の dur は絵のコマごとの表示フレーム数。hitCell のコマが当たる。
// guard: 'any' = 立ちでもしゃがみでも防げる（design.md の「中段」）
//        'stand' = 立ちガードだけ（「上段」）  'crouch' = しゃがみガードだけ（「下段」）

const CHARS = {
  shen: {
    name: 'シェン',
    walkF: 1.7, walkB: 1.4,
    jumpV: 7.2, gravity: .36, jumpF: 2.8, jumpB: 2.6, airCtl: .06, airCtlMax: .5,
    push: { w: 20, h: 80, airY: 40, airH: 70 },
    hurt: {
      stand: [-24, 0, 24, 118],
      crouch: [-26, 0, 26, 82],
      air: [-22, 10, 22, 125],
    },
    anim: {
      idle: { sheet: 'shen/idle', cells: [0, 1, 2, 3], each: 10 },
      walk: { sheet: 'shen/sheet', cells: [0, 1, 2, 3, 4, 5], each: 7 },
      crouch: { sheet: 'shen/crouch' },
      jump: { sheet: 'shen/jump' },
      guard: { sheet: 'shen/guard' },
      crouchGuard: { sheet: 'shen/crouch-guard' },
      hit: { sheet: 'shen/hit' },
      crouchHit: { sheet: 'shen/crouch-hit' },
      airHit: { sheet: 'shen/air-hit' },
      down: { sheet: 'shen/down' },
      win: { sheet: 'shen/win', each: 12 },
    },
    moves: {
      // 地上 N 攻撃：剣を振る
      slash: {
        sheet: 'shen/sheet', cells: [6, 7, 8, 9, 10, 11], dur: [3, 4, 2, 3, 8, 8], hitCell: 3,
        dmg: 8, guard: 'any', onHit: 2, onBlock: -2,
        box: [40, 65, 150, 112], ext: [24, 72, 95, 108],
      },
      // 地上 前 攻撃：前進して突く
      thrust: {
        sheet: 'shen/thrust', cells: [0, 1, 2, 3, 4], dur: [5, 4, 3, 8, 8], hitCell: 2,
        dmg: 9, guard: 'any', onHit: 1, onBlock: -3, advance: 2.5,
        box: [40, 50, 140, 85], ext: [24, 55, 90, 82],
      },
      // 地上 後ろ 攻撃：対空。上半身の食らい判定が小さい
      antiAir: {
        sheet: 'shen/anti-air', cells: [0, 1, 2, 3, 4], dur: [3, 3, 4, 10, 8], hitCell: 2,
        dmg: 9, guard: 'any', onHit: 1, onBlock: -6,
        box: [-15, 95, 50, 195], hurt: [-24, 0, 24, 90],
      },
      // 地上 下 攻撃：しゃがみから足元を斬る
      lowSlash: {
        sheet: 'shen/low-slash', cells: [0, 1, 2, 3], dur: [4, 3, 3, 14], hitCell: 2,
        dmg: 6, guard: 'crouch', onHit: 1, onBlock: -3, crouching: true,
        box: [30, 0, 128, 28], ext: [26, 0, 80, 26],
      },
      // 空中 N・前 攻撃：振り下ろし
      airSlash: {
        sheet: 'shen/air-slash', cells: [0, 1, 2, 3], dur: [3, 3, 6, 999], hitCell: 2,
        dmg: 8, guard: 'stand', air: true, hitStun: 16, blockStun: 12,
        box: [15, 5, 90, 75],
      },
      // 空中 下 攻撃：とんおり（斜め下へ急降下）
      dive: {
        sheet: 'shen/dive', cells: [0, 1], dur: [5, 999], hitCell: 1,
        dmg: 7, guard: 'stand', air: true, hitStun: 16, blockStun: 10,
        dive: { vx: 3.2, vy: -6.5 }, landCell: 2, landTime: 10,
        box: [35, 0, 95, 45],
      },
    },
  },
}

// 押したボタンと向きから技を選ぶ
function pickMove(air, fwd, back, down) {
  if (air) return down ? 'dive' : 'airSlash'
  if (down) return 'lowSlash'
  if (back) return 'antiAir'
  if (fwd) return 'thrust'
  return 'slash'
}

// 技の発生・持続・硬直を dur から求める
for (const c of Object.values(CHARS)) for (const [id, m] of Object.entries(c.moves)) {
  m.id = id
  m.startup = m.dur.slice(0, m.hitCell).reduce((a, b) => a + b, 0)
  m.active = m.dur[m.hitCell]
  m.total = m.dur.reduce((a, b) => a + b, 0)
}
