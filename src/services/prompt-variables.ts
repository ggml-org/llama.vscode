/**
 * Prompt variables for the agent query: `{{name}}` placeholders replaced with
 * runtime values (date, time, workspace, git branch, ...).
 *
 * PURE module: no `vscode` import, no I/O. The caller (LlamaAgent) collects the
 * values - git branch, workspace folder, storage folder - and this file only
 * formats and substitutes them, which keeps the whole rule set unit-testable.
 */

/** Everything a variable can be built from. All fields are optional-safe. */
export interface PromptVariableContext {
    /** The instant captured once per user message - never `new Date()` per occurrence. */
    now: Date;
    workspaceFolder?: string;
    platform?: NodeJS.Platform | string;
    language?: string;
    gitBranch?: string;
    agentCommand?: string;
    sessionId?: string;
    autoMemoryFolder?: string;
    userName?: string;
    homeFolder?: string;
}

export interface PromptVariableResult {
    text: string;
    /** Names actually replaced, in order of first appearance (deduplicated). */
    replaced: string[];
    /** Names that appear as `{{name}}` but are not known - kept verbatim. */
    unknown: string[];
}

// ---- formatting helpers (exported: they are the part worth testing) --------

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** Local date as `YYYY-MM-DD`. */
export const formatLocalDate = (date: Date): string =>
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** Local time as `HH:mm:ss` (24 h). */
export const formatLocalTime = (date: Date): string =>
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;

/** Local date and time as `YYYY-MM-DD HH:mm:ss`. */
export const formatLocalDateTime = (date: Date): string =>
    `${formatLocalDate(date)} ${formatLocalTime(date)}`;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** English long weekday name - stable across UI languages on purpose. */
export const formatWeekday = (date: Date): string => WEEKDAYS[date.getDay()];

/** Builds the name -> value map. Values are always strings, never undefined. */
export const buildPromptVariables = (context: PromptVariableContext): Map<string, string> => {
    const now = context.now instanceof Date && !isNaN(context.now.getTime())
        ? context.now
        : new Date();
    const str = (value?: string): string => (typeof value === 'string' ? value.trim() : '');
    // One trailing separator is dropped so `{{workspace_folder}}/src` does not
    // produce a double slash. A bare root ("/" or "C:\") keeps its shape because
    // the stripped result would be empty.
    const stripTrailingSeparator = (folder: string): string => {
        if (!folder) return '';
        const stripped = folder.replace(/[\\/]+$/, '');
        return stripped === '' ? folder : stripped;
    };
    const workspaceFolder = stripTrailingSeparator(str(context.workspaceFolder));
    // Split on BOTH separators: a Windows path must work on a posix host and
    // vice versa (this module may be unit-tested anywhere), so `path.basename`
    // (separator-aware for the current platform only) is not used here.
    const workspaceName = workspaceFolder
        ? workspaceFolder.split(/[\\/]/).pop() ?? ''
        : '';
    const today = formatLocalDate(now);

    const variables = new Map<string, string>();
    variables.set('today', today);
    variables.set('date', today);                       // alias
    variables.set('year', String(now.getFullYear()));
    variables.set('month', pad2(now.getMonth() + 1));
    variables.set('day', pad2(now.getDate()));
    variables.set('now', formatLocalDateTime(now));
    variables.set('datetime', formatLocalDateTime(now)); // alias
    variables.set('time', formatLocalTime(now));
    variables.set('weekday', formatWeekday(now));
    variables.set('iso_datetime', now.toISOString());
    variables.set('unix_time', String(Math.floor(now.getTime() / 1000)));
    variables.set('workspace_folder', workspaceFolder);
    variables.set('project_root', workspaceFolder);      // alias
    variables.set('workspace_name', workspaceName);
    variables.set('project_name', workspaceName);        // alias
    variables.set('git_branch', str(context.gitBranch));
    variables.set('platform', context.platform ? String(context.platform) : '');
    variables.set('language', str(context.language));
    variables.set('agent_command', str(context.agentCommand));
    variables.set('session_id', str(context.sessionId));
    variables.set('auto_memory_folder', str(context.autoMemoryFolder));
    variables.set('user', str(context.userName));
    variables.set('home_folder', str(context.homeFolder));
    return variables;
};

/** Names documented to the user (aliases included, canonical spelling first). */
export const PROMPT_VARIABLE_NAMES: string[] = Array.from(buildPromptVariables({ now: new Date() }).keys());

// Optional run of backslashes (escape prefix), then the name inside double braces.
// The backslash run is captured as a group so Windows paths survive: see the
// pairing rule in resolvePromptVariables.
const PROMPT_VARIABLE_REGEX = /(\\*)\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

/**
 * Replaces `{{name}}` with its value.
 *
 * - known names are replaced (case-insensitive), an unavailable value is `""`,
 * - unknown names are kept verbatim (`{{ item.title }}` of a Handlebars/Jinja
 *   snippet must survive),
 * - a run of backslashes in front of `{{` is consumed in pairs: `\{{x}}` is the
 *   escape (literal `{{x}}`), `\\{{x}}` is a backslash plus the substitution,
 * - exactly one pass: inserted values are never scanned again.
 */
export const resolvePromptVariables = (
    text: string,
    variables: Map<string, string>
): PromptVariableResult => {
    const replaced: string[] = [];
    const unknown: string[] = [];
    if (!text || text.indexOf('{{') < 0) return { text, replaced, unknown };

    // Function replacement: a value containing `$&` / `$1` must not be treated
    // as a replacement pattern.
    const result = text.replace(
        PROMPT_VARIABLE_REGEX,
        (match: string, backslashes: string, rawName: string) => {
            // Backslashes are consumed in pairs: "\{{x}}" -> "{{x}}",
            // "\\{{x}}" -> "\" + value. Odd count = escaped, even = substitution.
            // (Verified: "C:\{{today}}" -> "C:{{today}}", "C:\\{{today}}" -> "C:\2026-11-30".)
            const keptBackslashes = '\\'.repeat(Math.floor(backslashes.length / 2));
            if (backslashes.length % 2 === 1) {
                return keptBackslashes + '{{' + rawName + '}}';
            }
            const name = rawName.toLowerCase();
            const value = variables.get(name);
            if (value === undefined) {
                if (!unknown.includes(rawName)) unknown.push(rawName);
                return keptBackslashes + match.slice(backslashes.length);  // verbatim
            }
            if (!replaced.includes(name)) replaced.push(name);
            return keptBackslashes + value;
        }
    );

    return { text: result, replaced, unknown };
};

/** One-line hint for the UI / docs: the variable names, comma separated. */
export const describePromptVariables = (): string => PROMPT_VARIABLE_NAMES.join(', ');
