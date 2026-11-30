/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { resolveToolRoute } from '../../services/tool-routing';

// Regression net for the "Tool web_browser was not contributed" bug.
//
// The dispatch used two independent `if` blocks: a built-in tool was executed by
// its own function AND - whenever a per-command tool list was set - routed to
// vscode.lm.invokeTool as well. VS Code answers "Tool <name> was not contributed"
// for a name it does not expose, the exception was caught, and the error text
// replaced the real result of the tool.
//
// The rule is now a single decision: exactly one executor per call.

const selected = (names: string[]) => new Set(names);
const none = new Set<string>();

suite('Tool routing (single executor per call)', () => {
    test('a built-in tool is executed by its own function, never by vscode.lm', () => {
        // The exact reported case: web_browser selected for an agent command.
        assert.strictEqual(resolveToolRoute({
            name: 'web_browser',
            hasBuiltInExecutor: true,
            toolSelection: ['web_browser'],
            vscodeToolsSelected: selected(['web_browser'])
        }), 'builtin');
    });

    test('a built-in tool stays a built-in even when VS Code exposes the same name', () => {
        // This is what made the bug invisible: the name was in BOTH maps.
        assert.strictEqual(resolveToolRoute({
            name: 'web_browser',
            hasBuiltInExecutor: true,
            vscodeToolsSelected: selected(['web_browser'])
        }), 'builtin');
    });

    test('a VS Code tool is routed to vscode.lm when the command selects it', () => {
        assert.strictEqual(resolveToolRoute({
            name: 'someVscodeTool',
            hasBuiltInExecutor: false,
            toolSelection: ['someVscodeTool'],
            vscodeToolsSelected: none
        }), 'vscode');
    });

    test('a VS Code tool of the unrestricted path needs the global selection', () => {
        assert.strictEqual(resolveToolRoute({
            name: 'someVscodeTool',
            hasBuiltInExecutor: false,
            vscodeToolsSelected: selected(['someVscodeTool'])
        }), 'vscode');
        assert.strictEqual(resolveToolRoute({
            name: 'someVscodeTool',
            hasBuiltInExecutor: false,
            vscodeToolsSelected: none
        }), 'none');
    });

    test('a tool outside the per-command list is not routed at all', () => {
        // A hallucinated / no-longer-selected built-in must not execute.
        assert.strictEqual(resolveToolRoute({
            name: 'web_browser',
            hasBuiltInExecutor: true,
            toolSelection: ['read_file'],
            vscodeToolsSelected: selected(['web_browser'])
        }), 'none');
        assert.strictEqual(resolveToolRoute({
            name: 'someVscodeTool',
            hasBuiltInExecutor: false,
            toolSelection: ['read_file'],
            vscodeToolsSelected: selected(['someVscodeTool'])
        }), 'none');
    });

    test('an empty per-command list allows no tool at all', () => {
        assert.strictEqual(resolveToolRoute({
            name: 'web_browser',
            hasBuiltInExecutor: true,
            toolSelection: [],
            vscodeToolsSelected: selected(['web_browser'])
        }), 'none');
    });

    test('an unknown name is not routed', () => {
        assert.strictEqual(resolveToolRoute({
            name: 'does_not_exist',
            hasBuiltInExecutor: false,
            vscodeToolsSelected: none
        }), 'none');
        assert.strictEqual(resolveToolRoute({
            name: '   ',
            hasBuiltInExecutor: true,
            vscodeToolsSelected: none
        }), 'none');
    });

    test('every call has at most one executor', () => {
        // Exhaustive over the decision inputs: the result is a single value, so
        // "both executors" cannot be expressed - this test documents that.
        const names = ['web_browser', 'someVscodeTool'];
        const selections = [undefined, [], ['web_browser'], ['someVscodeTool'], ['web_browser', 'someVscodeTool']];
        for (const name of names) {
            for (const hasBuiltInExecutor of [true, false]) {
                for (const toolSelection of selections) {
                    const route = resolveToolRoute({
                        name,
                        hasBuiltInExecutor,
                        toolSelection,
                        vscodeToolsSelected: selected(names)
                    });
                    assert.ok(['builtin', 'vscode', 'none'].includes(route), `unexpected route ${route}`);
                    if (route === 'builtin') {
                        assert.strictEqual(hasBuiltInExecutor, true, 'builtin requires an executor');
                        if (toolSelection !== undefined) {
                            assert.ok(toolSelection.includes(name), 'builtin requires an in-list name');
                        }
                    }
                    if (route === 'vscode') {
                        assert.strictEqual(hasBuiltInExecutor, false, 'a built-in never goes to vscode.lm');
                    }
                }
            }
        }
    });
});
