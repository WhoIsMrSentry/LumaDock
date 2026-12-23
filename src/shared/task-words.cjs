'use strict';
// What a task of an AI is called in LumaDock: your own words, and in one line what came out of it.
//
// A coding agent also gets messages nobody typed: "a background task is done", "the user opened this file", reminders for
// the model. They arrive through the same door as yours, wrapped in tags. They are never shown as if you had said them.
const os = require('node:os');

// Two halves, so that your own <task-card> or <user-menu> in a question stays what it is: a piece of your page.
const MACHINE = '(?:system|user|task|agent|teammate|cross|side|ci|local|ide|environment|session|command|bash|hook|background)(?:[-_][a-z0-9]+)*[-_](?:reminder|notification|notice|event|caveat|stdout|stderr|input|message|contents|context|instructions?|file|selection|diagnostics|hook)';
const BLOCK = new RegExp(`<(${MACHINE})\\b[^>]*>[\\s\\S]*?(?:</\\1>|$)`, 'gi'); // (a stored text may be cut off in the middle: then up to its end)
const PICTURE = /\[(?:Image|Pasted image)\b[^\]]*\]?/gi, PASTE = /<\/?pasted_content\b[^>]*>|\[Pasted text[^\]]*\]/gi;
const NOT_YOU = /^(?:Caveat: The messages below|This session is being continued from|\[Request interrupted|# AGENTS\.md instructions)/i;
const flat = s => s.replace(/\s+/g, ' ').trim();

/** The message as you would say it. auto: nobody typed it. picture: it was only a picture. */
function taskTitle(text) {
  const all = String(text ?? ''), command = /<command-name>\s*([^<]+?)\s*<\/command-name>/i.exec(all), args = /<command-args>\s*([^<]*?)\s*<\/command-args>/i.exec(all);
  if (command) return { title: flat(`${command[1]} ${args?.[1] || ''}`).slice(0, 240), auto: false, picture: false };
  const rest = all.replace(BLOCK, ' ').trim(), yours = flat(rest.replace(PASTE, ' ').replace(PICTURE, ' ')), picture = !yours && /\[(?:Image|Pasted image)\b/i.test(rest);
  if (NOT_YOU.test(yours)) return { title: '', auto: true, picture: false };
  return { title: yours.slice(0, 240), auto: !yours && !picture && Boolean(all.trim()), picture };
}

/** The first sentence of the answer, without its formatting. */
function outcome(answer, most = 150) {
  const lines = String(answer ?? '').replace(/```[\s\S]*?(?:```|$)/g, '\n').split('\n')
    .map(l => flat(l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:#{1,6}|>|[-*•]|\d+[.)])\s+/, '').replace(/[*`]+/g, '')))
    .filter(l => /[\p{L}\p{N}]/u.test(l) && !/^\|/.test(l));
  const line = lines.find(l => /[.!?…]$/.test(l) || l.length > 40) || lines[0] || '';
  // A dot ends a sentence only when a new one starts after it (not in "v2.0" or "main.js").
  const end = /[.!?…](?=\s+["“(]?[\p{Lu}\p{N}])/u.exec(line), first = (end && end.index > 12 ? line.slice(0, end.index + 1) : line).replace(/[:;,]$/, '');
  return first.length > most ? first.slice(0, most - 1).replace(/\s+\S*$/, '') + '…' : first;
}

/** The name of the project. Agents often work in a copy of it (a worktree with a made-up name): that is still your project. */
function projectOf(cwd, home = os.homedir()) {
  const parts = String(cwd || '').split(/[\\/]+/).filter(Boolean), last = parts.at(-1) || '';
  const at = parts.findIndex((p, i) => p === 'worktrees' && /^\.(claude|codex|cursor|gemini)$/.test(parts[i - 1] || ''));
  if (at < 1 || at === parts.length - 1) return last;
  const inHome = parts.slice(0, at - 1).join('/').toLowerCase() === String(home).split(/[\\/]+/).filter(Boolean).join('/').toLowerCase();
  if (!inHome) return parts[at - 2] || last;                       // <project>/.claude/worktrees/<name>
  return parts[at - 1] === '.codex' ? last : parts[at + 1] || last; // ~/.codex/worktrees/<id>/<project>, ~/.cursor/worktrees/<project>/<id>
}

/** A task saved earlier, as it is shown today. null: nobody asked for it. */
function tidyTask(h) {
  if (!h || typeof h !== 'object') return null;
  const { title, auto, picture } = taskTitle(h.prompt);
  return auto || (!title && !picture) ? null : { ...h, prompt: title, picture: picture || undefined, project: h.cwd ? projectOf(h.cwd) || h.project : h.project };
}

module.exports = { taskTitle, outcome, projectOf, tidyTask };
