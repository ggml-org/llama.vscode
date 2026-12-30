/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test, setup, teardown } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { Git } from '../../git';

suite('Commit message repository', () => {
    const realGetExtension = Object.getOwnPropertyDescriptor(vscode.extensions, 'getExtension')!;
    const realShowQuickPick = Object.getOwnPropertyDescriptor(vscode.window, 'showQuickPick')!;
    const realShowErrorMessage = Object.getOwnPropertyDescriptor(vscode.window, 'showErrorMessage')!;
    let repositories: any[];
    let diffs: string[];
    let prompts: string[];
    let pickers: any[][];
    let errors: string[];
    let pick: (items: any[]) => any;

    const repository = (path: string, staged = 'staged', unstaged = 'unstaged') => ({
        rootUri: vscode.Uri.file(path),
        inputBox: { value: 'draft' },
        diff: async (cached: boolean) => {
            diffs.push(path);
            return cached ? staged : unstaged;
        },
    });

    setup(() => {
        repositories = [repository('/work/first/app'), repository('/work/second/app')];
        diffs = [];
        prompts = [];
        pickers = [];
        errors = [];
        pick = () => undefined;
        const stub = (target: object, name: string, value: unknown) =>
            Object.defineProperty(target, name, { value, configurable: true, writable: true });
        stub(vscode.extensions, 'getExtension', () => ({ exports: { getAPI: () => ({ repositories }) } }));
        stub(vscode.window, 'showQuickPick', async (items: any[]) => {
            pickers.push(items);
            return pick(items);
        });
        stub(vscode.window, 'showErrorMessage', async (message: string) => { errors.push(message); });
    });

    teardown(() => {
        Object.defineProperty(vscode.extensions, 'getExtension', realGetExtension);
        Object.defineProperty(vscode.window, 'showQuickPick', realShowQuickPick);
        Object.defineProperty(vscode.window, 'showErrorMessage', realShowErrorMessage);
    });

    async function generate(sourceControl?: { rootUri?: vscode.Uri }) {
        const git = new Git({
            configuration: { endpoint_chat: 'http://localhost' },
            getChatModel: () => ({ endpoint: 'http://localhost' }),
            isChatModelSelected: () => true,
            prompts: { replaceOnePlaceholder: (_prompt: string, _name: string, diff: string) => diff },
            llamaServer: {
                getChatCompletion: async (prompt: string) => {
                    prompts.push(prompt);
                    return { choices: [{ message: { content: 'generated' } }] };
                },
            },
        } as unknown as Application);
        await git.generateCommitMessage(sourceControl as vscode.SourceControl | undefined);
        // The message is filled in by a progress task that the command does not wait for.
        for (let i = 0; i < 100 && diffs.length > 0 && !repositories.some(repo => repo.inputBox.value === 'generated'); i++) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        return repositories.map(repo => repo.inputBox.value);
    }

    test('uses the repository whose button was clicked', async () => {
        assert.deepStrictEqual(await generate({ rootUri: vscode.Uri.file('/work/second/app') }), ['draft', 'generated']);
        assert.deepStrictEqual(diffs, ['/work/second/app']);
        assert.deepStrictEqual(pickers, []);
    });

    test('uses the unstaged changes of the clicked repository', async () => {
        repositories[1] = repository('/work/second/app', '', 'second unstaged');
        assert.deepStrictEqual(await generate({ rootUri: vscode.Uri.file('/work/second/app') }), ['draft', 'generated']);
        assert.deepStrictEqual(prompts, ['second unstaged']);
    });

    test('does not fall back to a parent repository', async () => {
        assert.deepStrictEqual(await generate({ rootUri: vscode.Uri.file('/work/first/app/closed') }), ['draft', 'draft']);
        assert.deepStrictEqual(diffs, []);
        assert.deepStrictEqual(errors, ['git repository not found']);
    });

    test('uses the only repository without asking', async () => {
        repositories.pop();
        assert.deepStrictEqual(await generate(), ['generated']);
        assert.deepStrictEqual(pickers, []);
    });

    test('asks which repository to use when none was clicked', async () => {
        pick = items => items[1];
        assert.deepStrictEqual(await generate(), ['draft', 'generated']);
        assert.deepStrictEqual(pickers[0].map(item => item.description), repositories.map(repo => repo.rootUri.fsPath));
        assert.deepStrictEqual(diffs, ['/work/second/app']);
    });

    test('does nothing when the choice is cancelled', async () => {
        assert.deepStrictEqual(await generate(), ['draft', 'draft']);
        assert.deepStrictEqual(diffs, []);
        assert.deepStrictEqual(errors, []);
    });
});
