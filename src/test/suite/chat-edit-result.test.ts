/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import {
    buildChatEditContent,
    resolveChatEditRequest,
    restoreFileFormat,
    stripMarkdownFenceLines
} from '../../services/chat-edit-result';

const choice = (content: string | null | undefined, finish_reason?: string | null) =>
    ({ message: { content }, finish_reason });

suite('Chat edit result', () => {

    test('accepts a completed answer', () => {
        const result = resolveChatEditRequest(choice('a\nb', 'stop'));
        assert.deepStrictEqual(result, { ok: true, content: 'a\nb' });
    });

    test('skips a truncated answer (finish_reason=length)', () => {
        const result = resolveChatEditRequest(choice('a\nb', 'length'));
        assert.deepStrictEqual(result, { ok: false, reason: 'truncated', finishReason: 'length' });
    });

    test('skips a failed answer even when it carries content', () => {
        // llama-server reports a failed turn as finish_reason: 'error'.
        const result = resolveChatEditRequest(choice('a\nb', 'error'));
        assert.deepStrictEqual(result, { ok: false, reason: 'error', finishReason: 'error' });
    });

    test('treats a missing finish_reason as complete', () => {
        // Older servers / non llama.cpp providers do not send the field.
        assert.deepStrictEqual(resolveChatEditRequest(choice('a', undefined)), { ok: true, content: 'a' });
        assert.deepStrictEqual(resolveChatEditRequest(choice('a', null)), { ok: true, content: 'a' });
    });

    test('accepts the stop reasons of other providers', () => {
        assert.ok(resolveChatEditRequest(choice('a', 'stop')).ok);
        assert.ok(resolveChatEditRequest(choice('a', 'STOP')).ok);
        assert.ok(resolveChatEditRequest(choice('a', ' eos ')).ok);
        assert.ok(resolveChatEditRequest(choice('a', 'end_of_turn')).ok);
    });

    test('reports missing content and missing choices', () => {
        assert.strictEqual(resolveChatEditRequest(choice('', 'stop')).ok, false);
        const empty = resolveChatEditRequest(choice('', 'stop'));
        assert.strictEqual(empty.ok ? '' : empty.reason, 'no_content');
        const none = resolveChatEditRequest(undefined);
        assert.strictEqual(none.ok ? '' : none.reason, 'no_content');
        assert.strictEqual(resolveChatEditRequest({}).ok, false);
    });

    test('buildChatEditContent refuses to build content for a truncated answer', () => {
        const result = buildChatEditContent(choice('const a = 1;\nconst b =', 'length'), 'const a = 1;\nconst b = 2;\n');
        assert.strictEqual(result.ok, false);
    });

    test('restores the trailing newline of the original file', () => {
        const lf = buildChatEditContent(choice('a = 10;\n', 'stop'), 'a = 1;\n');
        assert.strictEqual(lf.ok ? lf.content : '', 'a = 10;\n');
        const crlf = buildChatEditContent(choice('a = 10;', 'stop'), 'a = 1;\r\n');
        assert.strictEqual(crlf.ok ? crlf.content : '', 'a = 10;\r\n');
        const noNewline = buildChatEditContent(choice('a = 10;\n', 'stop'), 'a = 1;');
        assert.strictEqual(noNewline.ok ? noNewline.content : '', 'a = 10;');
    });

    test('restores the CRLF line endings and the BOM of the original file', () => {
        const result = buildChatEditContent(
            choice('const a = 1;\nconst b = 3;', 'stop'),
            '\uFEFFconst a = 1;\r\nconst b = 2;\r\n'
        );
        assert.strictEqual(result.ok ? result.content : '', '\uFEFFconst a = 1;\r\nconst b = 3;\r\n');
    });

    test('does not turn an LF file into a CRLF one', () => {
        const result = buildChatEditContent(choice('a\r\nb\r\n', 'stop'), 'a\nb\n');
        assert.strictEqual(result.ok ? result.content : '', 'a\nb\n');
    });

    test('does not double the BOM when the answer already carries one', () => {
        const result = buildChatEditContent(choice('\uFEFFa = 1;\n', 'stop'), '\uFEFFa = 0;\n');
        assert.strictEqual(result.ok ? result.content : '', '\uFEFFa = 1;\n');
    });

    test('skips an answer that leaves nothing to write', () => {
        // A fence-only answer would otherwise blank the file.
        const fences = buildChatEditContent(choice('```\n```', 'stop'), 'const a = 1;\n');
        assert.strictEqual(fences.ok, false);
        const blank = buildChatEditContent(choice('   \n\n', 'stop'), 'const a = 1;\n');
        assert.strictEqual(blank.ok, false);
        const onlyBom = buildChatEditContent(choice('\uFEFF', 'stop'), '\uFEFFconst a = 1;\n');
        assert.strictEqual(onlyBom.ok, false);
    });

    test('one stray LF does not change the line ending of a CRLF file', () => {
        // 4 CRLF lines vs 5 LF -> the dominant CRLF wins, so the LF answer is
        // written back as CRLF instead of producing a mixed-format file.
        assert.strictEqual(restoreFileFormat('a\nb', 'a\r\nb\r\nc\r\nd\r\ne\n'), 'a\r\nb');
    });

    test('collapses the extra trailing blank lines of the answer', () => {
        const result = buildChatEditContent(choice('x\nz\n\n\n', 'stop'), 'x\ny\n');
        assert.strictEqual(result.ok ? result.content : '', 'x\nz\n');
    });

    test('strips a markdown fence the model wrapped the answer in', () => {
        const fenced = buildChatEditContent(choice('```ts\nconst a = 1;\n```', 'stop'), 'const a = 1;\n');
        assert.strictEqual(fenced.ok ? fenced.content : '', 'const a = 1;\n');
        const crlf = buildChatEditContent(choice('```\na\nb\n```', 'stop'), 'a\r\nb\r\n');
        assert.strictEqual(crlf.ok ? crlf.content : '', 'a\r\nb\r\n');
    });

    test('preserves code blocks that are part of a Markdown document', () => {
        const block = '```ts\nconst a = 1;\n```';
        for (const document of [
            '# Example\n\n' + block,
            block + '\n\nSee above.',
            block + '\n\nAnother example:\n\n' + block,
        ]) {
            const result = buildChatEditContent(choice(document, 'stop'), document + '\n');
            assert.deepStrictEqual(result, { ok: true, content: document + '\n' });
        }
    });

    test('strips a longer outer fence around a Markdown example', () => {
        const document = '# Example\n\n```ts\nconst a = 1;\n```';
        assert.strictEqual(stripMarkdownFenceLines('````md\n' + document + '\n````'), document);
    });

    test('strips a wrapper whose body contains its own code blocks', () => {
        // A README echoed inside a fence: the wrapper must go, its examples must stay.
        const document = '# Title\n\nInstall:\n\n```bash\nnpm i\n```\n\nTest:\n\n```bash\nnpm test\n```';
        for (const wrapper of ['```markdown', '```']) {
            assert.strictEqual(stripMarkdownFenceLines(wrapper + '\n' + document + '\n```'), document);
            const result = buildChatEditContent(choice(wrapper + '\n' + document + '\n```', 'stop'), document + '\n');
            assert.deepStrictEqual(result, { ok: true, content: document + '\n' });
        }
        // A document that is a single example, wrapped by the model.
        const example = '```bash\nnpm i\n```';
        assert.strictEqual(stripMarkdownFenceLines('```\n' + example + '\n```'), example);
        // The same fences in a source file (a template string of this repo).
        const code = 'const prompt = `\n```json\n{}\n```\n`;';
        assert.strictEqual(stripMarkdownFenceLines('```ts\n' + code + '\n```'), code);
    });

    test('keeps an unterminated fence when it cannot be a wrapper', () => {
        // The block is still open at the end of the answer: master dropped the
        // first line here, which turned the whole answer into prose.
        assert.strictEqual(stripMarkdownFenceLines('# Example\n\n```ts\nconst a = 1;'), '# Example\n\n```ts\nconst a = 1;');
    });

    test('stripMarkdownFenceLines only drops a wrapper around the whole answer', () => {
        assert.strictEqual(stripMarkdownFenceLines('```js\na'), 'a');
        assert.strictEqual(stripMarkdownFenceLines('```'), '');
        assert.strictEqual(stripMarkdownFenceLines('```inline```'), '```inline```');
        assert.strictEqual(stripMarkdownFenceLines('a\nb'), 'a\nb');
        assert.strictEqual(stripMarkdownFenceLines('```\na\n```'), 'a');
        assert.strictEqual(stripMarkdownFenceLines('```js\na\nb\n```'), 'a\nb');
        assert.strictEqual(stripMarkdownFenceLines(''), '');
    });
});
