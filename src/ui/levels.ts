import type { HudState } from '../contracts.ts'
import { el } from './dom.ts'
import { marks, sky, star } from './glyphs.ts'

type Level = NonNullable<HudState['levels']>[number]
const CHAPTER = 5

/** All levels in chapters of five: what is won, and the way into each. The last one has no end and stands alone. */
export function levels(list: Level[], now: number, go: (n: number) => void): HTMLElement {
  const row = (l: Level): HTMLElement => {
    const b = el(`button.row.level${l.number === now ? '.now' : ''}`, el('b', String(l.number)), sky(l.light, l.clock), el('span.name', l.name), el('span.when', l.place),
      el('span.got', ...Array.from({ length: l.won ? l.of : 0 }, (_, i) => { const e = star(); if (i < l.stars) e.classList.add('got'); return e })), ...(l.number === now ? marks() : []))
    b.setAttribute('aria-label', `Level ${l.number}, ${l.name}, ${l.place}${l.won ? `, ${l.stars} of ${l.of} stars` : ''}`)
    b.addEventListener('click', (e) => { e.stopPropagation(); go(l.number) })
    return b
  }
  const chapters = Array.from({ length: Math.ceil(list.length / CHAPTER) }, (_, i) => list.slice(i * CHAPTER, (i + 1) * CHAPTER))
  return el('section.page.leaf.levels', el('h2', 'Levels'), el('div.scroll', el('div.shelf', ...chapters.map((c, i) => el('div.chapter', el('h3', c[0] === list.at(-1) ? 'Without an end' : `Chapter ${i + 1}`), ...c.map(row))))))
}
