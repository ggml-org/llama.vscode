/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { Application } from '../../application';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { ChatMessage, LlmModel } from '../../types';

const createHarness = () => {
    const messages: ChatMessage[] = [
        { role: 'system', content: 'Use tools to complete the task.' },
        { role: 'user', content: 'Inspect the project.' },
    ];
    const session = {
        messages,
        newMessage: messages[1],
        lastReqTokens: 100,
        contextImage: '',
    } as AgentSession;
    const counted: ChatMessage[][] = [];
    const estimated: unknown[] = [];
    const harness = {
        session,
        counted,
        estimated,
        tokens: 100 as number | undefined,
        fallbackTokens: 100,
        summaries: 0,
        enabled: true,
        requestedModel: undefined as LlmModel | undefined,
        requestDetails: undefined as unknown,
        onSummarize: () => { harness.tokens = 100; },
    };
    const app = {
        configuration: {
            get chats_summarize_old_msgs() { return harness.enabled; },
        },
        llamaServer: {
            getToolsModelTokenLimits: async (model?: LlmModel) => {
                harness.requestedModel = model;
                return { maxInputTokens: 8192, maxOutputTokens: 1024 };
            },
            getToolsRequestDetailsFor: (model: LlmModel) => ({ model: model.name, endpoint: model.endpoint }),
            countToolsPromptTokens: async (history: ChatMessage[], _image: string, details: unknown) => {
                counted.push([...history]);
                harness.requestDetails = details;
                return history.length === 1 ? 10 : harness.tokens;
            },
            estimateToolsRequestTokens: (history: unknown) => {
                estimated.push(history);
                return Array.isArray(history) ? harness.fallbackTokens : 10;
            },
        },
        logger: { addEventLog: () => undefined },
    } as unknown as Application;
    // Exercise the real budget check without starting an agent or model.
    const agent = Object.create(LlamaAgent.prototype) as LlamaAgent;
    Object.assign(agent, {
        app,
        summarizeForSession: async () => {
            harness.summaries += 1;
            harness.onSummarize();
            return true;
        },
    });
    return { agent, state: harness };
};

suite('Agent compaction budget Test Suite', () => {
    test('recounts growing tool results during a run instead of reusing its initial token count', async () => {
        const { agent, state } = createHarness();
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), false);

        state.session.messages.push(
            { role: 'assistant', content: '', tool_calls: [
                { id: 'read-1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
            ] } as ChatMessage,
            { role: 'tool', content: 'large tool output'.repeat(2000), tool_call_id: 'read-1' },
        );
        state.tokens = 9000;
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), true);
        assert.strictEqual(state.summaries, 1);
        assert.deepStrictEqual(state.counted[1], state.session.messages);
        assert.strictEqual(state.session.lastReqTokens, 100);
    });

    test('counts the current user message once, together with system and history', async () => {
        const { agent, state } = createHarness();
        await agent.summarizeToFitCurrentBudgetForSession(state.session);
        assert.deepStrictEqual(state.counted, [state.session.messages]);
    });

    test('does not compact a fitting history because a previous request was larger', async () => {
        const { agent, state } = createHarness();
        state.session.lastReqTokens = 100000;
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), false);
        assert.strictEqual(state.summaries, 0);
    });

    test('uses the full current history for the fallback estimate too', async () => {
        const { agent, state } = createHarness();
        state.tokens = undefined;
        state.fallbackTokens = 9000;
        state.onSummarize = () => { state.fallbackTokens = 100; };
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), true);
        assert.deepStrictEqual(state.estimated[0], state.session.messages);
        assert.strictEqual(state.summaries, 1);
    });

    test('recounts after each summary until the prompt fits', async () => {
        const { agent, state } = createHarness();
        state.tokens = 9000;
        state.onSummarize = () => { state.tokens = state.summaries === 1 ? 8000 : 100; };
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), true);
        assert.strictEqual(state.summaries, 2);
        assert.strictEqual(state.counted.length, 3);
    });

    test('stops retrying if summarization does not reduce an oversized prompt', async () => {
        const { agent, state } = createHarness();
        state.tokens = 9000;
        state.session.lastReqTokens = 9000;
        state.onSummarize = () => {
            // Bound the regression even when run against the old implementation.
            if (state.summaries > 2) { throw new Error('compaction made no progress'); }
        };
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), true);
        assert.strictEqual(state.summaries, 1);
        assert.strictEqual(state.counted.length, 2);
    });

    test('uses the session model for both limits and token counting', async () => {
        const { agent, state } = createHarness();
        const model = { name: 'command-model', endpoint: 'http://example.invalid' };
        state.session.profile = { model } as AgentSession['profile'];
        await agent.summarizeToFitCurrentBudgetForSession(state.session);
        assert.strictEqual(state.requestedModel, model);
        assert.deepStrictEqual(state.requestDetails, { model: model.name, endpoint: model.endpoint });
    });

    test('does no counting or summarization when automatic compaction is disabled', async () => {
        const { agent, state } = createHarness();
        state.enabled = false;
        assert.strictEqual(await agent.summarizeToFitCurrentBudgetForSession(state.session), false);
        assert.strictEqual(state.counted.length, 0);
        assert.strictEqual(state.summaries, 0);
    });

    test('summarize does not split an assistant tool_calls message from its tool results', async () => {
        const summarizedBatches: ChatMessage[][] = [];
        const agent = new LlamaAgent({
            configuration: { chats_msgs_keep: 4 },
            prompts: { TOOLS_SYSTEM_PROMPT_ACTION: 'System prompt' },
            isAgentSelected: () => false,
        } as unknown as Application);
        const messages: ChatMessage[] = [
            { role: 'system', content: 'System prompt' },
            { role: 'user', content: 'Initial request' },
            {
                role: 'assistant',
                content: '',
                tool_calls: [
                    { id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
                    { id: 'c2', type: 'function', function: { name: 'list_dir', arguments: '{}' } },
                ],
            } as ChatMessage,
            { role: 'tool', content: 'res1', tool_call_id: 'c1' },
            { role: 'tool', content: 'res2', tool_call_id: 'c2' },
            {
                role: 'assistant',
                content: '',
                tool_calls: [
                    { id: 'c3', type: 'function', function: { name: 'edit_file', arguments: '{}' } },
                ],
            } as ChatMessage,
            { role: 'tool', content: 'res3', tool_call_id: 'c3' },
        ];
        Object.assign(agent, {
            messages,
            generateSummary: async (oldMessages: ChatMessage[]) => {
                summarizedBatches.push(oldMessages);
                return 'summary text';
            },
        });

        const ok = await agent.summarize();
        assert.strictEqual(ok, true);
        assert.strictEqual(summarizedBatches.length, 1);
        assert.deepStrictEqual(
            summarizedBatches[0].map(m => m.role),
            ['user'],
            'oldMessages must not end with an assistant tool_calls message without its tool results',
        );
        const kept = (agent as unknown as { messages: ChatMessage[] }).messages;
        assert.deepStrictEqual(
            kept.map(m => m.role),
            ['system', 'assistant', 'assistant', 'tool', 'tool', 'assistant', 'tool'],
            'kept messages must start at the assistant tool_calls message, not an orphan tool message',
        );
    });

    test('summarizeForSession does not split an assistant tool_calls message from its tool results', async () => {
        const summarizedBatches: ChatMessage[][] = [];
        const agent = Object.create(LlamaAgent.prototype) as LlamaAgent;
        const session = {
            messages: [
                { role: 'system', content: 'System prompt' },
                { role: 'user', content: 'Initial request' },
                {
                    role: 'assistant',
                    content: '',
                    tool_calls: [
                        { id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
                        { id: 'c2', type: 'function', function: { name: 'list_dir', arguments: '{}' } },
                    ],
                } as ChatMessage,
                { role: 'tool', content: 'res1', tool_call_id: 'c1' },
                { role: 'tool', content: 'res2', tool_call_id: 'c2' },
                {
                    role: 'assistant',
                    content: '',
                    tool_calls: [
                        { id: 'c3', type: 'function', function: { name: 'edit_file', arguments: '{}' } },
                    ],
                } as ChatMessage,
                { role: 'tool', content: 'res3', tool_call_id: 'c3' },
            ] as ChatMessage[],
        } as AgentSession;
        Object.assign(agent, {
            app: { configuration: { chats_msgs_keep: 4 } },
            generateSummaryForSession: async (_session: AgentSession, oldMessages: ChatMessage[]) => {
                summarizedBatches.push(oldMessages);
                return 'summary text';
            },
        });

        const ok = await (agent as unknown as { summarizeForSession: (s: AgentSession) => Promise<boolean> }).summarizeForSession(session);
        assert.strictEqual(ok, true);
        assert.strictEqual(summarizedBatches.length, 1);
        assert.deepStrictEqual(
            summarizedBatches[0].map(m => m.role),
            ['user'],
            'oldMessages must not end with an assistant tool_calls message without its tool results',
        );
        assert.deepStrictEqual(
            session.messages.map(m => m.role),
            ['system', 'assistant', 'assistant', 'tool', 'tool', 'assistant', 'tool'],
            'kept messages must start at the assistant tool_calls message, not an orphan tool message',
        );
    });

    test('summarizeForSession returns false when backing up to step boundary leaves nothing to summarize', async () => {
        let called = false;
        const agent = Object.create(LlamaAgent.prototype) as LlamaAgent;
        const session = {
            messages: [
                { role: 'system', content: 'System prompt' },
                {
                    role: 'assistant',
                    content: '',
                    tool_calls: [
                        { id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
                        { id: 'c2', type: 'function', function: { name: 'list_dir', arguments: '{}' } },
                    ],
                } as ChatMessage,
                { role: 'tool', content: 'res1', tool_call_id: 'c1' },
                { role: 'tool', content: 'res2', tool_call_id: 'c2' },
            ] as ChatMessage[],
        } as AgentSession;
        Object.assign(agent, {
            app: { configuration: { chats_msgs_keep: 2 } },
            generateSummaryForSession: async () => {
                called = true;
                return 'summary text';
            },
        });

        const ok = await (agent as unknown as { summarizeForSession: (s: AgentSession) => Promise<boolean> }).summarizeForSession(session);
        assert.strictEqual(ok, false);
        assert.strictEqual(called, false);
    });
});
