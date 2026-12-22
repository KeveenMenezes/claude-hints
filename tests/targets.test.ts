import { describe, expect, test } from 'claude-code/testing'

import { annotate, hintsOf, labels, scan } from '../hooks/targets'

const found = (md: string) => scan(md).map(({ kind, text }) => [kind, text])

describe('scan', () => {
  test('finds code, blocks and URLs in reading order', () => {
    expect(
      found('Run `ls -la`:\n\n```sh\necho hi\n\nls\n```\n\nSee https://a.dev/x.'),
    ).toEqual([
      ['code', 'ls -la'],
      ['block', 'echo hi\n\nls'],
      ['url', 'https://a.dev/x'],
    ])
  })

  test('reads links, autolinks and balanced parentheses', () => {
    expect(
      found('[docs](https://a.dev/d) <https://b.dev> (https://c.dev/a_(b))'),
    ).toEqual([
      ['url', 'https://a.dev/d'],
      ['url', 'https://b.dev'],
      ['url', 'https://c.dev/a_(b)'],
    ])
  })

  test('keeps double-backtick code, table pipes and an indented block', () => {
    expect(found('``a ` b``')).toEqual([['code', 'a ` b']])
    expect(found('| `a \\| b` |')).toEqual([['code', 'a | b']])
    expect(found('- x\n  ```\n  one\n    two\n  ```')).toEqual([
      ['block', 'one\n  two'],
    ])
  })

  test('reads a block that opens on a list line or in a quote', () => {
    expect(found('1. ```sh\n   ls\n     -la\n   ```\n2. `x`')).toEqual([
      ['block', 'ls\n  -la'],
      ['code', 'x'],
    ])
    expect(found('> ```sh\n> rm a\n>\n> ls\n> ```\n> `x`')).toEqual([
      ['block', 'rm a\n\nls'],
      ['code', 'x'],
    ])
    expect(found('> - ```\n>   a\n>   ```')).toEqual([['block', 'a']])
    // The quote ends, and the open block with it.
    expect(found('> ```\n> a\n\n`x`')).toEqual([
      ['block', 'a'],
      ['code', 'x'],
    ])
  })

  test('ends a link at its own parenthesis', () => {
    expect(
      found('[a](https://x.dev/1)/[b](https://x.dev/2) [c](https://x.dev/3)-based'),
    ).toEqual([
      ['url', 'https://x.dev/1'],
      ['url', 'https://x.dev/2'],
      ['url', 'https://x.dev/3'],
    ])
    expect(found('[w](https://x.dev/a_(b)) [t](https://x.dev/t "T")')).toEqual([
      ['url', 'https://x.dev/a_(b)'],
      ['url', 'https://x.dev/t'],
    ])
    expect(found('[![ci](https://x.dev/i.svg)](https://x.dev/ci)s')).toEqual([
      ['url', 'https://x.dev/ci'],
    ])
  })

  test('ignores a lone backtick and an escaped one', () => {
    expect(found('a ` b\n\nc ` d')).toEqual([])
    expect(found('\\`a\\`')).toEqual([])
  })

  test('reads a block still open at the end', () => {
    expect(found('```\nhalf')).toEqual([['block', 'half']])
  })
})

describe('labels', () => {
  test('starts on the home row and doubles past 26', () => {
    expect(labels(3)).toEqual(['a', 's', 'd'])
    expect(labels(26)).toHaveLength(26)
    expect(labels(27).every(label => label.length === 2)).toBe(true)
    expect(new Set(labels(676)).size).toBe(676)
  })

  test('gives a repeated text one label', () => {
    expect(hintsOf(['`a` `b` `a`', '`b` `c`']).map(one => one.text)).toEqual([
      'a',
      'b',
      'c',
    ])
  })
})

describe('annotate', () => {
  const md = 'Run `ls`, **`x`** and https://a.dev\n\n- y\n  ```\n  z\n  ```'

  test('draws each label in place', () => {
    expect(annotate(md, hintsOf([md]))).toBe(
      'Run `[a] ls`, **`[s] x`** and `[d]` https://a.dev\n\n- y\n  `[f]`\n  ```\n  z\n  ```',
    )
  })

  test('keeps a labeled block in its list item or quote', () => {
    const draw = (md: string) => annotate(md, hintsOf([md]))
    expect(draw('1. ```sh\n   ls\n   ```')).toBe('1. `[a]`\n   ```sh\n   ls\n   ```')
    expect(draw('> ```\n> ls\n> ```')).toBe('> `[a]`\n> ```\n> ls\n> ```')
    expect(draw('![i](https://x.dev/i)')).toBe('`[a]` ![i](https://x.dev/i)')
  })

  test('keeps only the labels the typed letter starts', () => {
    const hints = [
      { label: 'aa', kind: 'code', text: 'ls' },
      { label: 'sa', kind: 'code', text: 'x' },
    ] as const
    expect(annotate('`ls` `x`', hints, 's')).toBe('`ls` `[sa] x`')
    expect(annotate('`x`', hints, '', true)).toBe('`[+sa] x`')
  })
})
