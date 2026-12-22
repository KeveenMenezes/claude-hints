import { describe, expect, test } from 'claude-code/testing'

import { classify, fileCommand, fill, repoOf, resolvePath, urlCommand } from '../hooks/open'

const NONE = { openUrl: '', openFile: '', openPullRequest: '', openRun: '', workItemUrl: '' }
const MAC = { platform: 'macos', home: '/home/me', editor: '', hasTmux: false }

describe('classify', () => {
  test('knows GitHub references', () => {
    const pull = { kind: 'pullRequest', repo: 'o/r', number: '7' }
    const files = 'https://github.com/o/r/pull/7/files#diff-x'
    expect(classify(files)).toEqual({ ...pull, url: files })
    expect(classify('o/r#7')).toEqual(pull)
    expect(classify('PR #7')).toEqual({ kind: 'pullRequest', repo: undefined, number: '7' })
    expect(classify('https://github.com/o/r/actions/runs/123/job/4')).toEqual({
      kind: 'run',
      repo: 'o/r',
      id: '123',
      url: 'https://github.com/o/r/actions/runs/123/job/4',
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
    expect(run('code --wait')).toEqual(['code', '--goto', '/x/a.ts:3'])
    expect(run('/bin/nvim', true)).toEqual(['tmux', 'new-window', '/bin/nvim', '+3', '/x/a.ts'])
    expect(run('/bin/nvim')).toEqual(['open', '-t', '/x/a.ts'])
    const windows = { ...MAC, platform: 'windows' }
    expect(fileCommand('C:\\a b.bat', undefined, false, NONE, windows)).toEqual([
      'rundll32',
      'shell32.dll,ShellExec_RunDLL',
      'notepad.exe',
      'C:\\a b.bat',
    ])
    // xdg-open would run some file types, so a file is copied instead.
    const linux = { ...MAC, platform: 'linux', editor: 'nvim' }
    expect(fileCommand('/x/a.jar', undefined, false, NONE, linux)).toBeUndefined()
    expect(fileCommand('/x', undefined, true, NONE, linux)).toEqual(['xdg-open', '/x'])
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
