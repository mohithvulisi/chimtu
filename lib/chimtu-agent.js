const { readJsonFile, writeJsonFile, resolveClockTimeTarget } = require('./chimtu-core');

const MAX_AGENT_HISTORY = 60;
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434/api/chat';

const ALLOWED_ANIMATIONS = new Set([
  'idle',
  'focused',
  'flex',
  'workout',
  'pushups',
  'shadowbox',
  'stretch',
  'hydrate-anim',
  'cheering',
  'sleep',
  'wake',
  'climb'
]);

function loadAgentHistory(filePath) {
  const data = readJsonFile(filePath, []);
  return Array.isArray(data) ? data : [];
}

function appendAgentTurn(filePath, turn) {
  const items = loadAgentHistory(filePath);
  const entry = {
    id: turn?.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    role: turn?.role === 'user' ? 'user' : 'assistant',
    text: String(turn?.text || '').trim().slice(0, 1000),
    provider: String(turn?.provider || 'local-agent'),
    actions: Array.isArray(turn?.actions) ? turn.actions : [],
    createdAt: turn?.createdAt || new Date().toISOString()
  };
  items.push(entry);
  const trimmed = items.slice(-MAX_AGENT_HISTORY);
  writeJsonFile(filePath, trimmed);
  return trimmed;
}

function clearAgentHistory(filePath) {
  writeJsonFile(filePath, []);
  return [];
}

function parseMinutesToken(text) {
  const hrMinMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i);
  if (hrMinMatch) {
    const mins = Math.round(Number(hrMinMatch[1]) * 60);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 1440) return mins;
  }
  const minMatch = text.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/i);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 1440) return mins;
  }
  return null;
}

function parseClockTimeToken(text) {
  const match = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3] ? match[3].toLowerCase() : '';
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function cleanClause(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ');
}

function splitClauses(message) {
  const normalized = cleanClause(message);
  if (!normalized) return [];
  // Keep single idea/note bodies intact when prefixed explicitly.
  if (/^(?:save\s+)?(?:idea|note)\s*[:\-]/i.test(normalized)) {
    return [normalized];
  }
  return normalized
    .split(/\s*(?:;|\band then\b|\bthen\b|\band\b(?=\s*(?:start|begin|run|take|focus|add|create|remind|todo|save|note|idea|do|pause|resume|cancel|stop|finish|complete|done|snooze|extend|turn|enable|disable|sleep|wake|climb|open)\b))\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseSingleClause(clause, context = {}, now = new Date()) {
  const lower = clause.toLowerCase();
  const stats = context.stats || {};
  const tasks = Array.isArray(context.tasks?.pending) ? context.tasks.pending : [];
  const watchedTask = context.tasks?.watchedTask || null;
  const ideas = Array.isArray(context.ideas) ? context.ideas : [];
  const focus = context.focus || {};
  const gymRank = context.gymRank || { title: 'Warmup' };

  // 1. Timer controls: pause / resume / cancel
  if (/^(?:pause|hold)(?:\s+(?:timer|focus|break))?$/i.test(lower)) {
    return {
      reply: focus.active ? 'Timer paused. Catch your breath.' : 'No timer is running right now.',
      bubble: focus.active ? 'Paused' : 'No active timer',
      animation: 'idle',
      actions: focus.active ? [{ type: 'pause_timer' }] : []
    };
  }
  if (/^(?:resume|continue|unpause)(?:\s+(?:timer|focus|break))?$/i.test(lower)) {
    return {
      reply: focus.active ? 'Timer resumed. Locked back in!' : 'No paused timer to resume.',
      bubble: focus.active ? 'Resumed!' : 'No paused timer',
      animation: focus.active ? 'focused' : 'idle',
      actions: focus.active ? [{ type: 'resume_timer' }] : []
    };
  }
  if (/^(?:cancel|stop|end|abort)\s+(?:timer|focus|break)$/i.test(lower)) {
    return {
      reply: focus.active ? 'Timer cancelled.' : 'No timer is currently active.',
      bubble: focus.active ? 'Timer cleared' : 'Idle',
      animation: 'idle',
      actions: focus.active ? [{ type: 'cancel_timer' }] : []
    };
  }

  // 2. Save idea / note (explicit prefix takes precedence over timer keywords)
  const ideaMatch = clause.match(/^(?:save\s+idea|pitch(?:\s+an)?\s+idea|save\s+note|note|idea|jot(?:\s+down)?)\s*[:\-]?\s+(.+)$/i);
  if (ideaMatch) {
    const ideaText = ideaMatch[1].trim().slice(0, 500);
    if (ideaText) {
      return {
        reply: `Saved note: "${ideaText.slice(0, 80)}${ideaText.length > 80 ? '...' : ''}".`,
        bubble: 'Note saved!',
        animation: 'cheering',
        actions: [{ type: 'save_idea', idea: ideaText }]
      };
    }
  }

  // 3. Add task / reminder (explicit prefix takes precedence over timer keywords)
  const addTaskMatch = clause.match(/^(?:add\s+task|create\s+task|new\s+task|todo|remind\s+me\s+(?:to\s+)?)\s*[:\-]?\s+(.+)$/i);
  if (addTaskMatch) {
    let rawTitle = addTaskMatch[1].trim();
    const shouldPin = /\b(?:and\s+pin(?:\s+it)?|pin(?:\s+it)?)\s*$/i.test(rawTitle);
    rawTitle = rawTitle.replace(/\b(?:and\s+pin(?:\s+it)?|pin(?:\s+it)?)\s*$/i, '').trim();

    const mins = parseMinutesToken(rawTitle);
    const clockTime = parseClockTimeToken(rawTitle);
    let targetAt = null;
    let dueLabel = '';

    if (mins) {
      targetAt = new Date(now.getTime() + mins * 60000).toISOString();
      dueLabel = ` (due in ${mins}m)`;
      rawTitle = rawTitle.replace(/\b(?:in|due\s+in)\s+\d+(?:\.\d+)?\s*(?:m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/gi, '').trim();
    } else if (clockTime) {
      const targetMs = resolveClockTimeTarget(clockTime, now.getTime());
      if (targetMs) {
        targetAt = new Date(targetMs).toISOString();
        dueLabel = ` (due at ${clockTime})`;
        rawTitle = rawTitle.replace(/(?:\bdue\s+)?\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, '').trim();
      }
    }

    const title = rawTitle.replace(/^to\s+/i, '').trim().slice(0, 120);
    if (title) {
      return {
        reply: `Added task "${title}"${dueLabel}${shouldPin ? ' and pinned it' : ''}.`,
        bubble: 'Task added!',
        animation: 'flex',
        actions: [{ type: 'add_task', title, targetAt, pin: shouldPin || !watchedTask }]
      };
    }
  }

  // 4. Start focus / break timer (ignore interrogative queries like "what should I focus on?")
  const isQuestion = /^(?:what|which|how|why|when|should|can\s+i|list|show)\b/i.test(lower);
  if (!isQuestion
    && /\b(focus|deep work|pomodoro|break|rest)\b/i.test(lower)
    && (/\b(start|begin|run|do|take|for|on|\d+\s*(?:m|min|mins|minute|minutes|h|hr|hrs|hour|hours))\b/i.test(lower)
      || /^(?:focus|deep work|pomodoro|break)$/i.test(lower))) {
    const isBreak = /\b(break|rest)\b/i.test(lower) && !/\bfocus\b/i.test(lower);
    const defaultMinutes = isBreak ? 5 : /\bdeep work\b/i.test(lower) ? 50 : 25;
    const minutes = Math.min(180, Math.max(1, parseMinutesToken(clause) || defaultMinutes));

    let task = '';
    if (!isBreak) {
      const withoutDuration = clause
        .replace(/\b(?:for\s+)?\d+(?:\.\d+)?\s*(?:m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const onMatch = withoutDuration.match(/\b(?:on|for)\s+(.+)$/i);
      if (onMatch) {
        task = onMatch[1].trim().slice(0, 60);
      }
    }
    const label = isBreak ? `${minutes}m break` : `${minutes}m focus${task ? ` on "${task}"` : ''}`;
    return {
      reply: `Starting ${label}. Let's get after it!`,
      bubble: isBreak ? `${minutes}m break` : `${minutes}m focus!`,
      animation: isBreak ? 'hydrate-anim' : 'focused',
      actions: [{ type: 'start_timer', minutes, kind: isBreak ? 'break' : 'focus', task }]
    };
  }

  // 5. Complete / snooze task
  const doneMatch = clause.match(/^(?:complete|finish|done(?:\s+with)?|mark\s+done)\s*(?:task\s+)?(.*)$/i);
  if (doneMatch && /\b(complete|finish|done)\b/i.test(lower)) {
    const query = doneMatch[1].trim();
    const target = query
      ? tasks.find((t) => t.title.toLowerCase().includes(query.toLowerCase()))
      : (watchedTask || tasks[0]);
    if (!target) {
      return {
        reply: query ? `I couldn't find a pending task matching "${query}".` : 'All tasks are clear right now!',
        bubble: 'No matching task',
        animation: 'idle',
        actions: []
      };
    }
    return {
      reply: `Nice rep! Marked "${target.title}" complete.`,
      bubble: 'Task done!',
      animation: 'cheering',
      actions: [{ type: 'complete_task', taskId: target.id, title: target.title }]
    };
  }

  const snoozeMatch = clause.match(/^(?:snooze|extend|push(?:\s+(?:back|task|deadline|due|by)))\s*(?:task\s+)?(?:by\s+)?(.*)$/i);
  if (snoozeMatch && !/\bpush-?ups?\b/i.test(lower)) {
    const mins = parseMinutesToken(clause) || 15;
    const target = watchedTask || tasks[0];
    if (!target) {
      return {
        reply: 'No pending task to snooze.',
        bubble: 'No pending task',
        animation: 'idle',
        actions: []
      };
    }
    return {
      reply: `Extended "${target.title}" by ${mins}m.`,
      bubble: `+${mins}m`,
      animation: 'idle',
      actions: [{ type: 'snooze_task', taskId: target.id, minutes: mins, title: target.title }]
    };
  }

  // 6. Settings / DND / wandering
  if (/\b(?:turn\s+on|enable|activate)\s+(?:dnd|do\s+not\s+disturb)\b/i.test(lower) || /^dnd\s+on$/i.test(lower)) {
    return {
      reply: 'Do Not Disturb enabled. Quiet mode engaged.',
      bubble: 'DND on',
      animation: 'focused',
      actions: [{ type: 'set_setting', patch: { dnd: true } }]
    };
  }
  if (/\b(?:turn\s+off|disable|deactivate)\s+(?:dnd|do\s+not\s+disturb)\b/i.test(lower) || /^dnd\s+off$/i.test(lower)) {
    return {
      reply: 'Do Not Disturb turned off. Ready for reminders!',
      bubble: 'DND off',
      animation: 'flex',
      actions: [{ type: 'set_setting', patch: { dnd: false } }]
    };
  }
  if (/\b(?:stop|disable|pause)\s+(?:wandering|roaming|climbing)\b/i.test(lower)) {
    return {
      reply: 'Pausing autonomous wandering. I will stay put.',
      bubble: 'Staying put',
      animation: 'idle',
      actions: [{ type: 'set_setting', patch: { roamingEnabled: false } }]
    };
  }
  if (/\b(?:start|enable|let)\s+(?:wandering|roaming|climbing|chimtu\s+wander)\b/i.test(lower)) {
    return {
      reply: 'Autonomous wandering & climbing enabled!',
      bubble: 'Roaming on!',
      animation: 'climb',
      actions: [{ type: 'set_setting', patch: { roamingEnabled: true } }]
    };
  }

  // 7. Physical / pet animations & actions
  if (/\b(push-?ups?)\b/i.test(lower)) {
    return { reply: 'Dropping for a quick set of push-ups!', bubble: 'Push-ups!', animation: 'pushups', actions: [{ type: 'pet_action', animation: 'pushups' }] };
  }
  if (/\b(curls?|dumbbell|lift|workout)\b/i.test(lower)) {
    return { reply: 'Grabbing the dumbbells — bicep curl time!', bubble: 'Curls!', animation: 'workout', actions: [{ type: 'pet_action', animation: 'workout' }] };
  }
  if (/\b(flex|biceps?)\b/i.test(lower)) {
    return { reply: 'Double-bicep flex! Looking strong today.', bubble: 'Flex!', animation: 'flex', actions: [{ type: 'pet_action', animation: 'flex' }] };
  }
  if (/\b(shadowbox|box|punch|jab)\b/i.test(lower)) {
    return { reply: 'Jab-cross combo! Staying sharp.', bubble: 'Shadowbox!', animation: 'shadowbox', actions: [{ type: 'pet_action', animation: 'shadowbox' }] };
  }
  if (/\b(stretch)\b/i.test(lower)) {
    return { reply: 'Overhead shoulder stretch! Loosen up.', bubble: 'Stretch!', animation: 'stretch', actions: [{ type: 'pet_action', animation: 'stretch' }] };
  }
  if (/\b(water|hydrate|drink|sip)\b/i.test(lower)) {
    return { reply: 'Hydration check! Taking a sip with you.', bubble: 'Hydrate!', animation: 'hydrate-anim', actions: [{ type: 'pet_action', animation: 'hydrate-anim' }] };
  }
  if (/\b(climb|jump|window|parkour)\b/i.test(lower)) {
    return { reply: 'Scouting a nearby window to climb!', bubble: 'Climbing!', animation: 'climb', actions: [{ type: 'pet_action', animation: 'climb' }] };
  }
  if (/\b(sleep|nap|rest now)\b/i.test(lower)) {
    return { reply: 'Catching some Zzzs. Wake me whenever you need me.', bubble: 'Zzz...', animation: 'sleep', actions: [{ type: 'pet_action', animation: 'sleep' }] };
  }
  if (/\b(wake|get up|rise)\b/i.test(lower)) {
    return { reply: 'Wide awake and ready for reps!', bubble: 'Awake!', animation: 'wake', actions: [{ type: 'pet_action', animation: 'wake' }] };
  }

  // 8. Queries: status, plan/next, tasks, ideas, help
  if (/\b(what\s+should\s+i\s+(?:do|focus|work\s+on)|what(?:'s|\s+is)\s+next|next\s+step|plan|recommend|suggest)\b/i.test(lower)) {
    if (focus.active) {
      return {
        reply: `You already have an active ${focus.kind} timer${focus.task ? ` for "${focus.task}"` : ''}. Stay locked in until it finishes!`,
        bubble: 'Stay locked in!',
        animation: 'focused',
        actions: []
      };
    }
    if (watchedTask) {
      const dueStr = watchedTask.timing?.label ? ` (${watchedTask.timing.label})` : '';
      return {
        reply: `Your pinned task "${watchedTask.title}"${dueStr} is up next. Say "focus 25m on ${watchedTask.title}" to start immediately.`,
        bubble: 'Tackle pinned task!',
        animation: 'flex',
        actions: []
      };
    }
    if (tasks.length > 0) {
      return {
        reply: `You have ${tasks.length} pending task(s). Top one: "${tasks[0].title}". Start a 25m focus block on it?`,
        bubble: 'Start 25m focus?',
        animation: 'flex',
        actions: []
      };
    }
    const remaining = Math.max(0, (stats.dailyGoalSessions || 4) - (stats.todaySessions || 0));
    return {
      reply: remaining > 0
        ? `No pending tasks right now, and you have ${remaining} session(s) left for today's goal. Want a 25m focus block?`
        : 'Daily goal hit and task list is clear! Pick a stretch, break, or pitch an idea.',
      bubble: remaining > 0 ? `${remaining} to goal` : 'Goal hit!',
      animation: remaining > 0 ? 'flex' : 'cheering',
      actions: []
    };
  }

  if (/\b(status|stats|streak|rank|progress|summary|how am i doing)\b/i.test(lower)) {
    const timerLine = focus.active
      ? `Active ${focus.kind}${focus.paused ? ' (paused)' : ''}: ${Math.ceil((focus.remainingSeconds || 0) / 60)}m left.`
      : 'No active timer.';
    const taskLine = watchedTask
      ? `Pinned task: "${watchedTask.title}" (${watchedTask.timing?.label || 'no deadline'}).`
      : `${tasks.length} pending task(s).`;
    return {
      reply: `Today: ${stats.todaySessions || 0}/${stats.dailyGoalSessions || 4} sessions (${stats.todayMinutes || 0}m), ${stats.streakDays || 0}d streak, Rank: ${gymRank.title}. ${timerLine} ${taskLine}`,
      bubble: `${stats.todaySessions || 0}/${stats.dailyGoalSessions || 4} today`,
      animation: 'flex',
      actions: []
    };
  }

  if (/\b(tasks?|todos?|deadlines?|due)\b/i.test(lower)) {
    if (tasks.length === 0) {
      return { reply: 'Zero pending tasks! Add one like "add task review PR in 45m".', bubble: 'Tasks clear!', animation: 'cheering', actions: [] };
    }
    const preview = tasks.slice(0, 3).map((t) => `• ${t.title}${t.timing?.label ? ` (${t.timing.label})` : ''}`).join('\n');
    return {
      reply: `Pending tasks (${tasks.length}):\n${preview}`,
      bubble: `${tasks.length} task(s)`,
      animation: 'idle',
      actions: []
    };
  }

  if (/\b(ideas?|notes?|find|search)\b/i.test(lower)) {
    const searchMatch = clause.match(/(?:about|for|matching)\s+(.+)$/i);
    const term = searchMatch ? searchMatch[1].trim().toLowerCase() : '';
    const matches = term
      ? ideas.filter((item) => String(item.idea || '').toLowerCase().includes(term))
      : ideas;
    if (matches.length === 0) {
      return {
        reply: term ? `No saved notes matched "${term}".` : 'No saved notes yet. Try "note: refactor auth flow".',
        bubble: 'No notes found',
        animation: 'idle',
        actions: []
      };
    }
    const preview = matches.slice(0, 3).map((item) => `• ${item.idea.slice(0, 70)}`).join('\n');
    return {
      reply: `Saved notes (${matches.length}):\n${preview}`,
      bubble: `${matches.length} note(s)`,
      animation: 'idle',
      actions: []
    };
  }

  if (/\b(help|commands|what can you do)\b/i.test(lower) || /^(?:hi|hello|hey|yo|sup)\b/i.test(lower)) {
    return {
      reply: 'Hey! I run 100% locally at zero cost. Try: "focus 25m on auth", "add task review PR in 1h", "note: try caching", "status", "what should I do next?", or "do pushups".',
      bubble: 'Ready to help!',
      animation: 'flex',
      actions: []
    };
  }

  return {
    reply: `Got it: "${clause.slice(0, 70)}". I didn't match a tool command—try "focus 25m", "add task ... in 30m", "note: ...", "status", or "help".`,
    bubble: 'Try "help"',
    animation: 'idle',
    actions: []
  };
}

function planLocalAgentTurn(message, context = {}, now = new Date()) {
  const cleaned = cleanClause(message);
  if (!cleaned) {
    return {
      reply: 'Tell me what to run—focus timer, task, note, or status.',
      bubble: 'Listening!',
      animation: 'idle',
      actions: [],
      provider: 'local-agent'
    };
  }

  const clauses = splitClauses(cleaned);
  if (clauses.length <= 1) {
    const single = parseSingleClause(cleaned, context, now);
    return { ...single, provider: 'local-agent' };
  }

  const replies = [];
  const actions = [];
  let animation = 'idle';
  let bubble = 'Done!';
  for (const clause of clauses) {
    const res = parseSingleClause(clause, context, now);
    replies.push(res.reply);
    if (res.actions?.length) actions.push(...res.actions);
    if (res.animation && res.animation !== 'idle') animation = res.animation;
    if (res.bubble) bubble = res.bubble;
  }

  return {
    reply: replies.join(' '),
    bubble,
    animation,
    actions,
    provider: 'local-agent'
  };
}

function evaluateAgentCheckIn(context = {}, state = {}, now = new Date()) {
  const nextState = { ...(state || {}) };
  const nowMs = now.getTime();
  if (context.sleeping || context.settings?.dnd) return null;

  const watched = context.tasks?.watchedTask;
  if (watched?.timing?.hasDue && watched.timing.remainingMs <= 5 * 60 * 1000) {
    const key = `task:${watched.id}:${watched.timing.overdue ? 'overdue' : 'soon'}`;
    if (!nextState[key] || nowMs - nextState[key] > 20 * 60 * 1000) {
      nextState[key] = nowMs;
      return {
        nextState,
        bubble: watched.timing.overdue ? 'Task overdue!' : 'Task due soon!',
        reply: watched.timing.overdue
          ? `Heads up: "${watched.title}" is ${watched.timing.label}. Want to start a 25m focus block or snooze it?`
          : `Heads up: "${watched.title}" is due in ${watched.timing.label}.`,
        animation: 'shadowbox'
      };
    }
  }

  const todaySessions = Number(context.stats?.todaySessions || 0);
  const dailyGoal = Number(context.stats?.dailyGoalSessions || 4);
  if (todaySessions >= dailyGoal) {
    const dateKey = context.stats?.dateKey || now.toISOString().slice(0, 10);
    const goalKey = `goal:${dateKey}`;
    if (!nextState[goalKey]) {
      nextState[goalKey] = nowMs;
      return {
        nextState,
        bubble: 'Daily goal hit!',
        reply: `Daily goal smashed (${todaySessions}/${dailyGoal} sessions)! Great consistency today.`,
        animation: 'cheering'
      };
    }
  }

  return null;
}

function normalizeOllamaActions(rawActions = []) {
  if (!Array.isArray(rawActions)) return [];
  const valid = [];
  for (const act of rawActions.slice(0, 4)) {
    if (!act || typeof act !== 'object') continue;
    if (act.type === 'start_timer') {
      const minutes = Math.min(180, Math.max(1, Math.round(Number(act.minutes) || 25)));
      valid.push({
        type: 'start_timer',
        minutes,
        kind: act.kind === 'break' ? 'break' : 'focus',
        task: String(act.task || '').trim().slice(0, 60)
      });
    } else if (act.type === 'pause_timer' || act.type === 'resume_timer' || act.type === 'cancel_timer') {
      valid.push({ type: act.type });
    } else if (act.type === 'add_task' && String(act.title || '').trim()) {
      valid.push({
        type: 'add_task',
        title: String(act.title).trim().slice(0, 120),
        targetAt: act.targetAt || null,
        pin: Boolean(act.pin)
      });
    } else if (act.type === 'save_idea' && String(act.idea || '').trim()) {
      valid.push({ type: 'save_idea', idea: String(act.idea).trim().slice(0, 500) });
    } else if (act.type === 'pet_action' && ALLOWED_ANIMATIONS.has(act.animation)) {
      valid.push({ type: 'pet_action', animation: act.animation });
    }
  }
  return valid;
}

async function queryLocalOllama(message, context, model = 'llama3.2', endpoint = DEFAULT_OLLAMA_URL) {
  const parsed = new URL(endpoint);
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('Ollama endpoint must be local (127.0.0.1 or localhost).');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(parsed.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        messages: [
          {
            role: 'system',
            content: 'You are Chimtu, a concise, upbeat gym-buddy desktop agent. Reply ONLY with JSON: {"reply": string, "bubble": string (max 24 chars), "animation": "idle"|"focused"|"flex"|"workout"|"pushups"|"shadowbox"|"stretch"|"hydrate-anim"|"cheering", "actions": []}.'
          },
          {
            role: 'user',
            content: JSON.stringify({ message, stats: context.stats, focus: context.focus, pendingTasks: (context.tasks?.pending || []).slice(0, 5) })
          }
        ]
      })
    });
    if (!res.ok) throw new Error(`Ollama returned ${res.status}`);
    const data = await res.json();
    const raw = JSON.parse(data?.message?.content || '{}');
    if (!raw.reply) throw new Error('Ollama returned empty reply');
    return {
      reply: String(raw.reply).trim().slice(0, 600),
      bubble: String(raw.bubble || raw.reply).trim().slice(0, 28),
      animation: ALLOWED_ANIMATIONS.has(raw.animation) ? raw.animation : 'flex',
      actions: normalizeOllamaActions(raw.actions),
      provider: `ollama:${model}`
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function runAgentTurn({ message, context = {}, provider = 'local', ollamaModel = 'llama3.2', relayToUiPath }) {
  const localPlan = planLocalAgentTurn(message, context);
  let result = localPlan;

  if (provider === 'ollama') {
    try {
      const llm = await queryLocalOllama(message, context, ollamaModel);
      result = {
        ...llm,
        actions: llm.actions.length ? llm.actions : localPlan.actions
      };
    } catch {
      result = { ...localPlan, provider: 'local-agent (ollama offline fallback)' };
    }
  } else if (provider === 'uipath' && typeof relayToUiPath === 'function') {
    const summaryNote = `[Agent] ${String(message || '').slice(0, 180)} -> ${localPlan.reply.slice(0, 280)}`;
    const sync = await relayToUiPath('idea-pitched', { idea: summaryNote });
    result = {
      ...localPlan,
      provider: sync?.synced ? 'local-agent + uipath-synced' : 'local-agent (uipath offline)'
    };
  }

  return result;
}

module.exports = {
  ALLOWED_ANIMATIONS,
  loadAgentHistory,
  appendAgentTurn,
  clearAgentHistory,
  planLocalAgentTurn,
  evaluateAgentCheckIn,
  runAgentTurn
};
