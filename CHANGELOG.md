# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- The Tests section. Each recap block now says which tests the chat ran, on which code and what they found, in 1
  to 5 lines of at most 76 columns, between `Where:` and `Files:`. The model never types it: it runs tests with
  `handoff-guard.mjs test -- <command>` (the command runs unchanged, with no shell, and only common test and
  check commands are accepted), which saves a receipt, then pastes what `handoff-guard.mjs tests` prints. Counts
  come only from the runner's own summary, else "count unknown"; failed tests are named; code state is compared by
  content, so an unchanged tree reads "on this code" whatever the commit id; only this chat's runs count. Receipts
  are kept under the tool's hand-off folder (`_tests`), at most 50 per chat. Pass `--host codex` or `--host grok`,
  and `--session <id>` where the tool gives the script no session id. In `node <script> …` every word after the
  script's path is the script's own (node reads its options only before the path), so `node mutate.mjs --jobs 4`
  runs as typed; node's own options are checked only in the `--test` and `--check` forms. A test now shows on every
  system that no shell starts the command: a word starting with `#`, which a POSIX shell reads as a comment,
  reaches the script as typed.
- The Tests check. At the end of each turn `complete-check` sends the reply back once when the section is missing
  although tests ran, missing while `Files:` names code, or different from the receipts. It never runs a test, a
  low count never blocks, and `Tests: none run in this chat` passes. When the Where or docs check blocks on the
  same turn, one message carries every reason. The limit: a chat could still write a receipt by hand, so the
  receipts show what ran, not that it was honest. A checkout that rewrites line endings reads as changed code.
- Faster start-up: `node:crypto` and `node:string_decoder` are loaded only when a test receipt needs them, not on
  every hook run.
- The Where section. Each recap block now says which repo, folder, branch and last commit the chat worked in,
  whether that commit is on GitHub and, when `gh` can tell, its pull request. The model never types these lines:
  it runs `handoff-guard.mjs where --dir <folder>` (one `--dir` per folder, at most 6) and pastes what it prints.
  A chat that never touched git writes `Where: none`. In every snippet the section sits just before `Files:`.
- The Where check. At the end of each turn `complete-check` asks git again for every folder the section names and
  blocks once, with the exact command to run, when the section is missing, differs from git, names more than 6
  folders, or says `none` beside a ticked commit. It runs in `complete-check`, not `stop`, because Claude Code runs
  `stop` in the background, where a block is never seen. When the docs check blocks on the same turn, one message
  carries both reasons. A folder whose git answers too slowly is skipped, never reported as different. The safety
  screen below is stricter: a settings file it cannot read within 15 seconds refuses the folder, which blocks once.
- Folder safety for both. A folder must be an absolute local path: network shares, device paths and relative paths
  are refused unread. Before git runs in a folder, the script reads that folder's git pointers and settings, and
  those of the folders above it, and refuses the folder if any of them names a network path, pulls in other
  settings or borrows another repository's objects. It points git at the folder with `-C`, never by starting in
  it, so a `git.exe` planted there never runs; it turns off the settings that would run a program the folder
  names (the file monitor, hooks, `ext::` remotes); and it clears the `GIT_DIR` family a git hook leaves behind.
  Before `where` asks GitHub, it checks that the folder's own settings name no program that asking would run: an
  ssh or proxy command, a password prompt, a credential helper, the program the other end runs, or a remote
  helper. If one does, it stays offline, prints from the last known copy and says so. The same settings in the
  user's own settings file are the user's, and are trusted. An address written `helper::` (an `ext::` address is
  one) keeps it offline wherever that address comes from, so a remote program never gets the chance to run.
  An address written `ext://` is not of that form and does reach git, where the switch that turns off `ext::`
  remotes refuses it; a test plants one, and a mutation that drops the switch proves the test notices.

### Changed

- The docs check at 100% also looks for a ticked commit in the folders the Where section names, so a commit made in
  another checkout counts. It reads those commits with `git diff-tree` only, which never runs a program the
  folder's settings name.
- The mutation run stops each broken copy at its first failing test and names that test, can measure several
  copies at once (`--jobs`, 1 if left out), stops any run that passes 30 minutes and counts it as failed, the
  way a survivor is, and removes each copy when it is done; Ctrl-C stops every run it started and removes their
  copies. The unbroken copy it checks first runs at the same load, to the end. The Where tests make one full run
  take minutes, so measuring every copy to the end would take hours. `--shard k/n` measures every nth mutation,
  starting with the kth, so several machines can share one full run.
- CI runs the mutation run as its own job, in 8 parts side by side, instead of after the tests on one machine.
  A mutation of a guard only Windows has is marked so; on other systems the run lists it as SKIPPED and leaves
  it out of the count, so it is measured by a run on Windows.
- The tests remove their temporary folders when they finish, and the mutation run gives each copy its own
  temporary folder and removes it with the copy. Before, a long run could fill the disk.
- The Where line says "not on a GitHub branch" where it said "not on GitHub yet". GitHub can delete a branch once
  its pull request is squash-merged, and the old words then read as "never pushed" while the work was on the main
  branch. The fact behind the words is the same as before: whether a branch of that name on GitHub holds the
  commit.
- 169 tests (was 75) and 262 mutations (was 103).

### Fixed

- On an older git a spaces-only edit no longer counts as a real edit in the docs check. Git 2.39 lists a file
  under `--name-only` even when the whitespace options leave nothing of its edit, so the check now reads
  `--numstat`, which leaves that file out on old and new git alike. Found by running the tests on Debian with
  git 2.39.5, where the whitespace test failed; one more mutation drops the whitespace options.

## [0.1.0] - 2026-11-19

First public release. The repository went public on 6 November 2026.

### Added

- `handoff-guard.mjs`: one Node script, built-ins only, that saves each reply's recap as a hand-off note,
  shows the notes to the next session, tells a handed-off session to stop, and checks a "100% done" claim
  against git. Serves Claude Code, OpenAI Codex CLI and xAI Grok Build.
- An installer per tool (`install-claude.mjs`, `install-codex.mjs`, `install-grok.mjs`), dry-run by default,
  with a backup of every file it changes.
- A guide per tool: `BUILD-YOUR-OWN-CHAT-HANDOFF.md` (Claude Code, the full design), `BUILD-YOUR-OWN-CODEX-HANDOFF.md`
  and `BUILD-YOUR-OWN-GROK-HANDOFF.md`.
- 75 tests and a 103-mutation check (`npm test`, `npm run mutate`).
- A check, `no saved pages`, that refuses any web page, office document or link to a hosted Claude page in every
  commit of a pull request and in the history of `main`. Its one exception, a helper the diagram build opens, is
  pinned by content. It runs from `main`'s copy, so a pull request cannot switch it off by editing it. Its own
  tests and mutations run with `npm run fence`.
- The Southlodge sign-off: each snippet ends the recap block with `🛡 Southlodge.ai`, pushed right to column 80
  (76 in the Codex snippet, because the Codex panel holds just under 80 columns when wrap is on). The script
  strips the mark, and the spaces before it, before it reads the block, so the mark is never saved as part of a
  step, the next step, the ETA or the title. "The sign-off" in the README says how to leave it out.
- Continuous integration on Ubuntu and Windows for Node 20, 22 and 24, with the mutation run on Ubuntu.
- Five system diagrams in `assets/diagrams/`, each in a light and a dark version that GitHub picks to match the
  reader's theme, generated by Node scripts in `assets/diagrams/src/`. The build checks layout, contrast (WCAG AA),
  consistency across the three tools and the README alt text; a 25-case mutation run proves those checks fail when
  they should, and CI fails if the committed SVGs differ from a fresh build.
- `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue and pull-request templates, and Dependabot
  updates for the pinned GitHub Actions.

### Fixed

- Grok: when several tool calls finished at once on Windows, the hand-off menu could arrive twice. The marker
  was claimed by renaming it, and two overlapping renames of the same file can both succeed on Windows. It is
  now claimed by creating a `.claim` lock with an exclusive create; a lock left by a call that died clears
  after 30 seconds.

[Unreleased]: https://github.com/southlodge/ai-session-handoff/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/southlodge/ai-session-handoff/releases/tag/v0.1.0
