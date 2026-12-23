/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { LlamaToolsResponse } from '../../llama-server';
import { ChatMessage } from '../../types';

// A provider can fail after HTTP 200 (context overflow, server crash, ...).
// The agent used to push that answer into the conversation history as if the
// model had said it, so the next turn replayed its own error text as the
// assistant's previous message - and the model continued from it. The error is
// reported through `error` / `finish_reason: error`, never as an answer.

const runSession = async (responses: LlamaToolsResponse[]) => {
    const messages: ChatMessage[] = [{ role: 'system', content: 'Do the task.' }];
    const log: string[] = [];
    const session = {
        messages, originalQuery: 'Do the task.', newMessage: { role: 'user' },
        contextImage: '', sentContextImages: [], iterations: 0, startedAt: 1,
        changedFiles: new Set<string>(), deletedFiles: new Set<string>(), inSessionTexts: [],
        inSessionPending: false, options: { background: true }, abortController: new AbortController(),
        logDestination: { append: (text: string) => log.push(text) },
    } as unknown as AgentSession;

    let calls = 0;
    const agent = Object.assign(Object.create(LlamaAgent.prototype), {
        app: {
            configuration: { tools_max_iterations: 4 },
            hooks: { getHooks() {} },
            agentReminder: { getRemindersWithSession: () => '' },
            modelService: { selectDefaultToolsModelIfNone: async () => true },
            tools: {
                toolsFunc: new Map<string, (args: string) => Promise<string>>(),
                toolsFuncDesc: new Map<string, (args: string) => string>(),
                vscodeToolsSelected: new Set(),
            },
            llamaServer: {
                getAgentCompletion: async () => responses[Math.min(calls++, responses.length - 1)],
            },
        },
        lastStopRequestTime: 0,
        applyPromptVariables: async (text: string) => text,
        resolveAgentCommand: async () => ({ prompt: '' }),
        assembleQuery: async (text: string) => text,
        summarizeToFitCurrentBudgetForSession: async () => false,
        getFileChangeLinkForSession: (_session: AgentSession, filename: string) => filename,
        deliverInSessionTextsForSession() {},
        removeTodoFileForSession() {},
    }) as { executeSession(session: AgentSession): Promise<string> };

    const answer = await agent.executeSession(session);
    return { answer, calls, messages, log: log.join('') };
};

const errorResponse = (message: string): LlamaToolsResponse => ({
    choices: [{
        message: { role: 'assistant', content: null },
        finish_reason: 'error',
        error: { message },
    }],
    error: { message },
} as unknown as LlamaToolsResponse);

suite('Agent stream error handling', () => {
    test('does not push a failed turn into the conversation history', async () => {
        const { messages, answer, calls } = await runSession([errorResponse('Context exceeded')]);

        assert.strictEqual(answer, 'Context exceeded');
        // One request only: the loop must not retry from its own error text.
        assert.strictEqual(calls, 1);
        assert.ok(
            !messages.some(message => message.content?.includes('Context exceeded')),
            `error text leaked into the history: ${JSON.stringify(messages)}`
        );
        assert.strictEqual(messages.filter(message => message.role === 'assistant').length, 0);
    });

    test('reports a failed turn once in the log', async () => {
        const { log } = await runSession([errorResponse('Context exceeded')]);

        const occurrences = log.split('Error: Context exceeded').length - 1;
        assert.strictEqual(occurrences, 1, `expected one error line, log was:\n${log}`);
        assert.match(log, /Finish reason: error/);
    });

    test('keeps a successful answer in the conversation history', async () => {
        const ok: LlamaToolsResponse = {
            choices: [{ message: { role: 'assistant', content: 'All done.' }, finish_reason: 'stop' }],
        } as unknown as LlamaToolsResponse;

        const { messages, answer, calls } = await runSession([ok]);

        assert.strictEqual(answer, 'All done.');
        assert.strictEqual(calls, 1);
        assert.strictEqual(messages[messages.length - 1].role, 'assistant');
        assert.strictEqual(messages[messages.length - 1].content, 'All done.');
    });
});
