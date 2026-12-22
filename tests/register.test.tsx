import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const REPLY = 'Run `ls -la`:\n\n```sh\necho hi\n```\n\nSee https://a.dev/x'
const BAND = {
  plugin: 'reply-hints',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

function engine(on: On) {
  const seen = { copied: [] as string[], ran: [] as string[][], filled: [] as string[] }
  on('command.register', () => ({ value: { command: 'hints' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      { role: 'assistant', text: 'Old `one`', toolUses: [] },
      { role: 'user', text: 'and?', toolUses: [] },
      { role: 'assistant', text: REPLY, toolUses: [] },
      { role: 'assistant', text: '', toolUses: [] },
    ],
  }))
  on('session.info', () => ({ value: { platform: 'macos' } as never }))
  on('env.get', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.key', () => ({}))
  on('ui.copy', (_, e) => {
    seen.copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('prompt.fill', (_, e) => {
    seen.filled.push(`${e.mode}:${e.text}`)
    return { isFilled: true, text: e.text, cursor: 0 }
  })
  on('process.run', (_, e) => {
    seen.ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: '', stderr: '' } as never }
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.component === 'AssistantMessage' ? e.props.text : ''}</Text>
  })

  return seen
}

const run = ($: Engine, args = '') =>
  $.command.run({ command: 'hints', args } as never)
const reply = ($: Engine, text: string) =>
  $.ui.mount({
    plugin: 'reply-hints',
    component: 'AssistantMessage',
    requestId: text,
    surface: 'terminal',
    props: { text, isFirstOfReply: true },
  })

test('labels the last reply alone and says the keys', async ($, on) => {
  engine(on)
  await run($)
  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /HINTS/ })).toBeTruthy()
  expect(await band.find({ type: 'Text', text: 'shift+letter' })).toBeTruthy()
  expect(await band.findAll({ type: 'Button' })).toHaveLength(0)
  const last = await reply($, REPLY)
  for (const tag of ['a', 's', 'd']) {
    expect(await last.find({ type: 'Text', text: ` ${tag} ` })).toBeTruthy()
  }
  const old = await reply($, 'Old `one`')
  expect((await old.find({ type: 'Text' }))?.text).toBe('Old `one`')
})

test('a new prompt ends the hints', async ($, on) => {
  engine(on)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  await run($)
  const last = await reply($, REPLY)
  await $.prompt.submit({ text: 'next' } as never)
  expect((await last.find({ type: 'Text' }))?.text).toBe(REPLY)
})
