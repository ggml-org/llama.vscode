/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { Completion } from '../../completion';
import { LRUCache } from '../../lru-cache';

suite('FIM suffix repetition', () => {
    async function suggestions(text: string, character: number, content: string) {
        const document = await vscode.workspace.openTextDocument({ content: text });
        const completion = new Completion({
            configuration: { n_prefix: 8, n_suffix: 8 },
            logger: { addEventLog() {} },
            statusbar: { showThinkingInfo() {}, showInfo() {} },
            extraContext: { chunks: [], addFimContextChunks() {} },
            lruResultCache: new LRUCache(8),
            llamaServer: { getFIMCompletion: async () => ({ content }) },
        } as unknown as Application);
        const source = new vscode.CancellationTokenSource();
        try {
            const items = await completion.getCompletionItems(document, new vscode.Position(0, character),
                { triggerKind: vscode.InlineCompletionTriggerKind.Invoke, selectedCompletionInfo: undefined }, source.token);
            assert.ok(Array.isArray(items));
            return items.map(item => item.insertText);
        } finally {
            source.dispose();
        }
    }

    test('discards a suffix echo before trailing spaces on the last line', async () => {
        assert.deepStrictEqual(await suggestions('return value;  ', 7, 'value;'), []);
    });

    test('discards a suffix echo before a trailing tab on an earlier line', async () => {
        assert.deepStrictEqual(await suggestions('return value;\t\n}', 7, 'value;'), []);
    });

    test('discards an exact suffix echo on the last line instead of offering an empty edit', async () => {
        assert.deepStrictEqual(await suggestions('return value;', 7, 'value;'), []);
    });

    test('keeps a repeated operand with an operator', async () => {
        assert.deepStrictEqual(await suggestions('return value;  ', 7, 'value + '), ['value + ']);
    });

    test('keeps a repeated word with a separator', async () => {
        assert.deepStrictEqual(await suggestions('// go', 3, 'go '), ['go ']);
    });
});

suite('FIM cache after accepting a line', () => {
    const N_PREFIX = 2;

    async function suggestAfterAcceptedLine(linesAbove: string[]) {
        let requests = 0;
        const completion = new Completion({
            configuration: { n_prefix: N_PREFIX, n_suffix: 8 },
            logger: { addEventLog() {} },
            statusbar: { showThinkingInfo() {}, showInfo() {}, showCachedInfo() {} },
            extraContext: { chunks: [], addFimContextChunks() {} },
            lruResultCache: new LRUCache(8),
            llamaServer: { getFIMCompletion: async () => {
                requests++;
                // Only the first answer has text, so a second suggestion can come only from the cache.
                return { content: requests === 1 ? 'first;\nsecond;' : '' };
            } },
        } as unknown as Application);
        const suggest = async (lines: string[]) => {
            const document = await vscode.workspace.openTextDocument({ content: [...lines, '', 'end'].join('\n') });
            const source = new vscode.CancellationTokenSource();
            try {
                const items = await completion.getCompletionItems(document, new vscode.Position(lines.length, 0),
                    { triggerKind: vscode.InlineCompletionTriggerKind.Invoke, selectedCompletionInfo: undefined }, source.token);
                assert.ok(Array.isArray(items));
                // The next suggestions are cached in a timer after the return.
                await new Promise(resolve => setTimeout(resolve, 50));
                return items.map(item => item.insertText);
            } finally {
                source.dispose();
            }
        };

        assert.deepStrictEqual(await suggest(linesAbove), ['first;\nsecond;']);
        return suggest([...linesAbove, 'first;']);
    }

    test('offers the rest of the suggestion with fewer lines above than n_prefix', async () => {
        assert.deepStrictEqual(await suggestAfterAcceptedLine(['a']), ['second;']);
    });

    test('offers the rest of the suggestion with more lines above than n_prefix', async () => {
        assert.deepStrictEqual(await suggestAfterAcceptedLine(['a', 'b', 'c', 'd']), ['second;']);
    });
});
