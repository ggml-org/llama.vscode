/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { ChatContext } from '../../chat-context';
import { LlamaServer, LlamaToolsResponse } from '../../llama-server';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { ChatMessage } from '../../types';

suite('Empty or missing choices handling', () => {
    test('ChatContext.getRagContextChunks returns [] on empty choices', async () => {
        const ctx = Object.create(ChatContext.prototype) as ChatContext;
        (ctx as any).app = {
            statusbar: { showTextInfo: () => {} },
            configuration: { getUiText: (s: string) => s },
            prompts: { CHAT_GET_KEY_WORDS: '{prompt}', replaceOnePlaceholder: (_t: string, _k: string, v: string) => v },
            llamaServer: { getChatCompletion: async () => ({ choices: [] }) },
        };
        ctx.getRagContextChunks = ChatContext.prototype.constructor
            ? (new (ChatContext as any)((ctx as any).app)).getRagContextChunks
            : ctx.getRagContextChunks;

        const result = await ctx.getRagContextChunks('test query');
        assert.deepStrictEqual(result, []);
    });

    test('ChatContext.getRagContextChunks returns [] on missing choices', async () => {
        const app = {
            statusbar: { showTextInfo: () => {} },
            configuration: { getUiText: (s: string) => s },
            prompts: { CHAT_GET_KEY_WORDS: '{prompt}', replaceOnePlaceholder: (_t: string, _k: string, v: string) => v },
            llamaServer: { getChatCompletion: async () => ({}) },
        };
        const ctx = new (ChatContext as any)(app) as ChatContext;

        const result = await ctx.getRagContextChunks('test query');
        assert.deepStrictEqual(result, []);
    });

    test('LlamaServer.handleOpenAICompletion returns undefined on empty OpenAI choices', async () => {
        const server = Object.assign(Object.create(LlamaServer.prototype), {
            app: {
                configuration: {
                    openai_client: {
                        completions: {
                            create: async () => ({ choices: [] }),
                        },
                    },
                    openai_client_model: 'test-model',
                    openai_prompt_template: '{inputPrefix}{prompt}{inputSuffix}',
                    n_prefix: 100,
                    n_suffix: 100,
                    n_predict: 16,
                },
                prompts: {
                    replacePlaceholders: (tpl: string) => tpl,
                },
            },
            defaultRequestParams: { top_p: 0.9, stream: false },
        }) as any;

        const result = await server.handleOpenAICompletion([], 'prefix', 'suffix', 'prompt', false);
        assert.strictEqual(result, undefined);
    });

    test('LlamaAgent.generateSummary throws Error generating summary on missing choices', async () => {
        const agent = Object.assign(Object.create(LlamaAgent.prototype), {
            app: {
                llamaServer: {
                    getAgentCompletion: async () => ({}),
                },
            },
        }) as any;

        await assert.rejects(
            () => agent.generateSummary([{ role: 'user', content: 'hi' }]),
            (err: Error) => err.message === 'Error generating summary'
        );
    });

    test('LlamaAgent.generateSummaryForSession throws Error generating summary on missing choices', async () => {
        const agent = Object.assign(Object.create(LlamaAgent.prototype), {
            app: {
                llamaServer: {
                    getAgentCompletion: async () => ({}),
                },
            },
            buildSessionOverrides: () => ({}),
        }) as any;

        const session = { abortController: new AbortController() } as unknown as AgentSession;
        await assert.rejects(
            () => agent.generateSummaryForSession(session, [{ role: 'user', content: 'hi' }]),
            (err: Error) => err.message === 'Error generating summary'
        );
    });

    test('LlamaAgent.executeSession handles empty choices gracefully', async () => {
        const log: string[] = [];
        const session = {
            messages: [{ role: 'system', content: 'Do the task.' }] as ChatMessage[],
            originalQuery: 'Do the task.',
            newMessage: { role: 'user' },
            contextImage: '',
            sentContextImages: [],
            iterations: 0,
            startedAt: 1,
            changedFiles: new Set<string>(),
            deletedFiles: new Set<string>(),
            inSessionTexts: [],
            inSessionPending: false,
            options: { background: true },
            abortController: new AbortController(),
            logDestination: { append: (text: string) => log.push(text) },
        } as unknown as AgentSession;

        const agent = Object.assign(Object.create(LlamaAgent.prototype), {
            app: {
                configuration: { tools_max_iterations: 2 },
                hooks: { getHooks() {} },
                agentReminder: { getRemindersWithSession: () => '' },
                modelService: { selectDefaultToolsModelIfNone: async () => true },
                logger: { addEventLog: () => {} },
                tools: {
                    toolsFunc: new Map(),
                    toolsFuncDesc: new Map(),
                    vscodeToolsSelected: new Set(),
                },
                llamaServer: {
                    getAgentCompletion: async () => ({ choices: [] } as unknown as LlamaToolsResponse),
                },
            },
            lastStopRequestTime: 0,
            applyPromptVariables: async (text: string) => text,
            resolveAgentCommand: async () => ({ prompt: '' }),
            assembleQuery: async (text: string) => text,
            summarizeToFitCurrentBudgetForSession: async () => false,
            getFileChangeLinkForSession: (_s: AgentSession, f: string) => f,
            deliverInSessionTextsForSession() {},
            removeTodoFileForSession() {},
        }) as { executeSession(session: AgentSession): Promise<string> };

        const answer = await agent.executeSession(session);
        assert.strictEqual(answer, 'No response from AI');
        assert.strictEqual(session.response, 'No response from AI');
        assert.ok(log.some(entry => entry.includes('No response from AI')));
    });

    test('LlamaAgent.executeSession resets foreground agent state on error response without choices', async () => {
        const log: string[] = [];
        const stateCalls: Array<{ state: string; inProgress: boolean }> = [];
        const session = {
            messages: [{ role: 'system', content: 'Do the task.' }] as ChatMessage[],
            originalQuery: 'Do the task.',
            newMessage: { role: 'user' },
            contextImage: '',
            sentContextImages: [],
            iterations: 0,
            startedAt: 1,
            changedFiles: new Set<string>(),
            deletedFiles: new Set<string>(),
            inSessionTexts: [],
            inSessionPending: false,
            options: { background: false },
            abortController: new AbortController(),
            logDestination: { append: (text: string) => log.push(text) },
        } as unknown as AgentSession;

        const agent = Object.assign(Object.create(LlamaAgent.prototype), {
            app: {
                configuration: { tools_max_iterations: 2 },
                hooks: { getHooks() {} },
                agentReminder: { getRemindersWithSession: () => '' },
                modelService: { selectDefaultToolsModelIfNone: async () => true },
                logger: { addEventLog: () => {} },
                tools: {
                    toolsFunc: new Map(),
                    toolsFuncDesc: new Map(),
                    vscodeToolsSelected: new Set(),
                },
                llamaServer: {
                    getAgentCompletion: async () => ({ error: { message: 'backend error' } } as unknown as LlamaToolsResponse),
                },
            },
            lastStopRequestTime: 0,
            setAgentState(state: string, inProgress: boolean) {
                stateCalls.push({ state, inProgress });
            },
            applyPromptVariables: async (text: string) => text,
            resolveAgentCommand: async () => ({ prompt: '' }),
            assembleQuery: async (text: string) => text,
            summarizeToFitCurrentBudgetForSession: async () => false,
            getFileChangeLinkForSession: (_s: AgentSession, f: string) => f,
            deliverInSessionTextsForSession() {},
            removeTodoFileForSession() {},
        }) as { executeSession(session: AgentSession): Promise<string> };

        const answer = await agent.executeSession(session);
        assert.strictEqual(answer, 'backend error');
        assert.strictEqual(session.response, 'backend error');
        assert.ok(log.some(entry => entry.includes('Error: backend error')));
        assert.ok(
            stateCalls.some(call => call.inProgress === false && call.state === 'Error'),
            `expected setAgentState("Error", false), got ${JSON.stringify(stateCalls)}`
        );
    });

    test('LlamaAgent.processToolCallsForSession returns true on missing choices', async () => {
        const agent = Object.create(LlamaAgent.prototype) as any;
        const session = {} as AgentSession;

        const result = await agent.processToolCallsForSession({} as LlamaToolsResponse, undefined, session);
        assert.strictEqual(result, true);
    });
});
