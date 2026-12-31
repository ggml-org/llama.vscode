import { Application } from "./application";
import * as fs from 'fs';
import type { AgentSession } from './llama-agent';

type ReminderFunction = (iteration: number) => string;
export interface ReminderItem {
  frequency: number;
  reminderFunction: ReminderFunction;
}

export const REMINDER_NAME = {
  TODO: 'todo' as const,
  EDIT_FILE: 'edit_file' as const,
} as const;

export class AgentReminder {
    private app: Application;
    private reminders: Map<string, ReminderItem> = new Map();
    

    constructor(application: Application) {
        this.app = application;
        this.initReminders();
    }

    getReminders = (iteration: number) => {
        let remindersText = "";
        for (const [_, reminder] of this.reminders){
            if (iteration % reminder.frequency == 0 ){
                const currentRemText = reminder.reminderFunction(iteration);
                if (currentRemText.trim() != "") {
                    remindersText += currentRemText + "\n\n";
                }
            }
        }

        return remindersText;
    };
    
    /**
     * Get reminders with session-aware todo handling
     * Supports both in-memory and file-based todos per session
     */
    getRemindersWithSession = (iteration: number, session: AgentSession) => {
        let remindersText = "";
        for (const [name, reminder] of this.reminders){
            if (iteration % reminder.frequency == 0 ){
                const currentRemText = name === REMINDER_NAME.TODO
                    ? this.remindSessionTodos(session)
                    : reminder.reminderFunction(iteration);
                if (currentRemText.trim() != "") {
                    remindersText += currentRemText + "\n\n";
                }
            }
        }
        
        return remindersText;
    }

    private remindSessionTodos = (session: AgentSession): string => {
        if (session.options.useInMemoryTodo && session.todoContent) {
            const goal = "Task: \n" + session.originalQuery;
            const currentPlan = "Below is the todo list:\n" + session.todoContent;
            return `${goal}\n\n${currentPlan}`;
        } else if (!session.options.useInMemoryTodo && session.todoFile && fs.existsSync(session.todoFile)) {
            // File-based todo (traditional behavior)
            const goal = "Task: \n" + session.originalQuery;
            const currentPlan = "Below is the todo list:\n" + fs.readFileSync(session.todoFile, "utf-8");
            return `${goal}\n\n${currentPlan}`;
        }
        return '';
    }

    /**
     * The todo reminder is added by getRemindersWithSession, which knows the
     * session (in-memory plan or the session's todo file). It must not read the
     * todo file here: the same text would be sent twice, and the file at the
     * workspace root may belong to a different session or be a leftover of an
     * interrupted run.
     */
    remindTodos = (_iteration: number): string => {
        return '';
    }

    remindEditFile = (_iteration: number ) => {
        return `${this.app.prompts.EDIT_FILE_REMINDER}`
    }

    initReminders = () => {
        this.initTodoReminder();
        this.initEditFileReminder();        
    }

    private initTodoReminder = () => {
        this.reminders.delete(REMINDER_NAME.TODO);
        if (this.app.configuration.tool_update_todo_list_enabled
            && this.app.configuration.plan_review_frequency
            && this.app.configuration.plan_review_frequency > 0) {
            this.reminders.set(
                REMINDER_NAME.TODO,
                {
                    frequency: this.app.configuration.plan_review_frequency,
                    reminderFunction: this.remindTodos
                }
            );
        }
    }

    private initEditFileReminder = () => {
        this.reminders.delete(REMINDER_NAME.EDIT_FILE);
        if (this.app.configuration.tool_edit_file_enabled
            && this.app.configuration.reminder_edit_file_frequency
            && this.app.configuration.reminder_edit_file_frequency > 0) {
            this.reminders.set(
                REMINDER_NAME.EDIT_FILE,
                {
                    frequency: this.app.configuration.reminder_edit_file_frequency,
                    reminderFunction: this.remindEditFile
                }
            );
        }
    }
}
