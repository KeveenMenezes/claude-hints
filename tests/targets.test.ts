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

  test('keeps only the labels the typed letter starts', () => {
    const hints = [
      { label: 'aa', kind: 'code', text: 'ls' },
      { label: 'sa', kind: 'code', text: 'x' },
    ] as const
    expect(annotate('`ls` `x`', hints, 's')).toBe('`ls` `[sa] x`')
    expect(annotate('`x`', hints, '', true)).toBe('`[+sa] x`')
  })
})
