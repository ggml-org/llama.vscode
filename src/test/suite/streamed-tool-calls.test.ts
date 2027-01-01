/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import {
    compactStreamedToolCalls,
    initialStreamedToolCallState,
    isNewStreamedToolCall,
    resolveStreamedToolCallSlot,
    StreamedToolCallDelta,
    StreamedToolCallState,
} from '../../services/streamed-tool-calls';

// Runs without a VS Code host: services/streamed-tool-calls.ts imports nothing.
// Every row below is a tool_calls delta shape a real OpenAI-compatible server
// streams; both consumers (LlamaChatModelProvider, LlamaServer) resolve their
// slot through these rules.

type Chunk = StreamedToolCallDelta & { id?: string; function?: { name?: string; arguments?: string } };

/**
 * Replays a stream of `delta.tool_calls` chunks the way both consumers do and
 * returns the accumulated calls, so a whole stream can be asserted at once.
 */
const accumulate = (chunks: Chunk[]) => {
    const toolCalls: (undefined | { id?: string; name: string; arguments: string })[] = [];
    let state: StreamedToolCallState = initialStreamedToolCallState();
    let previous: Chunk | undefined;
    for (const chunk of chunks) {
        const slot = resolveStreamedToolCallSlot(chunk, previous, toolCalls, state);
        state = slot.state;
        previous = chunk;
        if (!toolCalls[slot.index]) toolCalls[slot.index] = { id: undefined, name: '', arguments: '' };
        const target = toolCalls[slot.index]!;
        if (chunk.id) target.id = chunk.id;
        if (chunk.function?.name) target.name = chunk.function.name;
        if (chunk.function?.arguments) target.arguments += chunk.function.arguments;
    }
    return compactStreamedToolCalls(toolCalls);
};

suite('Streamed tool_calls slot resolution', () => {
    /** One chunk resolved against a fresh stream state. */
    const slot = (chunk: Chunk, previous?: Chunk, toolCalls: (undefined | { id?: string })[] = [], state = initialStreamedToolCallState()) =>
        resolveStreamedToolCallSlot(chunk, previous, toolCalls, state);

    test('the delta index is used when it is a non-negative integer', () => {
        assert.strictEqual(slot({ index: 0 }).index, 0);
        assert.strictEqual(slot({ index: 2 }).index, 2);
        assert.strictEqual(slot({ index: 2 }, undefined, [undefined, undefined]).index, 2);
        // An indexed chunk does not move the index-less slot of the stream.
        assert.strictEqual(slot({ index: 2 }).state.lastImplicitIndex, -1);
    });

    test('a missing or unusable index is never used as the slot', () => {
        for (const index of [undefined, null, -1, 1.5, NaN, '1', {}]) {
            assert.strictEqual(
                slot({ index }).index,
                0,
                `index ${JSON.stringify(index)} must not be used as a slot`
            );
        }
    });

    test('an index-less chunk continues the index-less call that is being streamed', () => {
        const state: StreamedToolCallState = { lastImplicitIndex: 1, firstIndexedIndex: -1 };
        assert.strictEqual(slot({}, { function: { arguments: '{"x":' } }, [{}, {}], state).index, 1);
        // The first index-less chunk of a stream starts in slot 0 (what the old
        // hardcoded fallback did, and where a single indexed call lives).
        assert.strictEqual(slot({}).index, 0);
        assert.strictEqual(slot({}).state.lastImplicitIndex, 0);
    });

    test('a chunk with a function name starts a new call in the next free slot', () => {
        assert.strictEqual(slot({ function: { name: 'second' } }, { id: 'a', function: { name: 'first' } }, [{ id: 'a' }]).index, 1);
        assert.strictEqual(slot({ function: { name: 'second' } }, { id: 'a', function: { name: 'first' } }, [{}, {}, {}]).index, 3);
        // A new call after a sparse index is appended past the end of the array
        // (the hole it leaves is dropped by `compactStreamedToolCalls`).
        assert.strictEqual(
            slot({ function: { name: 'second' } }, { index: 3, id: 'a', function: { name: 'first' } }, [undefined, undefined, undefined, { id: 'a' }]).index,
            4
        );
        // ...and the new call becomes the index-less call of the stream.
        assert.strictEqual(slot({ function: { name: 'second' } }, { id: 'a', function: { name: 'first' } }, [{ id: 'a' }]).state.lastImplicitIndex, 1);
    });

    test('only a chunk with a function name starts a new call', () => {
        assert.strictEqual(isNewStreamedToolCall(undefined, { id: 'a', function: { name: 'read_file' } }), false);
        assert.strictEqual(isNewStreamedToolCall({ id: 'a' }, { function: { name: 'list_dir' } }), true);
        // argument continuation
        assert.strictEqual(isNewStreamedToolCall({ id: 'a' }, { function: { arguments: '{}' } }), false);
        assert.strictEqual(isNewStreamedToolCall({ id: 'a' }, { id: 'a' }), false);
        // the id alone never starts a call: it can arrive with a later chunk
        assert.strictEqual(isNewStreamedToolCall({ id: 'a' }, { id: 'b' }), false);
        assert.strictEqual(isNewStreamedToolCall({ id: 'a' }, { id: 'b', function: {} }), false);
        assert.strictEqual(isNewStreamedToolCall({ id: 'a' }, { function: { name: '' } }), false);
    });

    test('a known id continues its own slot even when another call was streamed since', () => {
        const toolCalls = [{ id: 'call_1' }, { id: 'call_2' }];
        const state: StreamedToolCallState = { lastImplicitIndex: -1, firstIndexedIndex: 1 };
        const resolved = slot({ id: 'call_1', function: { arguments: '{}' } }, { index: 1, id: 'call_2' }, toolCalls, state);
        assert.strictEqual(resolved.index, 0);
        // Matching an id does not turn that slot into the index-less slot.
        assert.strictEqual(resolved.state.lastImplicitIndex, -1);
    });

    test('an index-less stream of two calls is NOT merged into one', () => {
        const calls = accumulate([
            { id: 'call_1', function: { name: 'read_file', arguments: '{"path":' } },
            { function: { arguments: '"a.ts"}' } },
            { id: 'call_2', function: { name: 'list_dir', arguments: '{"dir":"src"}' } },
        ]);
        assert.deepStrictEqual(calls, [
            { id: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
            { id: 'call_2', name: 'list_dir', arguments: '{"dir":"src"}' },
        ]);
    });

    test('a single call whose id arrives with a LATER chunk keeps its name', () => {
        // Regression of the id-matched rule: the name is in the first chunk and
        // the id only in the continuation, which must stay ONE call.
        const calls = accumulate([
            { function: { name: 'read_file', arguments: '{"path":' } },
            { id: 'call_1', function: { arguments: '"a.ts"}' } },
        ]);
        assert.deepStrictEqual(calls, [{ id: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' }]);
    });

    test('the first of several indexed calls keeps its index-less continuation', () => {
        // The shape that regressed with "append to the last slot": call 0 starts
        // with an index, its continuation carries no index and no id. It belongs
        // to call 0, not to the last call of the list.
        const calls = accumulate([
            { index: 0, id: 'call_1', function: { name: 'read_file', arguments: '{"path":' } },
            { index: 1, id: 'call_2', function: { name: 'list_dir', arguments: '{}' } },
            { function: { arguments: '"a.ts"}' } },
        ]);
        assert.deepStrictEqual(calls, [
            { id: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
            { id: 'call_2', name: 'list_dir', arguments: '{}' },
        ]);
    });

    test('a sparse index keeps the call and compacts the holes away', () => {
        const calls = accumulate([
            { index: 2, id: 'call_s', function: { name: 'read_file', arguments: '{}' } },
        ]);
        assert.deepStrictEqual(calls, [{ id: 'call_s', name: 'read_file', arguments: '{}' }]);

        assert.deepStrictEqual(compactStreamedToolCalls([undefined, 'b', undefined, 'd']), ['b', 'd']);
        assert.deepStrictEqual(compactStreamedToolCalls([]), []);
        assert.deepStrictEqual(compactStreamedToolCalls([undefined, undefined]), []);
    });

    test('a normally indexed llama.cpp stream is unchanged', () => {
        const calls = accumulate([
            { index: 0, id: 'call_1', function: { name: 'read_file', arguments: '{"path":' } },
            { index: 0, function: { arguments: '"a.ts"}' } },
            { index: 1, id: 'call_2', function: { name: 'list_dir', arguments: '{"dir"' } },
            { index: 1, function: { arguments: ':"src"}' } },
        ]);
        assert.deepStrictEqual(calls, [
            { id: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
            { id: 'call_2', name: 'list_dir', arguments: '{"dir":"src"}' },
        ]);
    });

    test('two index-less calls that reuse the same id stay two calls', () => {
        const calls = accumulate([
            { id: 'dup', function: { name: 'read_file', arguments: '{"path":"a"}' } },
            { id: 'dup', function: { name: 'list_dir', arguments: '{"dir":"b"}' } },
        ]);
        assert.deepStrictEqual(calls, [
            { id: 'dup', name: 'read_file', arguments: '{"path":"a"}' },
            { id: 'dup', name: 'list_dir', arguments: '{"dir":"b"}' },
        ]);
    });
});
