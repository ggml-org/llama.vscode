/// <reference types="mocha" />
import * as assert from 'assert';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { setup, suite, teardown, test } from 'mocha';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { LlamaServer, LlamaToolsResponse } from '../../llama-server';
import { Application } from '../../application';
import { ChatMessage } from '../../types';

// The Agent view attaches a single audio file (.wav or .mp3) as context. The
// media slot is carried positionally through `getAgentCompletion`, so these
// tests pin:
//  - the audio payload is built as an `input_audio` part with the format
//    derived from the file suffix (wav / mp3)
//  - `iterationsCount`/`overrides` are NOT displaced by the new argument
//  - the session loop does not throw when `sentContextAudios` is absent

type CompletionArgs = {
    messages: ChatMessage[];
    isSummarization: boolean;
    imagePath: string;
    iterationsCount: number;
    overrides: unknown;
    audioPath: string;
};

const runSession = async (responses: LlamaToolsResponse[]) => {
    const messages: ChatMessage[] = [{ role: 'system', content: 'Do the task.' }];
    const log: string[] = [];
    // Deliberately WITHOUT `sentContextAudios`, like a session restored from an
    // older shape: the loop must normalise the missing list, not throw.
    const session = {
        messages, originalQuery: 'Do the task.', newMessage: { role: 'user' },
        contextImage: '', sentContextImages: [], iterations: 0, startedAt: 1,
        changedFiles: new Set<string>(), deletedFiles: new Set<string>(), inSessionTexts: [],
        inSessionPending: false, options: { background: true }, abortController: new AbortController(),
        logDestination: { append: (text: string) => log.push(text) },
        contextAudio: '/tmp/not-really-sent.wav',
    } as unknown as AgentSession;

    const seen: CompletionArgs[] = [];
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
                getAgentCompletion: async (
                    messages: ChatMessage[], isSummarization: boolean,
                    _delta: unknown, _signal: unknown, imagePath: string,
                    iterationsCount: number, overrides: unknown, audioPath: string,
                ) => {
                    seen.push({ messages, isSummarization, imagePath, iterationsCount, overrides, audioPath });
                    return responses[Math.min(calls++, responses.length - 1)];
                },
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
    return { answer, calls, seen, log: log.join(''), session };
};

const okResponse = (content: string): LlamaToolsResponse => ({
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
} as unknown as LlamaToolsResponse);

suite('Agent audio context', () => {
    test('a session without sentContextAudios still runs a turn', async () => {
        const { answer, seen } = await runSession([okResponse('All done.')]);

        assert.strictEqual(answer, 'All done.', 'the turn must not throw on a missing sentContextAudios');
        assert.strictEqual(seen.length, 1);
    });

    test('the audio path reaches getAgentCompletion without displacing iterations/overrides', async () => {
        const { seen } = await runSession([okResponse('All done.')]);

        assert.strictEqual(seen.length, 1);
        assert.strictEqual(seen[0].audioPath, '/tmp/not-really-sent.wav',
            'audioPath must be the LAST positional argument, not shifted into iterationsCount');
        // 1-based iteration counter, and the overrides object is still where it was.
        assert.strictEqual(seen[0].iterationsCount, 1);
        assert.ok(seen[0].overrides && typeof seen[0].overrides === 'object',
            `overrides must stay an object, got: ${JSON.stringify(seen[0].overrides)}`);
    });

    test('the audio is sent once per session, not on every iteration', async () => {
        const toolCall: LlamaToolsResponse = {
            choices: [{
                message: {
                    role: 'assistant', content: '',
                    tool_calls: [{ id: 'r1', type: 'function', function: { name: 'read_file', arguments: '{}' } }],
                },
                finish_reason: 'tool_calls',
            }],
        } as unknown as LlamaToolsResponse;
        const { seen } = await runSession([toolCall, okResponse('Done.')]);

        assert.ok(seen.length >= 2, `expected at least two iterations, got ${seen.length}`);
        assert.strictEqual(seen[0].audioPath, '/tmp/not-really-sent.wav');
        for (const call of seen.slice(1)) {
            assert.strictEqual(call.audioPath, '', 'audio must be dropped once it was sent');
        }
    });

    suite('buildToolsMessages', () => {
        let directory: string;
        setup(async () => { directory = await mkdtemp(join(tmpdir(), 'llama-audio-')); });
        teardown(async () => { await rm(directory, { recursive: true, force: true }); });

        const build = (audioPath: string) => {
            const server = new LlamaServer({
                configuration: { ai_api_version: 'v1', endpoint_tools: 'http://example.invalid' },
                logger: { addEventLog: () => undefined },
            } as unknown as Application);
            return (server as unknown as {
                buildToolsMessages: (m: ChatMessage[], i: string, a: string) => any[];
            }).buildToolsMessages([{ role: 'user', content: 'Hello' }], '', audioPath);
        };

        test('appends an input_audio part with the format derived from the suffix', async () => {
            const wav = join(directory, 'clip.wav');
            await writeFile(wav, Buffer.from('RIFF....WAVEfmt '));

            const messages = build(wav);
            const audioMessage = messages[messages.length - 1] as any;

            assert.strictEqual(audioMessage.role, 'user');
            const part = (audioMessage.content as any[]).find(p => p.type === 'input_audio');
            assert.ok(part, `expected an input_audio part, got: ${JSON.stringify(audioMessage.content)}`);
            assert.strictEqual(part.input_audio.format, 'wav');
            assert.strictEqual(part.input_audio.data, Buffer.from('RIFF....WAVEfmt ').toString('base64'));
        });

        test('mp3 is accepted too and reports format "mp3"', async () => {
            const mp3 = join(directory, 'clip.mp3');
            await writeFile(mp3, Buffer.from('ID3....mp3'));

            const messages = build(mp3);
            const audioMessage = messages[messages.length - 1] as any;

            assert.strictEqual(messages.length, 2, `expected the audio message, got: ${JSON.stringify(messages)}`);
            const part = (audioMessage.content as any[]).find(p => p.type === 'input_audio');
            assert.ok(part, `expected an input_audio part, got: ${JSON.stringify(audioMessage.content)}`);
            assert.strictEqual(part.input_audio.format, 'mp3');
            assert.strictEqual(part.input_audio.data, Buffer.from('ID3....mp3').toString('base64'));
        });

        test('a supported suffix matches case-insensitively', async () => {
            const upper = join(directory, 'CLIP.MP3');
            await writeFile(upper, Buffer.from('ID3'));

            const messages = build(upper);
            const part = (messages[messages.length - 1] as any).content.find(
                (p: any) => p.type === 'input_audio');
            assert.ok(part, 'an upper-case .MP3 must be accepted');
            assert.strictEqual(part.input_audio.format, 'mp3');
        });

        test('an unsupported suffix adds no audio message', async () => {
            const ogg = join(directory, 'clip.ogg');
            await writeFile(ogg, Buffer.from('OggS....'));

            const messages = build(ogg);
            assert.strictEqual(messages.length, 1, 'no media message for an unsupported format');
        });

        test('a missing file adds no audio message and does not throw', async () => {
            const messages = build(join(directory, 'nope.wav'));
            assert.strictEqual(messages.length, 1);
        });
    });
});
