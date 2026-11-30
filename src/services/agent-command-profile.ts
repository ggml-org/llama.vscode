import { Agent, AgentCommand, LlmModel } from "../types";

/**
 * Per-agent-command execution profile resolution.
 *
 * An agent command may carry its own tools model, agent and tool list. Anything
 * it does not configure falls back to the currently selected model / agent /
 * tools, exactly like before this feature existed.
 *
 * This module is PURE (no `vscode` import) so it can be unit-tested with plain
 * mocha - the same convention as `services/permissions-mode.ts` and
 * `services/token-stats.ts`.
 */

/** Where an effective profile value came from. */
export type ProfileSource = 'command' | 'agent' | 'selected';

export interface ResolvedAgentCommandProfile {
    /** Effective tools model. `undefined` = use the selected one (do not touch anything). */
    model?: LlmModel;
    modelSource: 'command' | 'agent' | 'selected';
    /** Effective agent. `undefined` = use the selected agent / generic system prompt. */
    agent?: Agent;
    agentSource: 'command' | 'selected';
    /** Effective tool names. `undefined` = use the enabled tools. `[]` = no tools. */
    tools?: string[];
    toolsSource: ProfileSource;
    /** Non-fatal problems to write into the session log (unknown agent, ...). */
    warnings: string[];
}

/** A model without a usable name is not a configured model. */
export const isBlankModel = (model?: LlmModel | null): boolean =>
    !model || typeof model.name !== 'string' || model.name.trim() === '';

/**
 * Resolves the effective execution profile of an agent command.
 *
 * Rules, in order:
 * 1. agent:  command.agent (trimmed) looked up in `agents`; unknown -> warning + fallback.
 * 2. model:  command.toolsModel, then the resolved agent's toolsModel, then the selected model.
 * 3. tools:  command.tools (`[]` means "no tools"), then the resolved agent's tools
 *            (only when non-empty - see the note below), then the enabled tools.
 *
 * The agent's empty/absent `tools` falls back to the enabled tools on purpose:
 * `AgentService.selectAgent()` writes `tool_<name>_enabled=false` for every tool
 * when an agent has no tools, so treating it as "no tools" would silently strip
 * every tool from a scheduled command. The command's own `tools: []` does mean
 * "no tools" - the user said so explicitly in the editor.
 */
export const resolveAgentCommandProfile = (
    command: AgentCommand | undefined,
    agents: Agent[],
    selectedModel?: LlmModel,
    selectedAgent?: Agent
): ResolvedAgentCommandProfile => {
    const warnings: string[] = [];
    const configuredAgentName = typeof command?.agent === 'string' ? command.agent.trim() : "";

    // ---- 1. agent ----
    let agent: Agent | undefined;
    let agentSource: 'command' | 'selected' = 'selected';
    if (configuredAgentName !== "") {
        agent = (agents ?? []).find(candidate => candidate?.name === configuredAgentName);
        if (agent) {
            agentSource = 'command';
        } else {
            // Keep the stale name in the setting so the user can see and fix it,
            // but run with the selected agent instead of failing the command.
            warnings.push(`Agent "${configuredAgentName}" configured for the agent command was not found - the selected agent is used.`);
            agent = selectedAgent;
        }
    } else {
        agent = selectedAgent;
    }

    // ---- 2. model ----
    let model: LlmModel | undefined;
    let modelSource: 'command' | 'agent' | 'selected' = 'selected';
    if (!isBlankModel(command?.toolsModel)) {
        model = command?.toolsModel;
        modelSource = 'command';
    } else if (!isBlankModel(agent?.toolsModel)) {
        model = agent?.toolsModel;
        modelSource = 'agent';
    } else {
        model = selectedModel;
        modelSource = 'selected';
    }

    // ---- 3. tools (three states: undefined = inherit, [] = none) ----
    let tools: string[] | undefined;
    let toolsSource: ProfileSource = 'selected';
    if (command?.tools !== undefined) {
        tools = Array.isArray(command.tools) ? command.tools.map(name => String(name)) : undefined;
        toolsSource = 'command';
    } else if (Array.isArray(agent?.tools) && agent!.tools!.length > 0) {
        tools = agent!.tools!.map(name => String(name));
        toolsSource = 'agent';
    } else {
        tools = undefined;
        toolsSource = 'selected';
    }

    return { model, modelSource, agent, agentSource, tools, toolsSource, warnings };
};

/** One-line human readable summary for the session log / details dialog. */
export const describeAgentCommandProfile = (profile: ResolvedAgentCommandProfile): string => {
    const modelName = profile.modelSource === 'selected'
        ? '(selected)'
        : (profile.model?.name || '(selected)');
    // An unknown agent falls back to the selected one, so its name is only
    // meaningful when the command itself configured it.
    const agentName = profile.agentSource === 'selected'
        ? '(selected)'
        : (profile.agent?.name || '(selected)');
    let toolsText = '(selected)';
    if (profile.tools !== undefined) {
        toolsText = profile.tools.length > 0 ? profile.tools.join(", ") : '(none)';
    }
    return `Agent command profile: model: ${modelName} (${profile.modelSource}), agent: ${agentName} (${profile.agentSource}), tools: ${toolsText} (${profile.toolsSource})`;
};
