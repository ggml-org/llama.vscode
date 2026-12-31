/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { Application } from '../../application';
import { ChatContext } from '../../chat-context';
import { LRUCache } from '../../lru-cache';

suite('ChatContext addDocument chunks', () => {
    const index = async (lines: string[], eol = '\n') => {
        const context = new ChatContext({
            configuration: {
                rag_chunk_max_chars: 2000,
                rag_max_lines_per_chunk: 60,
                rag_max_chars_per_chunk_line: 300,
                rag_max_chunks: 30000,
            },
            lruResultCache: new LRUCache(10),
        } as unknown as Application);
        await context.addDocument('/work/NOTES.md', lines.join(eol));
        return Array.from(context.entries.values());
    };

    const ranges = (chunks: { firstLine: number, lastLine: number }[]) =>
        chunks.map(chunk => [chunk.firstLine, chunk.lastLine]);

    const longLine = 'x'.repeat(2500);

    for (const [name, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
        test(`indexes a short file with a long line (${name})`, async () => {
            const chunks = await index(['# Notes', '', longLine, '', '## Setup'], eol);

            assert.deepStrictEqual(ranges(chunks), [[1, 5]]);
            assert.ok(chunks[0].content.endsWith(`\n# Notes\n\n${'x'.repeat(300)}\n\n## Setup`));
        });
    }

    test('indexes a file that is a single long line', async () => {
        const chunks = await index([longLine]);

        assert.deepStrictEqual(ranges(chunks), [[1, 1]]);
        assert.ok(chunks[0].content.endsWith(`\n${'x'.repeat(300)}`));
    });

    test('keeps indexing after a full chunk that fits once its long line is cut', async () => {
        const lines = Array.from({ length: 150 }, (_, i) => `line ${i + 1}`);
        lines[9] = longLine;

        const chunks = await index(lines);

        assert.deepStrictEqual(ranges(chunks), [[1, 60], [61, 120], [121, 150]]);
        assert.ok(chunks[2].content.endsWith('\nline 150'));
    });

    test('still splits a chunk that is too long after its lines are cut', async () => {
        const chunks = await index(Array.from({ length: 8 }, () => longLine));

        assert.deepStrictEqual(ranges(chunks), [[1, 6], [7, 8]]);
    });
});
