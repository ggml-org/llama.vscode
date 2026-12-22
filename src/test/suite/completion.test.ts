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
