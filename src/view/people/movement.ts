/**
 * What the hands hold decides how a person moves. The simulation only says "walks, with an umbrella"; here it becomes the
 * movement with the arm up. So every pair of clip and thing looks right.
 */
import { isWeapon, CARRIED, type Carried, type Clip } from '../../contracts.ts'

/** movements that people.json has beyond the contract */
export type Movement = Clip | 'carry' | 'idleUmbrella' | 'idleShoulder' | 'idleCarry'

const WALKS = new Set<Clip>(['walk', 'walk2', 'walkOld', 'hurry']), STANDS = new Set<Clip>(['idle', 'idle2', 'talk', 'phone', 'idleShift', 'idlePockets', 'idleFolded', 'talkHands', 'listen'])
const walks = (c: Clip) => WALKS.has(c), stands = (c: Clip) => STANDS.has(c)

/** what can be seen in the hands: the things of the contract, and a phone */
export type Shown = Carried | 'phone'

export function movementOf(clip: Clip, thing: Carried): { clip: Movement; thing: Shown } {
  const as = (c: Movement, t: Shown = thing) => ({ clip: c, thing: t })
  if (isWeapon(CARRIED.indexOf(thing))) {
    if (walks(clip) || clip === 'walkUmbrella') return as('walkRifle')
    if (stands(clip)) return as('idleRifle')
    return as(clip === 'run' ? 'runRifle' : clip)
  }
  switch (thing) {
    case 'umbrella':
      if (walks(clip) || clip === 'walkShoulder') return as('walkUmbrella')
      if (stands(clip)) return as('idleUmbrella')
      // nobody runs under an open umbrella
      return clip === 'walkUmbrella' || clip === 'fall' || clip === 'lie' ? as(clip) : as(clip, 'umbrellaClosed')
    case 'broom':
    case 'tube':
      if (walks(clip) || clip === 'walkUmbrella') return as('walkShoulder')
      if (stands(clip)) return as('idleShoulder')
      // who runs or sits has put the long thing down
      return clip === 'walkShoulder' || clip === 'fall' || clip === 'lie' ? as(clip) : as(clip, 'none')
    case 'surfboard':
    case 'beachChair':
    case 'shoppingBags':
      if (walks(clip) || clip === 'walkUmbrella' || (clip === 'walkShoulder' && thing !== 'surfboard')) return as('carry')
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
