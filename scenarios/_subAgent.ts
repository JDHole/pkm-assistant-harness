import type { FixturePayload } from './_asserts.js';

/** Model-facing entry frame of a delegated sub-agent (default instruction language). */
const SUB_AGENT_FRAME = /You are the sub-agent "[^"]*" of agent /;

export function isSubAgentRequest(request: FixturePayload): boolean {
  const system = (request?.messages || []).find((message: FixturePayload) => message?.role === 'system');
  const content = Array.isArray(system?.content)
    ? system.content.map((part: FixturePayload) => part?.text || '').join('\n')
    : system?.content;
  return typeof content === 'string' && SUB_AGENT_FRAME.test(content);
}
