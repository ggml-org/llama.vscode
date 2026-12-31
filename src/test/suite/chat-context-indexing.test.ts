/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test, setup, teardown } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { ChatContext } from '../../chat-context';
import { LRUCache } from '../../lru-cache';

suite('ChatContext indexing', () => {
    const file = vscode.Uri.file('/work/a.ts');
    const createIndex = () => {
        const configuration = {
            rag_enabled: true, rag_max_files: 2, rag_max_chunks: 100,
            rag_max_lines_per_chunk: 60, rag_chunk_max_chars: 2000,
            rag_max_chars_per_chunk_line: 300, getUiText: (text: string) => text,
        };
        const context = new ChatContext({
            configuration, lruResultCache: new LRUCache(10), logger: { addEventLog() {} },
        } as unknown as Application);
        return { context, configuration };
    };

    // Capture only the timer installed synchronously by this save.
    const queueSave = (context: ChatContext, text: string) => {
        const original = globalThis.setTimeout;
        let flush: (() => void) | undefined;
        try {
            globalThis.setTimeout = ((callback: () => void) => { flush = callback; }) as typeof setTimeout;
            context.udpateFileIndexing(file.fsPath, text);
        } finally {
            globalThis.setTimeout = original;
        }
        assert.ok(flush, 'save was queued');
        return flush;
    };

    const assertEmpty = (context: ChatContext) => {
        assert.strictEqual(context.entries.size, 0);
        assert.strictEqual(context.getFileProperties(file.fsPath), undefined);
    };

    test('a pending save cannot refill an index cleared by a zero file limit', async () => {
        const { context, configuration } = createIndex();
        await context.addDocument(file.fsPath, 'v1');
        assert.strictEqual(context.entries.size, 1);
        const flush = queueSave(context, 'v2');
        configuration.rag_max_files = 0;
        await context.indexWorkspaceFiles();
        assertEmpty(context);
        await flush();
        assertEmpty(context);
    });

    test('saves update an enabled index and resume after RAG is re-enabled', async () => {
        const { context, configuration } = createIndex();
        await context.addDocument(file.fsPath, 'v1');
        await queueSave(context, 'v2')();
        const content = () => Array.from(context.entries.values(), entry => entry.content.split('\n').pop());
        assert.deepStrictEqual(content(), ['v2']);
        const flush = queueSave(context, 'v3');
        configuration.rag_enabled = false;
        await flush();
        assert.deepStrictEqual(content(), ['v2']);
        configuration.rag_enabled = true;
        await queueSave(context, 'v4')();
        assert.deepStrictEqual(content(), ['v4']);
    });

    suite('workspace scans', () => {
        const second = vscode.Uri.file('/work/b.ts');
        const restore: (() => void)[] = [];
        const stub = (target: object, name: string, value: unknown) => {
            const original = Object.getOwnPropertyDescriptor(target, name)!;
            Object.defineProperty(target, name, { configurable: true, value });
            restore.push(() => Object.defineProperty(target, name, original));
        };

        setup(() => {
            stub(vscode.window, 'withProgress', (_: unknown, task: Function) =>
                task({ report() {} }, { isCancellationRequested: false }));
            stub(vscode.window, 'showInformationMessage', () => {});
        });
        teardown(() => { restore.splice(0).forEach(undo => undo()); });

        test('a queued scan skips enumeration if RAG has been disabled', async () => {
            const { context, configuration } = createIndex();
            let enumerated = false;
            context.getFilesRespectingGitignore = async () => { enumerated = true; return []; };
            configuration.rag_enabled = false;
            await context.indexWorkspaceFiles();
            assert.strictEqual(enumerated, false);
        });

        test('disabling RAG during enumeration prevents opening files', async () => {
            const { context, configuration } = createIndex();
            let opened = false;
            context.getFilesRespectingGitignore = async () => {
                configuration.rag_enabled = false;
                return [file];
            };
            stub(vscode.workspace, 'openTextDocument', async () => {
                opened = true;
                return { getText: () => 'v1' };
            });
            await context.indexWorkspaceFiles();
            assert.strictEqual(opened, false);
        });

        test('a zero limit during a read discards the result and stops the scan', async () => {
            const { context, configuration } = createIndex();
            context.getFilesRespectingGitignore = async () => [file, second];
            const opened: string[] = [];
            stub(vscode.workspace, 'openTextDocument', async (uri: vscode.Uri) => {
                opened.push(uri.fsPath);
                // Finish clearing the index before the first document reaches the scanner.
                if (opened.length === 1) {
                    configuration.rag_max_files = 0;
                    await context.indexWorkspaceFiles();
                }
                return { getText: () => 'v2' };
            });

            await context.indexWorkspaceFiles();
            assertEmpty(context);
            assert.deepStrictEqual(opened, [file.fsPath]);

            configuration.rag_max_files = 2;
            await context.indexWorkspaceFiles();
            assert.strictEqual(context.entries.size, 2);
        });
    });
});
