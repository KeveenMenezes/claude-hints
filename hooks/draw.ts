import type { Hint } from '../types'
import { annotate, scan, tagsOf } from './targets'
import type { Span } from './targets'

/** A stretch of one line in one style. */
export type Run = {
  text: string
  tag?: string
  isCode?: boolean
  isLink?: boolean
  bold?: boolean
  italic?: boolean
  strikethrough?: boolean
}

/** A line: what stays at its left (a bullet, a quote bar), then its runs. */
export type Line = { lead: string; runs: Run[] }

export type Part =
  /** Drawn by the surface; dim unless labels were written into it. */
  | { as: 'markdown'; text: string; isDim: boolean }
  /** A fenced block, its label at its left. */
  | { as: 'block'; text: string; tag: string }
  /** Prose drawn here, for its labels to have a color of their own. */
  | { as: 'lines'; lines: Line[] }

/** A reply cut in parts, each drawn the plainest way that can show its labels. */
export function partsOf(
  markdown: string,
  hints: readonly Hint[],
  typed = '',
  isInserting = false,
): Part[] {
  const spans = scan(markdown)
  const tags = tagsOf(spans, hints, typed, isInserting)

  return chunksOf(markdown, spans).map(([from, to]): Part => {
    const text = markdown.slice(from, to).replace(/\s+$/, '')
    const inside = spans.filter(span => span.start >= from && span.start < to)
    const tagged = inside.filter(span => tags.has(span))

    if (tagged.length === 0) return { as: 'markdown', text, isDim: true }

    const [first] = inside
    if (first!.kind === 'block' && first!.start === from) {
      return { as: 'block', text, tag: tags.get(first!)! }
    }

    const lines = linesOf(markdown, from, from + text.length, inside, tags)
    if (lines) return { as: 'lines', lines }

    const marks = new Map(
      tagged.map(span => [{ ...span, at: span.at - from }, tags.get(span)!]),
    )

    return { as: 'markdown', text: annotate(text, marks), isDim: false }
  })
}

/** Where each paragraph, list or fenced block starts and ends. */
function chunksOf(md: string, spans: readonly Span[]): [number, number][] {
  const chunks: [number, number][] = []
  const blocks = spans.filter(span => span.kind === 'block')
  let from = -1
  let pos = 0

  const flush = (to: number) => {
    if (from >= 0) chunks.push([from, to])
    from = -1
  }

  while (pos < md.length) {
    const next = md.indexOf('\n', pos)
    const end = next < 0 ? md.length : next + 1
    const block = blocks.find(one => one.start >= pos && one.start < end)

    if (block && block.start === pos) {
      flush(pos)
      chunks.push([pos, block.end])
      pos = block.end
    } else if (block) {
      // A block in a list or a quote stays with it.
      if (from < 0) from = pos
      pos = block.end
    } else {
      const isBlank = !md.slice(pos, end).trim()
      // An indented line after a blank one still belongs to its list item.
      const goesOn = /^(?:[ \t]*\n)*[ \t]{2,}\S/.test(md.slice(pos, pos + 400))
      if (isBlank && !goesOn) flush(pos)
      else if (!isBlank && from < 0) from = pos
      pos = end
    }
  }

  flush(md.length)

  return chunks
}

// What this file does not draw: tables, HTML, entities, rules, underlined
// headings, links to other than the web, reference links, indented code.
const FOREIGN =
  /^[ \t]*\||^[ \t]*[-=*_]{3,}[ \t]*$|^(?: {4,}|\t)(?![ \t]*(?:[-*+]|\d+[.)])[ \t])|<[a-zA-Z/!]|&#?\w+;|\]\(|\]\[|```|~~~|\n[ \t]*\n/m
const LEAD =
  /^([ \t]*(?:>[ \t]?)*[ \t]*)(?:(#{1,6})[ \t]+|([-*+]|\d{1,9}[.)])[ \t]+)?/

/** The lines of a paragraph, a list or a quote; undefined when not that plain. */
function linesOf(
  md: string,
  from: number,
  to: number,
  spans: readonly Span[],
  tags: ReadonlyMap<Span, string>,
): Line[] | undefined {
  const isNested = spans.some((span, i) => i > 0 && span.start < spans[i - 1]!.end)
  if (isNested || spans.some(span => span.kind === 'block')) return undefined

  // A link's text may hold marks of its own.
  const isMarked = (one: Span) => one.shown !== one.text && /[*_`~\\[\]\n&<]/.test(one.shown)
  if (spans.some(one => one.kind === 'url' && isMarked(one))) return undefined

  // Spans are blanked, not cut: what is around them keeps its place.
  let around = md.slice(from, to)
  for (const { start, end } of spans) {
    const size = end - start
    around = around.slice(0, start - from) + 'x'.repeat(size) + around.slice(end - from)
  }
  if (FOREIGN.test(around)) return undefined

  const lines: Line[] = []
  const on = { bold: false, italic: false, strikethrough: false }
  let pos = from

  while (pos <= to) {
    const stop = around.indexOf('\n', pos - from)
    const end = stop < 0 ? to : from + stop
    const [all, indent, hashes, bullet] = LEAD.exec(around.slice(pos - from, end - from))!
    const lead =
      indent!.replace(/>[ \t]?/g, '▎ ') +
      (bullet ? `${/\d/.test(bullet) ? bullet : '-'} ` : '')
    const runs: Run[] = []
    let i = pos + all.length

    while (i < end) {
      const span = spans.find(one => one.end > i)
      const until = Math.min(span ? Math.max(span.start, i) : end, end)
      if (i < until && !prose(md.slice(i, until), on, Boolean(hashes), runs)) return undefined
      if (!span || span.start >= end) break
      const tag = tags.get(span)
      runs.push({
        ...styleOf(on, Boolean(hashes)),
        text: span.shown,
        ...(span.kind === 'code' ? { isCode: true } : { isLink: true }),
        ...(tag && { tag }),
      })
      i = span.end
    }

    lines.push({ lead, runs })
    pos = end + 1
  }

  // A mark left open was no mark, and its line is drawn wrong.
  return on.bold || on.italic || on.strikethrough ? undefined : lines
}

type Styles = { bold: boolean; italic: boolean; strikethrough: boolean }

function styleOf(on: Styles, isHeading: boolean): Partial<Run> {
  return {
    ...((on.bold || isHeading) && { bold: true }),
    ...(on.italic && { italic: true }),
    ...(on.strikethrough && { strikethrough: true }),
  }
}

/** Adds the runs of a text with no code or link; false when it cannot tell. */
function prose(text: string, on: Styles, isHeading: boolean, runs: Run[]): boolean {
  let plain = ''
  const flush = () => {
    if (plain) runs.push({ ...styleOf(on, isHeading), text: plain })
    plain = ''
  }

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!

    if (c === '\\' && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? '')) {
      plain += text[i + 1]
      i += 1
    } else if (c === '*' || c === '_' || (c === '~' && text[i + 1] === '~')) {
      let size = 1
      while (text[i + size] === c) size += 1
      const before = text[i - 1] ?? ''
      const after = text[i + size] ?? ''

      // `a * b` and `snake_case` are text.
      const isLoose = /\s/.test(before || 'x') && /\s/.test(after || 'x')
      if (isLoose || (c === '_' && /\w/.test(before) && /\w/.test(after))) {
        plain += c.repeat(size)
      } else if (size > (c === '~' ? 2 : 3)) {
        return false
      } else {
        flush()
        if (c === '~') on.strikethrough = !on.strikethrough
        else {
          if (size > 1) on.bold = !on.bold
          if (size !== 2) on.italic = !on.italic
        }
      }
      i += size - 1
    } else {
      plain += c
    }
  }

  flush()

  return true
}
