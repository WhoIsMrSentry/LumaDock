'use strict';
// Claude Code and Codex hooks → LumaDock traffic light.
// Claude Code posts each hook event to a small server on 127.0.0.1. Codex runs a tiny command (curl, part of
// Windows) that posts the same events there, tagged agent=codex. No browser or window reading needed.
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { questionFrom } = require('./ai-monitor-model.cjs');
const { nodeScriptCommand, detectScriptRunner } = require('./bundled-runtime.cjs');
const { t } = require('../shared/i18n.cjs');
const { mapHookEvent } = require('../ui/character/hook-map.js');
const { assessTool } = require('../shared/command-safety.cjs');
const { createUsageLog } = require('../shared/usage-log.cjs');
const { tidyNote } = require('../shared/agent-note.cjs');
const { taskTitle, outcome, projectOf, tidyTask } = require('../shared/task-words.cjs');
const { createAgentTools } = require('./agent-tools.cjs');
const { ALL_FACES, GESTURES, SECONDS } = require('./lumadock-mcp.cjs');

const PORT = Number(process.env.LUMADOCK_HOOK_PORT) || 47823;
const ROUTE = '/lumadock-hook';
const STATUS_ROUTE = '/lumadock-status';
const STATUS_SCRIPT = path.join(__dirname, 'lumadock-statusline.cjs');
const WAIT_ROUTE = '/lumadock-wait';
const REPLY_SCRIPT = path.join(__dirname, 'lumadock-reply.cjs');
const MCP_ROUTE = '/lumadock-mcp';
const MCP_SCRIPT = path.join(__dirname, 'lumadock-mcp.cjs');
const REPLY_WAIT_S = 1800; // how long an island answer can still wake Claude after it stopped
const VERSION = 5; // Bump when the installed hook config changes; older installs are upgraded on start.
const HOOK_URL = 'http://127.0.0.1:' + PORT + ROUTE + '?v=' + VERSION;
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest',
  'Notification', 'Stop', 'StopFailure', 'SubagentStart', 'SubagentStop', 'PreCompact', 'PostCompact', 'SessionEnd'];
// The terminal dialog stays usable while this hook waits; whoever answers first wins.
const PERMISSION_WAIT_S = 300;
const QUESTION_NOTIFICATIONS = new Set(['elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input']);
const RANK = { question: 4, error: 3, running: 2, done: 1, ready: 0 };
// The two coding agents LumaDock follows. Codex reads its hooks from ~/.codex/hooks.json (the same shape as Claude Code).
const AGENTS = {
  claude: { id: 'claudecode', name: 'Claude Code', short: 'Claude' },
  codex: { id: 'codex', name: 'Codex', short: 'Codex' },
  gemini: { id: 'gemini', name: 'Gemini CLI', short: 'Gemini' },
  cursor: { id: 'cursor', name: 'Cursor Agent', short: 'Cursor' }
};
const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop', 'SessionEnd'];
const GEMINI_EVENTS = ['SessionStart', 'UserPromptSubmit', 'BeforeTool', 'AfterTool', 'Stop', 'SessionEnd'];
const CURSOR_EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionEnd'];
const EVENT_ALIASES = {
  BeforeAgent: 'UserPromptSubmit',
  BeforeTool: 'PreToolUse',
  AfterTool: 'PostToolUse',
  AfterAgent: 'Stop',
  stop: 'Stop',
  beforeTool: 'PreToolUse',
  afterTool: 'PostToolUse'
};

function createHub(options = {}) {
  const userData = options.userData;
  const settingsFile = options.settingsFile || path.join(os.homedir(), '.claude', 'settings.json');
  const codexHome = options.codexHome || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const codexFile = path.join(codexHome, 'hooks.json');
  const geminiHome = options.geminiHome || path.join(os.homedir(), '.gemini');
  const geminiFile = path.join(geminiHome, 'settings.json');
  const cursorHome = options.cursorHome || path.join(os.homedir(), '.cursor');
  const cursorFile = path.join(cursorHome, 'hooks.json');
  const onChange = options.onChange || (() => {});
  const onFinish = options.onFinish || (() => {});
  const onTool = options.onTool || (() => {}); // an agent used "face" or "notify"
  // The pid a hook sends is a short-lived helper shell. Right away (while it still exists) we look up the
  // window that really runs Claude Code (Windows Terminal, VS Code, ...) and remember that one.
  const resolvePid = options.resolvePid || (pid => Promise.resolve(pid));
  function learnPid(s, pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0 || s.windowPid || s.resolving === pid) return;
    s.pid ||= pid; s.resolving = pid;
    resolvePid(pid).then(win => { if (win) { s.windowPid = win; s.pid = win; onChange(); } }).catch(() => {}).finally(() => { if (s.resolving === pid) s.resolving = null; });
  }
  const sessions = new Map();
  const waiting = new Map(); // session id → open PermissionRequest response
  let fxSeq = 0;
  function setCharacterFx(s, ev) {
    const mapped = mapHookEvent(ev);
    if (s && mapped) s.characterFx = { ...mapped, seq: ++fxSeq, at: Date.now() };
  }
  let server = null, listening = false, activePort = PORT, serverError = '', serverErrorKey = '', hooksCache = false, checkedAt = 0;
  const hookUrl = () => 'http://127.0.0.1:' + activePort + ROUTE + '?v=' + VERSION;
  let usage = { fiveHour: null, sevenDay: null, at: 0 };
  const changed = () => { checkedAt = 0; onChange(); };
  const setDetail = (s, key, params) => {
    s._detailKey = key || null;
    s._detailParams = params || null;
    s._errorType = '';
    s.detail = key ? t(key, params) : '';
  };
  const setErrorDetail = (s, type) => {
    s._detailKey = null;
    s._detailParams = null;
    s._errorType = String(type || '');
    s.detail = t('status.errorPrefix', { detail: errorLabel(s._errorType) });
  };
  const detailOf = s => (s._detailKey ? t(s._detailKey, s._detailParams) : s._errorType ? t('status.errorPrefix', { detail: errorLabel(s._errorType) }) : s.detail);
  // What your AI did, for the home page of the LumaDock app: the last 40 finished turns (kept on this PC only).
  const historyFile = userData ? path.join(userData, 'lumadock-history.json') : null;
  let history = [];
  try {
    history = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
    history = Array.isArray(history) ? history.map(tidyTask).filter(Boolean) : [];
  } catch {}
  function remember(s, result) {
    if (!historyFile || !s.prompt) return;
    if (s.id === 'lumadock-test' || (s.cwd && s.cwd.toLowerCase().includes('c:\\test'))) return; // never persist synthetic test scenes to real history
    const entry = { at: Date.now(), agent: s.agent || 'claude', name: (AGENTS[s.agent] || AGENTS.claude).name, project: s.project || '', cwd: s.cwd || '', prompt: s.prompt,
      result, files: (s.files || []).length, seconds: s.startedAt ? Math.round((Date.now() - s.startedAt) / 1000) : 0, session: s.id, said: result === 'error' ? '' : outcome(s.lastMessage) };
    // It went on by itself (a background task was done): still the same task of yours.
    const before = s.goesOn ? history.findIndex(h => h.session === s.id && h.prompt === s.prompt) : -1;
    if (before >= 0) { const [was] = history.splice(before, 1); entry.files += was.files || 0; entry.seconds += was.seconds || 0; entry.said ||= was.said; }
    if (s.tokens) entry.tokens = s.tokens;
    if (s.costUsd) entry.costUsd = s.costUsd;
    history.unshift(entry);
    history = history.slice(0, 40);
    try { fs.writeFileSync(historyFile + '.tmp', JSON.stringify(history)); fs.renameSync(historyFile + '.tmp', historyFile); } catch {}
  }

  // What Claude Code used, per day (src/shared/usage-log.cjs). It reports after every answer: written a moment later.
  const usageFile = userData ? path.join(userData, 'lumadock-usage.json') : null;
  let usageLater = null, usageDraft = null;
  function saveUsage() {
    clearTimeout(usageLater); usageLater = null; if (!usageDraft || !usageFile) return;
    try { fs.writeFileSync(usageFile + '.tmp', JSON.stringify(usageDraft)); fs.renameSync(usageFile + '.tmp', usageFile); usageDraft = null; } catch {}
  }
  const spending = createUsageLog({
    read: () => { try { return JSON.parse(fs.readFileSync(usageFile, 'utf8')); } catch { return null; } },
    write: data => { usageDraft = data; usageLater ||= setTimeout(saveUsage, 1500); usageLater.unref?.(); }
  });

  function token() {
    const file = path.join(userData, 'claude-code-hook-token');
    try { const saved = fs.readFileSync(file, 'utf8').trim(); if (/^[a-f0-9]{48}$/.test(saved)) return saved; } catch {}
    const fresh = randomBytes(24).toString('hex');
    fs.mkdirSync(userData, { recursive: true }); fs.writeFileSync(file, fresh, { mode: 0o600 });
    return fresh;
  }

  // ---- hook scripts ----
  // Claude Code runs our two scripts with its own shell, outside LumaDock. They are copied to userData so
  // their path never points into app.asar (unreadable for outside programs), a translocated or AppImage mount
  // (a new random path on every launch) or an install folder that an update replaces.
  let runner = options.scriptRunner || null;
  const scriptRunner = () => (runner ||= detectScriptRunner());
  const hookScriptsDir = () => path.join(userData, 'hooks');
  const installedScript = source => path.join(hookScriptsDir(), path.basename(source));
  function ensureHookScripts() {
    fs.mkdirSync(hookScriptsDir(), { recursive: true });
    for (const source of [REPLY_SCRIPT, STATUS_SCRIPT, MCP_SCRIPT]) {
      const target = installedScript(source);
      const content = fs.readFileSync(source, 'utf8');
      let current = null;
      try { current = fs.readFileSync(target, 'utf8'); } catch {}
      if (current !== content) {
        fs.writeFileSync(target + '.tmp', content, { mode: 0o644 });
        fs.renameSync(target + '.tmp', target);
      }
    }
  }
  const scriptCommand = source => nodeScriptCommand(installedScript(source), [token()], scriptRunner());

  // ---- "face" and "notify" (lumadock-mcp.cjs): one switch, for every agent that is connected ----
  const agentTools = createAgentTools({ script: () => installedScript(MCP_SCRIPT), runner: scriptRunner,
    files: { claude: options.claudeJsonFile || path.join(path.dirname(path.dirname(settingsFile)), '.claude.json'), codex: path.join(codexHome, 'config.toml'), gemini: geminiFile, cursor: path.join(cursorHome, 'mcp.json') } });
  const toolsFile = () => path.join(userData, 'agent-tools.json');
  let toolsOn = null;
  function toolsWanted() {
    if (toolsOn === null) try { toolsOn = JSON.parse(fs.readFileSync(toolsFile(), 'utf8')).on === true; } catch { toolsOn = agentTools.AGENTS.some(agentTools.mine); }
    return toolsOn;
  }
  const follows = { claude: () => ours().length > 0, codex: () => codexInstalled(), gemini: () => geminiInstalled(), cursor: () => cursorInstalled() };
  const putTools = agent => { if (toolsWanted() && follows[agent]()) agentTools.add(agent); else agentTools.remove(agent); };
  /** An agent was connected or disconnected: that worked, whatever its other settings file says. */
  const followTools = agent => { try { putTools(agent); } catch {} };
  function setTools(on) {
    toolsOn = on; let problem = null, worked = 0; ensureHookScripts();
    for (const agent of agentTools.AGENTS) try { putTools(agent); if (on && follows[agent]()) worked++; } catch (error) { problem ||= error; }
    if (on && problem && !worked) toolsOn = false;
    fs.writeFileSync(toolsFile(), JSON.stringify({ on: toolsOn }));
    if (problem) throw problem;
    return { ok: true, on };
  }
  let noted = [];
  /** Asked by an agent. The answer is for the agent, so it is in English. */
  function useTool(data) {
    const agent = Object.hasOwn(AGENTS, data?.agent) ? data.agent : 'claude', now = Date.now();
    if (!toolsWanted()) return { ok: false, error: 'The user has switched these tools off in LumaDock. Do not use them.' };
    if (data?.tool === 'face') {
      if (!ALL_FACES.includes(data.name) || (data.gesture && !GESTURES.includes(data.gesture))) return { ok: false, error: 'LumaDock does not know this face.' };
      const seconds = Number(data.seconds) || SECONDS.usual;
      onTool({ kind: 'face', agent, name: data.name, gesture: data.gesture || '', ms: Math.max(SECONDS.min, Math.min(SECONDS.max, seconds)) * 1000 });
      return { ok: true };
    }
    if (data?.tool === 'notify') {
      const text = tidyNote(data.reason); if (!text) return { ok: false, error: 'There is nothing to show.' };
      noted = noted.filter(at => now - at < 60000);
      if (noted.length >= 4 || now - (noted.at(-1) || 0) < 2000) return { ok: false, error: 'Too many notes in a short time: this one was not shown.' };
      noted.push(now); onTool({ kind: 'note', agent, provider: AGENTS[agent].id, who: AGENTS[agent].short, text });
      return { ok: true };
    }
    return { ok: false, error: 'LumaDock does not know this tool.' };
  }

  // ---- settings.json ----
  const isReplyHook = hook => hook?.type === 'command' && typeof hook.command === 'string' && hook.command.includes('lumadock-reply');
  const isOurs = hook => (typeof hook?.url === 'string' && hook.url.startsWith('http://127.0.0.1:') && hook.url.includes(ROUTE)) || isReplyHook(hook);
  const replyCommand = () => scriptCommand(REPLY_SCRIPT);
  function readSettings() {
    try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return {}; throw new Error(t('monitor.errors.claudeSettingsInvalidJson')); }
  }
  function ours() {
    try {
      const hooks = readSettings().hooks || {};
      return EVENTS.flatMap(event => (hooks[event] || []).flatMap(group => (group.hooks || []).filter(isOurs)));
    } catch { return []; }
  }
  // Our status line forwards your 5-hour / weekly usage. A status line you made yourself is never replaced.
  const isOurStatus = line => typeof line?.command === 'string' && line.command.includes('lumadock-statusline');
  const statusCommand = () => scriptCommand(STATUS_SCRIPT);
  function statusOk() {
    try { const line = readSettings().statusLine; return !line || !isOurStatus(line) ? Boolean(line) : line.command === statusCommand(); }
    catch { return false; }
  }
  const installed = () => {
    const list = ours(), urlNow = hookUrl();
    return list.length === EVENTS.length + 1 && list.every(h => (isReplyHook(h) ? h.command === replyCommand() : h.url === urlNow)) && statusOk();
  };
  function writeSettings(settings) {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    if (fs.existsSync(settingsFile)) fs.copyFileSync(settingsFile, settingsFile + '.lumadock-backup');
    fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(settings, null, 2) + '\n');
    fs.renameSync(settingsFile + '.tmp', settingsFile);
  }
  // Which Claude model Claude Code starts with (settings.json "model"). 'default' = Claude Code's own choice.
  const MODELS = ['default', 'opus', 'sonnet', 'haiku', 'opusplan'];
  let modelCache = null, modelAt = 0;
  function getModel() {
    if (modelCache && Date.now() - modelAt < 5000) return modelCache;
    try { const m = readSettings().model; modelCache = MODELS.includes(m) ? m : m ? 'custom:' + String(m) : 'default'; } catch { modelCache = 'default'; }
    modelAt = Date.now(); return modelCache;
  }
  function setModel(model) {
    if (!MODELS.includes(model)) throw new Error(t('monitor.errors.unknownModel'));
    const settings = readSettings(); if (model === 'default') delete settings.model; else settings.model = model;
    writeSettings(settings); modelCache = model; modelAt = Date.now(); onChange();
  }
  function strip(settings) {
    for (const event of Object.keys(settings.hooks || {})) {
      const groups = (settings.hooks[event] || [])
        .map(group => ({ ...group, hooks: (group.hooks || []).filter(hook => !isOurs(hook)) }))
        .filter(group => group.hooks.length);
      if (groups.length) settings.hooks[event] = groups; else delete settings.hooks[event];
    }
    if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  }
  function install() {
    const settings = readSettings(); ensureHookScripts(); strip(settings); settings.hooks ||= {};
    for (const event of EVENTS) {
      const hook = { type: 'http', url: hookUrl(), timeout: event === 'PermissionRequest' ? PERMISSION_WAIT_S + 5 : 2, headers: { 'X-LumaDock-Token': token() } };
      (settings.hooks[event] ||= []).push({ hooks: [hook] });
    }
    // Answer from the island: runs in the background after Claude stops; exit 2 wakes Claude with your text.
    settings.hooks.Stop.push({ hooks: [{ type: 'command', command: replyCommand(), asyncRewake: true, timeout: REPLY_WAIT_S + 10 }] });
    if (!settings.statusLine || isOurStatus(settings.statusLine)) settings.statusLine = { type: 'command', command: statusCommand(), padding: 0 };
    writeSettings(settings); followTools('claude'); changed(); return { ok: true };
  }
  function uninstall() {
    const settings = readSettings();
    if (ours().length || isOurStatus(settings.statusLine)) {
      strip(settings); if (isOurStatus(settings.statusLine)) delete settings.statusLine; writeSettings(settings);
    }
    followTools('claude');
    for (const id of [...waiting.keys()]) release(id);
    for (const id of [...replies.keys()]) answer(id, '');
    sessions.clear(); changed(); return { ok: true };
  }

  // ---- Shared CLI hook manager (Codex / Gemini CLI / Cursor) ----
  const isAgentHook = (agent, hook) => hook?.type === 'command' && typeof hook.command === 'string' && hook.command.includes('127.0.0.1:') && hook.command.includes(ROUTE) && (agent === 'codex' ? !hook.command.includes('&agent=gemini') && !hook.command.includes('&agent=cursor') : hook.command.includes('&agent=' + agent));
  function createCliHookAdapter(agent, homeDir, filePath, events) {
    const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const cmd = () => `${curlBin} -s -m 3 -H "X-LumaDock-Token: ${token()}" -H "Content-Type: application/json" --data-binary @- "${hookUrl()}&agent=${agent}"`;
    const available = () => fs.existsSync(homeDir);
    function readCfg() {
      try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return {}; throw new Error(t('monitor.errors.cliInvalidJson', { file: `${path.basename(homeDir)}/${path.basename(filePath)}` })); }
    }
    function writeCfg(config) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      if (fs.existsSync(filePath)) fs.copyFileSync(filePath, filePath + '.lumadock-backup');
      fs.writeFileSync(filePath + '.tmp', JSON.stringify(config, null, 2) + '\n');
      fs.renameSync(filePath + '.tmp', filePath);
    }
    function stripCfg(config) {
      for (const event of Object.keys(config.hooks || {})) {
        const groups = (config.hooks[event] || []).map(group => ({ ...group, hooks: (group.hooks || []).filter(hook => !isAgentHook(agent, hook)) })).filter(group => group.hooks.length);
        if (groups.length) config.hooks[event] = groups; else delete config.hooks[event];
      }
      if (config.hooks && !Object.keys(config.hooks).length) delete config.hooks;
    }
    function isInstalled() {
      try {
        const hooks = readCfg().hooks || {}, want = cmd();
        return events.every(event => (hooks[event] || []).some(group => (group.hooks || []).some(h => isAgentHook(agent, h) && h.command === want)));
      } catch { return false; }
    }
    function installCfg() {
      const config = readCfg(); stripCfg(config); config.hooks ||= {};
      for (const event of events) (config.hooks[event] ||= []).push({ hooks: [{ type: 'command', command: cmd(), timeout: 5, async: true, statusMessage: 'LumaDock' }] });
      writeCfg(config); followTools(agent); changed(); return { ok: true };
    }
    function uninstallCfg() {
      const config = readCfg(); stripCfg(config); writeCfg(config); followTools(agent);
      for (const [id, s] of sessions) if (s.agent === agent) sessions.delete(id);
      changed(); return { ok: true };
    }
    return { available, installed: isInstalled, install: installCfg, uninstall: uninstallCfg };
  }
  const codexAdapter = createCliHookAdapter('codex', codexHome, codexFile, CODEX_EVENTS);
  const geminiAdapter = createCliHookAdapter('gemini', geminiHome, geminiFile, GEMINI_EVENTS);
  const cursorAdapter = createCliHookAdapter('cursor', cursorHome, cursorFile, CURSOR_EVENTS);
  const codexAvailable = codexAdapter.available, codexInstalled = codexAdapter.installed, installCodex = codexAdapter.install, uninstallCodex = codexAdapter.uninstall;
  const geminiAvailable = geminiAdapter.available, geminiInstalled = geminiAdapter.installed, installGemini = geminiAdapter.install, uninstallGemini = geminiAdapter.uninstall;
  const cursorAvailable = cursorAdapter.available, cursorInstalled = cursorAdapter.installed, installCursor = cursorAdapter.install, uninstallCursor = cursorAdapter.uninstall;

  // ---- answers typed in the island (lumadock-reply.cjs waits on WAIT_ROUTE) ----
  const replies = new Map(); // session id → { res, timer }
  function answer(id, text) {
    const wait = replies.get(id); if (!wait) return false;
    replies.delete(id); clearTimeout(wait.timer);
    try { wait.res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(text ? { reply: text } : { cancel: true })); } catch {}
    return true;
  }
  function holdConnection(map, id, res, timeoutMs, onTimeout) {
    const timer = setTimeout(onTimeout, timeoutMs);
    timer.unref?.();
    map.set(id, { res, timer });
    res.on('close', () => {
      if (map.get(id)?.res === res) { clearTimeout(timer); map.delete(id); onChange(); }
    });
  }
  function holdReply(id, res) {
    if (!id) { res.writeHead(400).end(); return; }
    answer(id, ''); // an older wait for this session is stale
    holdConnection(replies, id, res, REPLY_WAIT_S * 1000, () => { answer(id, ''); onChange(); });
    onChange();
  }
  function reply(sessionId, text) {
    const clean = String(text || '').trim();
    if (!clean || clean.length > 5000) throw new Error(t('monitor.errors.replyRangeError'));
    if (!answer(sessionId, clean)) throw new Error(t('monitor.errors.claudeNotWaiting'));
    const s = sessions.get(sessionId);
    if (s) { s.state = 'running'; setDetail(s, 'status.answerSent'); s.question = ''; s.startedAt = Date.now(); s.endedAt = null; }
    onChange(); return { ok: true };
  }

  // ---- permission answers ----
  function release(id, decision) {
    const wait = waiting.get(id); if (!wait) return false;
    waiting.delete(id); clearTimeout(wait.timer);
    const body = decision ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }) : '';
    try { wait.res.writeHead(200, body ? { 'content-type': 'application/json' } : {}).end(body); } catch {}
    return true;
  }
  // An answer belongs to one request, not to "whatever this session asks now": between reading a request and
  // clicking, it can be answered in the terminal and a different one can take its place. And a dangerous one
  // only passes when the button was held, whichever button it came from (the page, the small island, …).
  function decide(sessionId, behavior, { requestId = '', held = false } = {}) {
    if (!['allow', 'deny'].includes(behavior)) throw new Error(t('monitor.errors.chooseAllowOrDeny'));
    const s = sessions.get(sessionId), asked = s?.permission;
    if (behavior === 'allow' && asked && asked.kind !== 'tool') throw new Error(t('monitor.errors.requestChanged')); // a question or a plan has its own answer
    if (asked?.id && waiting.has(sessionId)) {
      if (behavior === 'allow' || requestId) { if (requestId !== asked.id) throw new Error(t('monitor.errors.requestChanged')); }
      if (behavior === 'allow' && asked.level === 'danger' && held !== true) throw new Error(t('monitor.errors.holdToAllow'));
    }
    const decision = behavior === 'allow' ? { behavior: 'allow', updatedInput: s?.permissionInput || {} } : { behavior: 'deny', message: t('status.permissionCodexDenied') };
    if (!release(sessionId, decision)) throw new Error(t('monitor.errors.alreadyAnswered'));
    if (s) {
      s.permission = null; s.question = ''; s.state = 'running';
      setDetail(s, behavior === 'allow' ? 'status.allowedContinuing' : 'status.denied');
      if (behavior === 'deny') setCharacterFx(s, { hook_event_name: 'PermissionDenied' });
    }
    onChange(); return { ok: true };
  }

  // Every tool request that is open right now, oldest first.
  function pendingRequests(agent) {
    return [...sessions.values()]
      .filter(s => waiting.has(s.id) && s.permission?.kind === 'tool' && (!agent || (s.agent || 'claude') === agent))
      .sort((a, b) => a.permission.at - b.permission.at)
      .map(s => ({ ...s.permission, sessionId: s.id, project: s.project || '' }));
  }
  // "Allow these N": exactly the requests that were on screen (their ids), and only the harmless kind.
  // Anything that was answered, replaced or needs a look of its own is skipped, never allowed.
  function decideMany(requestIds) {
    const ids = [...new Set((Array.isArray(requestIds) ? requestIds : []).map(String))].slice(0, 50);
    if (!ids.length) throw new Error(t('monitor.errors.requestChanged'));
    const open = new Map(pendingRequests().map(r => [r.id, r]));
    let allowed = 0;
    for (const id of ids) {
      const r = open.get(id);
      if (r?.level !== 'ok') continue;
      try { decide(r.sessionId, 'allow', { requestId: id }); allowed++; } catch {}
    }
    return { ok: true, allowed, skipped: ids.length - allowed };
  }

  // Multiple-choice question (AskUserQuestion): answers map question text → chosen label(s) or your own text.
  function answerQuestions(sessionId, answers) {
    const s = sessions.get(sessionId);
    if (!s?.ask) throw new Error(t('monitor.errors.noMultipleChoiceOpen'));
    const clean = {};
    for (const q of s.ask) {
      const value = answers?.[q.question];
      const text = Array.isArray(value) ? value.map(String).filter(Boolean).join(', ') : String(value || '').trim();
      if (!text) throw new Error(t('monitor.errors.chooseAnswerPerQuestion'));
      clean[q.question] = text.slice(0, 2000);
    }
    const decision = { behavior: 'allow', updatedInput: { ...s.permissionInput, answers: clean } };
    if (!release(sessionId, decision)) throw new Error(t('monitor.errors.alreadyAnswered'));
    s.permission = null; s.ask = null; s.question = ''; s.state = 'running'; setDetail(s, 'status.answerSent');
    onChange(); return { ok: true };
  }
  // Plan mode (ExitPlanMode): approve the plan, or send it back with your feedback.
  function decidePlan(sessionId, approve, feedback) {
    const s = sessions.get(sessionId);
    if (!s?.plan) throw new Error(t('monitor.errors.noPlanOpen'));
    const note = String(feedback || '').trim().slice(0, 4000);
    const decision = approve ? { behavior: 'allow', updatedInput: s.permissionInput || {} }
      : { behavior: 'deny', message: note ? t('monitor.errors.planReviseNote', { note }) : t('monitor.errors.planReviseDefault') };
    if (!release(sessionId, decision)) throw new Error(t('monitor.errors.planAlreadyAnswered'));
    s.permission = null; s.plan = null; s.question = ''; s.state = 'running';
    setDetail(s, approve ? 'status.allowedContinuing' : 'status.answerSent');
    onChange(); return { ok: true };
  }

  // From the status line: plan usage is account-wide, context is per session.
  function applyUsage(data) {
    const win = w => (w && Number.isFinite(w.used) ? { used: Math.max(0, Math.min(100, w.used)), resetsAt: Number(w.resets_at) || null } : null);
    usage = {
      fiveHour: win(data.five_hour) || usage.fiveHour,
      sevenDay: win(data.seven_day) || usage.sevenDay,
      at: Date.now()
    };
    const id = String(data.session_id || ''), s = sessions.get(id), cost = data.cost?.total_cost_usd ?? data.total_cost_usd, tokens = data.tokens ?? data.context_window?.total_tokens;
    if (s && Number.isFinite(data.context)) s.context = data.context;
    // What it cost belongs to this session only.
    if (s && Number.isFinite(cost)) s.costUsd = cost;
    if (s && Number.isFinite(tokens)) s.tokens = tokens;
    if (id !== 'lumadock-test') spending.record({ session: id, project: s?.project || String(data.project || ''), cost, added: data.cost?.total_lines_added, removed: data.cost?.total_lines_removed, ageMs: data.cost?.total_duration_ms });
    if (s) learnPid(s, data.pid);
    if (s && typeof data.model === 'string' && data.model) s.modelName = data.model.slice(0, 40); // the model this session really uses
    onChange();
  }

  // You looked at it: green, red and plain questions go back to quiet. An open permission stays.
  function seen() {
    for (const s of sessions.values()) {
      if (['done', 'error'].includes(s.state) || (s.state === 'question' && !waiting.has(s.id))) {
        s.state = 'ready'; setDetail(s, 'status.seen'); s.question = ''; s.permission = null;
      }
    }
    onChange(); return { ok: true };
  }

  // ---- events ----
  function apply(event, res, agent = 'claude') {
    const id = typeof event.session_id === 'string' ? event.session_id : '';
    const name = EVENT_ALIASES[event.hook_event_name] || event.hook_event_name;
    const allowed = agent === 'codex' ? CODEX_EVENTS : agent === 'cursor' ? CURSOR_EVENTS : EVENTS;
    if (!id || !allowed.includes(name)) return false;
    const who = AGENTS[agent] || AGENTS.claude;
    if (agent !== 'claude') res = null; // only Claude Code blocks HTTP waiting for island decisions
    // A finished tool or turn means the permission was answered elsewhere (terminal, phone).
    // PreToolUse is excluded: parallel tool calls may start while a permission is still open.
    if (!['PermissionRequest', 'Notification', 'PreToolUse'].includes(name)) release(id);
    // You typed in the terminal (or the session ended): the island answer is no longer needed.
    if (['UserPromptSubmit', 'SessionEnd'].includes(name)) answer(id, '');
    if (name === 'SessionEnd') { sessions.delete(id); onChange(); return false; }
    const now = Date.now();
    const s = sessions.get(id) || { id, agent, state: 'ready', detail: '', question: '', permission: null, startedAt: null, endedAt: null, updatedAt: now };
    s.agent = agent;
    if (typeof event.cwd === 'string') { s.project = projectOf(event.cwd); s.cwd = event.cwd; }
    const u = event.usage || event.token_usage;
    if (u && typeof u === 'object') {
      const tot = Number(u.total_tokens ?? ((Number(u.input_tokens || 0) + Number(u.output_tokens || 0)) || NaN));
      if (Number.isFinite(tot) && tot > 0) s.tokens = tot;
      const cost = Number(u.total_cost_usd ?? u.cost_usd);
      if (Number.isFinite(cost) && cost >= 0) s.costUsd = cost;
    }
    s.updatedAt = now;
    const start = () => { if (!s.startedAt || s.endedAt) s.startedAt = now; s.endedAt = null; };
    let held = false;
    switch (name) {
      case 'SessionStart':
        s.state = 'ready'; setDetail(s, 'status.waitingForQuestion'); break;
      case 'SubagentStart':
        s.subagentCount = (s.subagentCount || 0) + 1; break;
      case 'SubagentStop':
        s.subagentCount = Math.max(0, (s.subagentCount || 0) - 1); break;
      case 'PreCompact':
      case 'PostCompact':
        break;
      case 'UserPromptSubmit':
        s.startedAt = now; s.endedAt = null; s.state = 'running'; setDetail(s, 'status.workingNamed', { name: who.short }); s.question = ''; s.permission = null;
        s.ask = null; s.plan = null; s.stats = {}; s.steps = []; s.files = []; s.commands = []; s.code = null; s.run = null;
        { const said = taskTitle(event.prompt); s.goesOn = said.auto; if (!said.auto) s.prompt = said.picture ? t('monitor.onlyPicture') : said.title; }
        s.lastMessage = ''; break;
      case 'PreToolUse':
        start();
        // Step list for the Claude page: what Claude is doing, one line per tool call.
        if (!['AskUserQuestion', 'ExitPlanMode'].includes(event.tool_name)) {
          s.steps ||= []; s.steps.push({ tool: String(event.tool_name || ''), kind: toolKind(event.tool_name) || 'other', label: toolLabel(event), what: toolDetail(event).slice(0, 120), state: 'running' });
          if (s.steps.length > 12) s.steps.shift();
          // For the summary: which files were changed and which commands were run.
          const file = event.tool_input?.file_path ? path.basename(String(event.tool_input.file_path)) : '';
          s.files ||= []; s.commands ||= [];
          if (toolKind(event.tool_name) === 'edit' && file && !s.files.includes(file)) s.files.push(file);
          if (toolKind(event.tool_name) === 'run' && event.tool_input?.command) s.commands.push(String(event.tool_input.command).slice(0, 80));
          // The code Claude is changing right now (shown as a small red/green diff in the island).
          const input = event.tool_input || {}, edit = Array.isArray(input.edits) ? input.edits[0] || {} : input;
          const cut = text => String(text || '').split('\n').map(l => l.replace(/\t/g, '  ').slice(0, 90)).filter((l, i, all) => l.trim() || (i > 0 && i < all.length - 1));
          if (toolKind(event.tool_name) === 'edit' && file) {
            const removed = cut(edit.old_string).slice(0, 3).map(text => ({ t: '-', text })), added = cut(edit.new_string ?? edit.content ?? input.content).slice(0, removed.length ? 3 : 6).map(text => ({ t: '+', text }));
            s.code = { file, lines: [...removed, ...added] };
          }
          if (toolKind(event.tool_name) === 'run' && input.command) s.run = { command: String(input.command).slice(0, 80), out: [] };
        }
        if (waiting.has(id)) break;
        s.state = 'running';
        { const info = toolLabelInfo(event, who.short); setDetail(s, info.key, info.params); }
        s.question = ''; s.permission = null; break;
      case 'PostToolUse': case 'PostToolUseFailure': {
        start(); s.state = 'running'; s.question = ''; s.permission = null; s.ask = null; s.plan = null;
        const kind = toolKind(event.tool_name); if (kind) { s.stats ||= {}; s.stats[kind] = (s.stats[kind] || 0) + 1; }
        const step = (s.steps || []).find(x => x.state === 'running' && x.tool === String(event.tool_name || '')) || (s.steps || []).find(x => x.state === 'running');
        if (step) step.state = name === 'PostToolUseFailure' ? 'failed' : 'done';
        // What the terminal said (last lines), for the island.
        if (kind === 'run' && s.run) { const r = event.tool_response || {}, text = typeof r === 'string' ? r : [r.stdout, r.stderr, r.output].filter(Boolean).join('\n'); s.run.out = String(text).split('\n').map(l => l.trimEnd().slice(0, 90)).filter(Boolean).slice(-3); s.run.failed = name === 'PostToolUseFailure'; }
        break;
      }
      case 'PermissionRequest': {
        release(id); // an older open request for this session is stale
        const input = event.tool_input && typeof event.tool_input === 'object' ? event.tool_input : {};
        s.permissionInput = input; s.ask = null; s.plan = null;
        s.state = 'question'; setDetail(s, 'status.needsPermission');
        // Judged on the full command; `what` is only the short text for small places, `full` what the page shows.
        const risk = assessTool(event), full = toolDetail(event, 8000);
        s.permission = { kind: 'tool', id: randomBytes(8).toString('hex'), at: now, tool: toolLabel(event, who.short), what: toolDetail(event),
          full, run: Boolean(input.command), cut: toolDetail(event, Infinity).length > full.length, level: risk.level, reason: risk.reason };
        if (s.permission.cut && risk.level === 'ok') { s.permission.level = 'review'; s.permission.reason = 'unknown'; } // not all of it can be shown
        if (event.tool_name === 'AskUserQuestion' && Array.isArray(input.questions)) {
          s.ask = input.questions.slice(0, 4).map(q => ({ question: String(q?.question || ''), header: String(q?.header || '').slice(0, 20),
            multiSelect: Boolean(q?.multiSelect), options: (Array.isArray(q?.options) ? q.options : []).slice(0, 6)
              .map(o => ({ label: String(o?.label || ''), description: String(o?.description || '') })) }));
          s.permission = { kind: 'ask', tool: t('monitor.agentAsks', { name: who.short }), what: '' }; setDetail(s, 'status.chooseAnswer');
        } else if (event.tool_name === 'ExitPlanMode') {
          s.plan = String(input.plan || '').slice(0, 20000);
          s.permission = { kind: 'plan', tool: t('status.planReady'), what: '' }; setDetail(s, 'status.planReadyApprove');
        }
        s.question = s.ask ? s.ask.map(q => q.question).join('\n') : s.plan ? t('status.planCreated', { name: who.short }) : s.permission.tool + (s.permission.what ? ':\n' + s.permission.what : '');
        if (agent === 'codex') { setDetail(s, 'status.permissionCodexTerminal'); s.permission = null; s.ask = null; s.plan = null; }
        if (res) {
          holdConnection(waiting, id, res, PERMISSION_WAIT_S * 1000, () => { release(id); onChange(); });
          held = true;
        }
        onFinish(s); break;
      }
      case 'Notification': {
        const kind = event.notification_type || '';
        if (QUESTION_NOTIFICATIONS.has(kind) && s.state !== 'question') {
          s.state = 'question'; setDetail(s, 'status.waitingForYou'); s.question = String(event.message || t('monitor.agentNeedsYou', { name: who.name }));
          onFinish(s);
        }
        break;
      }
      case 'Stop': {
        const question = questionFrom(String(event.last_assistant_message || ''));
        s.endedAt = now; s.state = question ? 'question' : 'done'; s.permission = null; s.ask = null; s.plan = null;
        for (const step of s.steps || []) if (step.state === 'running') step.state = 'done';
        s.lastMessage = tail(String(event.last_assistant_message || ''), 2000);
        setDetail(s, question ? 'status.hasQuestionForYou' : 'status.done'); s.question = question ? s.lastMessage : '';
        remember(s, question ? 'question' : 'done');
        onFinish(s); break;
      }
      case 'StopFailure':
        s.endedAt = now; s.state = 'error'; s.permission = null; s.question = '';
        setErrorDetail(s, event.error_type || event.error); remember(s, 'error'); onFinish(s); break;
    }
    setCharacterFx(s, event);
    sessions.set(id, s); onChange();
    return held;
  }

  // ---- server ----
  function probeDeadReservation(port) {
    return new Promise(resolve => {
      const sock = net.connect({ host: '127.0.0.1', port }, () => { sock.destroy(); resolve(false); });
      sock.setTimeout(250, () => { sock.destroy(); resolve(false); });
      sock.on('error', err => { sock.destroy(); resolve(err?.code === 'ECONNREFUSED'); });
    });
  }
  function persistFallbackPort(port) {
    if (process.env.LUMADOCK_HOOK_PORT) return;
    try { fs.writeFileSync(path.join(os.homedir(), '.lumadock-hook-port'), String(port), 'utf8'); } catch {}
    try { if (userData) { fs.mkdirSync(userData, { recursive: true }); fs.writeFileSync(path.join(userData, 'claude-code-hook-port'), String(port), 'utf8'); } } catch {}
  }
  function syncInstalledUrls() {
    try { if (ours().length && !installed()) install(); } catch {}
    try { if (codexInstalled()) installCodex(); } catch {}
    try { if (geminiInstalled()) installGemini(); } catch {}
    try { if (cursorInstalled()) installCursor(); } catch {}
  }
  function start(fallbackQueue = null) {
    if (server) return;
    if (ours().length) { try { ensureHookScripts(); } catch {} } // refresh the copied scripts after an update
    if (ours().length && !installed()) { try { install(); } catch {} } // upgrade an older LumaDock install
    // An older LumaDock put the key for this server into the agent's settings: the copy without it takes its place.
    if (toolsWanted()) for (const agent of agentTools.AGENTS) try { if (agentTools.mine(agent)) { ensureHookScripts(); if (!agentTools.current(agent)) agentTools.add(agent); } } catch {}
    const expected = Buffer.from(token());
    server = http.createServer((req, res) => {
      const given = Buffer.from(String(req.headers['x-lumadock-token'] || ''));
      const route = String(req.url).split('?')[0];
      if (req.method !== 'POST' || ![ROUTE, STATUS_ROUTE, WAIT_ROUTE, MCP_ROUTE].includes(route) || given.length !== expected.length || !timingSafeEqual(given, expected)) {
        res.writeHead(403).end(); req.resume(); return;
      }
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; if (body.length > 1_000_000) req.destroy(); });
      req.on('end', () => {
        let held = false;
        try {
          const data = JSON.parse(body);
          if (route === WAIT_ROUTE) {
            const s = sessions.get(String(data.session_id || ''));
            if (s) learnPid(s, data.pid); // for "jump to terminal"
            holdReply(String(data.session_id || ''), res); held = true;
          }
          else if (route === STATUS_ROUTE) {
            applyUsage(data);
            // The status line script prints this; it has no translations of its own.
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ line: statusLineText(data) }));
            held = true;
          }
          else if (route === MCP_ROUTE) {
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(useTool(data)));
            held = true;
          }
          else {
            const m = /[?&]agent=(codex|gemini|cursor)(?:&|$)/.exec(String(req.url));
            held = apply(data, res, m ? m[1] : 'claude');
          }
        } catch {}
        if (!held) res.writeHead(200).end(); // Empty body: Claude Code continues as normal.
      });
    });
    server.on('error', async error => {
      listening = false; server = null;
      if (error.code === 'EADDRINUSE' && !process.env.LUMADOCK_HOOK_PORT) {
        const candidates = Array.isArray(fallbackQueue) ? fallbackQueue : [39823, 52823, 54823, 0];
        if (candidates.length > 0 && (Array.isArray(fallbackQueue) || await probeDeadReservation(PORT))) {
          const nextPort = candidates[0];
          activePort = nextPort;
          start(candidates.slice(1));
          return;
        }
      }
      serverErrorKey = error.code === 'EADDRINUSE' ? 'monitor.errors.portInUse' : '';
      serverError = error.code === 'EADDRINUSE' ? t('monitor.errors.portInUse', { port: activePort }) : error.message;
      onChange();
    });
    server.listen(activePort, '127.0.0.1', () => {
      const bound = server?.address?.()?.port;
      if (Number.isInteger(bound) && bound > 0) activePort = bound;
      listening = true; serverError = ''; serverErrorKey = '';
      if (!process.env.LUMADOCK_HOOK_PORT && activePort !== PORT) {
        persistFallbackPort(activePort);
        syncInstalledUrls();
      }
      onChange();
    });
  }
  function stop() { saveUsage(); for (const id of [...waiting.keys()]) release(id); for (const id of [...replies.keys()]) answer(id, ''); try { server?.closeAllConnections?.(); server?.close(); } catch {} server = null; listening = false; }

  // One entry for the island: the session that needs you most first.
  let codexCache = false, geminiCache = false, cursorCache = false;
  function view(agent = 'claude') {
    const who = AGENTS[agent] || AGENTS.claude;
    const list = [...sessions.values()].filter(s => (s.agent || 'claude') === agent).sort((a, b) => (RANK[b.state] - RANK[a.state]) || (b.updatedAt - a.updatedAt));
    const now = Date.now(), top = list[0];
    if (now - checkedAt > 5000) {
      hooksCache = installed(); codexCache = codexInstalled(); geminiCache = geminiInstalled(); cursorCache = cursorInstalled();
      checkedAt = now;
    } // the files are read at most every 5 s
    const hooks = agent === 'codex' ? codexCache : agent === 'gemini' ? geminiCache : agent === 'cursor' ? cursorCache : hooksCache;
    const available = agent === 'codex' ? codexAvailable() : agent === 'gemini' ? geminiAvailable() : agent === 'cursor' ? cursorAvailable() : true;
    const errText = serverErrorKey ? t(serverErrorKey, { port: activePort }) : serverError;
    const base = { provider: who.id, name: who.name, agent, kind: 'hooks', hooksInstalled: hooks, available,
      model: agent === 'claude' ? getModel() : '', modelNow: top?.modelName || '', canReply: false, questionId: '', error: errText,
      usage: { fiveHour: live(usage.fiveHour, now), sevenDay: live(usage.sevenDay, now), context: top?.context ?? null, costUsd: top?.costUsd ?? null, tokens: top?.tokens ?? null },
      ...(agent === 'claude' ? { spending: spending.view() } : {}) };
    if (!hooks || !listening) return { ...base, connected: false, state: 'disconnected', detail: t(hooks ? 'status.notActive' : 'status.notConnectedYet'), question: '', elapsed: 0, list: [] };
    const item = s => ({ id: s.id, project: s.project || who.name, state: s.state, detail: detailOf(s),
      elapsed: s.startedAt ? Math.floor(((s.endedAt || now) - s.startedAt) / 1000) : 0 });
    if (!top) return { ...base, connected: true, state: 'ready', detail: t('status.waitingForSession', { name: who.name }), question: '', elapsed: 0, list: [] };
    return { ...base, connected: true, state: top.state, detail: detailOf(top), question: top.question, elapsed: item(top).elapsed,
      sessionId: top.id, lastMessage: top.lastMessage || '', ask: waiting.has(top.id) ? top.ask || null : null,
      plan: waiting.has(top.id) ? top.plan || null : null, stats: top.stats || {}, steps: (top.steps || []).slice(-8), prompt: top.prompt || '', files: (top.files || []).slice(-8), commands: (top.commands || []).slice(-3), code: top.code || null, run: top.run || null, canJump: Boolean(top.pid), canReply: replies.has(top.id) && !waiting.has(top.id), permission: top.permission && waiting.has(top.id) ? top.permission : null,
      tokens: top.tokens || null, costUsd: top.costUsd ?? null,
      characterFx: top.characterFx || null, subagentCount: top.subagentCount || 0,
      source: { process: who.name, title: top.project }, pending: pendingRequests(agent), list: list.slice(0, 4).map(item) };
  }
  const pidOf = sessionId => sessions.get(sessionId)?.pid || null;
  // The window was closed: learn it again from the next hook.
  const forgetWindow = sessionId => { const s = sessions.get(sessionId); if (s) { s.windowPid = null; s.pid = null; } };
  // The folders your coding agents worked in (newest first), so Robo knows where "my-shop" lives.
  function projects() {
    const seen = new Map();
    for (const s of [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt)) if (s.cwd && !seen.has(s.cwd)) seen.set(s.cwd, { name: path.basename(s.cwd), cwd: s.cwd, agent: s.agent || 'claude' });
    for (const h of history) if (h.cwd && !seen.has(h.cwd)) seen.set(h.cwd, { name: path.basename(h.cwd), cwd: h.cwd, agent: h.agent || 'claude' });
    return [...seen.values()];
  }
  return { projects, start, stop, install, uninstall, installed, installCodex, uninstallCodex, codexInstalled, codexAvailable,
    installGemini, uninstallGemini, geminiInstalled, geminiAvailable,
    installCursor, uninstallCursor, cursorInstalled, cursorAvailable,
    tools: () => ({ on: toolsWanted() }), setTools, useTool,
    history: () => history.slice(), view, apply, applyUsage, decide, decideMany, pendingRequests, seen, reply, answerQuestions, decidePlan, pidOf, forgetWindow, getModel, setModel, PORT };
}

// Groups for "what Claude did" (read 3 · edited 2 · ran 1 ...).
// Text the Claude Code status line shows, in the island's language (the script itself has no translations).
function statusLineText(usage = {}) {
  const parts = ['LumaDock'];
  const num = value => (Number.isFinite(value) ? Math.round(value) : null);
  const fiveHour = num(usage.five_hour?.used), week = num(usage.seven_day?.used), context = num(usage.context);
  if (fiveHour != null) parts.push(t('monitor.statusLineFiveHour', { pct: fiveHour }));
  if (week != null) parts.push(t('monitor.statusLineWeek', { pct: week }));
  if (context != null) parts.push(t('monitor.statusLineContext', { pct: context }));
  return parts.join(' · ');
}

function toolKind(tool) {
  if (tool === 'Read') return 'read';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'edit';
  if (/^(Bash|PowerShell|shell|exec_command|local_shell|unified_exec)$/i.test(tool)) return 'run';
  if (/^apply_patch$/i.test(tool)) return 'edit';
  if (/^(Grep|Glob)$/.test(tool)) return 'search';
  if (/^(WebSearch|WebFetch)$/.test(tool)) return 'web';
  if (/^(Agent|Task)$/.test(tool)) return 'agent';
  return '';
}
/** For people: mcp__chrome-devtools__take_snapshot → "Chrome devtools". A server that is only a number goes by what it does. */
function toolName(tool) {
  const [, server, what] = /^mcp__(.+?)__(.+)$/.exec(tool) || [];
  if (!server) return tool;
  const nameless = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(server);
  const words = (nameless ? what : server.replace(/^(claude_ai|plugin_[^_]+)_/, '')).replace(/[_-]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : tool;
}
function toolLabelInfo(event, who = 'Claude') {
  const tool = String(event.tool_name || '');
  const file = event.tool_input?.file_path ? path.basename(String(event.tool_input.file_path)) : '';
  if (tool === 'Read') return { key: file ? 'tools.live.readingNamed' : 'tools.live.readingGeneric', params: file ? { file } : null };
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return { key: file ? 'tools.live.editingNamed' : 'tools.live.editingGeneric', params: file ? { file } : null };
  if (/^(Bash|PowerShell|shell|exec_command|local_shell|unified_exec)$/i.test(tool)) return { key: 'tools.live.runningCommand', params: null };
  if (/^(Grep|Glob)$/.test(tool)) return { key: 'tools.live.searchingCode', params: null };
  if (/^(WebSearch|WebFetch)$/.test(tool)) return { key: 'tools.live.searchingWeb', params: null };
  if (/^(Agent|Task)$/.test(tool)) return { key: 'tools.live.startingHelper', params: null };
  if (/^apply_patch$/i.test(tool)) return { key: 'tools.live.editingFiles', params: null };
  return tool ? { key: 'tools.live.usingTool', params: { tool: toolName(tool) } } : { key: 'status.workingNamed', params: { name: who } };
}
function toolLabel(event, who = 'Claude') {
  const info = toolLabelInfo(event, who);
  return t(info.key, info.params);
}
// What exactly will happen, so you can judge before allowing.
function toolDetail(event, max = 300) {
  const input = event.tool_input || {};
  const text = input.command || input.file_path || input.url || input.query || input.pattern || '';
  return String(text).slice(0, max);
}
// After its reset time a usage window starts again at 0%.
const live = (w, now) => (w && w.resetsAt && w.resetsAt * 1000 <= now ? { used: 0, resetsAt: null } : w);
// The end of a long message, starting at a whole line where possible.
function tail(text, max) {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(-max), line = cut.indexOf('\n');
  return '…' + (line > 0 && line < max / 2 ? cut.slice(line + 1) : cut);
}
function errorLabel(type) {
  const keys = {
    rate_limit: 'status.limitReached',
    overloaded: 'status.overloaded',
    authentication_failed: 'status.notLoggedIn',
    billing_error: 'status.paymentError',
    server_error: 'status.serverError',
    max_output_tokens: 'status.answerTooLong'
  };
  const key = keys[type];
  return key ? t(key) : String(type || t('status.unknown'));
}

module.exports = { createHub, statusLineText, EVENTS, CODEX_EVENTS, GEMINI_EVENTS, CURSOR_EVENTS, PORT, HOOK_URL };
