/// <reference types="mocha" />
import * as assert from 'assert';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { suite, test } from 'mocha';
import * as vscode from 'vscode';
import { Application } from '../../application';
import { Completion } from '../../completion';
import { LRUCache } from '../../lru-cache';
import { LlamaServer } from '../../llama-server';

function createCompletion(content: string, requests?: { prompts: string[] }) {
    return new Completion({
        configuration: { n_prefix: 8, n_suffix: 8 },
        logger: { addEventLog() {} },
        statusbar: { showThinkingInfo() {}, showInfo() {}, showCachedInfo() {} },
        extraContext: { chunks: [], addFimContextChunks() {} },
        lruResultCache: new LRUCache(8),
        llamaServer: {
            getFIMCompletion: async (_inputPrefix: string, _inputSuffix: string, prompt: string) => {
                requests?.prompts.push(prompt);
                return { content };
            },
        },
    } as unknown as Application);
}

async function getSuggestions(completion: Completion, document: vscode.TextDocument, position: vscode.Position) {
    const source = new vscode.CancellationTokenSource();
    try {
        const items = await completion.getCompletionItems(document, position,
            { triggerKind: vscode.InlineCompletionTriggerKind.Invoke, selectedCompletionInfo: undefined }, source.token);
        assert.ok(Array.isArray(items));
        return items.map(item => item.insertText as string);
    } finally {
        source.dispose();
    }
}

suite('FIM suffix repetition', () => {
    async function suggestions(text: string, character: number, content: string) {
        const document = await vscode.workspace.openTextDocument({ content: text });
        return getSuggestions(createCompletion(content), document, new vscode.Position(0, character));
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

suite('FIM suffix overlap with new code', () => {
    async function query(text: string, character: number, content: string, expected: string[], repeat = false,
        followUp?: { typed: string; expected: string[]; freshContent?: string }) {
        const document = await vscode.workspace.openTextDocument({ content: text });
        const requests: { method?: string; url?: string; body: string }[] = [];
        const server = http.createServer((req, res) => {
            let body = '';
            req.setEncoding('utf8');
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                requests.push({ method: req.method, url: req.url, body });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ content: requests.length > 1 && followUp?.freshContent !== undefined ? followUp.freshContent : content }));
            });
        });
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        try {
            const address = server.address() as AddressInfo;
            const app = {
                configuration: {
                    n_prefix: 8, n_suffix: 8, endpoint: `http://127.0.0.1:${address.port}`,
                    ai_model: '', lora_completion: '', use_openai_endpoint: false,
                    axiosRequestConfigCompl: { proxy: false, timeout: 3000 },
                },
                getComplModel: () => undefined,
                logger: { addEventLog() {} },
                statusbar: { showThinkingInfo() {}, showInfo() {}, showCachedInfo() {} },
                extraContext: { chunks: [], addFimContextChunks() {} },
                lruResultCache: new LRUCache(8),
            } as unknown as Application;
            app.llamaServer = new LlamaServer(app);
            const completion = new Completion(app);
            async function invoke(doc: vscode.TextDocument, position: vscode.Position, expectedItems: string[]) {
                const source = new vscode.CancellationTokenSource();
                try {
                    const items = await completion.getCompletionItems(doc, position,
                        { triggerKind: vscode.InlineCompletionTriggerKind.Invoke, selectedCompletionInfo: undefined }, source.token);
                    assert.ok(Array.isArray(items));
                    assert.deepStrictEqual(items.map(item => item.insertText), expectedItems);
                    for (const item of items) {
                        assert.ok(item.range?.start.isEqual(position));
                        assert.ok(item.range?.end.isEqual(position));
                    }
                } finally {
                    source.cancel();
                    source.dispose();
                }
            }
            for (let attempt = 0; attempt < (repeat ? 2 : 1); attempt++) {
                await invoke(document, new vscode.Position(0, character), expected);
            }
            if (followUp) {
                const typedDocument = await vscode.workspace.openTextDocument({
                    content: text.slice(0, character) + followUp.typed + text.slice(character),
                });
                await invoke(typedDocument, new vscode.Position(0, character + followUp.typed.length), followUp.expected);
            }
            assert.strictEqual(requests.length, followUp?.freshContent === undefined ? 1 : 2);
            assert.strictEqual(requests[0].method, 'POST');
            assert.strictEqual(requests[0].url, '/infill');
            const request = JSON.parse(requests[0].body);
            assert.strictEqual(request.prompt, document.lineAt(0).text.slice(0, character));
            assert.strictEqual(request.input_suffix.split('\n')[0], document.lineAt(0).text.slice(character));
        } finally {
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    }

    test('strips an echoed full line suffix even when it omits document trailing spaces', async () => {
        await query('return value;  ', 7, 'transform(input) + value;', ['transform(input) + '], true);
    });

    test('strips trailing echoed following lines and keeps the new line', async () => {
        await query('function f() {\n    existing();\n}', 14,
            '\n    added();\n    existing();\n}', ['\n    added();'], true);
    });

    test('strips a single echoed following code line, keeping its original document occurrence', async () => {
        await query('start();\nfinish();\ncleanup();', 8, '\nprepare();\nfinish();', ['\nprepare();']);
    });

    test('preserves a deliberate blank line before the following code', async () => {
        await query('start();\nfinish();', 8, '\nprepare();\n\nfinish();', ['\nprepare();\n'], true);
    });

    test('keeps a punctuation-only following line when a newly inserted scope needs it', async () => {
        await query('if (outer) {\n}', 12, '\nif (inner) {\n}', ['\nif (inner) {\n}']);
    });

    test('keeps a needed closing delimiter followed by an echoed line', async () => {
        await query('if (outer) {\n}\nfinish();', 12, '\nif (inner) {\n}\nfinish();', ['\nif (inner) {\n}']);
    });

    test('keeps a required closing delimiter before a whitespace-padded suffix', async () => {
        await query('outer()  ', 6, 'inner(value)', ['inner(value)']);
    });

    test('keeps adjacent matching following lines when repetition may be intentional', async () => {
        await query('start();\nfinish();', 8, '\nprepare();\nfinish();\nfinish();',
            ['\nprepare();\nfinish();\nfinish();'], true);
    });

    test('does not trim an accepted cached result a second time', async () => {
        await query('return value;  ', 7, 'value;  value;', ['value;  '], true);
    });

    test('keeps a following line with different indentation', async () => {
        await query('start();\n  finish();', 8, '\nprepare();\n    finish();', ['\nprepare();\n    finish();']);
    });

    test('does not reoffer an echoed suffix after typing the visible suggestion', async () => {
        await query('return value;  ', 7, 'transform(input) + value;', ['transform(input) + '],
            false, { typed: 'transform(input) + ', expected: [] });
    });

    test('reuses cached text after typing part of the visible suggestion', async () => {
        await query('return value;  ', 7, 'transform(input) + value;', ['transform(input) + '],
            false, { typed: 'transform', expected: ['(input) + '] });
    });

    test('does not reuse invisible echoed text after typing past the suggestion', async () => {
        await query('return value;  ', 7, 'transform(input) + value;', ['transform(input) + '],
            false, { typed: 'transform(input) + v', expected: ['ariation + '], freshContent: 'ariation + ' });
    });

    test('preserves a required separator after removing the echoed suffix, including cache hits', async () => {
        await query('returnvalue;', 6, ' value;', [' '], true);
    });

    test('keeps a partial following line when the overlap is not a complete line', async () => {
        await query('start();\nfinish();', 8, '\nprepare();\nfin', ['\nprepare();\nfin']);
    });

    test('preserves an operand that happens to match part of the suffix', async () => {
        await query('return value;  ', 7, 'value + ', ['value + ']);
    });

    test('handles CRLF context and generated text', async () => {
        await query('start();\r\nfinish();\r\ncleanup();', 8,
            '\r\nprepare();\r\nfinish();', ['\nprepare();']);
    });
});

suite('FIM partial accept', () => {
    /** An empty prompt is the primary FIM request for a blank or whitespace-only line. */
    function primaryPrompts(requests: { prompts: string[] }) {
        return requests.prompts.filter(prompt => prompt === '');
    }

    async function acceptAt(completion: Completion, position: vscode.Position, command: 'insertFirstLine' | 'insertNextWord') {
        let inserted = '';
        await completion[command]({
            selection: { active: position },
            edit: async (callback: (builder: { insert(at: vscode.Position, text: string): void }) => void) => {
                callback({
                    insert: (at, text) => {
                        // The partial accept must be inserted at the cursor, not at the start or the end of the line
                        assert.strictEqual(at.line, position.line, 'insert line');
                        assert.strictEqual(at.character, position.character, 'insert character');
                        inserted += text;
                    },
                });
                return true;
            },
        } as unknown as vscode.TextEditor);
        return inserted;
    }

    async function accept(lines: string[], content: string, command: 'insertFirstLine' | 'insertNextWord') {
        const document = await vscode.workspace.openTextDocument({ content: lines.join('\n') });
        const position = new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
        const completion = createCompletion(content);
        await getSuggestions(completion, document, position);
        return lines[lines.length - 1] + await acceptAt(completion, position, command);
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

    test('a cached suggestion still does not repeat the indentation of an empty line', async () => {
        const lines = ['def add(a, b):', '    '];
        const content = '    total = a + b\n    return total';
        const document = await vscode.workspace.openTextDocument({ content: lines.join('\n') });
        const position = new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
        const requests = { prompts: [] as string[] };
        const completion = createCompletion(content, requests);

        assert.deepStrictEqual(await getSuggestions(completion, document, position), ['total = a + b\n    return total']);
        assert.deepStrictEqual(primaryPrompts(requests), ['']);

        // The same position again is served from lruResultCache: llama-server is not asked a second time
        assert.deepStrictEqual(await getSuggestions(completion, document, position), ['total = a + b\n    return total']);
        assert.deepStrictEqual(primaryPrompts(requests), ['']);

        // ... and the raw cached text is dedented again, so accepting part of it adds no indentation
        assert.strictEqual(lines[lines.length - 1] + await acceptAt(completion, position, 'insertFirstLine'), '    total = a + b');
        assert.strictEqual(lines[lines.length - 1] + await acceptAt(completion, position, 'insertNextWord'), '    total');
    });
});
