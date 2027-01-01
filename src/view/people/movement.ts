/**
 * What the hands hold decides how a person moves. The simulation only says "walks, with an umbrella"; here it becomes the
 * movement with the arm up. So every pair of clip and thing looks right.
 */
import { isWeapon, CARRIED, type Carried, type Clip } from '../../contracts.ts'

/** movements that people.json has beyond the contract */
export type Movement = Clip | 'carry' | 'idleUmbrella' | 'idleShoulder' | 'idleCarry' | 'sprintRifle' | 'walkCoat' | 'walkLeg' | 'idleCoat' | 'idleLeg' | 'openBag'

const WALKS = new Set<Clip>(['walk', 'walk2', 'walkOld', 'hurry', 'walkUmbrella', 'walkShoulder'])
const STANDS = new Set<Clip>(['idle', 'idle2', 'talk', 'phone', 'idleShift', 'idlePockets', 'idleFolded', 'talkHands', 'listen', 'check'])
/** the right hand hangs beside the leg, as if there were nothing in it */
const HANGS = new Set<Clip>(['peekLeft', 'peekRight', 'waitWall'])
const walks = (c: Clip) => WALKS.has(c), stands = (c: Clip) => STANDS.has(c)

/** what can be seen in the hands: the things of the contract, a phone, and a bag that is open */
export type Shown = Carried | 'phone' | 'longBagOpen'

/** `out`: the movement in which a hidden rifle is in full view. It has the same legs, so one can melt into the other. */
export interface Look { clip: Movement; thing: Shown; out?: Movement }

export function movementOf(clip: Clip, thing: Carried): Look {
  const as = (c: Movement, t: Shown = thing) => ({ clip: c, thing: t }), car = clip === 'enterCar' || clip === 'leaveCar'
  if (thing === 'rifleCoat' || thing === 'rifleLeg') {
    const coat = thing === 'rifleCoat'
    if (stands(clip)) return { clip: coat ? 'idleCoat' : 'idleLeg', thing: 'rifle', out: 'idleRifle' }
    if (walks(clip) && !(coat && clip === 'hurry')) return { clip: coat ? 'walkCoat' : 'walkLeg', thing: 'rifle', out: 'walkRifle' }
    // whoever runs cannot hide it along his leg
    if (!coat && (clip === 'sprint' || clip === 'run')) return as(clip === 'run' ? 'runRifle' : 'sprintRifle', 'rifle')
    return as(clip, car || clip === 'sit' || (coat && (HANGS.has(clip) || ['hurry', 'run', 'sprint'].includes(clip))) ? 'none' : 'rifle')
  }
  if (thing === 'rifleBag' || thing === 'longBag') return clip !== 'check' ? as(clip, car ? 'none' : 'longBag') : thing === 'rifleBag' ? as('openBag', 'longBagOpen') : as('idle')
  if (isWeapon(CARRIED.indexOf(thing))) {
    if (walks(clip) && clip !== 'walkShoulder') return as('walkRifle')
    if (stands(clip)) return as('idleRifle')
    return as(clip === 'run' ? 'runRifle' : clip === 'sprint' ? 'sprintRifle' : clip, car ? 'none' : thing)
  }
  if (clip === 'check') clip = 'idle'
  if (HANGS.has(clip) || clip === 'sprint' || car) return as(clip, thing === 'guitarCase' || thing === 'backpack' ? thing : 'none')
  switch (thing) {
    case 'umbrella':
      if (walks(clip)) return as('walkUmbrella')
      if (stands(clip)) return as('idleUmbrella')
      // nobody runs under an open umbrella
      return clip === 'fall' || clip === 'lie' ? as(clip) : as(clip, 'umbrellaClosed')
    case 'broom':
    case 'tube':
      if (walks(clip)) return as('walkShoulder')
      if (stands(clip)) return as('idleShoulder')
      // who runs or sits has put the long thing down
      return clip === 'fall' || clip === 'lie' ? as(clip) : as(clip, 'none')
    case 'surfboard':
    case 'beachChair':
    case 'shoppingBags':
      if (walks(clip) && !(thing === 'surfboard' && clip === 'walkShoulder')) return as('carry')
      if (stands(clip)) return as('idleCarry')
      return clip === 'walkShoulder' || clip === 'fall' || clip === 'lie' ? as(clip) : as(clip, 'none')
    case 'none':
      return as(clip, clip === 'phone' ? 'phone' : 'none')
    case 'umbrellaClosed':
      // the hand that holds it hangs
      return stands(clip) ? as('idle2') : as(clip === 'walkUmbrella' || clip === 'walkShoulder' ? 'walk' : clip)
    default:
      return as(clip)
  }
}
