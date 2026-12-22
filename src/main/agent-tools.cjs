'use strict';
// The "face" and "notify" tools (lumadock-mcp.cjs) in the settings of your coding agents.
// Claude Code, Gemini CLI and Cursor keep their MCP servers in a JSON file, Codex in a TOML file. Only the entry
// "lumadock" is ours; everything else in those files stays exactly as it is.
const fs = require('node:fs');
const path = require('node:path');
const { t } = require('../shared/i18n.cjs');

const NAME = 'lumadock', MARK = 'lumadock-mcp';
const isObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Read, change, write. Claude Code writes its file all the time: if it did meanwhile, we start again with what it wrote. */
function rewrite(file, change) {
  try { file = fs.realpathSync(file); } catch {} // a link stays a link
  for (let tries = 0; ; tries++) {
    let before = null, mode = 0o600;
    try { before = fs.readFileSync(file, 'utf8'); mode = fs.statSync(file).mode & 0o777; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const after = change(before); if (after === null || after === before) return false;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const draft = `${file}.lumadock-${process.pid}.tmp`; fs.writeFileSync(draft, after, { mode });
    try {
      let now = null; try { now = fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (now !== before) throw Object.assign(new Error('changed meanwhile'), { code: 'EBUSY' });
      fs.renameSync(draft, file); return true;
    } catch (error) {
      try { fs.rmSync(draft, { force: true }); } catch {}
      if (tries >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
    }
  }
}

function jsonConfig(file, shape = entry => entry) {
  const parse = text => { if (text === null || !text.trim()) return {}; try { const d = JSON.parse(text); if (isObject(d)) return d; } catch {} throw new Error(t('monitor.errors.cliInvalidJson', { file: path.basename(file) })); };
  return {
    read() { try { const e = parse(fs.readFileSync(file, 'utf8')).mcpServers?.[NAME]; return isObject(e) ? e : null; } catch { return null; } },
    shape,
    write: entry => rewrite(file, text => { const d = parse(text); d.mcpServers = { ...(isObject(d.mcpServers) ? d.mcpServers : {}), [NAME]: entry }; return JSON.stringify(d, null, 2) + '\n'; }),
    remove: () => rewrite(file, text => {
      if (text === null) return null;
      const d = parse(text); if (!isObject(d.mcpServers) || !Object.hasOwn(d.mcpServers, NAME)) return null;
      delete d.mcpServers[NAME]; if (!Object.keys(d.mcpServers).length) delete d.mcpServers;
      return JSON.stringify(d, null, 2) + '\n';
    })
  };
}

const HEAD = /^\s*\[\s*mcp_servers\s*\.\s*(?:lumadock|"lumadock"|'lumadock')\s*(?:\.[^\]]+)?\]\s*(?:#.*)?$/;
/** The text without our table, and our table on its own. */
function splitToml(text) {
  const rest = [], ours = []; let inside = false;
  for (const line of String(text || '').split(/\r?\n/)) { if (/^\s*\[/.test(line)) inside = HEAD.test(line); (inside ? ours : rest).push(line); }
  return { rest: rest.join('\n').replace(/\n+$/, ''), ours: ours.join('\n').trim() };
}
function tomlConfig(file) {
  const table = e => [`[mcp_servers.${NAME}]`, `command = ${JSON.stringify(e.command)}`, `args = [${e.args.map(a => JSON.stringify(a)).join(', ')}]`,
    ...(e.env ? [`env = { ${Object.entries(e.env).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')} }`] : [])].join('\n');
  return {
    read() { try { return splitToml(fs.readFileSync(file, 'utf8')).ours || null; } catch { return null; } },
    shape: table,
    write: entry => rewrite(file, text => {
      if (/^\s*mcp_servers\s*=/m.test(text || '')) throw new Error(t('monitor.errors.cliInvalidJson', { file: path.basename(file) })); // written as one line: not ours to take apart
      const { rest } = splitToml(text); return `${rest}${rest ? '\n\n' : ''}${entry}\n`;
    }),
    remove: () => rewrite(file, text => { if (text === null) return null; const { rest, ours } = splitToml(text); return ours ? (rest ? rest + '\n' : '') : null; })
  };
}

/** files: { claude, codex, gemini, cursor }. script: the copy outside the app. runner(): detectScriptRunner(). */
function createAgentTools({ files, script, runner }) {
  const configs = { claude: jsonConfig(files.claude, entry => ({ type: 'stdio', ...entry })), codex: tomlConfig(files.codex), gemini: jsonConfig(files.gemini), cursor: jsonConfig(files.cursor) };
  const wanted = agent => {
    const { nodePath, execPath } = runner(), args = [script(), agent];
    return configs[agent].shape(nodePath ? { command: nodePath, args } : { command: execPath || process.execPath, args, env: { ELECTRON_RUN_AS_NODE: '1' } });
  };
  const ours = entry => Boolean(entry) && JSON.stringify(entry).includes(MARK);
  const slashes = text => String(text).replace(/\\+/g, '/').toLowerCase();
  return {
    AGENTS: Object.keys(configs),
    has: agent => ours(configs[agent].read()),
    /** It runs the copy of this LumaDock (another one may have its own). */
    mine(agent) { const e = configs[agent].read(); return ours(e) && slashes(JSON.stringify(e)).includes(slashes(script())); },
    /** As this version writes it (an older one had the key on the command line, for every program to see). */
    current: agent => same(configs[agent].read(), wanted(agent)),
    add(agent) {
      const now = configs[agent].read();
      if (now && !ours(now)) throw new Error(t('monitor.errors.toolNameTaken')); // someone else's server with this name
      const want = wanted(agent); if (!same(now, want)) configs[agent].write(want);
    },
    remove(agent) { if (ours(configs[agent].read())) configs[agent].remove(); }
  };
}

module.exports = { createAgentTools, splitToml };
