import { describe, expect, test } from 'claude-code/testing'

import { partsOf } from '../hooks/draw'
import { hintsOf } from '../hooks/targets'

const parts = (md: string) => partsOf(md, hintsOf([md]))

describe('partsOf', () => {
  test('dims what has no label and puts a block beside its own', () => {
    expect(parts('Hello\n\n```sh\nls\n\nps\n```\nBye')).toEqual([
      { as: 'markdown', text: 'Hello', isDim: true },
      { as: 'block', text: '```sh\nls\n\nps\n```', tag: 'a' },
      { as: 'markdown', text: 'Bye', isDim: true },
    ])
  })

  test('draws prose in runs', () => {
    expect(parts('**Do `ls`** a_b * c [d](https://x.dev)\n- _e_ \\*')).toEqual([
      {
        as: 'lines',
        lines: [
          {
            lead: '',
            runs: [
              { bold: true, text: 'Do ' },
              { bold: true, text: 'ls', isCode: true, tag: 's' },
              { text: ' a_b * c ' },
              { text: 'd', isLink: true, tag: 'a' },
            ],
          },
          { lead: '- ', runs: [{ italic: true, text: 'e' }, { text: ' *' }] },
        ],
      },
    ])
  })

  test('leaves to the surface what it cannot draw', () => {
    for (const md of [
      '| `a` |\n|---|',
      '`a` <br> b',
      '`a` &amp; b',
      '`a` [b](./c.md)',
      '`a` **b',
      '- ```\n  a\n  ```',
      '[`a`](https://x.dev)',
      '[**a**](https://x.dev)',
    ]) {
      expect(parts(md)).toMatchObject([{ as: 'markdown', isDim: false }])
    }
  })
})
