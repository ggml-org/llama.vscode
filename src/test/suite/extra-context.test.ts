/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { ExtraContext } from '../../extra-context';
import { LRUCache } from '../../lru-cache';

suite('Extra context queue', () => {
    const MAX_QUEUED_CHUNKS = 3;

    function createExtraContext(): ExtraContext {
        return new ExtraContext({
            configuration: {
                MAX_QUEUED_CHUNKS,
                RING_UPDATE_MIN_TIME_LAST_COMPL: 0,
                ring_n_chunks: 16,
                ring_chunk_size: 64,
                isCompletionEnabled: () => true,
            },
            lruResultCache: new LRUCache(8),
            llamaServer: { updateExtraContext() {} },
        } as unknown as Application);
    }

    const chunkLines = (name: string): string[] => [`${name} line 1`, `${name} line 2`, `${name} line 3`];
    const chunkText = (lines: string[]): string => lines.join('\n') + '\n';

    async function pick(extraContext: ExtraContext, names: string[]) {
        const document = await vscode.workspace.openTextDocument({ content: '' });
        for (const name of names) extraContext.pickChunk(chunkLines(name), false, true, document);
    }

    test('drops the lines of the oldest queued chunk together with its text', async () => {
        const extraContext = createExtraContext();
        await pick(extraContext, ['a', 'b', 'c', 'd', 'e']);

        assert.deepStrictEqual(extraContext.queuedChunks.map(chunk => chunk.text),
            ['c', 'd', 'e'].map(name => chunkText(chunkLines(name))));
        assert.deepStrictEqual(extraContext.queuedChunksLines, ['c', 'd', 'e'].map(chunkLines));
    });

    test('evicts the similar chunk, not another one, after the queue was full', async () => {
        const extraContext = createExtraContext();
        await pick(extraContext, ['a', 'b', 'c', 'd']);

        // The same lines in another order: another text, but a similarity of 1.
        const document = await vscode.workspace.openTextDocument({ content: '' });
        const reordered = chunkLines('c').reverse();
        extraContext.pickChunk(reordered, false, true, document);

        assert.deepStrictEqual(extraContext.queuedChunks.map(chunk => chunk.text),
            [chunkLines('b'), chunkLines('d'), reordered].map(chunkText));
    });

    test('moves a chunk to the ring buffer with its own lines after the queue was full', async () => {
        const extraContext = createExtraContext();
        await pick(extraContext, ['a', 'b', 'c', 'd']);
        const document = await vscode.workspace.openTextDocument({ content: '' });
        await vscode.window.showTextDocument(document);
        extraContext.lastComplStartTime = 0;

        extraContext.periodicRingBufferUpdate();

        assert.deepStrictEqual(extraContext.chunks.map(chunk => chunk.text), [chunkText(chunkLines('b'))]);
        assert.deepStrictEqual(extraContext.chunksLines, [chunkLines('b')]);
    });
});
