/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import {
    PROMPT_VARIABLE_NAMES,
    buildPromptVariables,
    resolvePromptVariables,
    formatLocalDate,
    formatLocalTime,
    formatLocalDateTime,
    formatWeekday
} from '../../services/prompt-variables';

// Prompt variables of the agent query: `{{name}}` -> runtime value.
//
// The module is pure (no vscode / no I/O), so the whole contract is testable
// here: fixed-instant date formats, unknown names kept verbatim, the `\{{`
// escape, `$`-safety of the replacement and the "single pass" rule.

// Fixed instant: month is 0-based -> November 30, 2026, 14:05:07 local time.
const NOW = new Date(2026, 10, 30, 14, 5, 7);

const values = (overrides: Partial<Parameters<typeof buildPromptVariables>[0]> = {}) =>
    buildPromptVariables({
        now: NOW,
        workspaceFolder: '/home/u/proj',
        platform: 'linux',
        language: 'en',
        gitBranch: 'main',
        agentCommand: 'nightly_tests',
        sessionId: 'session-1770000000-abc123',
        autoMemoryFolder: '/home/u/storage/auto_memory',
        userName: 'igardev',
        homeFolder: '/home/igardev',
        ...overrides
    });

const resolve = (text: string, overrides: Partial<Parameters<typeof buildPromptVariables>[0]> = {}) =>
    resolvePromptVariables(text, values(overrides));

suite('Prompt variables (formatting helpers)', () => {
    test('formatLocalDate is YYYY-MM-DD with zero padding', () => {
        assert.strictEqual(formatLocalDate(NOW), '2026-11-30');
        assert.strictEqual(formatLocalDate(new Date(2026, 0, 2, 0, 0, 0)), '2026-01-02');
    });

    test('formatLocalTime is 24h HH:mm:ss with zero padding', () => {
        assert.strictEqual(formatLocalTime(NOW), '14:05:07');
        assert.strictEqual(formatLocalTime(new Date(2026, 0, 2, 3, 4, 5)), '03:04:05');
    });

    test('formatLocalDateTime joins date and time', () => {
        assert.strictEqual(formatLocalDateTime(NOW), '2026-11-30 14:05:07');
    });

    test('formatWeekday is the English long weekday name', () => {
        assert.strictEqual(formatWeekday(NOW), 'Monday');
    });
});

suite('Prompt variables (values)', () => {
    test('{{today}} and its alias {{date}} expand to the local date', () => {
        assert.strictEqual(resolve('{{today}}').text, '2026-11-30');
        assert.strictEqual(resolve('{{date}}').text, '2026-11-30');
    });

    test('{{now}} and its alias {{datetime}} expand to date and time', () => {
        assert.strictEqual(resolve('{{now}}').text, '2026-11-30 14:05:07');
        assert.strictEqual(resolve('{{datetime}}').text, '2026-11-30 14:05:07');
    });

    test('time parts expand accordingly', () => {
        assert.strictEqual(resolve('{{time}}').text, '14:05:07');
        assert.strictEqual(resolve('{{year}}').text, '2026');
        assert.strictEqual(resolve('{{month}}').text, '11');
        assert.strictEqual(resolve('{{day}}').text, '30');
        assert.strictEqual(resolve('{{weekday}}').text, 'Monday');
    });

    test('{{iso_datetime}} is the UTC ISO form and {{unix_time}} the UTC seconds', () => {
        assert.strictEqual(resolve('{{iso_datetime}}').text, NOW.toISOString());
        assert.strictEqual(resolve('{{unix_time}}').text, String(Math.floor(NOW.getTime() / 1000)));
    });

    test('{{ today }} with spaces and {{TODAY}} uppercase both resolve', () => {
        assert.strictEqual(resolve('{{ today }}').text, '2026-11-30');
        assert.strictEqual(resolve('{{TODAY}}').text, '2026-11-30');
    });

    test('workspace folder and name, including the aliases', () => {
        assert.strictEqual(resolve('{{workspace_folder}}').text, '/home/u/proj');
        assert.strictEqual(resolve('{{project_root}}').text, '/home/u/proj');
        assert.strictEqual(resolve('{{workspace_name}}').text, 'proj');
        assert.strictEqual(resolve('{{project_name}}').text, 'proj');
    });

    test('a trailing separator is dropped from the folder', () => {
        assert.strictEqual(resolve('{{workspace_folder}}', { workspaceFolder: '/home/u/proj/' }).text, '/home/u/proj');
        assert.strictEqual(resolve('{{workspace_name}}', { workspaceFolder: '/home/u/proj/' }).text, 'proj');
    });

    test('a Windows path yields the same name on any host', () => {
        const win = { workspaceFolder: 'C:\\proj' };
        assert.strictEqual(resolve('{{workspace_name}}', win).text, 'proj');
        assert.strictEqual(resolve('{{workspace_folder}}', win).text, 'C:\\proj');
    });

    test('agent command, session id, platform, language and user values', () => {
        assert.strictEqual(resolve('{{agent_command}}').text, 'nightly_tests');
        assert.strictEqual(resolve('{{session_id}}').text, 'session-1770000000-abc123');
        assert.strictEqual(resolve('{{platform}}').text, 'linux');
        assert.strictEqual(resolve('{{language}}').text, 'en');
        assert.strictEqual(resolve('{{user}}').text, 'igardev');
        assert.strictEqual(resolve('{{home_folder}}').text, '/home/igardev');
        assert.strictEqual(resolve('{{auto_memory_folder}}').text, '/home/u/storage/auto_memory');
        assert.strictEqual(resolve('{{git_branch}}').text, 'main');
    });

    test('absent values expand to an empty string, never to undefined', () => {
        const empty = {
            workspaceFolder: undefined,
            gitBranch: undefined,
            autoMemoryFolder: undefined,
            userName: undefined,
            homeFolder: undefined,
            language: undefined,
            agentCommand: undefined,
            sessionId: undefined,
            platform: undefined
        };
        const result = resolve('a{{workspace_folder}}b{{workspace_name}}c{{git_branch}}d{{project_root}}e', empty);
        assert.strictEqual(result.text, 'abcde');
        assert.ok(!result.text.includes('undefined'));
        assert.strictEqual(resolve('{{git_branch}}', empty).text, '');
    });
});

suite('Prompt variables (contract)', () => {
    test('an unknown name stays verbatim and is reported', () => {
        const result = resolve('{{my_var}}');
        assert.strictEqual(result.text, '{{my_var}}');
        assert.deepStrictEqual(result.unknown, ['my_var']);
        assert.deepStrictEqual(result.replaced, []);
    });

    test('a mixture replaces only the known name', () => {
        const result = resolve('{{today}} {{my_var}}');
        assert.strictEqual(result.text, '2026-11-30 {{my_var}}');
        assert.deepStrictEqual(result.replaced, ['today']);
        assert.deepStrictEqual(result.unknown, ['my_var']);
    });

    test('a Handlebars/Jinja snippet survives untouched', () => {
        const result = resolve('{{ item.title }} and {{item.title}}');
        assert.strictEqual(result.text, '{{ item.title }} and {{item.title}}');
    });

    test('\\{{ escapes a placeholder, \\\\{{ substitutes', () => {
        assert.strictEqual(resolve('\\{{today}}').text, '{{today}}');
        assert.strictEqual(resolve('\\\\{{today}}').text, '\\2026-11-30');
        assert.strictEqual(resolve('\\\\\\\\{{today}}').text, '\\\\2026-11-30');
    });

    test('Windows paths: C:\\{{today}} is literal, C:\\\\{{today}} substitutes', () => {
        assert.strictEqual(resolve('C:\\{{today}}').text, 'C:{{today}}');
        assert.strictEqual(resolve('C:\\\\{{today}}').text, 'C:\\2026-11-30');
    });

    test('a value containing $ is inserted literally', () => {
        assert.strictEqual(resolve('{{git_branch}}', { gitBranch: 'fix/$&x' }).text, 'fix/$&x');
        assert.strictEqual(resolve('{{workspace_folder}}', { workspaceFolder: '/a/$1/b' }).text, '/a/$1/b');
        assert.strictEqual(resolve('{{workspace_folder}}', { workspaceFolder: '/a/$`/b' }).text, '/a/$`/b');
    });

    test('a single pass: a value that looks like a placeholder is not re-expanded', () => {
        assert.strictEqual(resolve('{{workspace_name}}', { workspaceFolder: '/x/{{today}}' }).text, '{{today}}');
    });

    test('all occurrences are replaced, "replaced" is deduplicated and ordered', () => {
        const result = resolve('{{now}} {{today}} {{now}}');
        assert.strictEqual(result.text, '2026-11-30 14:05:07 2026-11-30 2026-11-30 14:05:07');
        assert.deepStrictEqual(result.replaced, ['now', 'today']);
    });

    test('text without a placeholder is returned unchanged', () => {
        const text = 'just a plain prompt';
        const result = resolvePromptVariables(text, values());
        assert.strictEqual(result.text, text);
        assert.deepStrictEqual(result.replaced, []);
        assert.deepStrictEqual(result.unknown, []);
    });

    test('an invalid Date falls back to the current instant instead of NaN', () => {
        const map = buildPromptVariables({ now: new Date('not a date') });
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(map.get('today') ?? ''));
    });

    test('PROMPT_VARIABLE_NAMES lists the documented names without duplicates', () => {
        for (const name of ['today', 'now', 'workspace_folder', 'git_branch', 'session_id']) {
            assert.ok(PROMPT_VARIABLE_NAMES.includes(name), `missing variable name: ${name}`);
        }
        assert.strictEqual(new Set(PROMPT_VARIABLE_NAMES).size, PROMPT_VARIABLE_NAMES.length);
    });
});
