# claude-hints

Letter hints for Claude Code's replies, in the style of [flash.nvim](https://github.com/folke/flash.nvim) and
[hop.nvim](https://github.com/smoka7/hop.nvim). Every code span, code block and URL in the last reply gets a letter:
press it to copy, press the capital to open, or insert it at the cursor of the prompt you are writing. No mouse.

![A reply gets letters; one is inserted in the prompt, another copied](docs/demo.gif)

## Install

In Claude Code:

```
/plugin install reply-hints --marketplace KeveenMenezes/claude-hints
```

or in a shell:

```sh
claude plugin install reply-hints --marketplace KeveenMenezes/claude-hints
```

The plugin is called `reply-hints`: Claude Code reserves plugin names that start with `claude-`. It is a mod (a plugin
with a hooks module), written and tested on Claude Code 2.1.355.

## Keys

| Key | What it does |
| --- | --- |
| `ctrl+x j` | Shows the hints of the last reply and keeps your draft |
| `/hints` | The same, as a command; `/hints 3` covers the last 3 replies |
| a letter, `a` | Copies the text exactly: no backticks, no fences |
| `shift` and the letter, `A` | Opens it (see below) |
| `.` then `a` | Inserts it in the prompt, at the cursor; the labels read `+a` meanwhile |
| `?` | Lists the hints above the prompt, for a reply longer than the screen; again to hide |
| `backspace` | Takes back a `.` or the first of two letters |
| `esc` | Cancels |

The easiest letters go to the end of the reply, next to your prompt. With more than 26 targets every label has two
letters, and the case of the second one decides. A text that appears twice is labeled where it comes first.

While the hints are up the rest of the reply is dimmed and a line above the prompt recalls the keys.

## What a capital opens

| Text | Example | Default |
| --- | --- | --- |
| URL | `https://example.com` | the system browser |
| File or folder that exists | `src/app.ts:42`, `~/notes` | your editor, see below |
| Pull request | `owner/repo#7`, `PR #7`, a PR URL | its page on GitHub |
| Actions run | a run URL, an 11-digit id | its page on GitHub |
| Work item | `AB#123` | off until you set `workItemUrl` |
| Anything else | `ls -la` | copied instead |

`#7` and a bare run id use the `origin` remote of the current folder.

A file opens in `$VISUAL` or `$EDITOR`: VS Code, Cursor, Windsurf, VSCodium, Zed and Sublime Text directly, at the
line; any other editor in a new tmux window when Claude Code runs inside tmux. Otherwise the system's text editor
opens it on macOS and Windows. Linux has no such command (`xdg-open` would run some file types), so there the path is
copied: set `openFile`.

## Options

Change them in `/plugin`, or with `claude plugin configure reply-hints`.

| Option | Placeholders | Example |
| --- | --- | --- |
| `shortcut` | | `ctrl+x j` |
| `labelColor` | | `warning`, `success`, `claude`, `yellow`, `#ff9e3b` |
| `openUrl` | `{url}` | `open -a Firefox {url}` |
| `openFile` | `{path}` `{line}` | `wezterm cli spawn -- nvim +{line} {path}` |
| `openPullRequest` | `{repo}` `{number}` `{url}` | `gh pr view {number} --repo {repo} --web` |
| `openRun` | `{repo}` `{id}` `{url}` | `gh run view {id} --repo {repo} --web` |
| `workItemUrl` | `{id}` | `https://dev.azure.com/my-org/_workitems/edit/{id}` |

A command is a program and its arguments, not a shell line: quotes group words and a leading `~/` is your home, but
pipes and variables do nothing. The program has no terminal, so an interactive one needs something that opens a window
or a pane for it. It has 30 seconds to return, then it is stopped: use a command that hands the work over and exits.

`labelColor` is `warning` by default, a color of your Claude Code theme, so the labels change with the theme. With an
ANSI theme it comes from your terminal's palette.

`shortcut` must be a key Claude Code has not bound. A chord that starts with `ctrl+x` and ends in a letter is the safe
choice; an empty value leaves only `/hints`.

## Safety

The text comes from a model, so the mod treats it as untrusted:

- Nothing in a reply reaches a shell. It is always one argument of the command you configured.
- Only `http` and `https` addresses open; other schemes are copied.
- A path opens only if it exists, and in a text editor: a script or an app named in a reply is never run.
- The mod makes no network request and stores nothing on disk. It runs `git remote get-url origin` for `#7` references.

## Limitations

- Terminal only. The labels are drawn over the reply; the saved message and `/copy` stay as they were.
- In a table, or other markdown the mod does not draw itself, a label is plain text, `[a]`, and nothing around it is
  dimmed.
- The shortcut works from the prompt, not while a dialog is open.
- Tested on macOS. Linux and Windows have defaults (`xdg-open`, `rundll32`) covered only by unit tests.
- Mods are new, and their API can change between Claude Code releases.

## Development

```sh
claude --plugin-dir .      # run it from this folder
claude plugin validate .
claude plugin test .
bunx -p typescript tsc -p .    # once a session has loaded it, which writes the types
```

## License

[MIT](LICENSE)
