/**
 * Accumulation of `delta.tool_calls` chunks of an OpenAI-compatible SSE stream
 * into the final list of tool calls.
 *
 * Two places stream tool calls and build that list the same way:
 * `LlamaChatModelProvider.provideLanguageModelChatResponse`
 * (`src/llama-chat-model-provider.ts`) and `LlamaServer.getAgentCompletion`
 * (`src/llama-server.ts`). The rules live here, once, so both streams resolve a
 * slot identically - the same logic was duplicated in the two files and was
 * easy to get subtly wrong in one of them.
 *
 * This module is PURE (no `vscode` import) so it is unit-testable with plain
 * mocha - the same convention as `services/permissions-mode.ts`.
 */

/** The fields of one streamed `delta.tool_calls` entry this module reads. */
export interface StreamedToolCallDelta {
    /** Slot of the call inside the accumulated list, as sent by the server. */
    index?: unknown;
    /** Id of the call; OpenAI-compatible servers usually send it in the first chunk only. */
    id?: unknown;
    /** The call itself: its name is sent once, its arguments chunk by chunk. */
    function?: { name?: unknown; arguments?: unknown };
}

/** One accumulated tool call, as an indexable slot of the target array. */
export type ToolCallSlots<T> = (T | undefined)[];

/** State carried from one chunk to the next by `resolveStreamedToolCallSlot`. */
export interface StreamedToolCallState {
    /**
     * Slot of the call that an index-less stream is currently writing, or -1
     * when no index-less chunk has been seen yet.
     */
    lastImplicitIndex: number;
    /**
     * Slot of the FIRST chunk the server addressed with a usable `index`, or -1
     * when the stream has not carried one yet. This is the slot the old
     * `tc.index ?? 0` fallback always wrote index-less chunks into, generalised
     * to a stream whose first index is not 0.
     */
    firstIndexedIndex: number;
}

/** State of a stream that has not received a chunk yet. */
export const initialStreamedToolCallState = (): StreamedToolCallState => ({
    lastImplicitIndex: -1,
    firstIndexedIndex: -1,
});

/** The slot of the call a chunk belongs to, plus the state the next chunk needs. */
export interface StreamedToolCallSlot {
    /** Index of the slot to write the chunk into. */
    index: number;
    /** The chunk this result was computed from (input to `isNewStreamedToolCall`). */
    delta: StreamedToolCallDelta;
    /** State to pass to the next chunk of the same stream. */
    state: StreamedToolCallState;
}

/** True when `index` can be used as a slot: a non-negative integer, nothing else. */
const usableIndex = (index: unknown): number | undefined =>
    typeof index === 'number' && Number.isInteger(index) && index >= 0 ? index : undefined;

/**
 * True when a chunk starts a NEW tool call of the same turn instead of
 * continuing the one that was streamed last.
 *
 * A call's `function.name` is sent once, with its first chunk; a continuation
 * chunk only carries more `function.arguments`. That is the only reliable
 * marker: a server omitting `index` still sends the name of a second call.
 */
export const isNewStreamedToolCall = (
    previous: StreamedToolCallDelta | undefined,
    current: StreamedToolCallDelta
): boolean => {
    if (!previous) {
        return false;
    }

    return typeof current.function?.name === 'string' && current.function.name.length > 0;
};

/**
 * The slot a streamed `delta.tool_calls` chunk belongs to.
 *
 * The OpenAI protocol addresses a call by `index`, so that is the authoritative
 * slot when the server sends a usable one. Everything else is a compatibility
 * path for OpenAI-compatible servers that omit it:
 *
 * 1. `index` - a non-negative integer, used as-is. A sparse index (a server
 *    whose first call is `index: 1`) simply grows the array; the holes are
 *    dropped by `compactStreamedToolCalls()`.
 * 2. A chunk whose `function.name` is set starts a new call and goes into the
 *    next free slot - the end of the array, `toolCalls.length`. This runs
 *    BEFORE the id lookup: a server that reuses an id for a second call must
 *    not have that call merged into the first.
 * 3. The id, when that id was already seen, continues its own slot - the check
 *    that keeps a chunk without `index` on the call it names, even after
 *    another call was streamed in between.
 * 4. Anything else continues a call that is already being written: the one the
 *    index-less part of the stream is writing (`state.lastImplicitIndex`), or -
 *    when that is unset - the first call the server addressed with an `index`
 *    (`state.firstIndexedIndex`). That is the slot the old `tc.index ?? 0`
 *    fallback always used, so a stream that sends `index` only for its first
 *    chunk keeps working, and a sparse stream's index-less continuation stays
 *    on its own call instead of being merged into whatever sits in slot 0.
 */
export const resolveStreamedToolCallSlot = (
    delta: StreamedToolCallDelta,
    previous: StreamedToolCallDelta | undefined,
    toolCalls: ToolCallSlots<unknown>,
    state: StreamedToolCallState
): StreamedToolCallSlot => {
    const index = usableIndex(delta.index);
    if (index !== undefined) {
        return {
            index,
            delta,
            state: state.firstIndexedIndex < 0 ? { ...state, firstIndexedIndex: index } : state,
        };
    }

    if (isNewStreamedToolCall(previous, delta)) {
        const nextIndex = toolCalls.length;
        return { index: nextIndex, delta, state: { ...state, lastImplicitIndex: nextIndex } };
    }

    const id = typeof delta.id === 'string' && delta.id ? delta.id : '';
    if (id) {
        const existingIndex = toolCalls.findIndex(existing => {
            const target = existing as { id?: unknown } | undefined;
            return !!target && target.id === id;
        });
        if (existingIndex >= 0) {
            return { index: existingIndex, delta, state };
        }
    }

    const implicitIndex = state.lastImplicitIndex >= 0
        ? state.lastImplicitIndex
        : Math.max(0, state.firstIndexedIndex);
    return { index: implicitIndex, delta, state: { ...state, lastImplicitIndex: implicitIndex } };
};

/**
 * The accumulated list without the holes a sparse `index` leaves behind.
 *
 * `message.tool_calls` must not contain `undefined` entries: every consumer
 * (`processToolCallsForSession`, `finalize`) reads `.id`/`.function` straight
 * off the entries, so a hole is a `TypeError`, not a missing call.
 */
export const compactStreamedToolCalls = <T>(toolCalls: ToolCallSlots<T>): T[] =>
    toolCalls.filter((toolCall): toolCall is T => Boolean(toolCall));
