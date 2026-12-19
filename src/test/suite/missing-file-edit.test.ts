import * as assert from 'assert';
import { mkdtemp, readFile, rm, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { setup, suite, teardown, test } from 'mocha';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { ChatMessage } from '../../types';
import { Utils } from '../../utils';

type Edit = { file_path: string; search: string; replace: string };

async function replayEdits(edits: Edit[], queueAfter?: number) {
    const messages: ChatMessage[] = [{ role: 'system', content: 'Move the evidence.' }];
    const log: string[] = [];
    const session = {
        messages, originalQuery: 'Move the evidence.', newMessage: { role: 'user' },
        contextImage: '', sentContextImages: [], iterations: 0, startedAt: 1,
        changedFiles: new Set<string>(), deletedFiles: new Set<string>(), inSessionTexts: [],
        inSessionPending: false, options: { background: true }, abortController: new AbortController(),
        logDestination: { append: (text: string) => log.push(text) },
    } as unknown as AgentSession;
    let executed = 0;
    const timestamps = new Map<string, number>();
    const agent = Object.assign(Object.create(LlamaAgent.prototype), {
        app: {
            configuration: { tools_max_iterations: 8 },
            hooks: { getHooks() {} },
            agentReminder: { getRemindersWithSession: () => '' },
            modelService: { selectDefaultToolsModelIfNone: async () => true },
            tools: {
                toolsFunc: new Map([['edit_file', async (args: string) => {
                    const { file_path, search, replace } = JSON.parse(args) as Edit;
                    const result = await Utils.findReplaceFile(file_path, search, replace, false, timestamps);
                    if (++executed === queueAfter) {
                        session.inSessionPending = true;
                        session.inSessionTexts.push('Create the file now.');
                    }
                    return result;
                }]]),
                toolsFuncDesc: new Map([['edit_file', (args: string) => 'Edited file ' + JSON.parse(args).file_path]]),
                vscodeToolsSelected: new Set(),
            },
            llamaServer: {
                getAgentCompletion: async (_messages: ChatMessage[], _summary: boolean,
                    _delta: unknown, _signal: AbortSignal, _image: string, iteration: number) => {
                    const edit = edits[iteration - 1];
                    return { choices: [edit
                        ? { message: { role: 'assistant', tool_calls: [{
                            id: `edit-${iteration}`, function: { name: 'edit_file', arguments: JSON.stringify(edit) },
                        }] }, finish_reason: 'tool_calls' }
                        : { message: { role: 'assistant', content: 'Done.' }, finish_reason: 'stop' }] };
                },
            },
        },
        lastStopRequestTime: 0,
        applyPromptVariables: async (text: string) => text,
        resolveAgentCommand: async () => ({ prompt: '' }),
        assembleQuery: async (text: string) => text,
        summarizeToFitCurrentBudgetForSession: async () => false,
        getFileChangeLinkForSession: (_session: AgentSession, filename: string) => filename,
        deliverInSessionTextsForSession() {
            for (const text of session.inSessionTexts) messages.push({ role: 'user', content: text });
            session.inSessionTexts = [];
            session.inSessionPending = false;
        },
        removeTodoFileForSession() {},
    }) as { executeSession(session: AgentSession): Promise<string> };
    const answer = await agent.executeSession(session);
    return { answer, executed, messages, changedFiles: [...session.changedFiles], log: log.join(''),
        results: messages.filter(message => message.role === 'tool') };
}

suite('Missing file edit recovery', () => {
    let directory: string;
    setup(async () => { directory = await mkdtemp(join(tmpdir(), 'llama-missing-edit-')); });
    teardown(async () => { await rm(directory, { recursive: true, force: true }); });

    const wrongEdit = (file_path: string): Edit => ({ file_path, search: 'Old source text', replace: 'Short fragment' });

    test('stops after the same missing destination is rejected twice and retains both results', async () => {
        const destination = join(directory, 'evidence', 'record.md');
        const edit = wrongEdit(destination);
        const result = await replayEdits([edit, edit, edit, edit]);
        assert.equal(result.executed, 2);
        assert.match(result.answer, /Stopped after edit_file tried twice/);
        assert.deepEqual(result.results.map(message => message.tool_call_id), ['edit-1', 'edit-2']);
        assert.match(result.results[0].content ?? '', /search set to "".*complete new file/);
        assert.deepEqual(result.changedFiles, []);
        assert.doesNotMatch(result.log, /Files changes:/);
        await assert.rejects(stat(destination), { code: 'ENOENT' });
    });

    test('accepts a corrected creation and writes the complete contents', async () => {
        const destination = join(directory, 'evidence', 'record.md');
        const contents = '# Evidence\n\nThe whole record stays here.\n';
        const result = await replayEdits([wrongEdit(destination), { file_path: destination, search: '', replace: contents }]);
        assert.equal(result.answer, 'Done.');
        assert.equal(result.executed, 2);
        assert.deepEqual(result.changedFiles, [destination]);
        assert.equal(await readFile(destination, 'utf8'), contents);
    });

    test('continues when different destinations fail and lists neither as changed', async () => {
        const result = await replayEdits([wrongEdit(join(directory, 'a.md')), wrongEdit(join(directory, 'b.md'))]);
        assert.equal(result.answer, 'Done.');
        assert.equal(result.executed, 2);
        assert.deepEqual(result.changedFiles, []);
    });

    test('delivers newly queued user input before ending a repeated edit turn', async () => {
        const destination = join(directory, 'notes.md');
        const edit = wrongEdit(destination);
        const result = await replayEdits([edit, edit, { file_path: destination, search: '', replace: 'Full notes\n' }], 2);
        assert.equal(result.answer, 'Done.');
        assert.ok(result.messages.some(message => message.role === 'user' && message.content === 'Create the file now.'));
        assert.equal(await readFile(destination, 'utf8'), 'Full notes\n');
    });
});
