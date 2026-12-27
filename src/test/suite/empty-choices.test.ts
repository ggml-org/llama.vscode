/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { ChatContext } from '../../chat-context';
import { TextEditor } from '../../text-editor';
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

    test('TextEditor.showEditPrompt handles empty choices without throwing', async () => {
        const app = {
            configuration: { endpoint_chat: 'http://localhost:8080' },
            isChatModelSelected: () => true,
            getChatModel: () => ({ endpoint: 'http://localhost:8080' }),
            statusbar: { showTextInfo: () => {} },
            extraContext: { chunks: [] },
            llamaServer: { getChatEditCompletion: async () => ({ choices: [] }) },
        };
        const editor = Object.assign(Object.create(TextEditor.prototype), {
            app,
            selectedText: 'const x = 1;',
            context: '',
            removedSpaces: 0,
            currentSuggestion: '',
            showMultilineEditPrompt: async () => 'rename x to y',
            setSuggestionVisible: () => {},
            cleanup: async () => {
                throw new Error('cleanup should not be called on empty choices');
            },
        }) as any;

        const sel = { isEmpty: false, start: { line: 0, character: 0 }, end: { line: 0, character: 12 } };
        const mockEditor = {
            selection: sel,
            selections: [sel],
            document: {
                lineCount: 1,
                lineAt: () => ({ text: 'const x = 1;', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 12 } } }),
                getText: () => 'const x = 1;',
            },
        };

        // Should return cleanly via the "No suggestions available" branch, not catch a TypeError
        await editor.showEditPrompt(mockEditor);
        assert.strictEqual(editor.currentSuggestion, '');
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
    });

    test('LlamaAgent.processToolCallsForSession returns true on missing choices', async () => {
        const agent = Object.create(LlamaAgent.prototype) as any;
        const session = {} as AgentSession;

        const result = await agent.processToolCallsForSession({} as LlamaToolsResponse, undefined, session);
        assert.strictEqual(result, true);
    });
});
