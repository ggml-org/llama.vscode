/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { Completion } from '../../completion';
import { LRUCache } from '../../lru-cache';

function createCompletion(content: string) {
    return new Completion({
        configuration: { n_prefix: 8, n_suffix: 8 },
        logger: { addEventLog() {} },
        statusbar: { showThinkingInfo() {}, showInfo() {} },
        extraContext: { chunks: [], addFimContextChunks() {} },
        lruResultCache: new LRUCache(8),
        llamaServer: { getFIMCompletion: async () => ({ content }) },
    } as unknown as Application);
}

suite('FIM suffix repetition', () => {
    async function suggestions(text: string, character: number, content: string) {
        const document = await vscode.workspace.openTextDocument({ content: text });
        const completion = createCompletion(content);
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

suite('FIM partial accept', () => {
    async function accept(lines: string[], content: string, command: 'insertFirstLine' | 'insertNextWord') {
        const document = await vscode.workspace.openTextDocument({ content: lines.join('\n') });
        const position = new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
        const completion = createCompletion(content);
        const source = new vscode.CancellationTokenSource();
        try {
            await completion.getCompletionItems(document, position,
                { triggerKind: vscode.InlineCompletionTriggerKind.Invoke, selectedCompletionInfo: undefined }, source.token);
            let inserted = '';
            await completion[command]({
                selection: { active: position },
                edit: async (callback: (builder: { insert(at: vscode.Position, text: string): void }) => void) => {
                    callback({ insert: (_at, text) => { inserted += text; } });
                    return true;
                },
            } as unknown as vscode.TextEditor);
            return lines[lines.length - 1] + inserted;
        } finally {
            source.dispose();
        }
    }

    test('first line does not repeat the indentation of an empty line', async () => {
        assert.strictEqual(await accept(['def add(a, b):', '    '], '    total = a + b\n    return total', 'insertFirstLine'), '    total = a + b');
    });

    test('first word does not repeat the indentation of an empty line', async () => {
        assert.strictEqual(await accept(['def add(a, b):', '    '], '    total = a + b\n    return total', 'insertNextWord'), '    total');
    });

    test('first line does not repeat a tab indentation', async () => {
        assert.strictEqual(await accept(['func add(a, b int) int {', '\t'], '\treturn a + b', 'insertFirstLine'), '\treturn a + b');
    });

    test('first line keeps indentation beyond the cursor', async () => {
        assert.strictEqual(await accept(['if a:', '  if b:', '  '], '    run()', 'insertFirstLine'), '    run()');
    });

    test('first word keeps the space in the middle of a line', async () => {
        assert.strictEqual(await accept(['total ='], ' a + b', 'insertNextWord'), 'total = a');
    });
});
