import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiKeyInput } from 'claude-code'

import type { Hint, HintsView } from '../types'
import { spelled, stepOf } from './keys'
import type { Action } from './keys'
import { classify, fileCommand, fill, repoOf, resolvePath, urlCommand } from './open'
import type { Commands, Machine } from './open'
import { partsOf } from './draw'
import type { Line, Run } from './draw'
import { hintsOf } from './targets'

const OFF: HintsView = {
  hints: [],
  sources: [],
  typed: '',
  isInserting: false,
  isListing: false,
}
const view = atom({ plugin: 'reply-hints', key: 'view' } as const, OFF, {
  shape: 'view-2',
})

// The keys are answered from here: a hook on every keystroke at the prompt
// cannot wait for the state.
let current = OFF

let commands: Commands = {
  openUrl: '',
  openFile: '',
  openPullRequest: '',
  openRun: '',
  workItemUrl: '',
}

async function show($: EngineInterface, next: HintsView): Promise<void> {
  current = next
  await update($, view, () => next)
}

async function hide($: EngineInterface): Promise<void> {
  if (current.hints.length > 0) await show($, OFF)
}

/** Shows the hints of the last `n` replies; says why when there are none. */
async function start($: EngineInterface, n: number): Promise<string | undefined> {
  const messages = await $.session.messages()
  if ('deny' in messages) return 'Could not read the conversation.'

  const sources = messages
    .filter(one => one.role === 'assistant' && one.text.trim())
    .slice(-n)
    .map(one => one.text)
  const hints = hintsOf(sources)
  if (hints.length === 0) return 'Nothing to hint in the last reply.'

  await show($, { ...OFF, hints, sources })

  return undefined
}

async function act($: EngineInterface, hint: Hint, action: Action): Promise<void> {
  try {
    await hide($)

    if (action === 'insert') {
      const filled = await $.prompt.fill({ text: hint.text, mode: 'insert' })
      if (!filled.isFilled) $.ui.toast('Could not write in the prompt')
    } else if (action === 'copy') {
      await copy($, hint.text, 'Copied')
    } else {
      await open($, hint.text)
    }
  } catch (error) {
    $.ui.toast(`Hints: ${error instanceof Error ? error.message : error}`)
  }
}

async function copy($: EngineInterface, value: string, done: string): Promise<void> {
  const copied = await $.ui.copy({ text: value })
  $.ui.toast(copied.isCopied ? `${done}: ${short(value, 50)}` : 'Could not copy')
}

async function open($: EngineInterface, value: string): Promise<void> {
  const argv = await commandFor($, value)
  if (!argv) return copy($, value, 'Cannot open that, copied')

  const ran = await $.process.run(argv)
  if (ran.exitCode !== 0) {
    $.ui.toast(`${argv[0]} failed: ${short(ran.stderr || `exit ${ran.exitCode}`, 80)}`)
  }
}

async function commandFor($: EngineInterface, value: string): Promise<string[] | undefined> {
  const found = classify(value)
  if (!found) return undefined

  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')) ?? ''
  const machine: Machine = {
    platform: (await $.session.info()).platform ?? 'unknown',
    home,
    editor: (await $.env.get('VISUAL')) || (await $.env.get('EDITOR')) || '',
    hasTmux: Boolean(await $.env.get('TMUX')),
  }

  if (found.kind === 'url') return urlCommand(found.url, commands, machine)

  if (found.kind === 'workItem') {
    if (!commands.workItemUrl) return undefined

    return urlCommand(
      commands.workItemUrl.replaceAll('{id}', found.id),
      commands,
      machine,
    )
  }

  if (found.kind === 'path') {
    const path = resolvePath(found.path, await $.session.cwd(), home)
    if (!(await $.fs.exists(path))) return undefined
    const { kind } = await $.fs.stat(path)

    return fileCommand(path, found.line, kind === 'dir', commands, machine)
  }

  const repo = found.repo ?? (await currentRepo($))
  if (!repo) return undefined

  const isPull = found.kind === 'pullRequest'
  const id = isPull ? found.number : found.id
  // The address as written: it may point at a comment, a file or a job.
  const url =
    found.url ??
    `https://github.com/${repo}/${isPull ? 'pull' : 'actions/runs'}/${id}`
  const template = isPull ? commands.openPullRequest : commands.openRun

  return template
    ? fill(template, { repo, number: id, id, url }, home)
    : urlCommand(url, commands, machine)
}

async function currentRepo($: EngineInterface): Promise<string | undefined> {
  const remote = await $.process.run(['git', 'remote', 'get-url', 'origin'])

  return remote.exitCode === 0 ? repoOf(remote.stdout) : undefined
}

/** Takes a key while the hints are up; false leaves it to the engine. */
function press($: EngineInterface, e: UiKeyInput): boolean {
  const step = stepOf(current, e)

  // Enter at the prompt sends the draft: the hints are over.
  const isSent = e.key === 'return'

  if (step.do === 'cancel' || isSent) void hide($)
  else if (step.do === 'show') void show($, step.view)
  else if (step.do !== 'pass') void act($, step.hint, step.do)

  return step.do !== 'pass'
}

export const register: Register = (on, options) => {
  const text = (key: string) => String(options[key] ?? '').trim()
  const shortcut = text('shortcut')
  const labelColor = text('labelColor') || 'warning'
  commands = {
    openUrl: text('openUrl'),
    openFile: text('openFile'),
    openPullRequest: text('openPullRequest'),
    openRun: text('openRun'),
    workItemUrl: text('workItemUrl'),
  }

  on('session.start', async ($, e, next) => {
    await update($, view, () => OFF)
    await $.command.register({
      name: 'hints',
      description: 'Label the code and links of the last reply: a letter copies, a capital opens',
      argumentHint: '[replies]',
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'hints' }, async ($, e) => {
    const n = Math.min(Math.max(Number.parseInt(e.args, 10) || 1, 1), 50)

    const problem = await start($, n)

    return problem ? { text: problem, isTextDisplayOnly: true } : {}
  })

  on('prompt.submit', async ($, e, next) => {
    await hide($)

    return next(e)
  })

  on('ui.key', { component: 'Prompt' }, ($, e, next) => {
    if (current.hints.length > 0) return press($, e) ? {} : next(e)
    if (!shortcut || spelled(e) !== shortcut) return next(e)

    void start($, 1).then(
      problem => problem && $.ui.toast(problem),
      error => $.ui.toast(`Hints: ${error}`),
    )

    return {}
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const { hints, sources, typed, isInserting } = await read($, view)
    const block = e.props.text.trim()
    if (hints.length === 0 || !sources.some(one => one.includes(block))) {
      return next(e)
    }

    const { Box, Markdown, Text } = $.ui.resolve(e)
    const chip = (tag: string) => (
      <Text backgroundColor={labelColor} color="inverseText" bold>
        {` ${tag} `}
      </Text>
    )
    const run = (one: Run) => {
      const { text, tag, isCode, isLink, ...style } = one
      const drawn = (
        <Text
          {...style}
          underline={isLink}
          dimColor={!tag}
          color={tag && isCode ? 'permission' : undefined}
        >
          {text}
        </Text>
      )

      return tag ? <Text>{chip(tag)} {drawn}</Text> : drawn
    }
    const line = ({ lead, runs }: Line) => (
      <Box>
        {lead ? <Text dimColor>{lead}</Text> : null}
        <Box flexShrink={1}>
          <Text>{runs.length > 0 ? runs.map(run) : ' '}</Text>
        </Box>
      </Box>
    )

    return (
      <Box marginTop={1}>
        <Text>{e.props.isFirstOfReply ? '⏺ ' : '  '}</Text>
        <Box flexShrink={1}>
          <Box flexDirection="column" gap={1}>
            {partsOf(e.props.text, hints, typed, isInserting).map(part =>
              part.as === 'markdown' ? (
                <Markdown text={part.text} dimColor={part.isDim} />
              ) : part.as === 'block' ? (
                <Box gap={1}>
                  {chip(part.tag)}
                  <Box flexShrink={1}>
                    <Markdown text={part.text} />
                  </Box>
                </Box>
              ) : (
                <Box flexDirection="column">{part.lines.map(line)}</Box>
              ),
            )}
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { hints, typed, isInserting, isListing } = await read($, view)
    if (hints.length === 0 || e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const room = Math.max(10, e.props.bodyColumns - 16)
    const keys = isInserting
      ? [['letter', 'insert'], ['backspace', 'back'], ['esc', 'cancel']]
      : [
          ['letter', 'copy'],
          ['shift+letter', 'open'],
          ['. then letter', 'insert'],
          ['?', isListing ? 'hide list' : 'list'],
          ['esc', 'cancel'],
        ]

    return (
      <Box flexDirection="column">
        {isListing
          ? hints
              .filter(hint => hint.label.startsWith(typed))
              .map(hint => (
                <Button
                  key={hint.label}
                  plain
                  label={`${hint.label.padEnd(3)} ${hint.kind.padEnd(6)} ${short(hint.text, room)}`}
                  onPress={() => act($, hint, isInserting ? 'insert' : 'copy')}
                />
              ))
          : null}
        <Text>
          <Text backgroundColor={labelColor} color="inverseText" bold>
            {isInserting ? ' INSERT ' : ' HINTS '}
          </Text>
          {typed ? <Text bold>{` ${typed}…`}</Text> : null}
          {keys.map(([key, does], i) => (
            <Text>
              <Text dimColor>{i > 0 ? ' · ' : ' '}</Text>
              <Text bold>{key}</Text>
              <Text dimColor>{` ${does}`}</Text>
            </Text>
          ))}
        </Text>
      </Box>
    )
  })
}

function short(value: string, room: number): string {
  const line = value.trim().replace(/\s*\n\s*/g, ' ⏎ ')

  return line.length > room ? `${line.slice(0, room - 1)}…` : line
}
