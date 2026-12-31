/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { TextEditor } from '../../text-editor';

suite('Edit selected text indentation', () => {
    // Selects the whole text, answers with `reply` and applies the suggestion.
    async function edit(text: string, reply: (selected: string) => string) {
        const document = await vscode.workspace.openTextDocument({ content: text });
        const editor = await vscode.window.showTextDocument(document);
        editor.selection = new vscode.Selection(new vscode.Position(0, 0), document.lineAt(document.lineCount - 1).range.end);
        const textEditor = new TextEditor({
            configuration: { endpoint_chat: 'http://localhost' },
            getChatModel: () => ({ endpoint: 'http://localhost' }),
            isChatModelSelected: () => true,
            statusbar: { showTextInfo() {} },
            extraContext: { chunks: [] },
            llamaServer: {
                getChatEditCompletion: async (_prompt: string, selected: string) =>
                    ({ choices: [{ message: { content: reply(selected) } }] }),
            },
        } as unknown as Application) as any;
        textEditor.showMultilineEditPrompt = async () => 'edit';
        textEditor.showDiffView = (target: vscode.TextEditor, suggestion: string) => textEditor.applyChange(target, suggestion);
        try {
            await textEditor.showEditPrompt(editor);
            return document.getText().replace(/\r\n/g, '\n');
        } finally {
            await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
        }
    }

    const unchanged = (selected: string) => selected;
    const fenced = (selected: string) => '```\n' + selected + '\n```';

    const texts: [string, string][] = [
        ['tabs', '\tif ok {\n\t\treturn 1\n\t}'],
        ['spaces', '    if (ok) {\n        return 1;\n    }'],
        ['tabs followed by spaces', '\t  a\n\t    b'],
        ['a blank line', '\ta\n\n\tb'],
        ['a whitespace-only line', '\tif ok {\n\t\t\n\t}'],
        ['a tab and spaces only line', '\tif ok {\n\t \t \n\t}'],
        ['a first line deeper than the rest', '\t\ta\n\tb'],
        ['a first line deeper than an unindented line', '\ta\nb'],
        ['lines that mix tabs and spaces', '\ta\n    b'],
        ['a tab and spaces after a shared space', ' \ta\n   b'],
    ];
    for (const [name, text] of texts) {
        test(`keeps ${name}`, async () => {
            assert.strictEqual(await edit(text, unchanged), text);
            assert.strictEqual(await edit(text, fenced), text);
        });
    }

    test('indents new lines like the selection', async () => {
        assert.strictEqual(await edit('\ta', () => 'a\nif b {\n\tc\n}'), '\ta\n\tif b {\n\t\tc\n\t}');
    });

    test('ignores blank lines and a leading space around the reply', async () => {
        assert.strictEqual(await edit('\ta', () => '\n a\n\n'), '\ta');
        assert.strictEqual(await edit('\t\ta\n\tb', () => '\n\ta\nb\n\n'), '\t\ta\n\tb');
    });

    // A whitespace-only line takes no part in finding the shared indentation and
    // gets no indent back, so its own text has to survive the round trip.
    test('keeps the indentation of whitespace-only lines', async () => {
        assert.strictEqual(
            await edit('\tif ok {\n\t\t\n\t}', (selected) => selected),
            '\tif ok {\n\t\t\n\t}'
        );
    });
});
