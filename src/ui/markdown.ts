export type Block = { kind: 'title' | 'text' | 'item'; text: string } | { kind: 'row'; cells: string[] }

/** The little Markdown the credits are written in: titles, wrapped paragraphs, lists with wrapped items, tables. The first title is the name of the file and is left out. */
export function parse(source: string): Block[] {
  const out: Block[] = []
  let open: { kind: 'text' | 'item'; text: string } | null = null, table = false
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim(), title = /^(#+)\s+(.*)$/.exec(line), item = /^[-*]\s+(.*)$/.exec(line)
    if (line.startsWith('|')) {
      open = null
      // the head of a table and the line under it say nothing on a phone, where each row becomes an entry
      if (!table) { table = true; continue }
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
      if (!cells.every((c) => /^:?-+:?$/.test(c))) out.push({ kind: 'row', cells: cells.filter(Boolean) })
      continue
    }
    table = false
    if (!line) open = null
    else if (title) { open = null; if (title[1].length > 1) out.push({ kind: 'title', text: title[2] }) }
    else if (item) { open = { kind: 'item', text: item[1] }; out.push(open) }
    else if (open) open.text += ` ${line}`
    else { open = { kind: 'text', text: line }; out.push(open) }
  }
  return out
}

export type Piece = { text: string; bold?: boolean; link?: string }

/** Text, bold text and https links; everything else stays plain text, whatever the file says. */
export function pieces(text: string): Piece[] {
  return text.split(/(\[[^\]]+\]\(https:[^)\s]+\)|https:\/\/[^\s|)>,;]*[^\s|)>,;.:]|\*\*[^*]+\*\*|`[^`]+`)/).filter(Boolean).map((t) => {
    const link = /^\[([^\]]+)\]\((https:[^)\s]+)\)$/.exec(t)
    if (link) return { text: link[1], link: link[2] }
    if (/^https:/.test(t)) return { text: t.replace(/^https:\/\/(www\.)?|\/$/g, ''), link: t }
    return t.startsWith('**') ? { text: t.slice(2, -2), bold: true } : { text: t.startsWith('`') ? t.slice(1, -1) : t }
  })
}
