import { describe, expect, test } from 'claude-code/testing'

import { classify, fileCommand, fill, repoOf, resolvePath, urlCommand } from '../hooks/open'

const NONE = { openUrl: '', openFile: '', openPullRequest: '', openRun: '', workItemUrl: '' }
const MAC = { platform: 'macos', home: '/home/me', editor: '', hasTmux: false }

describe('classify', () => {
  test('knows GitHub references', () => {
    const pull = { kind: 'pullRequest', repo: 'o/r', number: '7' }
    expect(classify('https://github.com/o/r/pull/7/files')).toEqual(pull)
    expect(classify('o/r#7')).toEqual(pull)
    expect(classify('PR #7')).toEqual({ kind: 'pullRequest', repo: undefined, number: '7' })
    expect(classify('https://github.com/o/r/actions/runs/123')).toEqual({
      kind: 'run',
      repo: 'o/r',
      id: '123',
    })
  })

  test('knows URLs, work items and paths', () => {
    expect(classify('https://a.dev')).toEqual({ kind: 'url', url: 'https://a.dev' })
    expect(classify('AB#12')).toEqual({ kind: 'workItem', id: '12' })
    expect(classify('src/a.ts:12:3')).toEqual({ kind: 'path', path: 'src/a.ts', line: '12' })
  })

  test('refuses other schemes and several lines', () => {
    expect(classify('file:///etc/passwd')).toBeUndefined()
    expect(classify('vscode://x')).toBeUndefined()
    expect(classify('a\nb')).toBeUndefined()
  })
})

describe('commands', () => {
  test('a value stays one argument, whatever it holds', () => {
    expect(fill('my-open --in "the app" {url}', { url: 'https://a;$(id) b' }, '')).toEqual([
      'my-open',
      '--in',
      'the app',
      'https://a;$(id) b',
    ])
    expect(fill('~/bin/x {repo} {number}', { repo: 'o/r', number: '7' }, '/h')).toEqual([
      '/h/bin/x',
      'o/r',
      '7',
    ])
  })

  test('opens a URL per platform or with the option', () => {
    expect(urlCommand('https://a', NONE, MAC)).toEqual(['open', 'https://a'])
    expect(urlCommand('https://a', NONE, { ...MAC, platform: 'linux' })).toEqual([
      'xdg-open',
      'https://a',
    ])
    expect(urlCommand('https://a', { ...NONE, openUrl: 'b {url}' }, MAC)).toEqual([
      'b',
      'https://a',
    ])
  })

  test('opens a file by the editor, and never runs it', () => {
    const run = (editor: string, hasTmux = false) =>
      fileCommand('/x/a.ts', '3', false, NONE, { ...MAC, editor, hasTmux })
    expect(run('code --wait')).toEqual(['code', '--wait', '--goto', '/x/a.ts:3'])
    expect(run('/bin/nvim', true)).toEqual(['tmux', 'new-window', '/bin/nvim', '+3', '/x/a.ts'])
    expect(run('/bin/nvim')).toEqual(['open', '-t', '/x/a.ts'])
    expect(fileCommand('/x/A.app', undefined, true, NONE, MAC)).toEqual(['open', '-R', '/x/A.app'])
  })
})

test('resolves paths and remotes', () => {
  expect(resolvePath('./a/b', '/w/', '/h')).toBe('/w/a/b')
  expect(resolvePath('~/a', '/w', '/h')).toBe('/h/a')
  expect(repoOf('git@github.com:o/r.git\n')).toBe('o/r')
  expect(repoOf('https://github.com/o/r')).toBe('o/r')
  expect(repoOf('https://gitlab.com/o/r')).toBeUndefined()
})
