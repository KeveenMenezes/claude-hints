import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const REPLY = 'Run `ls -la`:\n\n```sh\necho hi\n```\n\nSee https://a.dev/x'
const PANE = {
  plugin: 'reply-hints',
  component: 'Pane',
  requestId: 'reply-hints',
  surface: 'terminal',
  props: {
    title: 'Hints',
    isFocused: true,
    bodyColumns: 80,
    placement: 'dock',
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
test('labels the last reply and lists the hints', async ($, on) => {
  engine(on)
  await run($)
  const pane = await $.ui.mount(PANE)
  expect(await pane.findAll({ type: 'Button' })).toHaveLength(3)
  const reply = await $.ui.mount({
    plugin: 'reply-hints',
    component: 'AssistantMessage',
    requestId: 'm1',
    surface: 'terminal',
    props: { text: REPLY, isFirstOfReply: true },
  })
  expect((await reply.find({ type: 'Text' }))?.text).toContain('`[a] ls -la`')
  const old = await $.ui.mount({
    plugin: 'reply-hints',
    component: 'AssistantMessage',
    requestId: 'm0',
    surface: 'terminal',
    props: { text: 'Old `one`', isFirstOfReply: true },
  })
  expect((await old.find({ type: 'Text' }))?.text).toBe('Old `one`')
})

test('pressing a row copies its text and ends the hints', async ($, on) => {
  const seen = engine(on)
  await run($)
  const pane = await $.ui.mount(PANE)
  await pane.press({ key: 's' })
  expect(seen.copied).toEqual(['echo hi'])
  expect(await pane.findAll({ type: 'Button' })).toHaveLength(0)
})

test('a new prompt ends the hints', async ($, on) => {
  engine(on)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  await run($)
  const pane = await $.ui.mount(PANE)
  await $.prompt.submit({ text: 'next' } as never)
  expect(await pane.findAll({ type: 'Button' })).toHaveLength(0)
})
