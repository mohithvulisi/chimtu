import { flow, onEvent, script, dataFabricCreate, out, types } from '@uipath/maestro-builder-sdk';
import { HttpWebhook } from './connectors-local/uipath-http-webhook.ts';

export default flow('1a4b4f18-3594-4bf6-a408-3e89af83ca8b')
  .schemaVersion('1.9').name('ChimtuWebhook').version('1.0.0')
  .output({ status: types.string })
  .trigger(onEvent(HttpWebhook, { connection: 'webhook', folder: 'shared' }))
  .step('parseEvent', script({
    code: `const rawBody = $vars.start.output.request_body;
let payload = JSON.parse('{}');
if (typeof rawBody === 'string' && rawBody.trim()) {
  try { payload = JSON.parse(rawBody); } catch { throw new Error('Invalid JSON payload in webhook request_body.'); }
} else if (rawBody && typeof rawBody === 'object') {
  payload = rawBody;
}
const body = payload && typeof payload.payload === 'object' && payload.payload !== null ? payload.payload : JSON.parse('{}');
const rawEvent = String(payload.event || '').trim();
if (rawEvent !== 'idea-pitched' && rawEvent !== 'focus-complete') {
  throw new Error('Unsupported or missing Chimtu event type.');
}
const rawMinutes = Number(body.minutes);
const focusMinutes = Number.isFinite(rawMinutes) && rawMinutes >= 0 ? rawMinutes : 0;
const occurredAt = String(payload.occurredAt || new Date().toISOString());
const ideaText = String(body.idea || '').trim().slice(0, 500);
if (rawEvent === 'idea-pitched' && !ideaText) {
  throw new Error('Missing idea text for idea-pitched event.');
}
return { eventType: rawEvent, occurredAt, focusMinutes, ideaText };`
  }))
  .step('logActivity', dataFabricCreate({
    entity: 'ChimtuActivity',
    values: {
      EventType: out('parseEvent', 'eventType'),
      OccurredAt: out('parseEvent', 'occurredAt'),
      FocusMinutes: out('parseEvent', 'focusMinutes'),
      IdeaText: out('parseEvent', 'ideaText'),
      Source: 'Chimtu Desktop Pet'
    }
  }))
  .step('complete', script({ code: 'return { message: "Chimtu activity logged", eventType: $vars.parseEvent.output.eventType };' }))
  .return({ status: out('complete', 'message') }).build();
