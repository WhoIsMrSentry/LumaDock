/*
 * LumaDock AI hook-to-character mapping — maps Claude Code / Codex / Gemini / Cursor events
 * to esplink 110-effect names (play / mood / gesture).
 * Works both via <script> (attaches to window.LumaCharacter.hookMap) and Node require().
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? null : (root.LumaCharacter = root.LumaCharacter || {});
  const api = factory();
  if (LC) LC.hookMap = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ALIASES = Object.freeze({
    BeforeAgent: 'UserPromptSubmit',
    BeforeTool: 'PreToolUse',
    beforeTool: 'PreToolUse',
    AfterTool: 'PostToolUse',
    afterTool: 'PostToolUse',
    AfterAgent: 'Stop',
    stop: 'Stop',
  });

  function mapTool(toolName) {
    const tool = String(toolName || '').trim();
    if (!tool) return { play: 'working' };
    if (tool === 'AskUserQuestion') return { play: 'waiting' };
    if (tool === 'ExitPlanMode') return { mood: 'attentive' };
    if (/^(Edit|Write|MultiEdit|NotebookEdit|edit_file|write_file|replace_file_content|multi_replace_file_content|apply_patch)$/i.test(tool)) {
      return { play: 'editing' };
    }
    if (/^(Bash|PowerShell|RunCommand|run_command|shell|exec_command|local_shell|unified_exec)$/i.test(tool)) {
      return { play: 'working' };
    }
    if (/^(Read|View|read_file|view_file|view_file_outline|view_code_item)$/i.test(tool)) {
      return { play: 'scanning' };
    }
    if (/^(Grep|Glob|Search|grep_search|find_by_name|list_dir)$/i.test(tool)) {
      return { play: 'searching' };
    }
    if (/^(WebFetch|WebSearch|search_web|read_url_content)$/i.test(tool)) {
      return { play: 'connecting' };
    }
    if (/^(Agent|Task|invoke_subagent)$/i.test(tool)) {
      return { play: 'processing' };
    }
    return { play: 'working' };
  }

  function mapHookEvent(event) {
    if (!event || typeof event !== 'object') return null;
    const rawName = String(event.hook_event_name || event.event || '').trim();
    const name = ALIASES[rawName] || rawName;
    if (!name) return null;

    switch (name) {
      case 'SessionStart':
        return { play: 'boot_draw' };
      case 'UserPromptSubmit':
        return { play: 'thinking' };
      case 'PreToolUse':
        return mapTool(event.tool_name);
      case 'PostToolUseFailure':
        return { play: 'debugging' };
      case 'PermissionRequest':
        return { mood: 'nervous', gesture: 'scan_sweep' };
      case 'PermissionDenied':
        return { mood: 'sad', gesture: 'refuse' };
      case 'StopFailure':
        return { play: 'glitch' };
      case 'Stop':
        return { mood: 'happy', gesture: 'excited' };
      case 'SubagentStart':
        return { play: 'processing' };
      case 'SubagentStop':
        return { mood: 'lovely' };
      case 'PreCompact':
        return { play: 'zen' };
      case 'PostCompact':
        return { play: 'awe' };
      default:
        return null;
    }
  }

  function mapAgentState(state) {
    switch (String(state || '')) {
      case 'running': return { play: 'working' };
      case 'question': return { play: 'waiting' };
      case 'error': return { play: 'glitch' };
      case 'done': return { mood: 'happy' };
      default: return { mood: 'neutral' };
    }
  }

  return { mapHookEvent, mapTool, mapAgentState };
});
