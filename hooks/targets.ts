import type { Hint, HintKind } from '../types'

/** One thing in a reply that can take a label. */
export type Span = {
  kind: HintKind
  /** What gets copied: no backticks, no fence lines. */
  text: string
  /** Where the label goes in the markdown. */
  at: number
  /** What it takes in the markdown, marks and all. */
  start: number
  end: number
  /** What a reader sees: a link's text, not its address. */
  shown: string
}

// A fence may open after quote marks and list bullets: `> `, `- `, `1. `.
const FENCE =
  /^((?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))*[ \t]*)(`{3,}|~{3,})([^\n]*)$/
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
    const prefix = open[1]!
    const depth = prefix.split('>').length - 1
    const width = unquote(prefix, depth)!.length
    // A bullet on the fence's own line: a line left of it ends the item.
    const isItem = /[^>\s]/.test(prefix.slice(prefix.lastIndexOf('>') + 1))
    const lines: string[] = []
    const at = pos + prefix.length
    pos = end + 1

    while (pos < markdown.length) {
      const stop = lineEnd(markdown, pos)
      const line = unquote(markdown.slice(pos, stop), depth)

      // The quote or the list item is over, and the block with it.
      if (line === undefined) break
      if (isItem && line.trim() && /^[ \t]*/.exec(line)![0].length < width) break

      pos = stop + 1
      if (closes(line, mark)) break
      lines.push(dedent(line, width))
    }

    const text = lines.join('\n')
    if (text.trim()) {
      spans.push({
        kind: 'block',
        text,
        at,
        start: at,
        end: Math.min(pos, markdown.length),
        shown: text,
      })
    }
    prose = pos
  }

  scanProse(markdown, prose, markdown.length, spans)

  return spans
}

function lineEnd(text: string, from: number): number {
  const end = text.indexOf('\n', from)

  return end < 0 ? text.length : end
}

/** A line without its quote marks; undefined when it has fewer than `depth`. */
function unquote(line: string, depth: number): string | undefined {
  let rest = line

  for (let i = 0; i < depth; i += 1) {
    const mark = /^[^>]*>[ \t]?/.exec(rest)
    if (!mark || /[^\s>\d.)*+-]/.test(mark[0])) return undefined
    rest = rest.slice(mark[0].length)
  }

  return rest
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
      const end = close + run
      if (text.trim()) {
        out.push({ kind: 'code', text, at: i, start: i, end, shown: text })
      }
      i = end
    } else if (c === '[') {
      const link = linkAt(md, i, to)

      if (!link) {
        i += 1
        continue
      }

      // An image's label goes before its `!`.
      const at = md[i - 1] === '!' ? i - 1 : i
      out.push({
        kind: 'url',
        text: link.url,
        at,
        start: at,
        end: link.end,
        shown: md.slice(i + 1, link.textEnd),
      })
      scanCodeOnly(md, i + 1, link.textEnd, out)
      i = link.end
    } else if (c === 'h' && isUrlStart(md, i)) {
      const url = urlAt(md, i, to)
      const end = i + url.length
      const isAngled = md[i - 1] === '<' && md[end] === '>'
      const start = isAngled ? i - 1 : i
      out.push({
        kind: 'url',
        text: url,
        at: start,
        start,
        end: isAngled ? end + 1 : end,
        shown: url,
      })
      i = end
    } else {
      i += 1
    }
  }
}

type Link = { url: string; textEnd: number; end: number }

/** The `[text](https://…)` that opens at `i`; its text may hold an image. */
function linkAt(md: string, i: number, to: number): Link | undefined {
  let depth = 0
  let textEnd = i

  for (; textEnd < to; textEnd += 1) {
    const c = md[textEnd]
    if (c === '\\') textEnd += 1
    else if (c === '[') depth += 1
    else if (c === ']' && (depth -= 1) === 0) break
    else if (c === '\n' && /^\n[ \t]*\n/.test(md.slice(textEnd, textEnd + 200))) {
      return undefined
    }
  }

  const open = /\]\([ \t]*<?(?=https?:\/\/)/y
  open.lastIndex = textEnd
  if (textEnd >= to || !open.test(md)) return undefined

  const isAngled = md[open.lastIndex - 1] === '<'
  let url = ''
  let parens = 0
  let end = open.lastIndex

  for (; end < to; end += 1) {
    const c = md[end]!
    if (/\s/.test(c) || (isAngled && c === '>')) break
    if (c === '\\' && /[!-/:-@[-`{-~]/.test(md[end + 1] ?? '')) {
      end += 1
      url += md[end]
      continue
    }
    if (c === '(') parens += 1
    // The parenthesis that closes the link, not one of the address.
    if (c === ')' && !isAngled && (parens -= 1) < 0) break
    url += c
  }

  // What is left may be a title: `(https://a.dev "Title")`.
  const close = /^>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/.exec(md.slice(end, to))

  return close ? { url, textEnd, end: end + close[0].length } : undefined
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

/**
 * The hints of some replies in reading order, each text once.
 *
 * The easy letters go to the end, next to the prompt.
 */
export function hintsOf(replies: readonly string[]): Hint[] {
  const seen = new Map<string, HintKind>()

  for (const reply of replies) {
    for (const { kind, text } of scan(reply)) {
      if (!seen.has(text)) seen.set(text, kind)
    }
  }

  const names = labels(seen.size).reverse()

  return [...seen]
    .slice(-names.length)
    .map(([text, kind], i) => ({ label: names[i]!, kind, text }))
}

/** What each span's label shows, for the spans that have one now. */
export function tagsOf(
  spans: readonly Span[],
  hints: readonly Hint[],
  typed = '',
  isInserting = false,
): Map<Span, string> {
  const left = new Map(hints.map(hint => [hint.text, hint.label]))
  const tags = new Map<Span, string>()

  for (const span of spans) {
    const label = left.get(span.text)
    // A repeated text is labeled where it comes first.
    left.delete(span.text)
    if (!label?.startsWith(typed)) continue

    tags.set(span, (isInserting ? '+' : '') + label.slice(typed.length))
  }

  return tags
}

/** The markdown with the labels written in it, as plain text: `[a]`. */
export function annotate(markdown: string, tags: ReadonlyMap<Span, string>): string {
  let out = markdown

  for (const [{ kind, at }, tag] of [...tags].sort(([a], [b]) => b.at - a.at)) {
    // Escaped: `- [x] ` would be a checkbox.
    const mark = `\\[${tag}\\]`
    out =
      out.slice(0, at) +
      (kind === 'block' ? `${mark}\n${indentAt(markdown, at)}` : `${mark} `) +
      out.slice(at)
  }

  return out
}

/** What a second line needs to stay in the block's quote or list item. */
function indentAt(md: string, at: number): string {
  return md.slice(md.lastIndexOf('\n', at - 1) + 1, at).replace(/[^>\s]/g, ' ')
}
