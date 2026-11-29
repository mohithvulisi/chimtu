import { flow, onEvent, script, dataFabricCreate, out, types } from '@uipath/maestro-builder-sdk';
import { HttpWebhook } from './connectors-local/uipath-http-webhook.ts';

export default flow('1a4b4f18-3594-4bf6-a408-3e89af83ca8b')
  .schemaVersion('1.9').name('ChimtuWebhook').version('1.0.0')
  .output({ status: types.string })
  .trigger(onEvent(HttpWebhook, { connection: 'webhook', folder: 'shared' }))
  .step('parseEvent', script({ code: `const payload = JSON.parse($vars.start.output.request_body || '{}'); const body = payload.payload || {}; return { eventType: String(payload.event || 'unknown'), occurredAt: String(payload.occurredAt || new Date().toISOString()), focusMinutes: Number(body.minutes || 0), ideaText: String(body.idea || '') };` }))
  .step('logActivity', dataFabricCreate({ entity: 'ChimtuActivity', values: { EventType: out('parseEvent', 'eventType'), OccurredAt: out('parseEvent', 'occurredAt'), FocusMinutes: out('parseEvent', 'focusMinutes'), IdeaText: out('parseEvent', 'ideaText'), Source: 'Chimtu Desktop Pet' } }))
  .step('complete', script({ code: 'return "Chimtu activity logged";' }))
  .return({ status: out('complete') }).build();
