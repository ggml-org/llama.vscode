import * as assert from 'assert';
import { mkdtemp, readFile, rm, stat, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { setup, suite, teardown, test } from 'mocha';
import { AgentSession, LlamaAgent } from '../../llama-agent';
import { ChatMessage } from '../../types';
import { Utils } from '../../utils';

type Edit = { file_path: string; search: string; replace: string };
type MultiEdit = { file_path: string; edits: Array<{ old_string: string; new_string: string }> };
/** One answer from the fake model: a single tool call, a batch, or the final text. */
type Step = { id: string; name: string; args: Record<string, unknown> };
type Turn = Step[] | 'done';

async function replayEdits(turns: Turn[], queueAfter?: number) {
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
    const afterTool = () => {
        if (++executed === queueAfter) {
            session.inSessionPending = true;
            session.inSessionTexts.push('Create the file now.');
        }
    };
    const agent = Object.assign(Object.create(LlamaAgent.prototype), {
        app: {
            configuration: { tools_max_iterations: 8 },
            hooks: { getHooks() {} },
            agentReminder: { getRemindersWithSession: () => '' },
            modelService: { selectDefaultToolsModelIfNone: async () => true },
            tools: {
                toolsFunc: new Map<string, (args: string) => Promise<string>>([
                    ['edit_file', async (args: string) => {
                        const { file_path, search, replace } = JSON.parse(args) as Edit;
                        // Resolve against the temp dir so the refusal embeds a
                        // stable path, exactly as the agent's absolute paths do.
                        const result = await Utils.findReplaceFile(
                            file_path, search, replace, false, timestamps);
                        afterTool();
                        return result;
                    }],
                    ['multi_edit_file', async (args: string) => {
                        const { file_path, edits } = JSON.parse(args) as MultiEdit;
                        const result = await Utils.multiFindReplaceFile(file_path, edits, timestamps);
                        afterTool();
                        return result;
                    }],
                    // An unrelated tool, to prove it cannot reset the guard.
                    ['read_file', async () => {
                        afterTool();
                        return 'file contents';
                    }],
                ]),
                toolsFuncDesc: new Map<string, (args: string) => string>([
                    ['edit_file', (args: string) => 'Edited file ' + JSON.parse(args).file_path],
                    ['multi_edit_file', (args: string) => 'Multi-edited file ' + JSON.parse(args).file_path],
                    ['read_file', (args: string) => 'Read file'],
                ]),
                vscodeToolsSelected: new Set(),
            },
            llamaServer: {
                getAgentCompletion: async (_messages: ChatMessage[], _summary: boolean,
                    _delta: unknown, _signal: AbortSignal, _image: string, iteration: number) => {
                    const turn = turns[iteration - 1];
                    return { choices: [turn && turn !== 'done'
                        ? { message: { role: 'assistant', tool_calls: turn.map(step => ({
                            id: step.id, function: { name: step.name, arguments: JSON.stringify(step.args) },
                        })) }, finish_reason: 'tool_calls' }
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
    // One answer asking for one edit_file call on a destination that does not exist.
    const editTurn = (id: string, edit: Edit): Turn => [{ id, name: 'edit_file', args: { ...edit } }];
    const multiEditTurn = (id: string, file_path: string): Turn =>
        [{ id, name: 'multi_edit_file', args: { file_path, edits: [{ old_string: 'Old', new_string: 'New' }] } }];
    const readTurn = (id: string): Turn => [{ id, name: 'read_file', args: { file_path: 'other.md' } }];

    test('stops after the same missing destination is rejected twice and retains both results', async () => {
        const destination = join(directory, 'evidence', 'record.md');
        const edit = wrongEdit(destination);
        const result = await replayEdits([
            editTurn('edit-1', edit), editTurn('edit-2', edit), editTurn('edit-3', edit), editTurn('edit-4', edit),
        ]);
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
        const result = await replayEdits([
            editTurn('edit-1', wrongEdit(destination)),
            editTurn('edit-2', { file_path: destination, search: '', replace: contents }),
        ]);
        assert.equal(result.answer, 'Done.');
        assert.equal(result.executed, 2);
        assert.deepEqual(result.changedFiles, [destination]);
        assert.equal(await readFile(destination, 'utf8'), contents);
    });

    test('continues when different destinations fail and lists neither as changed', async () => {
        const result = await replayEdits([
            editTurn('edit-1', wrongEdit(join(directory, 'a.md'))),
            editTurn('edit-2', wrongEdit(join(directory, 'b.md'))),
        ]);
        assert.equal(result.answer, 'Done.');
        assert.equal(result.executed, 2);
        assert.deepEqual(result.changedFiles, []);
    });

    test('delivers newly queued user input before ending a repeated edit turn', async () => {
        const destination = join(directory, 'notes.md');
        const edit = wrongEdit(destination);
        const result = await replayEdits([
            editTurn('edit-1', edit), editTurn('edit-2', edit),
            editTurn('edit-3', { file_path: destination, search: '', replace: 'Full notes\n' }),
        ], 2);
        assert.equal(result.answer, 'Done.');
        assert.ok(result.messages.some(message => message.role === 'user' && message.content === 'Create the file now.'));
        assert.equal(await readFile(destination, 'utf8'), 'Full notes\n');
    });

    test('stops repeated multi_edit_file attempts on the same missing destination', async () => {
        const destination = join(directory, 'record.md');
        const result = await replayEdits([
            multiEditTurn('multi-1', destination), multiEditTurn('multi-2', destination), multiEditTurn('multi-3', destination),
        ]);
        assert.equal(result.executed, 2);
        assert.match(result.answer, /Stopped after multi_edit_file tried twice/);
        assert.deepEqual(result.results.map(message => message.tool_call_id), ['multi-1', 'multi-2']);
        // The refusal is the same creation hint the single-edit tool gives.
        assert.match(result.results[0].content ?? '', /search set to "".*complete new file/);
        assert.deepEqual(result.changedFiles, []);
        await assert.rejects(stat(destination), { code: 'ENOENT' });
    });

    test('an interleaved tool call does not reset the repeated-refusal guard', async () => {
        const destination = join(directory, 'record.md');
        const edit = wrongEdit(destination);
        const result = await replayEdits([
            editTurn('edit-1', edit), readTurn('read-1'), editTurn('edit-2', edit), editTurn('edit-3', edit),
        ]);
        // The guard fires on the third iteration: the second refusal for the same path.
        assert.equal(result.executed, 3);
        assert.match(result.answer, /Stopped after edit_file tried twice/);
        assert.deepEqual(result.results.map(message => message.tool_call_id), ['edit-1', 'read-1', 'edit-2']);
    });

    test('two refusals batched into one answer stop the turn too', async () => {
        const destination = join(directory, 'record.md');
        const edit = wrongEdit(destination);
        const result = await replayEdits([
            [{ id: 'edit-1', name: 'edit_file', args: { ...edit } }, { id: 'edit-2', name: 'edit_file', args: { ...edit } }],
            editTurn('edit-3', edit),
        ]);
        assert.equal(result.executed, 2);
        assert.match(result.answer, /Stopped after edit_file tried twice/);
        assert.deepEqual(result.changedFiles, []);
    });

    test('other edit failures are not recorded as changed files either', async () => {
        // The destination exists but was never read: the refusal is not the
        // missing-file one, so the guard must stay silent while the changed-files
        // list must still not gain an untouched file.
        const destination = join(directory, 'existing.md');
        await writeFile(destination, 'Some content\n', 'utf8');
        const result = await replayEdits([editTurn('edit-1', wrongEdit(destination))]);
        assert.equal(result.answer, 'Done.');
        assert.equal(result.executed, 1);
        assert.match(result.results[0].content ?? '', /was not read/);
        assert.deepEqual(result.changedFiles, []);
        assert.equal(await readFile(destination, 'utf8'), 'Some content\n');
    });
});
