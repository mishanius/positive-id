import type { View } from '../contracts.ts'
import { early, loadParts } from './parts.ts'
import { GameView } from './view.ts'

/** `begin` wakes the graphics chip and starts the shaders; call it first of all, long before `init` has its data. `complete`: the live picture is as good as the still one that stood in its place. `grow`: the city around the centre has come */
export const createView = (): View & Pick<GameView, 'begin' | 'complete' | 'grow' | 'eased'> => new GameView({ early, load: loadParts })
