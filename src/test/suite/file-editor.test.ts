/// <reference types="mocha" />
import * as assert from 'assert';
import * as vscode from 'vscode';
import { FileEditor, FileEditorDeps } from '../../file-editor';
import { suite, test, setup } from 'mocha';

suite('FileEditor showEditAllSearchFilesPrompt', () => {
    let filesData: Map<string, string>;
    let infoMessages: string[];
    let warnMessages: string[];

    setup(() => {
        filesData = new Map();
        infoMessages = [];
        warnMessages = [];
    });

    const createEditor = (responses: Map<string, any>) => {
        const app: any = {
            getChatModel: () => ({ endpoint: 'http://127.0.0.1:8011' }),
            isChatModelSelected: () => true,
            dialogs: { showYesNoDialog: async () => true },
            statusbar: { showTextInfo: () => {} },
            chatContext: { isImageOrVideoFile: () => false },
            extraContext: { chunks: [] },
            configuration: { rag_enabled: false },
            llamaServer: {
                getChatEditCompletion: async (_prompt: string, originalText: string) => {
                    for (const [key, res] of responses.entries()) {
                        if (originalText.includes(key)) {
                            return res;
                        }
                    }
                    return undefined;
                },
            },
        };
        const deps: Partial<FileEditorDeps> = {
            findFiles: async () =>
                Array.from(filesData.keys()).map((fsPath) => ({ fsPath } as vscode.Uri)),
            readFile: async (uri) =>
                Buffer.from(filesData.get(uri.fsPath) ?? '', 'utf8'),
            writeFile: async (uri, content) => {
                filesData.set(uri.fsPath, Buffer.from(content).toString('utf8'));
            },
            withProgress: (async (_options: any, task: any) =>
                task({ report: () => {} }, { isCancellationRequested: false })) as typeof vscode.window.withProgress,
            showInformationMessage: async (msg) => {
                infoMessages.push(msg);
                return undefined;
            },
            showWarningMessage: async (msg) => {
                warnMessages.push(msg);
                return undefined;
            },
        };
        const editor = new FileEditor(app, deps);
        (editor as any).showMultilineEditPrompt = async () => ({ prompt: 'refactor', glob: '**/*.ts' });
        return editor;
    };

    test('does not overwrite file when finish_reason is length', async () => {
        const original = 'line1\nline2\nline3\nline4\nline5\nline6\n';
        filesData.set('/tmp/a.ts', original);

        const editor = createEditor(
            new Map([
                [
                    'line1',
                    {
                        choices: [{ message: { content: 'line1\nline2' }, finish_reason: 'length' }],
                    },
                ],
            ])
        );

        await editor.showEditAllSearchFilesPrompt();

        assert.strictEqual(filesData.get('/tmp/a.ts'), original);
        assert.strictEqual(warnMessages.length, 1);
        assert.ok(warnMessages[0].includes('Edited 0 of 1 files'));
        assert.ok(warnMessages[0].includes('1 skipped'));
    });

    test('preserves trailing newline on normal stop completion', async () => {
        filesData.set('/tmp/lf.ts', 'const a = 1;\n');
        filesData.set('/tmp/crlf.ts', 'const b = 2;\r\n');

        const editor = createEditor(
            new Map([
                [
                    'const a = 1;',
                    {
                        choices: [{ message: { content: 'const a = 10;\n' }, finish_reason: 'stop' }],
                    },
                ],
                [
                    'const b = 2;',
                    {
                        choices: [{ message: { content: 'const b = 20;\r\n' }, finish_reason: 'stop' }],
                    },
                ],
            ])
        );

        await editor.showEditAllSearchFilesPrompt();

        assert.strictEqual(filesData.get('/tmp/lf.ts'), 'const a = 10;\n');
        assert.strictEqual(filesData.get('/tmp/crlf.ts'), 'const b = 20;\r\n');
        assert.deepStrictEqual(infoMessages, ['Edited 2 of 2 files.']);
        assert.strictEqual(warnMessages.length, 0);
    });

    test('edits complete files and skips truncated ones in the same batch', async () => {
        const truncatedOriginal = 'partA\npartB\npartC\n';
        filesData.set('/tmp/ok.ts', 'const x = 1;\n');
        filesData.set('/tmp/cut.ts', truncatedOriginal);

        const editor = createEditor(
            new Map([
                [
                    'const x = 1;',
                    {
                        choices: [{ message: { content: 'const x = 2;' }, finish_reason: 'stop' }],
                    },
                ],
                [
                    'partA',
                    {
                        choices: [{ message: { content: 'partA' }, finish_reason: 'length' }],
                    },
                ],
            ])
        );

        await editor.showEditAllSearchFilesPrompt();

        assert.strictEqual(filesData.get('/tmp/ok.ts'), 'const x = 2;\n');
        assert.strictEqual(filesData.get('/tmp/cut.ts'), truncatedOriginal);
        assert.strictEqual(warnMessages.length, 1);
        assert.ok(warnMessages[0].includes('Edited 1 of 2 files'));
        assert.ok(warnMessages[0].includes('1 skipped'));
    });
});
