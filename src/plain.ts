import type { ComparisonClock, Condition } from './conduction.ts'
import type { Stenosis } from './perfusion.ts'
import type { Rhythm } from './rhythm.ts'
import { territories } from './territories.ts'

export const plainPhases = [
  '心房信号',
  '心房收缩',
  '心室信号',
  '开始收缩',
  '泵出血液',
  '开始放松',
  '流入心室',
] as const

interface Moment {
  title: string
  body: string
}

interface ExampleText extends Moment {
  hint: string
}

const pumping = [
  { title: '心室开始收缩', body: '心室收缩，里面的压力升高。血液还没从心室流出去。' },
  { title: '心室泵出血液', body: '右心室把血液送往肺，左心室把血液送往全身。' },
  { title: '心室开始放松', body: '心室放松，里面的压力下降。流出心室的通道已经关闭。' },
  { title: '血液流入心室', body: '心房和心室之间的瓣膜打开，血液从心房流入心室。' },
]
const actions = ['开始收缩', '正在向外泵血', '开始放松', '正在接收来自心房的血液']

// Use the same valve transitions as the advanced view. A second phase
// means the ventricles differ, except when the atria and filling overlap.
export function plainMoment(
  clock: Rhythm,
  phase: number,
  concurrent?: number,
  leading?: 'lv' | 'rv',
): Moment {
  const id = clock.condition
  if (phase < 0)
    return { title: '心室暂时停歇', body: '血液暂时不再流入心室。心室在等待下一次收缩。' }
  if (phase < 2) {
    if (id === 'af')
      return { title: '心房信号不齐', body: '心房各处的电信号不同步，心房没法一起用力。' }
    if (id === 'afl')
      return { title: '信号在心房里打转', body: '电信号在右心房里反复绕圈，只有一部分能传到心室。' }
    if (phase === 0)
      return {
        title: '心房收到电信号',
        body:
          concurrent === 6
            ? '电信号在心房里传开。此时血液还在从心房流入心室。'
            : '电信号在心房里传开，心房准备收缩。',
      }
    return {
      title: '心房收缩',
      body:
        concurrent === 6
          ? '心房收缩，推动更多血液流入心室。'
          : '心房正在收缩，心室还没有开始收缩。',
    }
  }
  if (phase === 2) {
    if (id === 'rbbb' || id === 'lbbb') {
      const [first, last] = id === 'rbbb' ? ['左', '右'] : ['右', '左']
      return {
        title: first + '心室先收到信号',
        body: `电信号先到${first}心室，再穿过两个心室之间的肌肉传到${last}心室。`,
      }
    }
    return { title: '心室收到电信号', body: '电信号在心室里传开，心室准备收缩。' }
  }
  const moment = pumping[phase - 3]
  if (leading) {
    const first = leading === 'lv' ? '左' : '右'
    const last = leading === 'lv' ? '右' : '左'
    const next =
      concurrent === undefined || concurrent < 0 ? '在等待下一次收缩' : actions[concurrent - 3]
    const title =
      first + ['心室开始收缩', '心室泵出血液', '心室开始放松', '心室接收血液'][phase - 3]
    const focus =
      phase === 3
        ? first + '心室的压力开始升高'
        : phase === 4
          ? first + '心室把血液送往' + (first === '右' ? '肺' : '全身')
          : phase === 5
            ? first + '心室已停止向外泵血'
            : '血液从' + first + '心房流入' + first + '心室'
    return { title, body: focus + '，' + last + '心室' + next + '。' }
  }
  if (concurrent === undefined || concurrent === phase || (concurrent >= 0 && concurrent < 3))
    return moment
  const other = concurrent === -1 ? '在等待下一次收缩' : actions[concurrent - 3]
  return { title: moment.title, body: `一侧心室${actions[phase - 3]}，另一侧${other}。` }
}

function bundle(side: '左' | '右', partial: boolean): ExampleText {
  const other = side === '左' ? '右' : '左'
  return partial
    ? {
        title: side + '侧信号变慢',
        body: `通往${side}心室的电信号走得慢了一些，仍能沿原来的路到达。`,
        hint: `对比两条波形，看${side}侧信号延迟后，主波怎样变宽。`,
      }
    : {
        title: side + '侧信号绕了路',
        body: `通往${side}心室的直接通路被阻断。电信号先到${other}心室，再传到${side}心室。`,
        hint: `放慢播放，看看${side}心室怎样晚一步收缩。`,
      }
}

const examples: Record<Condition, ExampleText> = {
  normal: {
    title: '一次心跳',
    body: '电信号先传遍心房，再传到心室。心房和心室先后收缩，让血液向前流动。',
    hint: '播放动画，跟着亮点看血液从哪里来、流向哪里。',
  },
  tachy: {
    title: '心跳加快',
    body: '心脏发出电信号的节奏加快。心房和心室仍按原来的顺序收缩。',
    hint: '比一比同样长的一段时间里，哪边的心跳更多。',
  },
  brady: {
    title: '心跳放慢',
    body: '心脏发出电信号的节奏放慢。心房和心室仍按原来的顺序收缩。',
    hint: '比较相邻两次心跳的间隔，看看哪边更长。',
  },
  pac: {
    title: '心房提前跳了一次',
    body: '心房里另一个位置提前发出电信号。这次信号仍沿平常的通路传到心室。',
    hint: '从第一拍开始看，找出提前出现的第三拍。',
  },
  pvc: {
    title: '心室提前跳了一次',
    body: '右心室自己提前发出一次电信号。心室提前收缩，接着会等得久一些。',
    hint: '找到提前出现的宽波，再看离下一拍还有多远。',
  },
  af: {
    title: '心跳忽快忽慢',
    body: '心房各处的电信号不同步。信号传到心室的时间也没了规律。',
    hint: '沿着心电图看，相邻两个主波有时靠得近，有时离得远。',
  },
  afl: {
    title: '信号在心房里打转',
    body: '电信号在右心房里反复绕圈。心房每发出几次信号，才有一次传到心室。',
    hint: '看两个大波之间，有没有连续的锯齿形小波。',
  },
  vt: {
    title: '心室连续快速跳动',
    body: '右心室的同一个位置连续发出电信号。心室跳得很快，心房仍按自己的节奏活动。',
    hint: '看看一串又宽又密的波形，再对照正常心跳。',
  },
  rbbb: bundle('右', false),
  lbbb: bundle('左', false),
  irbbb: bundle('右', true),
  ilbbb: bundle('左', true),
  avb: {
    title: '信号晚了一点',
    body: '每次心房发出的信号都能传到心室，只是在途中多停留了一会儿。',
    hint: '看看心房收缩后，心室要等多久才跟着收缩。',
  },
  mobitz1: {
    title: '信号越来越晚',
    body: '心房的信号一次比一次晚到心室，直到有一次没传到。下一次又能传过去。',
    hint: '找一找，哪次心房跳动后，心室没跟着跳。',
  },
  mobitz2: {
    title: '有一次信号没传到',
    body: '前几次信号传到心室花的时间都一样。接着有一次信号突然没能传过去。',
    hint: '看心室漏掉一拍后，两个大波之间隔了多久。',
  },
  complete: {
    title: '心房和心室各跳各的',
    body: '心房的电信号传不到心室。另一个位置发出较慢的信号，带动心室跳动。',
    hint: '看心房和心室各跳了几次，两者能一一对上吗？',
  },
}

function supply({ artery, percent, deficit }: Stenosis): ExampleText {
  const { name } = territories[artery]
  if (!percent)
    return {
      title: '血管恢复通畅',
      body: name + '已恢复正常粗细，流过的血量也回到了正常水平。',
      hint: '对照两侧的心脏和心电图，看看差异是否消失。',
    }
  if (!deficit)
    return {
      title: '供血仍然够用',
      body: name + '变窄，流过的血量减少了，仍能满足这片心肌的模拟需求。',
      hint: '比较两侧血管的粗细，再看两条心电图波形。',
    }
  return {
    title: percent === 100 ? '这支血管完全堵住了' : '心肌供血不足',
    body:
      percent === 100
        ? '血液无法通过' + name + '。模型用斜纹标出供血不足的心肌。'
        : name + '变窄，流过的血液不够这片心肌使用。斜纹标出模拟供血不足的区域。',
    hint: '对照两条心电图，看看大波之后的曲线怎样变化。',
  }
}

export function plainExample(clock: ComparisonClock): ExampleText {
  if (clock.free)
    return {
      title: '自由实验',
      body: '这颗心脏沿用你在进阶版中设置的电信号通路和传递速度。',
      hint: '对比两侧心脏，观察电信号传开的先后顺序。',
    }
  return clock.stenosis ? supply(clock.stenosis) : examples[clock.condition]
}
