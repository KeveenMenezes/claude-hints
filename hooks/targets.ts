import type { Hint, HintKind } from '../types'

/** One thing in a reply that can take a label. */
export type Span = {
  kind: HintKind
  /** What gets copied: no backticks, no fence lines. */
  text: string
  /** Where the label goes in the markdown. */
  at: number
}

const FENCE = /^([ \t]*)(`{3,}|~{3,})([^\n]*)$/
const URL_START = /https?:\/\//gy
const URL_BODY = /https?:\/\/[^\s<>"'`|\\]+/y

/** Every labelable span, in reading order. */
export function scan(markdown: string): Span[] {
  const spans: Span[] = []
  let prose = 0
  let pos = 0

  while (pos < markdown.length) {
    const end = lineEnd(markdown, pos)
    const open = FENCE.exec(markdown.slice(pos, end))
    const mark = open?.[2] ?? ''

    // A backtick in the info string makes the line inline code.
    if (!open || (mark.startsWith('`') && open[3]!.includes('`'))) {
      pos = end + 1
      continue
    }

    scanProse(markdown, prose, pos, spans)
    const indent = open[1]!
    const lines: string[] = []
    const at = pos + indent.length
    pos = end + 1

    while (pos < markdown.length) {
      const stop = lineEnd(markdown, pos)
      const line = markdown.slice(pos, stop)
      pos = stop + 1

      if (closes(line, mark)) break
      lines.push(dedent(line, indent.length))
    }

    const text = lines.join('\n')
    if (text.trim()) spans.push({ kind: 'block', text, at })
    prose = pos
  }

  scanProse(markdown, prose, markdown.length, spans)

  return spans
}

function lineEnd(text: string, from: number): number {
  const end = text.indexOf('\n', from)

  return end < 0 ? text.length : end
}

function closes(line: string, mark: string): boolean {
  const text = line.trim()

  return text.length >= mark.length && [...text].every(c => c === mark[0])
}

function dedent(line: string, width: number): string {
  let cut = 0
  while (cut < width && (line[cut] === ' ' || line[cut] === '\t')) cut += 1

  return line.slice(cut)
}

function scanProse(md: string, from: number, to: number, out: Span[]): void {
  let i = from

  while (i < to) {
    const c = md[i]

    if (c === '\\') {
      i += 2
    } else if (c === '`') {
      let run = 1
      while (md[i + run] === '`') run += 1
      const close = closingRun(md, i + run, to, run)

      if (close < 0) {
        i += run
        continue
      }

      const text = codeText(md, i, i + run, close)
      if (text.trim()) out.push({ kind: 'code', text, at: i + run })
      i = close + run
    } else if (c === '[') {
      const link = /\[[^\[\]\n]*\]\(<?(https?:\/\/)/y
      link.lastIndex = i
      const found = link.exec(md)

      if (!found) {
        i += 1
        continue
      }

      const start = link.lastIndex - found[1]!.length
      // Labels inside the link's text come first, as they read first.
      const url = urlAt(md, start, to)
      out.push({ kind: 'url', text: url, at: i })
      const textEnd = md.indexOf('](', i)
      scanCodeOnly(md, i + 1, textEnd, out)
      i = start + url.length
    } else if (c === 'h' && isUrlStart(md, i)) {
      const url = urlAt(md, i, to)
      out.push({ kind: 'url', text: url, at: md[i - 1] === '<' ? i - 1 : i })
      i += url.length
    } else {
      i += 1
    }
  }
}

function scanCodeOnly(md: string, from: number, to: number, out: Span[]): void {
  const found: Span[] = []
  scanProse(md, from, to, found)
  out.push(...found.filter(span => span.kind === 'code'))
}

function isUrlStart(md: string, i: number): boolean {
  URL_START.lastIndex = i

  return URL_START.test(md) && !/\w/.test(md[i - 1] ?? ' ')
}

function urlAt(md: string, i: number, to: number): string {
  URL_BODY.lastIndex = i
  let url = (URL_BODY.exec(md)?.[0] ?? '').slice(0, to - i)

  for (;;) {
    const last = url.at(-1) ?? ''
    const isLoose =
      /[.,;:!?*_\]]/.test(last) ||
      (last === ')' && count(url, ')') > count(url, '('))

    if (!isLoose) return url
    url = url.slice(0, -1)
  }
}

function count(text: string, char: string): number {
  return text.split(char).length - 1
}

/** Where a run of exactly `size` backticks starts, in the same paragraph. */
function closingRun(md: string, from: number, to: number, size: number): number {
  let i = from

  while (i < to) {
    if (md[i] === '\n' && /^\n[ \t]*(\n|$)/.test(md.slice(i, i + 200))) return -1

    if (md[i] !== '`') {
      i += 1
      continue
    }

    let run = 1
    while (md[i + run] === '`') run += 1
    if (run === size) return i
    i += run
  }

  return -1
}

function codeText(md: string, start: number, from: number, to: number): string {
  let text = md.slice(from, to).replace(/\n/g, ' ')
  if (/^ .*[^ ].* $/.test(text)) text = text.slice(1, -1)

  const line = md.slice(md.lastIndexOf('\n', start) + 1, start)

  // A table cell writes a pipe as \|.
  return /^\s*\|/.test(line) ? text.replaceAll('\\|', '|') : text
}

const KEYS = 'asdfghjklqwertyuiopzxcvbnm'

/** Labels for `n` targets, the home row first; two letters past 26. */
export function labels(n: number): string[] {
  const keys = [...KEYS]
  if (n <= keys.length) return keys.slice(0, n)

  return keys.flatMap(a => keys.map(b => a + b)).slice(0, n)
}

/** The hints of some replies, oldest first, each text once. */
export function hintsOf(replies: readonly string[]): Hint[] {
  const seen = new Map<string, HintKind>()

  for (const reply of replies) {
    for (const { kind, text } of scan(reply)) {
      if (!seen.has(text)) seen.set(text, kind)
    }
  }

  const names = labels(seen.size)

  return [...seen]
    .slice(0, names.length)
    .map(([text, kind], i) => ({ label: names[i]!, kind, text }))
}

/** The markdown with each hint's label drawn in it: `[a]`, or `[+a]` to insert. */
export function annotate(
  markdown: string,
  hints: readonly Hint[],
  typed = '',
  isInserting = false,
): string {
  const labelOf = new Map(hints.map(hint => [hint.text, hint.label]))
  const spans = scan(markdown).sort((a, b) => b.at - a.at)
  let out = markdown

  for (const { kind, text, at } of spans) {
    const label = labelOf.get(text)
    if (label === undefined || !label.startsWith(typed)) continue

    const tag = `[${isInserting ? '+' : ''}${label}]`
    // Inside a code span the label shares its color and can break no markdown.
    const mark =
      kind === 'code'
        ? `${tag} `
        : kind === 'url'
          ? `\`${tag}\` `
          : `\`${tag}\`\n${indentAt(markdown, at)}`
    out = out.slice(0, at) + mark + out.slice(at)
  }

  return out
}

function indentAt(md: string, at: number): string {
  return md.slice(md.lastIndexOf('\n', at - 1) + 1, at)
}
