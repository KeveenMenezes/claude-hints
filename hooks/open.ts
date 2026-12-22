/** What a hint's text refers to. */
export type Reference =
  | { kind: 'url'; url: string }
  | { kind: 'pullRequest'; repo?: string; number: string; url?: string }
  | { kind: 'run'; repo?: string; id: string; url?: string }
  | { kind: 'workItem'; id: string }
  | { kind: 'path'; path: string; line?: string }

export type Commands = {
  openUrl: string
  openFile: string
  openPullRequest: string
  openRun: string
  workItemUrl: string
}

export type Machine = {
  platform: string
  home: string
  editor: string
  hasTmux: boolean
}

// Starts with a letter or digit, so no value can pass for an option.
const REPO = '[A-Za-z0-9][\\w.-]*/[A-Za-z0-9_.][\\w.-]*'
const GITHUB = new RegExp(
  `^https?://github\\.com/(${REPO})/(pull|actions/runs)/(\\d+)`,
)

/** Reads a text as a reference; a path still has to be found on disk. */
export function classify(raw: string): Reference | undefined {
  const text = raw.trim()

  if (!text || text.includes('\n')) return undefined

  if (/^https?:\/\/[^\s]+$/i.test(text)) {
    const [, repo, page, id] = GITHUB.exec(text) ?? []
    if (repo && id) {
      return page === 'pull'
        ? { kind: 'pullRequest', repo, number: id, url: text }
        : { kind: 'run', repo, id, url: text }
    }

    return { kind: 'url', url: text }
  }

  const item = /^AB#(\d+)$/i.exec(text)
  if (item) return { kind: 'workItem', id: item[1]! }

  const pr = new RegExp(`^(?:PR )?(${REPO})?#(\\d+)$`, 'i').exec(text)
  if (pr) return { kind: 'pullRequest', repo: pr[1], number: pr[2]! }

  if (/^\d{11}$/.test(text)) return { kind: 'run', id: text }

  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) return undefined

  const [, path, line] = /^(.+?)(?::(\d+))?(?::\d+)?$/.exec(text) ?? []

  return path ? { kind: 'path', path, line } : undefined
}

/** An absolute path for one written in a reply. */
export function resolvePath(path: string, cwd: string, home: string): string {
  if (path === '~' || path.startsWith('~/')) return home + path.slice(1)
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return path

  return `${cwd.replace(/\/$/, '')}/${path.replace(/^\.\//, '')}`
}

/** `owner/name` from a git remote on GitHub. */
export function repoOf(remote: string): string | undefined {
  return new RegExp(`github\\.com[:/](${REPO}?)(?:\\.git)?/?$`).exec(
    remote.trim(),
  )?.[1]
}

/**
 * Splits a configured command, then fills it in: a value from a reply is always
 * one argument, and no shell ever reads it.
 */
export function fill(
  template: string,
  values: Record<string, string>,
  home: string,
): string[] {
  const words = template.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []

  return words.map(word => {
    const bare = word.replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b)
    const full = bare.startsWith('~/') ? home + bare.slice(1) : bare

    return full.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole)
  })
}

export function urlCommand(url: string, on: Commands, at: Machine): string[] {
  if (on.openUrl) return fill(on.openUrl, { url }, at.home)
  if (at.platform === 'macos') return ['open', url]
  if (at.platform === 'windows') {
    return ['rundll32', 'url.dll,FileProtocolHandler', url]
  }

  return ['xdg-open', url]
}

const VSCODE = new Set(['code', 'code-insiders', 'cursor', 'windsurf', 'codium'])
const COLON = new Set(['zed', 'subl'])
const VI = new Set(['vi', 'vim', 'nvim', 'nano', 'emacs', 'kak'])

/** The command for a path; undefined when nothing here opens it safely. */
export function fileCommand(
  path: string,
  line: string | undefined,
  isFolder: boolean,
  on: Commands,
  at: Machine,
): string[] | undefined {
  if (on.openFile) {
    return fill(on.openFile, { path, line: line ?? '1' }, at.home)
  }

  const editor = fill(at.editor, {}, at.home)
  const name = editor[0]?.split('/').at(-1) ?? ''
  const spot = line ? `${path}:${line}` : path

  // With --wait the command would last as long as the tab.
  const direct = editor.filter(word => word !== '--wait' && word !== '-w')

  if (VSCODE.has(name)) return [...direct, '--goto', spot]
  if (COLON.has(name)) return [...direct, spot]
  if (name && at.hasTmux) {
    const jump = line && VI.has(name) ? [`+${line}`] : []

    return ['tmux', 'new-window', ...editor, ...jump, path]
  }

  // Never plain `open`: it would run an app or a script named in a reply.
  if (at.platform === 'macos') return ['open', isFolder ? '-R' : '-t', path]
  if (at.platform === 'windows') {
    // Started through the shell: run directly, Notepad would be stopped by the
    // time limit of $.process.run, with what was typed in it.
    const app = isFolder ? 'explorer.exe' : 'notepad.exe'

    return ['rundll32', 'shell32.dll,ShellExec_RunDLL', app, path]
  }

  // xdg-open goes by the file's type: a .jar or a .desktop would run.
  return isFolder ? ['xdg-open', path] : undefined
}
