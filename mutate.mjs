// mutate.mjs — proves the tests can fail. Run with:  node mutate.mjs   (node mutate.mjs --list only checks the list loads + matches;
// node mutate.mjs --only "codex: resume,codex: memory" runs just the mutations whose name contains one of the comma-separated parts —
// for a quick check of newly added entries; the full run is still the proof; node mutate.mjs --jobs 4 measures four at once;
// node mutate.mjs --shard 2/4 measures one quarter of the list, so four machines can share one full run)
// It copies the whole kit to a temporary folder and first checks that the UNMUTATED copy passes all three test files.
// If it does not, it stops: a "kill" against a copy that already fails proves nothing. Then it breaks one guard
// at a time; at least one test must fail ("KILLED", with the first failing test named). Each mutant's run stops at
// that first failure. A mutation no test notices ("SURVIVED") means a check that could silently stop working.
// When you change a file, keep each `from` string here matching its current text.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const LIST = args.includes('--list');
const ONLY = args.includes('--only') ? String(args[args.indexOf('--only') + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : null;
const JOBS = args.includes('--jobs') ? Math.max(1, Math.floor(Number(args[args.indexOf('--jobs') + 1])) || 1) : 1;
// --shard 2/4 measures every fourth mutation, starting with the second, so four machines can share one full run.
const SHARD = args.includes('--shard') ? /^(\d+)\/(\d+)$/.exec(String(args[args.indexOf('--shard') + 1] || '')) : null;
if (args.includes('--shard') && !(SHARD && Number(SHARD[1]) >= 1 && Number(SHARD[1]) <= Number(SHARD[2]))) {
  console.log('--shard takes k/n, with 1 <= k <= n, for example --shard 2/4');
  process.exit(1);
}
const kit = args.find((a, i) => !a.startsWith('--') && !['--only', '--jobs', '--shard'].includes(args[i - 1])) || path.dirname(fileURLToPath(import.meta.url));
const TESTS = ['handoff-guard.test.mjs', 'handoff-guard.codex.test.mjs', 'handoff-guard.grok.test.mjs'];
const G = 'handoff-guard.mjs';
const I = 'install-codex.mjs';
const K = 'install-grok.mjs';
const C = 'install-claude.mjs';
const mutations = [
  // [name, file, from, to] or [name, file, from, to, 'win32'] for a guard only Windows has, which no test can see elsewhere
  ['no forged-marker removal', G, ".replace(/<<<\\s*(?:BEGIN|END)[^\\n>]{0,80}HANDOFF NOTES[^\\n>]{0,80}>>>/gi, '«marker removed»')", ''],
  ['wording nudge loops', G, 'if (data.stop_hook_active) return;', ''],
  ['no git check', G, 'if (unchanged.length) {', 'if (false) {'],
  ['no scrub', G, "const text = scrub(String(data.last_assistant_message || '').trim());", "const text = String(data.last_assistant_message || '').trim();"],
  ['pretool never denies', G, 'if (!t || STOP_TOOLS.has(data.tool_name)) return;', 'return;'],
  ['no burst guard', G, 'if (burstStart(cwd)) return;', ''],
  ['typed numbers trusted', G, 'if (steps.length) {', 'if (false) {'],
  ['bar dropped on plain reply', G, '|| own.progress || null', '|| null'],
  ['whitespace edits count', G, "if (/[?A]/.test(line.slice(0, 2)) || realEdits.has(file))", 'if (true)'],
  ['bracketed none-affected trusted', G, '!/none affected/i.test(stripParen(docsStep.text))', '!/none affected/i.test(docsStep.text)'],
  ['Claude usage ignored', G, 'if (u) return', 'if (false) return'],
  ['codex: --host ignored', G, "const CODEX = HOST === 'codex';", "const CODEX = HOST === 'never';"],
  ['codex: CODEX_HOME ignored', G, "(process.env.CODEX_HOME || path.join(HOME, '.codex'))", "path.join(HOME, '.codex')"],
  ['codex: commands lose --host', G, 'const HOST_FLAG = CODEX || GROK ?', 'const HOST_FLAG = GROK ?'],
  ['codex: no compact re-attach', G, "if (source === 'compact') {", 'if (false) {'],
  ['codex: token_count ignored', G, 'if (Number.isFinite(codex?.total_tokens)) return codex.total_tokens;', ''],
  ['codex: Claude-only wording', G, "${CODEX ? 'Reply in one line", "${false ? 'Reply in one line"],
  ['installer drops other hooks', I, '.filter((h) => !ours(h))', '.filter(() => false)'],
  ['installer keeps stale entries', I, '.filter((h) => !ours(h))', '.filter(() => true)'],
  ['installer writes on a dry run', I, 'if (!write) {', 'if (false) {'],
  ['installer skips the backup', I, 'if (existingText !== null) fs.writeFileSync(backup, existingText);', ''],
  ['installer rewrites when unchanged', I, 'existingText !== null && JSON.stringify(current) === JSON.stringify(merged)', 'false'],
  ['codex hooks: a hook loses its statusMessage', 'codex-hooks.json', '"statusMessage": "Handoff: checking a 100% claim against git"', '"noStatusMessage": "Handoff: checking a 100% claim against git"'],
  ['grok: --host ignored', G, "const GROK = HOST === 'grok';", "const GROK = HOST === 'never';"],
  ['grok: GROK_HOME ignored', G, "(process.env.GROK_HOME || path.join(HOME, '.grok'))", "path.join(HOME, '.grok')"],
  ['grok: commands lose --host', G, 'const HOST_FLAG = CODEX || GROK ?', 'const HOST_FLAG = CODEX ?'],
  ['grok: camelCase input ignored', G, 'if (GROK) for (const [from, to] of Object.entries(GROK_KEYS))', 'if (false) for (const [from, to] of Object.entries(GROK_KEYS))'],
  ['grok: closing Stop counted', G, "((!data.reason || data.reason === 'end_turn') && !data.subagentType)", '(!data.subagentType)'],
  ['grok: subagent Stop counted', G, "data.reason === 'end_turn') && !data.subagentType)", "data.reason === 'end_turn'))"],
  ['grok: Claude hooks run under Grok', G, 'if (!GROK && process.env.GROK_HOOK_EVENT) process.exit(0);', ''],
  ['grok: menu printed at start', G, "if (GROK) { owe(cwd, data.session_id, 'menu'); return; }", ''],
  ['grok: menu delivered again', G, 'owed = parseJson(safeRead(mine)); fs.unlinkSync(mine);', 'owed = parseJson(safeRead(mine)); fs.renameSync(mine, p);'],
  ['grok: stale marker delivered', G, 'ageMs(owed.at) <= PENDING_MAX_AGE_MS ? owed : null', 'owed'],
  ['grok: no late-delivery wording', G, "menu(cwd, data.session_id, 'late')", 'menu(cwd, data.session_id)'],
  ['grok: notes command repeats the menu', G, "if (owed?.kind === 'menu' && !ranNotes)", "if (owed?.kind === 'menu')"],
  ['grok: notes command not seen', G, 'const ranNotes = /handoff-guard\\.mjs"?\\s+notes\\b/.test(', 'const ranNotes = /^$/.test('],
  ['grok: compaction not owed', G, "if (GROK) owe(cwd, data.session_id, 'compact');", ''],
  ['grok: resume not owed', G, "if (GROK) { owe(cwd, data.session_id, 'resumed'); return; }", ''],
  ['grok: scheduler_list denied', G, "'AskUserQuestion', 'scheduler_list', ", "'AskUserQuestion', "],
  ['grok: scheduler_delete denied', G, "'scheduler_list', 'scheduler_delete']", "'scheduler_list']"],
  ['grok: resume-here blocked', G, "['Bash', 'run_terminal_command'].includes(data.tool_name)", "['Bash'].includes(data.tool_name)"],
  ['grok: no /loop wording on deny', G, 'cancel any /loop via scheduler_delete', 'cancel the loop'],
  ['grok: oldest notes kept', G, 'while (GROK && m.context.length > GROK_TEXT_MAX && notes.length > 1)', 'while (false)'],
  ['grok: huge note not cut', G, 'if (GROK && m.context.length > GROK_TEXT_MAX) m = build(', 'if (false) m = build('],
  ['grok: token cache not written', G, 'if (GROK && ctx > 0 && data.session_id) try {', 'if (false) try {'],
  ['grok: token cache not read', G, 'GROK ? cachedContext(data.session_id) : ', 'false ? cachedContext(data.session_id) : '],
  ['grok: transcript read for the gauge', G, 'GROK ? Number(cw.context_tokens) || 0', 'GROK ? Number(cw.context_tokens) || contextFromTranscript(data.transcript_path) || 0'],
  ['grok: window size ignored', G, '(GROK && Number(cw.context_window_size)) || ', ''],
  ['grok: used_percentage ignored', G, "GROK && typeof cw.used_percentage === 'number'", 'false'],
  ['grok hooks: Claude start matcher', 'grok-hooks.json', '"matcher": "new"', '"matcher": "startup"'],
  ['grok hooks: Claude resume matcher', 'grok-hooks.json', '"matcher": "load"', '"matcher": "resume"'],
  ['grok installer writes on a dry run', K, 'if (!write) {', 'if (false) {'],
  ['grok installer skips the backup', K, 'if (t.now !== null) fs.writeFileSync(t.backup, t.now);', ''],
  ['grok installer rewrites when unchanged', K, "t.now === t.content ? 'up to date'", "false ? 'up to date'"],
  ['grok installer leaves the placeholder', K, "text.replaceAll('__HANDOFF_GUARD__', scriptArg)", 'text'],
  ['grok installer misses duplicate hooks', K, "if (f.endsWith('.json') && f !== 'handoff-guard.json'", "if (false && f.endsWith('.json')"],
  ['grok installer flags its own file', K, " && f !== 'handoff-guard.json'", ''],
  ['grok installer ignores compat off', K, " && !compatOff('hooks')", ''],
  ['grok installer prints no status line', K, '`${statusToml.split', '`${"".split'],
  ['claude installer drops other hooks', C, '.filter((h) => !ours(h))', '.filter(() => false)'],
  ['claude installer keeps stale entries', C, '.filter((h) => !ours(h))', '.filter(() => true)'],
  ['claude installer leaves ~ in commands', C, "h.command = h.command.replace('~/.claude/handoff-guard.mjs', scriptArg);", ''],
  ['claude installer writes on a dry run', C, 'if (!write) {', 'if (false) {'],
  ['claude installer parses anything', C, "if (!current || typeof current !== 'object' || Array.isArray(current)) fail(", 'if (false) fail('],
  ['claude installer skips the settings backup', C, 'if (settingsText !== null) fs.writeFileSync(settingsBackup, settingsText);', ''],
  ['claude installer rewrites unchanged settings', C, 'settingsText !== null && JSON.stringify(current) === JSON.stringify(merged)', 'false'],
  ['claude installer replaces your status line', C, 'if (status === undefined || ours(status)) merged.statusLine', 'if (true) merged.statusLine'],
  ['claude installer appends a second block', C, 'else if (MARKED.test(rulesText)) rulesNext', 'else if (false) rulesNext'],
  ['claude installer doubles a pasted convention', C, 'else if (!rulesText.includes(HAND_PASTED))', 'else if (true)'],
  ['claude installer skips the CLAUDE.md backup', C, 'if (rulesText !== null) fs.writeFileSync(rulesBackup, rulesText);', ''],
  ['claude installer ignores the full-system guard', C, "if (fs.existsSync(path.join(home, 'context-guard.mjs')) || /context-guard\\.mjs/.test(read(settingsFile) || ''))", 'if (false)'],
  // A (gap 83): the Windows status-line wiring
  ['grok installer: Windows branch off', K, "const isWindows = platform === 'win32';", 'const isWindows = false;'],
  ['grok installer: .cmd loses its CRLF', K, '@echo off\\r\\nnode "${scriptWin}"', '@echo off\\nnode "${scriptWin}"'],
  // B (gap 84): the deny reason leads with the escape hatch; the allow accepts a single- or double-quoted path
  ['grok: deny reason not command-first', G, '`${resumeCmd} — run only if the user asks', '`Stop. ${resumeCmd} — run only if the user asks'],
  ['grok: deny allow double-quote only', G, "/handoff-guard\\.mjs['\"]?\\s+resume-here/", '/handoff-guard\\.mjs"?\\s+resume-here/'],
  // C: the visible hand-off notice + the "continue here" escape hatch
  ['grok: continue-here not recognised', G, '/^\\s*continue here\\b/i.test(v)', '/^never_match$/i.test(v)'],
  ['grok: hand-off notice loses escape hatch', G, 'Carry on there, or type: continue here', 'Carry on there'],
  ['grok hooks: no UserPromptSubmit hook', 'grok-hooks.json', '"UserPromptSubmit"', '"UserPromptSubmitZ"'],
  ['grok: continue-here only under a known field', G, "Object.values(data).filter((v) => typeof v === 'string')", '[]'],
  // gaps 88 + 89 (the two-tab retest, 2026-10-30)
  ['grok: wrapped step tail ends the Steps list', G, "if (items.length && t && /^\\s/.test(line)) { items[items.length - 1] += ' ' + t; continue; }", ''],
  ['grok: hand-back notice says newer chat', G, "t?.kind === 'handback' ? 'handed back to the chat that started it' : 'handed off to a newer chat'", "'handed off to a newer chat'"],
  ['grok: continue-here does not tell the model', G, "owe(cwd, data.session_id, 'resumed');\n      return;", 'return;'],
  ['grok: the claim lock is not exclusive', G, "fs.closeSync(fs.openSync(lock, 'wx'));", "fs.closeSync(fs.openSync(lock, 'w'));"],
  ['grok: a dead call\'s claim lock never clears', G, 'if (Date.now() - fs.statSync(lock).mtimeMs > CLAIM_STALE_MS) fs.unlinkSync(lock);', 'void 0;'],
  ['grok: the claim lock is never released', G, 'try { fs.unlinkSync(lock); } catch { /* released */ }', 'void 0;'],
  ['grok: stale tool-ran marker survives a new prompt', G, 'claimTurnTool(cwd, data.session_id); // new turn', 'void 0; // new turn'],
  // D: the Grok Stop recap gate
  ['grok: stop recap gate off', G, 'if (GROK && toolRan && !data.stop_hook_active && !hasHandoff(text)) {', 'if (false) {'],
  ['grok: stop ignores whether a tool ran', G, 'const toolRan = GROK ? claimTurnTool(cwd, data.session_id) : false;', 'const toolRan = false;'],
  ['grok: stop once-guard removed', G, 'toolRan && !data.stop_hook_active && !hasHandoff(text)', 'toolRan && !hasHandoff(text)'],
  // E: hand-back on resume
  ['grok: resume hands no work back', G, "writeJson(takeoverPath(cwd, by), { by: sid, at: new Date().toISOString(), kind: 'handback' });", ''],
  // 2026-11-01 Codex live test: a reopen (resume) must keep the mark; the recap gate must neither demand a memory step nor gate a read-only task
  ['codex: resume lifts the mark', G, 'if (CODEX) { // a Codex chat reopened from history', 'if (false) { // a Codex chat reopened from history'],
  ['codex: read-only task still gated', G, 'if (changed !== null && changed.size === 0) return whereOnly();', ''],
  ['codex: memory step demanded again', G, '    if (docsStep) return whereOnly();', '    if (docsStep && memoryStep) return whereOnly();'],
  // 2026-11-01 closing run: the main checkout is never clean (a watcher rewrites 92 tracked JSONs), so the Codex gate counts only files changed since the chat began
  ['codex: dirty-at-start files still gate', G, '    if (ignore.has(file)) continue;', ''],
  ['codex: start snapshot never written', G, 'if (CODEX) snapshotDirty(cwd, data.session_id);', ''],
  ['codex: snapshot not kept alive at turn end', G, 'if (CODEX) touchStart(cwd, data.session_id);', ''],
  ['non-ASCII paths left quoted', G, "['-c', 'core.quotePath=false', ...args]", 'args'],
  ['docs-step regex ignores a non-ASCII doc name', G, '(/[\\p{L}\\p{N}_./\\\\-]{1,256}\\.(?:md|mdx|txt)\\b/iu.test(t)', '(/[\\w./\\\\-]{1,256}\\.(?:md|mdx|txt)\\b/i.test(t)'],
  ['claim regex ignores a non-ASCII doc name', G, '.match(/[\\p{L}\\p{N}_./\\\\-]{1,256}\\.(?:md|mdx|txt)/giu)', '.match(/[\\w./\\\\-]{1,256}\\.(?:md|mdx|txt)/gi)'],
  // 2026-11-04: the snippets end the recap with the Southlodge sign-off; the parser must never save it as data
  ['sign-off mark kept in the parsed recap', G, "recapOf(text).split('\\n').map(unmark).join('\\n')", 'recapOf(text)'],
  ['sign-off strip ignores the two-space gap', G, 's.endsWith(`  ${m}`)', 's.endsWith(m)'],
  ['sign-off strip misses a CRLF line', G, 'const s = line.trimEnd();', 'const s = line;'],
  ['sign-off strip misses the emoji form', G, '[SIGN_OFF, SIGN_OFF_EMOJI].find(', '[SIGN_OFF].find('],
  // The Where section and its check. Each is killed by a named case among the "where", "where gate", "where safety" and
  // "completion gate" tests. The check runs in complete-check, so the first group is about where it sits.
  ['the Where check runs on the re-issue too, not once (where)', G, 'const whereIssue = checked ? whereIssueOf(recap, p || {}) : null;', 'const whereIssue = hasHandoff(recap) ? whereIssueOf(recap, p || {}) : null;'],
  ['a reply below 100% skips the Where check (where)', G, 'if (!p || p.pct < 100) return whereOnly();', 'if (!p || p.pct < 100) return;'],
  ['a 100% reply with both steps skips the Where check (where)', G, 'if (docsStep && memoryStep) return whereOnly();', 'if (docsStep && memoryStep) return;'],
  ['codex: a ticked docs step skips the Where check (where)', G, '    if (docsStep) return whereOnly();', '    if (docsStep) return;'],
  ['codex: a read-only task skips the Where check (where)', G, 'if (changed !== null && changed.size === 0) return whereOnly();', 'if (changed !== null && changed.size === 0) return;'],
  ['the docs block drops the Where reason given on the same turn (where)', G, 'reason: whereText ? `${reason}\\n\\n${whereText}` : reason', 'reason'],
  ['a reply with nothing wrong is blocked with an empty reason (where)', G, '    if (!whereText) return;\n', "    if (!whereText) { out({ decision: 'block', reason: '' }); return; }\n"],
  ['the Where check moves to stop, which Claude Code runs in the background (where)', G, '  const toolRan = GROK ? claimTurnTool(cwd, data.session_id) : false;\n', '  const toolRan = GROK ? claimTurnTool(cwd, data.session_id) : false;\n  { const w = hasHandoff(text) ? whereIssueOf(text, parseProgress(text) || {}) : null; if (w) { out({ decision: \'block\', reason: whereReason(w) }); return; } }\n'],
  ['a commit ticked in a named folder is not looked for (where)', G, 'there = named.length ? whereChangedBy(data.last_assistant_message, shas) : null;', 'there = null;'],
  ['named folders count only when the chat\'s own folder is a checkout (where)', G, 'const changed = here || there ? new Set([...(here || []), ...(there || [])]) : null;', 'const changed = here ? new Set([...here, ...(there || [])]) : null;'],
  ['the files a named folder committed are not added in (where)', G, 'new Set([...(here || []), ...(there || [])])', 'new Set([...(here || [])])'],
  ['a doc edited but not committed in a named folder counts (where safety)', G, '  for (const folder of whereCheckouts(recap)) for (const sha of shas) {', '  for (const folder of whereCheckouts(recap)) for (const f of changedFiles(folder, []) || []) (files ||= new Set()).add(f);\n  for (const folder of whereCheckouts(recap)) for (const sha of shas) {'],
  ['the where command is renamed, so the rule files point at nothing (where)', G, 'notes, list, where: whereMode,', 'notes, list, \'where-section\': whereMode,'],
  ['the Where reason does not say which command to run (where)', G, 'const how = \'Run `node \' + SELF + \' where --dir <folder>` (repeat --dir per folder)', 'const how = \'Fix it'],
  ['"on GitHub" no longer needs the commit on the remote branch (where)', G, " && g(['merge-base', '--is-ancestor', 'HEAD', remote]).ok", ''],
  ['"on GitHub" reads main, not the branch of the same name (where)', G, "const remote = branch ? `refs/remotes/origin/${branch}` : '';", "const remote = branch ? 'refs/remotes/origin/main' : '';"],
  ['the commit is printed at a length that varies (where)', G, '.out.slice(0, WHERE_SHA_LEN)', '.out.slice(0, 7)'],
  ['the repo is named .git, not the checkout (where)', G, ".replace(/[\\\\/]?\\.git$/, '')", ''],
  ['a worktree is named for its own folder, not its repo (where)', G, '(common.ok ? common.out : top.out)', '(top.out)'],
  ['a folder in a reply can supply its own git.exe (where safety)', G, "spawnSync('git', ['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit', '-C', folder, ...args], { encoding: 'utf8', timeout,", "spawnSync('git', ['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit', ...args], { cwd: folder, encoding: 'utf8', timeout,", 'win32'],
  ["a git hook's GIT_DIR decides which repo is reported (where)", G, "windowsHide: true, env: whereGitEnv(), maxBuffer", "windowsHide: true, maxBuffer"],
  ['a UNC folder in a reply is looked in, sending credentials to its host (where safety)', G, "if (/^[\\\\/]{2}/.test(folder)) return false;", ''],
  ['a relative folder in a reply is looked in (where safety)', G, 'return path.isAbsolute(folder);', 'return true;'],
  ['the gate looks in a folder it should refuse (where safety)', G, 'const facts = whereFolderAllowed(folder) ? whereFacts(folder) : null;\n    if (facts?.unknown)', 'const facts = whereFacts(folder);\n    if (facts?.unknown)'],
  ['the commit search looks in a folder it should refuse (where safety)', G, '.map(whereFolderOf).filter(whereFolderAllowed)', '.map(whereFolderOf)'],
  ['the printed lines run past the Codex width (where)', G, 'while (chars.length > WHERE_MAX_COLS) {', 'while (false) {'],
  ['a wrapped folder is read only up to the wrap (where)', G, "i < entry.lines.length && entry.lines[i].startsWith('    ')", 'false'],
  ['the gate stops blocking a line that differs (where)', G, "if (at >= 0) return { kind: 'different'", "if (false) return { kind: 'different'"],
  ['the gate stops blocking extra typed lines (where)', G, 'if (typed.length > want.length)', 'if (false)'],
  ['the gate stops blocking a missing section (where)', G, "if (!section.none) return { kind: 'missing' };", ''],
  ['Where: none passes even when a commit is ticked (where)', G, "return tickedShas(recap, (p.steps || []).filter((s) => s.state === 'done')).length ? { kind: 'none-with-commit' } : null;", 'return null;'],
  ['the gate stops refusing too many folders (where)', G, "if (section.entries.length > WHERE_MAX_FOLDERS) return { kind: 'many' };", ''],
  ['the gate compares the pull-request clause (where)', G, "const typed = entry.lines.map((l) => (l.startsWith('  last commit ') ? withoutPullRequest(l) : l));", 'const typed = entry.lines;'],
  ['the end-of-turn check reaches the network (where)', G, "if (!facts) return { kind: 'different', typed: typed[0],", "if (facts) whereRefresh(folder, facts.branch);\n    if (!facts) return { kind: 'different', typed: typed[0],"],
  // No mutation for whereSectionOf's `if (!block) return undefined;`: every caller checks for a HANDOFF block first or
  // reads a missing section as an empty one, so changing what it returns changes nothing a test, or a user, could see.
  ['a named folder is read with git show, which can check a signature with its own program (where safety)', G, "['diff-tree', '--cc', '--no-commit-id', '--name-only', '-r', '--root', sha]", "['show', '--name-only', '--format=', sha]"],
  ['a named folder can run its own monitor program (where safety)', G, "'-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit',", "'-c', 'safe.bareRepository=explicit',"],
  ['a pointer or setting in a named folder is not looked at before git runs there (where safety)', G, "if (!whereHopMemo.get(folder)) return { ok: false, status: null, out: '', timedOut: false };", ''],
  ['a .git pointer to a network path is followed (where safety)', G, 'if (text === null || (target && whereNetPath(target))) return false;', 'if (text === null) return false;'],
  ['only the named folder is looked at, not the folders above it (where safety)', G, 'up = path.dirname(d);', 'return true;'],
  ['a level that is itself a repository folder is not looked at (where safety)', G, "if (fs.existsSync(path.join(d, 'HEAD')) && !whereGitDirAllowed(d)) return false;", ''],
  ['a commondir file naming a network path is followed (where safety)', G, 'if (pointer === null || whereNetPath(pointer)) return false;', 'if (pointer === null) return false;'],
  ["a linked worktree's shared settings are not found (where safety)", G, 'const common = pointer.trim() ? path.resolve(gitDir, pointer.trim()) : gitDir;', 'const common = gitDir;'],
  ['another repo can lend its objects to a named folder (where safety)', G, "if (whereHopText(path.join(common, 'objects', 'info', 'alternates'))?.trim() !== '') return false;", ''],
  ['a settings file can pull in another file (where safety)', G, "!/^include(if)?\\./i.test(nl < 0 ? item : item.slice(0, nl)) && ", ''],
  ['a setting can name a network path (where safety)', G, ' && !(nl >= 0 && whereNetPath(item.slice(nl + 1)))', ''],
  ['a settings file git cannot read counts as harmless (where safety)', G, 'return r.status === 0 && r.stdout.split(', 'return r.stdout.split('],
  ["a worktree's shared settings file is skipped (where safety)", G, 'return [gitDir, common].every((d) =>', 'return [gitDir].every((d) =>'],
  ["a worktree's own folder is skipped (where safety)", G, 'return [gitDir, common].every((d) =>', 'return [common].every((d) =>'],
  ['per-worktree settings are not looked at (where safety)', G, " && whereSettingsAllowed(path.join(d, 'config.worktree'))", ''],
  ['a bare repository in a named folder is read (where safety)', G, "'-c', 'safe.bareRepository=explicit', '-C', folder", "'-C', folder"],
  ['a hung folder is asked again for every command (where cost)', G, 'if (timedOut) whereHung.add(folder);', ''],
  ['a hung folder is not remembered when asked again (where cost)', G, "if (whereHung.has(folder)) return { ok: false, status: null, out: '', timedOut: true };", ''],
  ['the printing command keeps the short limit and gives up on a busy machine (where, busy machine)', G, 'function whereMode(rest) {\n  whereLocalMs = WHERE_PRINT_MS;\n', 'function whereMode(rest) {\n'],
  ['the end-of-chat check waits as long as the printing command (where cost)', G, 'let whereLocalMs = WHERE_GATE_MS;', 'let whereLocalMs = WHERE_PRINT_MS;'],
  ['every git step in a named folder keeps the short limit (where, busy machine)', G, 'timeout = whereLocalMs, raw = false)', 'timeout = WHERE_GATE_MS, raw = false)'],
  ['every git step in a named folder gets the long limit (where cost)', G, 'timeout = whereLocalMs, raw = false)', 'timeout = WHERE_PRINT_MS, raw = false)'],
  ['the settings screen takes the short limit so a busy machine reads as a refused folder (where, busy machine)', G, 'timeout: WHERE_PRINT_MS, windowsHide: true, env: {', 'timeout: whereLocalMs, windowsHide: true, env: {'],
  ['a miss on the short limit makes a real commit read as not found (where)', G, 'whereHung.clear();', ''],
  ['the commit lookups lose their own longer limit (where)', G, 'const WHERE_LOOKUP_MS = Math.max(8000, WHERE_GATE_MS);', 'const WHERE_LOOKUP_MS = WHERE_GATE_MS;'],
  ['the commit lookups get a tenth of their limit (where)', G, 'Math.max(8000, WHERE_GATE_MS)', 'Math.max(800, WHERE_GATE_MS)'],
  ['an endless end-of-chat limit is accepted (where seam)', G, 'Number.isFinite(v) && v > 0 ? v : 4000', 'v > 0 ? v : 4000'],
  ['a zero or negative end-of-chat limit is accepted (where seam)', G, 'Number.isFinite(v) && v > 0 ? v : 4000', 'Number.isFinite(v) ? v : 4000'],
  ['the end-of-chat limit is ten times too long (where cost)', G, 'v > 0 ? v : 4000;', 'v > 0 ? v : 40000;'],
  ['the printing command gives up as early as before (where, busy machine)', G, 'const WHERE_PRINT_MS = 15000;', 'const WHERE_PRINT_MS = 4000;'],
  ['which doc changed in a named folder takes the short limit (where)', G, "'--root', sha], WHERE_LOOKUP_MS)", "'--root', sha], whereLocalMs)"],
  ['is this a checkout takes the short limit so a named folder is dropped (where)', G, "'--is-inside-work-tree'], WHERE_LOOKUP_MS)", "'--is-inside-work-tree'], whereLocalMs)"],
  // An address written ext::command never reaches git: the address check in whereRefresh refuses every helper:: address
  // first, and removing that check is measured below. An address written ext://command is not caught by that check
  // and does reach git, where protocol.ext.allow=never alone stops git's remote-program helper starting (seen on git
  // 2.52). An earlier note here said no folder could reach the flag; the "address written ext://" test shows one can,
  // and it kills this mutation.
  ['a folder setting can start a remote program when where asks GitHub (where safety)', G, "const WHERE_NET_FLAGS = ['-c', 'protocol.ext.allow=never', '-c', `core.hooksPath=${os.devNull}`];", "const WHERE_NET_FLAGS = ['-c', `core.hooksPath=${os.devNull}`];"],
  ["a folder's hooks run when where updates its copy of the branch (where safety)", G, "const WHERE_NET_FLAGS = ['-c', 'protocol.ext.allow=never', '-c', `core.hooksPath=${os.devNull}`];", "const WHERE_NET_FLAGS = ['-c', 'protocol.ext.allow=never'];"],
  ["a tag with the branch's name changes the branch shown (where)", G, "g(['symbolic-ref', '-q', 'HEAD'])", "g(['symbolic-ref', '--short', '-q', 'HEAD'])"],
  ['an indented line after Where: none joins the entry before it (where)', G, '      cur = null;\n      if (/^Where:', '      if (/^Where:'],
  ['a failed look at GitHub still goes on to a fetch (where)', G, 'const fetched = ls.ok && whereGit(', 'const fetched = whereGit('],
  ['the fetch may start housekeeping in the folder (where safety)', G, "'--no-tags', '--no-auto-gc',", "'--no-tags',"],
  ['the fetch brings tags with it (where)', G, "'fetch', '--no-tags',", "'fetch',"],
  ['a word of letters a to f counts as a commit id (completion gate)', G, 'const SHA = /\\b(?=[0-9a-f]*\\d)[0-9a-f]{7,40}\\b/gi;', 'const SHA = /\\b[0-9a-f]{7,40}\\b/gi;'],
  ['six characters count as a commit id (completion gate)', G, '[0-9a-f]{7,40}\\b/gi;', '[0-9a-f]{6,40}\\b/gi;'],
  ['a committed line above the steps is not read (completion gate)', G, 'ticked.push(...(line.match(SHA) || []));', ';'],
  ['a named folder of up to 4000 characters is read (where safety)', G, 'folder.length > 400', 'folder.length > 4000'],
  ['the safety screen runs before every git command, not once per folder (where)', G, 'if (!whereHopMemo.has(folder)) whereHopMemo.set(folder, whereHopsAllowed(folder));', 'whereHopMemo.set(folder, whereHopsAllowed(folder));'],
  ['a wrapped line can end in a space, which the gate then reads as different (where)', G, "while (cut > 8 && chars[cut - 1] === ' ') cut--;", ''],
  ['a Windows internal path in a setting is not seen as a network path (where safety)', G, 'if (/[\\\\/]\\?\\?[\\\\/]/.test(t)) return true;', ''],
  ['a path with two leading slashes is not seen as a network path (where safety)', G, 'if (!scheme) return true;', ''],
  ['a settings entry that is a folder refuses the folder (where safety)', G, "['ENOENT', 'ENOTDIR', 'EISDIR']", "['ENOENT', 'ENOTDIR']"],
  ['the end-of-turn check can fetch a commit missing from a partial clone (where)', G, "  env.GIT_NO_LAZY_FETCH = '1';", '  //'],
  ['where does not ask GitHub first (where)', G, "const stale = facts.branch ? whereRefresh(facts.folder, facts.branch) : '';", "const stale = '';"],
  ['a branch gone from GitHub still reads as on GitHub (where)', G, "if (ls.status === 2) { whereGit(folder, [...WHERE_NET_FLAGS, 'update-ref', '-d', tracking]); return ''; }", "if (ls.status === 2) { return ''; }"],
  ['two folders in one checkout are listed twice (where)', G, 'if (seen.has(facts.folder)) continue;', ''],
  ['where prints more folders than the gate accepts (where)', G, 'if (seen.size >= WHERE_MAX_FOLDERS) {', 'if (false) {'],
  ['where prints nothing when there is no checkout and no folder was named (where)', G, "if (!lines.length && !left) lines.push('Where: none');", ''],
  ['a default branch gets a pull-request clause (where)', G, 'if (/^(main|master)$/.test(branch)) return ', 'if (false) return '],
  ['"none yet" is lost from the pull-request clause (where)', G, "/no pull requests? found/i.test(String(r.stderr || '')) ? 'none yet' : ''", "''"],
  ['an indented HANDOFF block reads as having no Where section (where)', G, 'return block.map((raw) => (raw.startsWith(indent) ? raw.slice(indent.length) : raw).trimEnd());', 'return block.map((raw) => raw.trimEnd());'],
  ['a pull-request clause is ignored on any Where line (where)', G, "(l.startsWith('  last commit ') ? withoutPullRequest(l) : l)", 'withoutPullRequest(l)'],
  ['a HANDOFF line in the prose hides the real, indented block (where)', G, '.test(l)).pop().match(', '.test(l))[0].match('],
  ['the pull-request lookup can run a gh.exe from the named folder (where safety)', G, "const gh = probe ? '' : resolveExeOnPath('gh');", "const gh = probe ? '' : 'gh';"],
  ['a branch name that starts with a dash is handed to the GitHub helper as one of its switches (where safety)', G, "if (branch.startsWith('-')) return ", 'if (false) return '],
  ['the printed lines may run to 80 columns, past the Codex width (where)', G, 'const WHERE_MAX_COLS = 76;', 'const WHERE_MAX_COLS = 80;'],
  ['the fetch goes into submodules (where safety)', G, "'--no-auto-gc', '--no-recurse-submodules', 'origin'", "'--no-auto-gc', 'origin'"],
  ['a folder name with a control character or a quote is not refused (where safety)', G, 'if (/[\\x00-\\x1f"<>|?*]/.test(folder)) return false;', ''],
  ['the commit search looks past the six folders a hand-off names (where)', G, '.slice(0, WHERE_MAX_FOLDERS).map(whereFolderOf)', '.map(whereFolderOf)'],
  ['the first Where line loses the word repo (where)', G, '`Where: repo ${f.repo}, folder ${f.folder}`', '`Where: ${f.repo}, folder ${f.folder}`'],
  ['a repo named "a, folder b" moves the start of the folder (where)', G, '/^Where: .*?, folder ((?:[A-Za-z]:)?[\\\\/].*)$/', '/^Where: .*?, folder (.+)$/'],
  ['a folder git could not answer for is compared anyway (where)', G, 'if (facts?.unknown) continue;', ''],
  ['the where mode reads a folder it should refuse (where safety)', G, 'const facts = whereFolderAllowed(dir) ? whereFacts(dir) : null;', 'const facts = whereFacts(dir);'],
  ['a long folder with a long branch prints as no branch (where)', G, "['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false',", "['-c', 'core.fsmonitor=false',", 'win32'],
  ['a HEAD git cannot read prints as no branch (where)', G, 'if (!sym.ok && sym.status !== 1) return { unknown: true };', ''],
  ['a rewritten address reaches a share at the fetch (where safety)', G, 'if (!urls.ok || urls.out.split(/\\r?\\n/).some(whereNetPath)) return `could not reach GitHub from ${folder}`;', ''],
  ["a program named in the folder's own settings runs when where asks GitHub (where safety)", G, 'if (whereNetProgramsSet(folder, urls.out.split(/\\r?\\n/))) return', 'if (false) return'],
  ["a program in the user's own settings keeps where offline (where safety)", G, '.some((line) => /^(local|worktree)\\t/.test(line));', '.some((line) => /^\\w+\\t/.test(line));'],
  ['the ssh command in a folder setting is not looked for (where safety)', G, '(sshcommand|gitproxy|askpass)', '(gitproxy|askpass)'],
  ['the git:// proxy command in a folder setting is not looked for (where safety)', G, '(sshcommand|gitproxy|askpass)', '(sshcommand|askpass)'],
  ['the password prompt in a folder setting is not looked for (where safety)', G, '(sshcommand|gitproxy|askpass)', '(sshcommand|gitproxy)'],
  ['a credential helper in a folder setting is not looked for (where safety)', G, '|credential\\\\..*helper|', '|'],
  ['a URL-scoped credential helper in a folder setting is not looked for (where safety)', G, '|credential\\\\..*helper|', '|credential\\\\.helper|'],
  ['the other end\'s program in a folder setting is not looked for (where safety)', G, '\\\\.(uploadpack|vcs))$', '\\\\.(vcs))$'],
  ['a remote helper in a folder setting is not looked for (where safety)', G, '\\\\.(uploadpack|vcs))$', '\\\\.(uploadpack))$'],
  ['an address that names a remote helper is let through (where safety)', G, "  if (urls.some((url) => /^[A-Za-z0-9+.-]+::/.test(url))) return true;\n", ''],
  ['a file: address is not looked inside (where safety)', G, 'if (/^file$/i.test(scheme)) {', 'if (false) {'],
  ['an encoded file: address is not decoded first (where safety)', G, ".replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))", ''],
  ['a file: address with doubled slashes reads as local (where safety)', G, '[\\\\/](?![\\\\/])', '[\\\\/]'],
  ['a file: address with a drive letter is refused (where safety)', G, '[\\\\/]?[A-Za-z]:|', ''],
  ['a network path further along a value is not seen (where safety)', G, 't.matchAll(/[\\\\/]{2,}/g)', 't.matchAll(/^[\\\\/]{2,}/g)'],
  ['where exits 0 with a named folder left out (where)', G, 'if (left) process.exitCode = 1;', ''],
  // The Tests section: receipts, counts, code state, the gate, the note and the allow table.
  ['tests: a missing section is never reported (gate)', G, "if (receipts.length) return { kind: 'missing' };", ''],
  ['tests: code named but no tests ran is not reported (gate)', G, "? { kind: 'missing-none' } : null;", '? null : null;'],
  ['tests: a typed section that differs is accepted (gate)', G, "if (t !== w) return { kind: 'different'", "if (false) return { kind: 'different'"],
  ['tests: a shorter typed section is accepted (gate)', G, 'for (let i = 0; i < Math.max(typed.length, want.length); i++) {', 'for (let i = 0; i < typed.length; i++) {'],
  ['tests: the gate checks on pass 2 too (gate)', G, 'const checked = !data.stop_hook_active && hasHandoff(recap)', 'const checked = hasHandoff(recap)'],
  ['tests: a typed line past 76 columns is not cut (lines)', G, 'return (cps.length > TESTS_MAX_COLS ?', 'return (false ?'],
  ['tests: the section may run past 5 lines (lines)', G, 'const room = TESTS_MAX_LINES - 1 - tail.length;', 'const room = 99;'],
  ['tests: a run with no summary shows 0 of 0 (lines)', G, ': `count unknown${r.load_failed', ': `0 of 0 passed${r.load_failed'],
  ['tests: built this job ignores uncommitted baselines (lines)', G, 'r.code && Object.keys(r.code.overlay).length === 0);', 'r.code);'],
  ['tests: built this job never says no new tests (lines)', G, "d === 0 ? 'no new tests' :", "d === 0 ? '+0 tests' :"],
  ['tests: one new test is called tests (lines)', G, "Math.abs(d) === 1 ? '' : 's'", "false ? '' : 's'"],
  ['tests: failed names are dropped (lines)', G, 'if (first) parts.push(`first failed: ${first}`);', 'if (false) parts.push(`first failed: ${first}`);'],
  ['tests: a stopped run does not say so (lines)', G, "if (r.timed_out) parts.push('stopped at the time limit');", ''],
  ['tests: changed files do not read as changed (state)', G, "if (cur !== h) return 'changed';", ''],
  ['tests: a new uncommitted file does not read as changed (state)', G, "!Object.hasOwn(code.overlay, n))) return 'changed';\n  if (now.head", "!Object.hasOwn(code.overlay, n))) return 'same';\n  if (now.head"],
  ['tests: a moved head is trusted as the same code (state)', G, "&& !Object.hasOwn(code.overlay, n))) return 'changed';\n  }", "&& !Object.hasOwn(code.overlay, n))) return 'same';\n  }"],
  ['tests: uncommitted work reads as the same code (state)', G, "return Object.keys(now.overlay).length ? 'uncommitted' : 'same';", "return 'same';"],
  ['tests: the start of a run is always trusted (state)', G, 'if (!ok(end) || end.head !== start.head) return start;', 'return end;'],
  ['tests: the report is trusted whatever the guard (breaks)', G, "=== rep.guardSha256 ? ', on this code' : ', code changed since'", "=== rep.guardSha256 ? ', on this code' : ', on this code'"],
  ['tests: a survivor list that does not add up is believed (breaks)', G, 'rep.killed + surv.length !== rep.total) still', 'false) still'],
  ['tests: an explained survivor is still listed (breaks)', G, 'surv.filter((s) => !(s && s.explained === true))', 'surv.filter(() => true)'],
  ['tests: a report that kills more than it has is accepted (breaks)', G, 'rep.killed >= 0 && rep.killed <= rep.total) return', 'rep.killed >= 0) return'],
  ['tests: a failing command exits 0 (test)', G, 'code === 0 ? 0 : code > 0 && code < 256 ? code : 1;', '0;'],
  ['tests: a missing session id is accepted (test)', G, "if (!sid) return refuse('no session id", "if (false) return refuse('no session id"],
  ['tests: a refused command still runs (test)', G, 'if (why) return refuse(', 'if (false) return refuse('],
  ['tests: the command runs through a shell (test)', G, 'stdio: [\'ignore\', \'pipe\', \'pipe\'], shell: false', 'stdio: [\'ignore\', \'pipe\', \'pipe\'], shell: true'],
  ['tests: a command with a space in a word is accepted (test)', G, 'words.some((w) => !w || /\\s/.test(w))', 'words.some((w) => !w)'],
  ['tests: the child keeps the node test context (test)', G, 'delete env.NODE_TEST_CONTEXT;', ''],
  ['tests: shell characters are allowed in a command (allow)', G, 'const VERIFY_BAD_CHARS_RE = /[;&|`$<>', 'const VERIFY_BAD_CHARS_RE = /[`$<>'],
  ['tests: a path may leave the folder (allow)', G, "t.split(/[\\\\/]/).includes('..');", 'false;'],
  ['tests: npm run env is allowed (allow)', G, "new Set(['env'])", 'new Set([])'],
  ['tests: any tool flag is allowed (allow)', G, "'--verbose']); // by flag NAME", "'--verbose', '--require']); // by flag NAME"],
  ['tests: the note drops the test lines (note)', G, 'lines: testsLines(receipts),', 'lines: [],'],
  ['tests: the note keeps every run (note)', G, 'receipts.slice(-5).map', 'receipts.slice(-50).map'],
  ['tests: the session id may come from a guess (session)', G, "HOST === 'claude' ? process.env.CLAUDE_CODE_SESSION_ID", "HOST ? process.env.CLAUDE_CODE_SESSION_ID"],
  ["tests: a script's own words after its path are read as node flags (allow)", G, 'const nodeOwnWords = isScriptPath(rest[0]) ? [] : rest;', 'const nodeOwnWords = rest;'],
  ['complete-check: a spaces-only edit counts as a real edit (the whitespace options are dropped)', G, "lines([...args, '--ignore-all-space', '--ignore-blank-lines', '--numstat', '--no-renames'])", "lines([...args, '--numstat', '--no-renames'])"],
    ];

// --list: load this file and check that every `from` matches its file exactly once, without running the tests.
// The kit's own test suite runs it (handoff-guard.test.mjs), so a list that cannot load, or has drifted from
// the guard, fails the tests. (2026-10-31: a from-string with an unescaped quote shipped in #1937 and the list
// did not parse; the only "check" that had passed ran a copy of the array, never this file.)
function checkList(verbose) {
  let bad = 0;
  for (const [name, file, from] of mutations) {
    const n = fs.readFileSync(path.join(kit, file), 'utf8').split(from).length - 1;
    if (n !== 1) bad++;
    if (verbose || n !== 1) console.log(`${n === 1 ? 'ok      ' : 'BAD     '} ${name} (${file}) matches=${n}`);
  }
  console.log(`${mutations.length - bad}/${mutations.length} mutations match their file exactly once`);
  return bad;
}
if (LIST) process.exit(checkList(true) ? 1 : 0);

const tmpOf = (dir) => `${dir}-tmp`;
function copyKit() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mut-'));
  fs.mkdirSync(tmpOf(dir));
  fs.cpSync(kit, dir, { recursive: true });
  return dir;
}
// One run of the three test files in a copy. With stopAtFailure, the run is stopped at the first test that fails: one
// failing test is all a kill needs, and the Where tests make a full run take minutes. The TAP reporter prints a line
// `not ok <n> - <title>` for each failing test (indented for a subtest, whose parent then fails too); a TODO or SKIP
// line does not fail a run, so it does not count. A run that exits non-zero with no such line (a test file that
// would not load) is a failure too. The baseline and the mutants run the same way, so a reporter this misreads as
// failing would fail the baseline first, and stop the measuring before it starts.
// HANDOFF_KIT_MUTATION_RUN=1 tells the kit's own list-integrity test (handoff-guard.test.mjs) to skip: every copy
// below is deliberately mutated, so that test would fail in all of them and "kill" every mutant for free. The real
// list is checked once, here, before the baseline instead.
const LIMIT_MS = Number(process.env.HANDOFF_KIT_MUTATION_LIMIT_MS) || 30 * 60_000;
const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
// Each run still going, by its copy. Ctrl-C reaches only this script on Linux and macOS, because each run has its own
// process group, so on a stop signal this stops every run and removes its copy before it exits.
const live = new Map();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  for (const [dir, child] of live) {
    if (process.platform === 'win32') spawnSync(TASKKILL, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    for (const d of [dir, tmpOf(dir)]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* left for the temp folder's own clean-up */ }
  }
  console.log(`stopped by ${signal}: ${live.size} run(s) stopped and their copies removed`);
  process.exit(130);
});
function runTests(dir, stopAtFailure) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', ...TESTS.map((t) => path.join(dir, t))], {
      // Its own temp folder beside the copy (never inside it: the copy may hold a .git pointer that git would find
      // from a test folder below it). A run stopped at its first failure skips the tests' own clean-up, so removing
      // this folder with the copy is what keeps a long run from filling the disk.
      env: { ...process.env, HANDOFF_KIT_MUTATION_RUN: '1', TMPDIR: tmpOf(dir), TEMP: tmpOf(dir), TMP: tmpOf(dir) },
      windowsHide: true,
      detached: process.platform !== 'win32', // its own process group, so a stop reaches the test files it started
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    live.set(dir, child);
    let failure = null, stopped = false, limited = false, rest = '', tail = '';
    // The whole tree: each test file runs as a child of the runner, and the tests start git and the guard.
    const stopTree = () => {
      stopped = true;
      if (process.platform === 'win32') spawn(TASKKILL, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).once('error', () => {});
      else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    };
    const limiter = setTimeout(() => { limited = true; stopTree(); }, LIMIT_MS);
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines) {
        if (failure || !/^\s*not ok \d+ /.test(line) || /#\s*(TODO|SKIP)\b/i.test(line)) continue;
        failure = line.trim().replace(/^not ok \d+ - /, '');
        if (stopAtFailure) stopTree();
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { tail = (tail + chunk).slice(-2000); });
    child.once('error', (error) => { failure ||= `the test runner did not start: ${error.message}`; });
    child.once('close', (status) => {
      clearTimeout(limiter);
      live.delete(dir);
      if (!failure && !stopped && status !== 0) failure = `the test runner exited ${status} with no test named${tail ? `: ${tail.trim().split('\n').pop()}` : ''}`;
      // Not rmSync: removing a copy while other runs go would hold them up. A copy left behind is harmless.
      Promise.all([dir, tmpOf(dir)].map((d) => fs.promises.rm(d, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}))).then(() => resolve({ failure, limited }));
    });
  });
}
if (checkList(false)) { console.log('the mutation list has drifted from the kit; fix it before measuring'); process.exit(3); }

// The baseline runs as many copies at once as the mutants will, so a test that fails only under that load stops the run
// here instead of counting later as a kill. It runs to the end: every test must pass.
const baseline = await Promise.all(Array.from({ length: JOBS }, () => runTests(copyKit(), false)));
const bad = baseline.find((r) => r.failure || r.limited);
if (bad) {
  console.log(`BASELINE FAILED: the unmutated kit does not pass its own tests, so no result below would mean anything.\n  ${bad.limited ? `it ran past the limit of ${LIMIT_MS / 1000} s` : bad.failure}`);
  process.exit(2);
}
console.log(`baseline  unmutated kit passes all three test files${JOBS > 1 ? ` (${JOBS} copies at once)` : ''}`);
const named = ONLY ? mutations.filter(([name]) => ONLY.some((part) => name.includes(part))) : mutations;
if (ONLY && named.length === 0) { console.log(`no mutation name contains ${ONLY.map((p) => `"${p}"`).join(' or ')}`); process.exit(1); }
const selected = SHARD ? named.filter((_, i) => i % Number(SHARD[2]) === Number(SHARD[1]) - 1) : named;
if (selected.length === 0) { console.log(`shard ${SHARD[1]}/${SHARD[2]} holds no mutation`); process.exit(1); }
let survived = 0, skipped = 0, next = 0;
const worker = async () => {
  while (next < selected.length) {
    const [name, file, from, to, only] = selected[next++];
    if (only && only !== process.platform) { skipped++; console.log(`SKIPPED   ${name}  <- measured on ${only} only: no test can see it here`); continue; }
    const src = fs.readFileSync(path.join(kit, file), 'utf8');
    if (!src.includes(from)) { console.log(`MISSING   ${name} (${file})`); survived++; continue; }
    const dir = copyKit();
    fs.writeFileSync(path.join(dir, file), src.replace(from, () => to)); // a function, so a `$` in `to` stays as written
    const r = await runTests(dir, true);
    // A run stopped by the time limit proves nothing either way, so it fails the run the way a survivor does.
    if (r.limited && !r.failure) { survived++; console.log(`TIMED OUT ${name}  <- the tests ran past ${LIMIT_MS / 1000} s`); continue; }
    if (!r.failure) survived++;
    console.log(r.failure ? `KILLED    ${name}  <- ${r.failure}` : `SURVIVED  ${name}`);
  }
};
await Promise.all(Array.from({ length: Math.min(JOBS, selected.length) }, worker));
console.log(`${selected.length - skipped - survived}/${selected.length - skipped} mutations killed${skipped ? ` (${skipped} skipped: measured on another system only)` : ''}${ONLY ? ` (--only ${ONLY.map((p) => `"${p}"`).join(',')}; the full run is the proof)` : ''}${SHARD ? ` (shard ${SHARD[1]}/${SHARD[2]}; all ${SHARD[2]} shards together are the full run)` : ''}`);
process.exit(survived ? 1 : 0);
