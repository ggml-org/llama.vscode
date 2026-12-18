export const CHECKPOINT_TOOL_NAME = 'request_context_checkpoint';
export const CHECKPOINT_TOOL = {
    type: 'function',
    function: {
        name: CHECKPOINT_TOOL_NAME,
        description: 'Request context compaction at a completed step. Call on its own. Say what to preserve and what to do next.',
        parameters: {
            type: 'object',
            properties: { focus: { type: 'string', maxLength: 500 } },
            required: ['focus'],
            additionalProperties: false,
        },
    },
};

type ToolCall = { id: string; function: { name: string; arguments: string } };

export function inspectCheckpointCalls(calls: readonly ToolCall[], checkpointOffered: boolean,
    finishReason?: string, truncated?: boolean): { valid: boolean; focus?: string } {
    if (calls.length === 0) return { valid: true };
    // The response can end with valid JSON and still be an incomplete batch.
    if (truncated || finishReason !== 'tool_calls') return { valid: false };
    const ids = new Set<string>();
    let focus: string | undefined;
    for (const call of calls) {
        if (!call?.id || ids.has(call.id) || !call.function?.name ||
            typeof call.function.arguments !== 'string') return { valid: false };
        ids.add(call.id);
        try {
            const args: unknown = JSON.parse(call.function.arguments);
            if (!args || typeof args !== 'object' || Array.isArray(args)) return { valid: false };
            if (call.function.name === CHECKPOINT_TOOL_NAME) {
                if (!checkpointOffered || calls.length !== 1 || !('focus' in args) ||
                    typeof args.focus !== 'string' || !args.focus.trim() ||
                    args.focus.length > 500) return { valid: false };
                focus = args.focus.trim();
            }
        } catch {
            return { valid: false };
        }
    }
    return { valid: true, focus };
}
