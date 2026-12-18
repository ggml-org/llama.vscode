import * as assert from 'assert';
import { AddressInfo } from 'net';
import { createServer } from 'http';
import { suite, test } from 'mocha';
import type { Application } from '../../application';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { AgentContextTurn, AgentRequestOverrides, LlamaServer } from '../../llama-server';
import { CHECKPOINT_TOOL_NAME, checkpointSummaryMessages, inspectCheckpointCalls,
    parseCheckpointSummary } from '../../services/agent-context-checkpoint';
import { ChatMessage } from '../../types';

const call = (name: string, args: string, id = 'call-1') => ({
    id, function: { name, arguments: args },
});

suite('Agent context checkpoints', () => {
    test('accepts a bounded checkpoint only as a complete, standalone tool call', () => {
        const checkpoint = call(CHECKPOINT_TOOL_NAME, '{"focus":"Preserve passing tests and next file"}');
        assert.deepStrictEqual(inspectCheckpointCalls([checkpoint], true, 'tool_calls'),
            { valid: true, focus: 'Preserve passing tests and next file' });
        assert.strictEqual(inspectCheckpointCalls([checkpoint], false, 'tool_calls').valid, false);
        assert.strictEqual(inspectCheckpointCalls([checkpoint, call('read_file', '{}', 'call-2')],
            true, 'tool_calls').valid, false);
    });

    test('rejects the entire batch if a command is incomplete or generation was cut short', () => {
        const complete = call('read_file', '{"path":"source.ts"}', 'call-1');
        const partial = call('run_terminal_command', '{"command":"unfinished', 'call-2');
        assert.strictEqual(inspectCheckpointCalls([complete, partial], true, 'tool_calls').valid, false);
        assert.strictEqual(inspectCheckpointCalls([complete], true, 'length').valid, false);
        assert.strictEqual(inspectCheckpointCalls([complete], true, 'tool_calls', true).valid, false);
        assert.strictEqual(inspectCheckpointCalls([complete], true, 'tool_calls').valid, true);
    });

    test('archives tool history as data and rejects summaries missing continuity fields', () => {
        const history = [
            { role: 'assistant', tool_calls: [call('run_terminal_command', '{"command":"partial')] },
            { role: 'tool', content: 'Invalid JSON', tool_call_id: 'call-1' },
        ];
        const summaryRequest = checkpointSummaryMessages(history, 'Preserve the intended next check');
        assert.deepStrictEqual(summaryRequest.map(message => message.role), ['system', 'user']);
        assert.match(summaryRequest[1].content ?? '', /Invalid JSON/);
        assert.match(summaryRequest[1].content ?? '', /Preserve the intended next check/);
        assert.throws(() => parseCheckpointSummary('Checkpoint done'));
        assert.throws(() => parseCheckpointSummary('{"verified_state":"Build passed","constraints":"Read only"}'));
        assert.strictEqual(parseCheckpointSummary('{"verified_state":"Build passed","constraints":"Read only","next_action":"Inspect tests"}'),
            'Verified state: Build passed\nConstraints: Read only\nNext action: Inspect tests');
    });

    test('measures the metered request with its tools, caps generation and leaves saved messages alone', async () => {
        type Request = { messages: ChatMessage[]; model: string; tools: { function: { name: string } }[];
            tool_choice: string; content?: string };
        const posted: Request[] = [];
        let fixturePromptSize = 118000;
        const fixture = createServer(async (request, response) => {
            response.setHeader('Content-Type', 'application/json');
            if (request.url === '/v1/models') {
                response.end(JSON.stringify({ data: [{ id: 'fixture-model', owned_by: 'llamacpp' }] }));
                return;
            }
            if (request.url === '/props?model=fixture-model&autoload=false') {
                response.end(JSON.stringify({ default_generation_settings: { n_ctx: 131072 } }));
                return;
            }
            const chunks: Buffer[] = [];
            for await (const chunk of request) chunks.push(chunk);
            const body = JSON.parse(Buffer.concat(chunks).toString()) as Request;
            posted.push(body);
            if (request.url === '/apply-template') {
                response.end(JSON.stringify({ prompt: JSON.stringify(body) }));
            } else if (request.url === '/tokenize') {
                const measured = fixturePromptSize + (body.content?.includes('Agent context meter') ? 100 : 0);
                response.end(JSON.stringify({ tokens: Array(measured).fill(1) }));
            } else {
                response.statusCode = 404;
                response.end('{}');
            }
        });
        await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve));
        try {
            const endpoint = `http://127.0.0.1:${(fixture.address() as AddressInfo).port}`;
            const server = Object.assign(Object.create(LlamaServer.prototype), {
                app: {
                    configuration: { lm_max_input_tokens: 262144, lm_max_output_tokens: 32768, ai_api_version: 'v1' },
                    logger: { addEventLog() {} },
                    tools: {
                        addSelectedTools() {},
                        getTools: () => [{ type: 'function', function: { name: 'read_file' } }],
                        vscodeTools: [],
                    },
                },
                getToolsRequestDetails: () => ({ endpoint, model: 'fixture-model', requestConfig: {} }),
            }) as LlamaServer;
            const limits = await server.getToolsModelTokenLimits(undefined, true);
            assert.deepStrictEqual(limits, { maxInputTokens: 131072, maxOutputTokens: 32768 });
            const messages = [{ role: 'system', content: 'Follow the task.' }, { role: 'user', content: 'Inspect one file.' }];
            const turn = await server.prepareAgentContextTurn(messages, 1, limits, {}, undefined);
            assert.strictEqual(turn.promptTokens, 118100);
            assert.strictEqual(turn.request.max_tokens, 12716);
            assert.strictEqual(turn.checkpointOffered, true);
            const metered = posted[2];
            assert.strictEqual(metered.model, 'fixture-model');
            assert.deepStrictEqual(metered.tools.map(tool => tool.function.name), ['read_file', CHECKPOINT_TOOL_NAME]);
            assert.strictEqual(metered.messages[0].content, 'Follow the task.');
            assert.match(metered.messages[1].content ?? '', /118000 used of 131072 tokens/);
            assert.deepStrictEqual(turn.request.messages, metered.messages);
            assert.strictEqual(messages[0].content, 'Follow the task.');
            assert.strictEqual(messages.length, 2);

            const handoff = await server.prepareAgentContextTurn(messages, 2, limits, {}, undefined, true);
            assert.strictEqual(handoff.request.tool_choice, 'none');
            assert.deepStrictEqual(handoff.request.tools, []);
            assert.strictEqual(handoff.request.max_tokens, 1024);
            assert.strictEqual(handoff.checkpointOffered, false);

            fixturePromptSize = 130908;
            const incident = await server.prepareAgentContextTurn(messages, 3, limits, {}, undefined);
            assert.strictEqual(incident.promptTokens, 131008);
            assert.strictEqual(incident.outputTokens, 0,
                'A request as large as the interrupted Qwen4 prompt leaves no safe output budget');

            fixturePromptSize = 3000;
            for (const [window, reserve, minimum] of [[8192, 2048, 512], [16384, 4096, 1024]]) {
                const small = await server.prepareAgentContextTurn(messages, 1,
                    { maxInputTokens: window, maxOutputTokens: 32768 }, {}, undefined);
                assert.strictEqual(small.outputTokens, reserve);
                assert.strictEqual(small.minimumTokens, minimum);
                assert.match(small.request.messages[1].content ?? '', new RegExp(`Planning reserve: ${reserve} tokens`));
            }
        } finally {
            await new Promise<void>((resolve, reject) => fixture.close(error => error ? reject(error) : resolve()));
        }
    });

    function createAgentFixture(originalTokens: number, summarizedTokens: number) {
        const original: ChatMessage[] = [{ role: 'user', content: 'original' }];
        const summary: ChatMessage[] = [{ role: 'assistant', content: 'summary' }];
        const logged: string[] = [];
        const requests: { textOnly: boolean; offerCheckpoint: boolean; status: string }[] = [];
        const summaryFocus: string[] = [];
        const session = {
            messages: original, iterations: 7, abortController: new AbortController(),
            logDestination: { append: (line: string) => logged.push(line) },
        } as unknown as AgentSession;
        const agent = Object.create(LlamaAgent.prototype) as unknown as {
            prepareCheckpointTurn(session: AgentSession, overrides: AgentRequestOverrides,
                focus: string | undefined, textOnly: boolean): Promise<AgentContextTurn>;
        };
        Object.assign(agent, {
            app: {
                configuration: { chats_summarize_old_msgs: true },
                llamaServer: {
                    getToolsModelTokenLimits: async () => ({ maxInputTokens: 8192, maxOutputTokens: 4096 }),
                    prepareAgentContextTurn: async (messages: ChatMessage[], _iteration: number,
                        _limits: unknown, _overrides: unknown, _signal: AbortSignal, textOnly: boolean,
                        offerCheckpoint: boolean, status: string) => {
                        requests.push({ textOnly, offerCheckpoint, status });
                        const promptTokens = messages === original ? originalTokens : summarizedTokens;
                        return { promptTokens, outputTokens: 8192 - promptTokens,
                            minimumTokens: textOnly ? 128 : 2048, textOnly, checkpointOffered: offerCheckpoint };
                    },
                },
            } as unknown as Application,
            summarizeForSession: async (active: AgentSession, checkpoint: { focus: string }) => {
                summaryFocus.push(checkpoint.focus);
                active.messages = summary;
                return true;
            },
        });
        return { agent, session, original, summary, logged, requests, summaryFocus };
    }

    test('lets the model compact early and verifies the new prompt before it continues', async () => {
        const { agent, session, summary, logged, requests, summaryFocus } = createAgentFixture(4000, 1000);
        const turn = await agent.prepareCheckpointTurn(session, {}, 'Keep test results', false);
        assert.deepStrictEqual(summaryFocus, ['Keep test results']);
        assert.strictEqual(session.messages, summary);
        assert.strictEqual(turn.promptTokens, 1000);
        assert.strictEqual(turn.checkpointOffered, false);
        assert.match(requests[requests.length - 1].status, /checkpoint completed/);
        assert.match(logged.join(''), /4000 to 1000 prompt tokens/);
    });

    test('keeps the planning reserve flexible and keeps original messages if a summary fails to shrink', async () => {
        const { agent, session, original, requests, summaryFocus } = createAgentFixture(5500, 5500);
        const ordinary = await agent.prepareCheckpointTurn(session, {}, undefined, false);
        assert.strictEqual(ordinary.outputTokens, 2692);
        assert.deepStrictEqual(summaryFocus, []);
        const refused = await agent.prepareCheckpointTurn(session, {}, 'Keep test results', false);
        assert.strictEqual(session.messages, original);
        assert.strictEqual(refused.checkpointOffered, false);
        const resumed = requests[requests.length - 1];
        assert.strictEqual(resumed.textOnly, false);
        assert.strictEqual(resumed.offerCheckpoint, false);
        assert.match(resumed.status, /kept the original history/);
    });

    test('uses text-only handoff when compaction cannot safely make room for another tool turn', async () => {
        const { agent, session, original, requests } = createAgentFixture(7950, 8010);
        const turn = await agent.prepareCheckpointTurn(session, {}, undefined, false);
        assert.strictEqual(session.messages, original);
        assert.strictEqual(turn.textOnly, true);
        assert.strictEqual(requests.length, 3);
    });

    test('the agent loop keeps a partial command out of history and generates a handoff instead', async () => {
        const messages: ChatMessage[] = [{ role: 'system', content: 'System' }];
        const session = {
            messages, originalQuery: 'Inspect the project', newMessage: { role: 'user' },
            contextImage: '', sentContextImages: [], iterations: 0, startedAt: 1,
            changedFiles: new Set(), deletedFiles: new Set(), inSessionTexts: [],
            options: { background: true }, abortController: new AbortController(),
            logDestination: { append() {} },
        } as unknown as AgentSession;
        const observedModes: boolean[] = [];
        const agent = Object.assign(Object.create(LlamaAgent.prototype), {
            app: {
                configuration: { tools_context_checkpoints: true, tools_max_iterations: 4 },
                hooks: { getHooks: () => undefined },
                agentReminder: { getRemindersWithSession: () => '' },
                modelService: { selectDefaultToolsModelIfNone: async () => true },
                llamaServer: {
                    getAgentCompletion: async (_messages: ChatMessage[], _summary: boolean,
                        _delta: unknown, _signal: unknown, _image: string, _iteration: number,
                        overrides: AgentRequestOverrides) => {
                        const textOnly = Boolean(overrides.contextTurn?.textOnly);
                        observedModes.push(textOnly);
                        return { choices: [textOnly
                            ? { message: { role: 'assistant', content: 'Resume by inspecting source.ts.' }, finish_reason: 'stop' }
                            : { message: { role: 'assistant', tool_calls: [call('run_terminal_command', '{"command":"incomplete')] },
                                finish_reason: 'length' }] };
                    },
                },
            },
            applyPromptVariables: async (text: string) => text,
            resolveAgentCommand: async () => ({ prompt: '' }),
            assembleQuery: async (text: string) => text,
            prepareCheckpointTurn: async (_session: AgentSession, _overrides: AgentRequestOverrides,
                _focus: unknown, textOnly: boolean) => ({
                textOnly, checkpointOffered: !textOnly, outputTokens: 2048, minimumTokens: 128,
            }),
            processToolCallsForSession: async () => { throw Error('Invalid tool batch reached execution'); },
            deliverInSessionTextsForSession() {},
            removeTodoFileForSession() {},
        }) as { executeSession(session: AgentSession): Promise<string> };
        assert.strictEqual(await agent.executeSession(session), 'Resume by inspecting source.ts.');
        assert.deepStrictEqual(observedModes, [false, true]);
        assert.deepStrictEqual(messages.map(message => message.role), ['system', 'user', 'assistant']);
        assert.ok(!JSON.stringify(messages).includes('run_terminal_command'));
    });
});
