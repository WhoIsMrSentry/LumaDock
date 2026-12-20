'use strict';
// How risky is a tool call a coding agent asks permission for? Decides which button the island shows:
//   danger  destroys or publishes something, or runs code from the internet → must be held to allow
//   review  may be fine, but look at it first                               → a normal click, never in a batch
//   ok      reads, builds, tests, edits inside the project                  → may be allowed together with others
//
// The whole command is read (never a shortened copy), quotes are understood (`git commit -m "rm -rf"` is a
// message, not a delete), and nested shells, $(…) and pipes are followed. When something can't be read with
// confidence the answer is "review" or "danger", never "ok": "ok" is an allow-list, not "nothing bad found".
// `reason` is an i18n key under monitor.risk.*.
const os = require('node:os');
const path = require('node:path');

const RANK = { ok: 0, review: 1, danger: 2 };
const worst = (a, b) => (RANK[b.level] > RANK[a.level] ? b : a);
const OK = { level: 'ok', reason: '' };
const review = reason => ({ level: 'review', reason });
const danger = reason => ({ level: 'danger', reason });
const MAX_DEPTH = 6;

// ---------------------------------------------------------------- reading a command line

/** Split a command into simple commands: [{ words, pipedFrom, redirects }], plus the nested scripts in $(…) and `…`. */
function parse(command) {
  const src = String(command || '');
  const commands = [], nested = [];
  let words = [], word = '', open = false, redirects = [], piped = false;
  const endWord = () => { if (open) words.push(word); word = ''; open = false; };
  const endCommand = isPipe => {
    endWord();
    if (words.length || redirects.length) commands.push({ words, redirects, piped });
    words = []; redirects = []; piped = isPipe;
  };
  // The text of a $( … ) starting after the bracket; returns the index of the closing bracket.
  const readParens = from => {
    let depth = 1, i = from, quote = '';
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) { if (c === '\\' && quote === '"') i++; else if (c === quote) quote = ''; continue; }
      if (c === '\\') { i++; continue; }
      if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    nested.push(src.slice(from, i));
    return i;
  };
  const readTicks = from => {
    let i = from;
    while (i < src.length && src[i] !== '`') i += src[i] === '\\' ? 2 : 1;
    nested.push(src.slice(from, i));
    return i;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "'") { open = true; const end = src.indexOf("'", i + 1); word += src.slice(i + 1, end < 0 ? src.length : end); i = end < 0 ? src.length : end; continue; }
    if (c === '"') {
      open = true;
      for (i++; i < src.length && src[i] !== '"'; i++) {
        if (src[i] === '\\' && /["\\$`\n]/.test(src[i + 1] || '')) { i++; word += src[i]; }
        else if (src[i] === '$' && src[i + 1] === '(') { i = readParens(i + 2); word += '$()'; }
        else if (src[i] === '`') { i = readTicks(i + 1); word += '$()'; }
        else word += src[i];
      }
      continue;
    }
    if (c === '\\') {
      // A Windows path keeps its backslashes; before anything else it escapes the next character.
      if (src[i + 1] === '\n') { i++; continue; }
      open = true;
      if (/[A-Za-z0-9_.]/.test(src[i + 1] || '')) word += '\\'; else { i++; word += src[i] ?? ''; }
      continue;
    }
    if (c === '$' && src[i + 1] === '(') { open = true; i = readParens(i + 2); word += '$()'; continue; }
    if (c === '`') { open = true; i = readTicks(i + 1); word += '$()'; continue; }
    if ((c === '<' || c === '>') && src[i + 1] === '(') { open = true; i = readParens(i + 2); word += '$()'; continue; }
    if (c === '#' && !open) { while (i < src.length && src[i] !== '\n') i++; i--; continue; }
    if (c === '\n' || c === ';') { endCommand(false); continue; }
    if (c === '&') {
      if (src[i + 1] === '>') { endWord(); i++; redirects.push(readTarget()); continue; }
      if (src[i + 1] === '&') i++;
      endCommand(false); continue;
    }
    if (c === '|') { if (src[i + 1] === '|') { i++; endCommand(false); } else { if (src[i + 1] === '&') i++; endCommand(true); } continue; }
    if (c === '(' || c === ')') { endCommand(false); continue; }
    if (c === '>') {
      if (/^\d$/.test(word)) { word = ''; open = false; }
      endWord();
      if (src[i + 1] === '>' || src[i + 1] === '|') i++;
      redirects.push(readTarget()); continue;
    }
    if (c === '<') {
      endWord();
      if (src.startsWith('<<<', i)) { i += 2; nested.push(readTarget()); }                 // bash <<< "script"
      else if (src[i + 1] === '<') { nested.push(src.slice(i + 2)); i = src.length; }        // here-doc: the rest is read as a script too
      continue;
    }
    if (!open && ((c === '{' && src[i + 1] !== '}') || c === '}')) { endCommand(false); continue; } // { rm x; }, & {Remove-Item x}
    if (/\s/.test(c)) { endWord(); continue; }
    open = true; word += c;

    // The file after > ; `>&2` and `2>&1` are not files.
    function readTarget() {
      let j = i + 1;
      while (src[j] === ' ' || src[j] === '\t') j++;
      if (src[j] === '&') { while (j < src.length && !/[\s;|]/.test(src[j])) j++; i = j - 1; return ''; }
      const quote = src[j] === '"' || src[j] === "'" ? src[j++] : '';
      const from = j;
      while (j < src.length && (quote ? src[j] !== quote : !/[\s;|&<>()]/.test(src[j]))) j++;
      i = quote ? j : j - 1;
      return src.slice(from, j);
    }
  }
  endCommand(false);
  return { commands, nested };
}

const programName = word => String(word || '').split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1|com)$/, '');
/** Letters of the short flags (-rf → r, f) and the long flags as written. */
function flagsOf(args) {
  const short = new Set(), long = new Set();
  for (const a of args) {
    if (a === '--') break;
    if (/^--/.test(a)) long.add(a.slice(2).split('=')[0].toLowerCase());
    else if (/^-[^-]/.test(a)) for (const ch of a.slice(1)) short.add(ch);
  }
  return { short, long, has: (s, ...l) => [...s].some(ch => short.has(ch)) || l.some(x => long.has(x)) };
}

// ---------------------------------------------------------------- rules

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'powershell', 'pwsh', 'cmd']);
const INTERPRETERS = new Set([...SHELLS, 'python', 'python3', 'py', 'node', 'deno', 'bun', 'ruby', 'perl', 'php', 'iex', 'invoke-expression']);
const DOWNLOADERS = new Set(['curl', 'wget', 'iwr', 'irm', 'invoke-webrequest', 'invoke-restmethod', 'fetch']);
// Programs that run the command given after them.
const TRUSTED_FOLDER = /^(\/usr(\/local)?)?\/s?bin\/|(^|[\\/])node_modules[\\/]\.bin[\\/]|^[a-z]:[\\/](windows|program files)/i;
// Setting one of these before a harmless program makes it run something else.
const HIJACK_ENV = /^(PATH|PATHEXT|LD_\w+|DYLD_\w+|NODE_OPTIONS|NODE_PATH|BASH_ENV|ENV|IFS|PYTHON\w*|GIT_\w+|PAGER|EDITOR|PROMPT_COMMAND)=/i;
const WRAPPERS = new Set(['sudo', 'doas', 'env', 'nohup', 'time', 'command', 'exec', 'xargs', 'nice', 'stdbuf', 'timeout', 'winpty', 'then', 'do', 'else', 'if', 'while', '!', '{', '&', 'call', 'start']);
const SQL_DANGER = /\b(drop\s+(table|database|schema|index|view|user|role)|truncate\s+(table\s+)?\w|delete\s+from\s+[^\s;]+\s*(;|$|"|'))/i;
const SECRET_PATH = /(^|[\\/])(\.ssh|\.gnupg|\.aws|\.azure|\.kube)([\\/]|$)|(^|[\\/])(id_(rsa|ed25519|ecdsa)|\.env(\.[\w-]+)?|\.npmrc|\.netrc|\.pypirc|credentials(\.json)?|\.credentials\.json)$/i;
// Files that decide what runs later: changing them is never "just an edit".
const SENSITIVE_EDIT = /(^|[\\/])(\.git|\.claude|\.codex|\.cursor|\.gemini|\.husky|\.vscode|\.github[\\/]workflows)([\\/]|$)|(^|[\\/])(package\.json|\.mcp\.json|\.bashrc|\.zshrc|\.profile|\.gitconfig|Makefile)$/i;

function gitRisk(args) {
  // `git -C dir -c a=b push` → the subcommand is the first word that is not one of git's own options
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(args[i]) ? 2 : 1;
  const sub = args[i], rest = args.slice(i + 1), f = flagsOf(rest), plain = rest.filter(a => !a.startsWith('-'));
  if (args.slice(0, i).some(a => a === '-c' || a.startsWith('--exec-path'))) return worst(review('unknown'), gitRisk(args.slice(i))); // -c can set a pager or alias that runs code
  switch (sub) {
    case 'push':
      if (f.has('f', 'force', 'force-with-lease', 'force-if-includes', 'mirror') || plain.slice(1).some(a => a.startsWith('+'))) return danger('gitForce');
      if (f.has('d', 'delete', 'prune') || plain.slice(1).some(a => a.startsWith(':'))) return danger('gitDelete');
      return review('publishes');
    case 'reset': return f.long.has('hard') || f.long.has('merge') ? danger('gitDiscard') : review('changesHistory');
    case 'clean': return f.has('n', 'dry-run') && !f.has('f', 'force') ? OK : danger('gitDiscard');
    case 'checkout': case 'switch':
      if (f.has('f', 'force', 'discard-changes') || rest.includes('--') || plain.includes('.')) return danger('gitDiscard');
      return review('changesFiles');
    case 'restore': return f.has('S', 'staged') && !f.has('W', 'worktree') ? review('changesFiles') : danger('gitDiscard');
    case 'branch': case 'tag':
      if (f.short.has('D') || f.has('d', 'delete')) return danger('gitDelete');
      return plain.length ? review('changesHistory') : OK;
    case 'stash': return ['drop', 'clear'].includes(plain[0]) ? danger('gitDiscard') : ['list', 'show'].includes(plain[0]) ? OK : review('changesFiles');
    case 'reflog': return ['expire', 'delete'].includes(plain[0]) ? danger('gitDelete') : OK;
    case 'filter-branch': case 'filter-repo': return danger('gitForce');
    case 'update-ref': return danger('gitDelete');
    case 'gc': return f.long.has('prune') ? danger('gitDelete') : review('changesHistory');
    case 'worktree': return plain[0] === 'remove' || plain[0] === 'prune' ? danger('gitDelete') : plain[0] === 'list' ? OK : review('changesFiles');
    case 'remote': return !plain.length || plain[0] === 'get-url' || plain[0] === 'show' ? OK : review('changesHistory');
    case 'status': case 'log': case 'diff': case 'show': case 'blame': case 'rev-parse': case 'ls-files': case 'shortlog':
    case 'describe': case 'grep': case 'cat-file': case 'rev-list': case 'merge-base': return OK;
    case 'add': case 'commit': case 'fetch': return f.has('', 'amend', 'no-verify') ? review('changesHistory') : OK;
    default: return review('unknown');
  }
}

const READERS = new Set(['ls', 'dir', 'cat', 'type', 'head', 'tail', 'less', 'more', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'wc', 'sort', 'uniq', 'cut', 'tr',
  'pwd', 'cd', 'echo', 'printf', 'which', 'where', 'whoami', 'date', 'file', 'stat', 'du', 'df', 'tree', 'basename', 'dirname', 'realpath', 'diff', 'cmp', 'jq',
  'true', 'false', 'test', '[', 'sleep', 'uname', 'hostname', 'get-childitem', 'get-content', 'select-string', 'get-location', 'test-path', 'write-output', 'write-host',
  'tsc', 'eslint', 'jest', 'vitest', 'mocha', 'pytest', 'mypy', 'ruff', 'fi', 'done', 'esac']);

/** Risk of one simple command (its program and arguments). `depth` guards nested shells. */
function commandRisk({ words, redirects, piped }, previous, depth) {
  let risk = OK;
  for (const target of redirects) {
    if (!target || /^(\/dev\/(null|stdout|stderr|tty)|nul|\$null)$/i.test(target)) continue;
    risk = worst(risk, /^\/dev\//.test(target) ? danger('disk') : SENSITIVE_EDIT.test(target) || SECRET_PATH.test(target) ? danger('sensitiveFile') : review('changesFiles'));
  }
  let i = 0, wrapper = '';
  while (i < words.length) {
    const name = programName(words[i]);
    if (/^\w+=/.test(words[i])) { if (HIJACK_ENV.test(words[i])) risk = worst(risk, review('unknown')); i++; continue; } // FOO=bar cmd
    if (!WRAPPERS.has(name)) break;
    wrapper = name;
    if (name === 'sudo' || name === 'doas') risk = worst(risk, danger('admin'));
    i++;
    while (i < words.length && (words[i].startsWith('-') || /^(\d+[smhd]?|\{\}|%)$/.test(words[i]))) i++; // the wrapper's own options
  }
  if (i >= words.length) return wrapper === 'env' ? worst(risk, review('secrets')) : risk; // plain `env` prints every variable
  const raw = words[i], prog = programName(raw), args = words.slice(i + 1), lower = args.map(a => a.toLowerCase()), f = flagsOf(args);
  const is = (...names) => names.includes(prog);
  const add = r => { risk = worst(risk, r); };

  if (raw === '$()') add(danger('pipedCode'));          // runs whatever another command prints
  else if (raw.includes('$')) add(review('unknown'));  // $CMD …: what runs is not in the text
  if (/[\\/]/.test(raw) && !TRUSTED_FOLDER.test(raw)) add(review('runsScript')); // ./ls is not ls
  if (args.some(a => SECRET_PATH.test(a))) add(review('secrets'));

  // Code from the internet, or from anything else, straight into an interpreter.
  if (piped && INTERPRETERS.has(prog) && (!args.some(a => !a.startsWith('-') && a !== '-') || (SHELLS.has(prog) && f.short.has('s')))) add(DOWNLOADERS.has(previous) ? danger('remoteCode') : danger('pipedCode'));
  if (INTERPRETERS.has(prog) && args.some(a => a.includes('$()'))) add(danger('pipedCode')); // bash <(curl …), sh -c "$(curl …)"
  if (is('eval', 'iex', 'invoke-expression', 'source', '.')) add(danger('pipedCode'));

  if (SHELLS.has(prog)) {
    const ps = is('powershell', 'pwsh');
    if (ps && lower.some(a => /^-e(c|n[a-z]*)?$/.test(a))) return danger('pipedCode'); // base64: nobody can read it
    let at = lower.findIndex(a => (ps ? /^-c(om?m?a?n?d?)?$/ : /^-[a-z]*c$|^\/\/?[ck]$/).test(a));
    // `powershell "Remove-Item x"`: a first word that is no option is the command
    if (at < 0 && ps && !lower.some(a => /^-f/.test(a))) { const first = args.findIndex(a => !a.startsWith('-')); if (first >= 0 && !/\.ps1$/i.test(args[first])) at = first - 1; }
    if (at >= 0 || (ps && at === -1 && args.length && !args[0].startsWith('-') && !/\.ps1$/i.test(args[0]))) return worst(risk, assessCommand(args.slice(at + 1).join(' '), depth + 1));
    add(review('runsScript')); return risk;
  }

  // Deleting and wiping
  if (is('rm', 'unlink', 'shred', 'srm')) add(prog === 'shred' || f.has('rRf', 'recursive', 'force', 'no-preserve-root') || args.some(a => /[*?]/.test(a)) ? danger('deletes') : review('deletesOne'));
  else if (is('rmdir', 'rd')) add(lower.includes('/s') || f.has('p') || prog === 'rd' ? danger('deletes') : review('deletesOne'));
  else if (is('del', 'erase')) add(danger('deletes'));
  else if (is('remove-item', 'ri', 'clear-content', 'clear-item')) add(lower.some(a => /^-(r|fo)/.test(a)) || args.some(a => /[*?]/.test(a)) ? danger('deletes') : review('deletesOne'));
  else if (is('find', 'fd')) {
    const ex = args.findIndex(a => /^-(exec|execdir|ok|okdir|x|X)$/.test(a) || a === '--exec');
    if (lower.includes('-delete')) add(danger('deletes'));
    if (lower.some(a => /^-f(print|ls)/.test(a))) add(review('changesFiles'));
    if (ex >= 0) add(worst(review('runsScript'), commandRisk({ words: args.slice(ex + 1), redirects: [], piped: false }, '', depth + 1)));
  } else if (/^mkfs/.test(prog) || is('dd', 'fdisk', 'diskpart', 'format', 'parted', 'wipefs', 'format-volume', 'clear-disk')) add(danger('disk'));
  else if (is('truncate')) add(danger('deletes'));

  // Git, packages, containers, cloud
  else if (is('git')) add(gitRisk(args));
  else if (is('gh', 'glab')) add(lower.some(a => ['delete', 'archive', 'merge', 'close'].includes(a)) ? danger('publishes') : lower.some(a => ['create', 'edit', 'comment', 'upload', 'api', 'run', 'secret'].includes(a)) ? review('publishes') : OK);
  else if (is('npm', 'pnpm', 'yarn', 'bun', 'cargo', 'gem', 'twine', 'poetry', 'dotnet', 'go')) {
    const sub = lower.find(a => !a.startsWith('-')) || '';
    if (['publish', 'unpublish', 'deprecate', 'yank', 'push', 'upload'].includes(sub)) add(danger('publishes'));
    else if (/^(run|run-script|exec|dlx|x)$/.test(sub) && (sub !== 'run' || is('go', 'cargo', 'dotnet', 'bun', 'poetry') || lower.some(a => /deploy|publish|release|clean|reset|drop|destroy|purge/.test(a)))) add(review('runsScript'));
    else if (['test', 't', 'run', 'ls', 'list', 'outdated', 'audit', 'build', 'check', 'clippy', 'fmt', 'vet', 'why', 'view', '-v', ''].includes(sub) && !(sub === 'audit' && lower.includes('fix'))) add(OK);
    else add(review('installs'));
  } else if (is('npx', 'bunx', 'uvx', 'pipx', 'pip', 'pip3', 'uv', 'apt', 'apt-get', 'brew', 'winget', 'choco', 'scoop', 'dnf', 'pacman')) {
    add(lower.some(a => /^(remove|uninstall|purge|autoremove)$/.test(a)) ? danger('uninstalls') : review('installs'));
  } else if (is('docker', 'podman', 'docker-compose')) add(lower.some(a => /^(prune|rm|rmi|down|kill|push)$/.test(a)) ? danger('containers') : lower.some(a => /^(ps|images|logs|inspect|version|info)$/.test(a)) ? OK : review('containers'));
  else if (is('kubectl', 'helm', 'terraform', 'tofu', 'pulumi', 'aws', 'gcloud', 'az', 'vercel', 'netlify', 'fly', 'flyctl', 'wrangler', 'firebase', 'heroku')) add(lower.some(a => /^(delete|destroy|apply|rm|rb|terminate.*|delete-.*|uninstall|drain|scale|deploy|--prod)$/.test(a)) ? danger('infrastructure') : review('infrastructure'));

  // The machine
  else if (is('shutdown', 'reboot', 'halt', 'poweroff', 'stop-computer', 'restart-computer')) add(danger('system'));
  else if (is('kill', 'killall', 'pkill', 'taskkill', 'stop-process')) add(review('stopsPrograms'));
  else if (is('chmod', 'chown', 'icacls', 'takeown')) add(f.has('R', 'recursive') || lower.includes('/t') || args.some(a => /^0?777$/.test(a)) ? danger('system') : review('changesFiles'));
  else if (is('reg', 'regedit', 'sc', 'schtasks', 'crontab', 'systemctl', 'launchctl', 'netsh', 'bcdedit', 'set-executionpolicy')) add(lower.some(a => /^(query|status|list|-l)$/.test(a)) ? OK : danger('system'));
  else if (is('psql', 'mysql', 'mariadb', 'sqlite3', 'mongosh', 'mongo', 'redis-cli', 'sqlcmd')) add(SQL_DANGER.test(args.join(' ') + ';') || /dropdatabase|flushall|flushdb|\.drop\(/i.test(args.join(' ')) ? danger('database') : review('database'));
  else if (is('dropdb')) add(danger('database'));

  // Files, network, programs
  else if (DOWNLOADERS.has(prog)) add(review('network'));
  else if (is('ssh', 'scp', 'rsync', 'sftp', 'nc', 'ncat', 'telnet')) add(is('rsync') && lower.some(a => a.startsWith('--delete')) ? danger('deletes') : review('network'));
  else if (is('mv', 'move', 'ren', 'rename', 'cp', 'copy', 'xcopy', 'robocopy', 'ln', 'tee', 'mkdir', 'md', 'touch', 'move-item', 'copy-item', 'new-item', 'set-content', 'add-content', 'out-file')) {
    add(is('robocopy') && lower.some(a => a === '/mir' || a === '/purge') ? danger('deletes') : is('mkdir', 'md', 'touch') ? OK : review('changesFiles'));
  } else if (is('sed')) add(f.has('i', 'in-place') ? review('changesFiles') : args.some(a => /\/[gipm0-9]*[ew]([\s;}]|$)|(^|[;\d$])\s*[ew]\s/.test(a)) ? review('runsScript') : OK); // s/…/…/e runs, w writes
  else if (is('awk', 'gawk')) add(/system\s*\(|getline|print[^}]*[>|]/.test(args.join(' ')) ? review('runsScript') : OK);
  else if (is('prettier')) add(f.has('w', 'write') ? review('changesFiles') : OK);
  else if (is('node')) add(f.long.has('test') || f.long.has('check') || f.has('v', 'version') ? OK : review('runsScript'));
  else if (is('python', 'python3', 'py')) {
    const m = args.indexOf('-m');
    add(m >= 0 && ['pytest', 'unittest', 'mypy', 'ruff', 'black'].includes(args[m + 1]) || f.has('V', 'version') ? OK : review('runsScript'));
  } else if (!READERS.has(prog)) add(review('unknown'));
  else if (f.long.has('fix') || f.long.has('pre') || (prog === 'sort' && f.has('o', 'output'))) add(review('changesFiles'));
  return risk;
}

/** Risk of a whole command line. */
function assessCommand(command, depth = 0) {
  const text = String(command || '').trim();
  if (!text) return review('unknown');
  if (depth > MAX_DEPTH) return danger('pipedCode');
  const { commands, nested } = parse(text);
  if (/:\s*\(\s*\)\s*\{.*:\s*\|\s*:/.test(text)) return danger('system'); // fork bomb
  let risk = OK, previous = '';
  for (const c of commands) {
    risk = worst(risk, commandRisk(c, c.piped ? previous : '', depth));
    previous = programName(c.words.find(w => !WRAPPERS.has(programName(w)) && !/^\w+=/.test(w)) || '');
  }
  // $(curl …) runs its output only when it is the command itself; its own content is judged either way.
  for (const inner of nested) risk = worst(risk, assessCommand(inner, depth + 1));
  return risk;
}

const COMMAND_TOOLS = /^(bash|powershell|shell|run_?command|run_shell_command|exec_command|local_shell|terminal)$/i;
const READ_TOOLS = new Set(['read', 'grep', 'glob', 'ls', 'notebookread', 'todowrite', 'read_file', 'read_many_files', 'list_directory', 'search_file_content']);
const EDIT_TOOLS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'write_file', 'replace', 'edit_file']);

/** Is `file` inside `dir` (after resolving ..)? Works for Windows and POSIX paths on any system. */
function insideFolder(file, dir) {
  if (!file || !dir) return false;
  const api = /^[a-z]:[\\/]|^\\\\/i.test(dir) ? path.win32 : path.posix;
  const rel = api.relative(api.resolve(dir), api.resolve(dir, file));
  return Boolean(rel) && !rel.startsWith('..') && !api.isAbsolute(rel);
}

/** Risk of a tool call, from a hook event ({ tool_name, tool_input, cwd }). */
function assessTool(event = {}) {
  const tool = String(event.tool_name || ''), name = tool.toLowerCase();
  const input = event.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
  if (COMMAND_TOOLS.test(name)) return assessCommand(Array.isArray(input.command) ? input.command.join(' ') : input.command);
  if (EDIT_TOOLS.has(name)) {
    const file = String(input.file_path || input.notebook_path || input.path || '');
    if (!file) return review('unknown');
    if (SECRET_PATH.test(file)) return danger('sensitiveFile');
    const wide = !event.cwd || path.resolve(event.cwd) === path.resolve(os.homedir()) || /^([a-z]:)?[\\/]?$/i.test(event.cwd); // home or a drive is no project
    if (wide || !insideFolder(file, event.cwd)) return review('outsideProject');
    return SENSITIVE_EDIT.test(file) ? review('sensitiveFile') : OK;
  }
  if (READ_TOOLS.has(name)) return SECRET_PATH.test(String(input.file_path || input.path || '')) ? review('secrets') : OK;
  if (name === 'webfetch' || name === 'websearch' || name === 'web_fetch') return review('network');
  if (name.startsWith('mcp__')) return review('mcp');
  return review('unknown');
}

module.exports = { assessTool, assessCommand, parse, insideFolder };
