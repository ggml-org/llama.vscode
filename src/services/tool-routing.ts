/**
 * Which executor handles one tool call. A call MUST be handled by exactly one
 * of them: a built-in / custom tool is executed by its own function, and only a
 * VS Code language-model tool goes through `vscode.lm.invokeTool`.
 *
 * Getting this wrong is a visible bug: if a built-in tool (e.g. `web_browser`)
 * is ALSO routed to `vscode.lm.invokeTool`, VS Code answers
 * "Tool web_browser was not contributed" and the error replaces the real result
 * of the tool.
 *
 * This module is PURE (no `vscode` import) so the rule can be unit-tested with
 * plain mocha - the same convention as `services/permissions-mode.ts`.
 */

export type ToolRoute = 'builtin' | 'vscode' | 'none';

export interface ToolRouteParams {
    /** The name the model asked for. */
    name: string;
    /** True when this extension (or a custom tool) has an executor for the name. */
    hasBuiltInExecutor: boolean;
    /**
     * Per-command tool list. `undefined` = no restriction (the enabled tools),
     * `[]` = the command may call no tool at all.
     */
    toolSelection?: string[];
    /** The VS Code tools the user enabled for the global (non-restricted) path. */
    vscodeToolsSelected: { has(name: string): boolean };
}

/**
 * Resolves the single executor of a call.
 *
 * Order of the checks matters:
 * 1. A per-command selection is authoritative - everything outside it is `none`,
 *    including tools whose executor exists.
 * 2. A built-in / custom executor always wins over a same-named VS Code tool:
 *    the extension ships `web_browser`, `search_source`, ... itself, and the VS
 *    Code "tool" of that name would not be contributed.
 * 3. Otherwise the call may be a VS Code language-model tool, gated by the
 *    user's global `vscodeToolsSelected` selection when the session has no own
 *    tool list.
 */
export const resolveToolRoute = (params: ToolRouteParams): ToolRoute => {
    const name = params.name;
    if (typeof name !== 'string' || name.trim() === '') return 'none';

    const selection = params.toolSelection;
    if (selection !== undefined) {
        // `[]` is a valid, explicit "no tools" answer.
        if (!Array.isArray(selection) || !selection.includes(name)) return 'none';
    }

    if (params.hasBuiltInExecutor) return 'builtin';

    // A per-command selection already proved the name is wanted; the global
    // selection must not narrow it further (a command may select a VS Code tool
    // that the user has not enabled for the chat).
    if (selection !== undefined) return 'vscode';

    return params.vscodeToolsSelected?.has(name) ? 'vscode' : 'none';
};
