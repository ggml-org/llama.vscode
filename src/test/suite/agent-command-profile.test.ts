/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import {
    describeAgentCommandProfile,
    isBlankModel,
    resolveAgentCommandProfile
} from '../../services/agent-command-profile';
import { Agent, AgentCommand, LlmModel } from '../../types';

// The suite runs without a VS Code host: services/agent-command-profile.ts has
// no `vscode` import (same convention as services/permissions-mode.ts). It
// pins the fallback rules of the per-command execution profile - the feature
// must never strip a command of its model / agent / tools because a value is
// missing or stale.

const model = (name: string, aiModel = name + "-ai"): LlmModel => ({
    name,
    aiModel,
    endpoint: "http://localhost:8080",
    isKeyRequired: false
});

const agent = (overrides: Partial<Agent> = {}): Agent => ({
    name: "agent-1",
    description: "an agent",
    systemInstruction: ["do things"],
    subagentEnabled: false,
    ...overrides
});

const command = (overrides: Partial<AgentCommand> = {}): AgentCommand => ({
    name: "cmd",
    description: "",
    prompt: ["hi"],
    ...overrides
});

suite('AgentCommandProfile', () => {
    test('no fields configured falls back to the selected values', () => {
        const selected = model("selected");
        const selectedAgent = agent({ name: "selected-agent" });
        const profile = resolveAgentCommandProfile(command(), [], selected, selectedAgent);

        assert.strictEqual(profile.modelSource, 'selected');
        assert.strictEqual(profile.agentSource, 'selected');
        assert.strictEqual(profile.tools, undefined);
        assert.strictEqual(profile.toolsSource, 'selected');
        // The selected model / agent are still reported so the caller can log them.
        assert.strictEqual(profile.model?.name, "selected");
        assert.strictEqual(profile.agent?.name, "selected-agent");
        assert.deepStrictEqual(profile.warnings, []);
    });

    test('a command tools model wins and is reported as the command source', () => {
        const commandModel = model("cmd-model");
        const profile = resolveAgentCommandProfile(
            command({ toolsModel: commandModel }),
            [],
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.modelSource, 'command');
        assert.strictEqual(profile.model, commandModel);
    });

    test('the agent tools model is used when the command has none', () => {
        const agentModel = model("agent-model");
        const agents = [agent({ name: "agent-1", toolsModel: agentModel })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1" }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.agentSource, 'command');
        assert.strictEqual(profile.modelSource, 'agent');
        assert.strictEqual(profile.model, agentModel);
    });

    test('a command tools model beats the agent tools model', () => {
        const commandModel = model("cmd-model");
        const agents = [agent({ name: "agent-1", toolsModel: model("agent-model") })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1", toolsModel: commandModel }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.modelSource, 'command');
        assert.strictEqual(profile.model, commandModel);
    });

    test('the agent tool list is inherited when the command has none', () => {
        const agents = [agent({ name: "agent-1", tools: ["read_file"] })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1" }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.toolsSource, 'agent');
        assert.deepStrictEqual(profile.tools, ["read_file"]);
    });

    test('the command tool list wins and keeps its order', () => {
        const agents = [agent({ name: "agent-1", tools: ["read_file"] })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1", tools: ["read_file", "get_diff"] }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.toolsSource, 'command');
        assert.deepStrictEqual(profile.tools, ["read_file", "get_diff"]);
    });

    test('an empty command tool list means "no tools", not "inherit"', () => {
        const agents = [agent({ name: "agent-1", tools: ["read_file"] })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1", tools: [] }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.toolsSource, 'command');
        assert.deepStrictEqual(profile.tools, []);
    });

    test('an unknown agent falls back to the selected agent and warns', () => {
        const selectedAgent = agent({ name: "selected-agent" });
        const profile = resolveAgentCommandProfile(
            command({ agent: "nope" }),
            [agent()],
            model("selected"),
            selectedAgent
        );

        assert.strictEqual(profile.agentSource, 'selected');
        assert.strictEqual(profile.agent?.name, "selected-agent");
        assert.strictEqual(profile.warnings.length, 1);
        assert.ok(profile.warnings[0].includes("nope"), "the warning names the missing agent");
    });

    test('an agent with an empty tool list does not strip the enabled tools', () => {
        // AgentService.selectAgent() writes tool_<name>_enabled=false for every
        // tool when an agent has no tools; treating that as "no tools" would
        // silently disable every tool of a scheduled command.
        const agents = [agent({ name: "agent-1", tools: [] })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1" }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.toolsSource, 'selected');
        assert.strictEqual(profile.tools, undefined);
    });

    test('a model without a usable name is not a configured model', () => {
        const agents = [agent({ name: "agent-1", toolsModel: model("agent-model") })];
        const profile = resolveAgentCommandProfile(
            command({ agent: "agent-1", toolsModel: { name: "   " } as LlmModel }),
            agents,
            model("selected"),
            undefined
        );

        assert.strictEqual(profile.modelSource, 'agent');
        assert.strictEqual(profile.model?.name, "agent-model");
        assert.strictEqual(isBlankModel({ name: "  " } as LlmModel), true);
        assert.strictEqual(isBlankModel(model("x")), false);
        assert.strictEqual(isBlankModel(undefined), true);
    });

    test('an undefined command resolves to the default profile (no override)', () => {
        const profile = resolveAgentCommandProfile(undefined, [], model("selected"), undefined);

        assert.strictEqual(profile.modelSource, 'selected');
        assert.strictEqual(profile.agentSource, 'selected');
        assert.strictEqual(profile.tools, undefined);
        assert.deepStrictEqual(profile.warnings, []);
    });

    test('describeAgentCommandProfile names the model, agent and tools', () => {
        const profile = resolveAgentCommandProfile(
            command({ toolsModel: model("cmd-model"), agent: "agent-1", tools: ["read_file", "get_diff"] }),
            [agent({ name: "agent-1" })],
            model("selected"),
            undefined
        );
        const text = describeAgentCommandProfile(profile);

        assert.ok(text.includes("model: cmd-model"), text);
        assert.ok(text.includes("agent: agent-1"), text);
        assert.ok(text.includes("read_file, get_diff"), text);
        // The source of every value is part of the log line - a scheduled run
        // has to be auditable afterwards.
        assert.ok(text.includes("(command)"), text);
    });

    test('describeAgentCommandProfile marks an inherited tool list as selected', () => {
        const text = describeAgentCommandProfile(
            resolveAgentCommandProfile(command(), [], model("selected"), undefined)
        );

        assert.ok(text.includes("tools: (selected)"), text);
        assert.ok(text.includes("(selected)"), text);
    });
});
