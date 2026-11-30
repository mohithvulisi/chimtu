import { flow, manual, script, inlineAgent, dataFabricCreate, out, types } from '@uipath/maestro-builder-sdk';

export default flow('24ac26b6-3f7d-4cce-bcd4-88f5efacd2d7')
  .schemaVersion('1.9')
  .name('ChimtuAgent')
  .version('1.0.0')
  .input({
    message: types.string,
    contextSummary: types.string
  })
  .output({
    reply: types.string,
    bubble: types.string,
    animation: types.string,
    actionType: types.string,
    actionPayload: types.string
  })
  .trigger(manual(), { version: '1.0' })
  .step('prepare', script({
    code: `const message = String($vars.start.output.message || '').trim().slice(0, 500);
if (!message) {
  throw new Error('Missing user message for ChimtuAgent.');
}
const contextSummary = String($vars.start.output.contextSummary || 'No extra context').trim().slice(0, 1500);
return { message, contextSummary, occurredAt: new Date().toISOString() };`
  }))
  .step('coach', inlineAgent({
    model: 'gpt-5.4',
    systemPrompt:
      'You are Chimtu, a micro 3D gym-buddy desktop companion and productivity agent. ' +
      'Respond concisely, encouragingly, and practically. ' +
      'Return a result conforming to the output schema. ' +
      'reply: helpful 1-2 sentence response for the Agent Console. ' +
      'bubble: ultra-short phrase under 24 characters for the 80x92 pet speech bubble. ' +
      'animation: one of idle, focused, flex, workout, pushups, shadowbox, stretch, hydrate-anim, cheering. ' +
      'actionType: one of none, start_timer, pause_timer, resume_timer, cancel_timer, add_task, save_idea, pet_action. ' +
      'actionPayload: concise parameter string for actionType, or empty string when none.',
    userPrompt: 'User request: {{input.message}}\nDesktop context: {{input.contextSummary}}',
    inputs: {
      message: out('prepare', 'message'),
      contextSummary: out('prepare', 'contextSummary')
    },
    returns: {
      reply: 'string',
      bubble: 'string',
      animation: 'string',
      actionType: 'string',
      actionPayload: 'string'
    }
  }))
  .step('logTurn', dataFabricCreate({
    entity: 'ChimtuActivity',
    values: {
      EventType: 'agent-turn',
      OccurredAt: out('prepare', 'occurredAt'),
      FocusMinutes: 0,
      IdeaText: out('prepare', 'message'),
      Source: 'Chimtu Agent'
    }
  }))
  .return({
    reply: out('coach', 'reply'),
    bubble: out('coach', 'bubble'),
    animation: out('coach', 'animation'),
    actionType: out('coach', 'actionType'),
    actionPayload: out('coach', 'actionPayload')
  })
  .build();
