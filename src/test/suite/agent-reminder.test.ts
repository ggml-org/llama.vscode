/// <reference types="mocha" />
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { suite, test, setup, teardown } from 'mocha';
import { AgentReminder } from '../../agent-reminder';
import type { Application } from '../../application';
import type { AgentSession } from '../../llama-agent';

suite('AgentReminder', () => {
    let tmpDir: string;

    setup(async () => {
        tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'llama-reminder-'));
    });

    teardown(async () => {
        await fs.promises.rm(tmpDir, { recursive: true, force: true });
    });

    const createApp = (overrides: Partial<{
        tool_update_todo_list_enabled: boolean;
        plan_review_frequency: number;
        tool_edit_file_enabled: boolean;
        reminder_edit_file_frequency: number;
    }> = {}): Application => ({
        configuration: {
            tool_update_todo_list_enabled: overrides.tool_update_todo_list_enabled ?? true,
            plan_review_frequency: overrides.plan_review_frequency ?? 5,
            tool_edit_file_enabled: overrides.tool_edit_file_enabled ?? false,
            reminder_edit_file_frequency: overrides.reminder_edit_file_frequency ?? 0,
        },
        prompts: {
            EDIT_FILE_REMINDER: 'EDIT_REMINDER',
        },
    } as unknown as Application);

    const createSession = (overrides: Partial<{
        useInMemoryTodo: boolean;
        todoContent: string;
        todoFile: string;
        originalQuery: string;
    }> = {}): AgentSession => ({
        originalQuery: overrides.originalQuery ?? 'Fix the bug',
        todoContent: overrides.todoContent ?? '- [ ] Step 1',
        todoFile: overrides.todoFile ?? '',
        options: {
            useInMemoryTodo: overrides.useInMemoryTodo ?? true,
        },
    } as unknown as AgentSession);

    test('in-memory todo reminder respects plan_review_frequency', () => {
        const reminder = new AgentReminder(createApp({ plan_review_frequency: 3 }));
        const session = createSession({ useInMemoryTodo: true, todoContent: '- [ ] Step 1' });

        assert.strictEqual(reminder.getRemindersWithSession(1, session), '');
        assert.strictEqual(reminder.getRemindersWithSession(2, session), '');
        assert.strictEqual(
            reminder.getRemindersWithSession(3, session),
            'Task: \nFix the bug\n\nBelow is the todo list:\n- [ ] Step 1\n\n'
        );
        assert.strictEqual(reminder.getRemindersWithSession(4, session), '');
        assert.strictEqual(
            reminder.getRemindersWithSession(6, session),
            'Task: \nFix the bug\n\nBelow is the todo list:\n- [ ] Step 1\n\n'
        );
    });

    test('file-based todo reminder respects plan_review_frequency', async () => {
        const todoFile = path.join(tmpDir, 'todo.md');
        await fs.promises.writeFile(todoFile, '- [ ] File step 1', 'utf-8');

        const reminder = new AgentReminder(createApp({ plan_review_frequency: 4 }));
        const session = createSession({ useInMemoryTodo: false, todoFile });

        assert.strictEqual(reminder.getRemindersWithSession(1, session), '');
        assert.strictEqual(reminder.getRemindersWithSession(3, session), '');
        assert.strictEqual(
            reminder.getRemindersWithSession(4, session),
            'Task: \nFix the bug\n\nBelow is the todo list:\n- [ ] File step 1\n\n'
        );
    });

    test('plan_review_frequency = 0 disables todo reminder', () => {
        const reminder = new AgentReminder(createApp({ plan_review_frequency: 0 }));
        const session = createSession({ useInMemoryTodo: true, todoContent: '- [ ] Step 1' });

        assert.strictEqual(reminder.getRemindersWithSession(1, session), '');
        assert.strictEqual(reminder.getRemindersWithSession(5, session), '');
    });

    test('tool_update_todo_list_enabled = false disables todo reminder', () => {
        const reminder = new AgentReminder(createApp({
            tool_update_todo_list_enabled: false,
            plan_review_frequency: 1,
        }));
        const session = createSession({ useInMemoryTodo: true, todoContent: '- [ ] Step 1' });

        assert.strictEqual(reminder.getRemindersWithSession(1, session), '');
    });

    test('empty todoContent or missing todoFile emits no todo reminder', () => {
        const reminder = new AgentReminder(createApp({ plan_review_frequency: 1 }));

        assert.strictEqual(
            reminder.getRemindersWithSession(1, createSession({ useInMemoryTodo: true, todoContent: '' })),
            ''
        );
        assert.strictEqual(
            reminder.getRemindersWithSession(1, createSession({ useInMemoryTodo: false, todoFile: path.join(tmpDir, 'missing.md') })),
            ''
        );
    });

    test('edit_file reminder still fires on its own frequency alongside todo reminder', () => {
        const reminder = new AgentReminder(createApp({
            plan_review_frequency: 3,
            tool_edit_file_enabled: true,
            reminder_edit_file_frequency: 2,
        }));
        const session = createSession({ useInMemoryTodo: true, todoContent: '- [ ] Step 1' });

        assert.strictEqual(reminder.getRemindersWithSession(1, session), '');
        assert.strictEqual(reminder.getRemindersWithSession(2, session), 'EDIT_REMINDER\n\n');
        assert.strictEqual(
            reminder.getRemindersWithSession(3, session),
            'Task: \nFix the bug\n\nBelow is the todo list:\n- [ ] Step 1\n\n'
        );
        assert.strictEqual(
            reminder.getRemindersWithSession(6, session),
            'Task: \nFix the bug\n\nBelow is the todo list:\n- [ ] Step 1\n\nEDIT_REMINDER\n\n'
        );
    });
});
