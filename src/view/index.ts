import type { View } from '../contracts.ts'
import { loadParts } from './parts.ts'
import { GameView } from './view.ts'

export const createView = (): View => new GameView(loadParts)
