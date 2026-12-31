/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { Application } from '../../application';
import { Architect } from '../../architect';
import { LlamaServer } from '../../llama-server';

suite('Command terminal', () => {
    const createServer = () => new LlamaServer({
        logger: { addEventLog: () => undefined },
    } as unknown as Application);

    test('the llama.cpp check on startup opens no terminal', async () => {
        const server = createServer();
        const commands: string[] = [];
        const execute = server.executeCommandWithTerminalFeedback;
        server.executeCommandWithTerminalFeedback = (command, options) => {
            commands.push(command);
            return execute(command, options);
        };
        const architect = new Architect({
            llamaServer: server,
            configuration: { ask_install_llamacpp: true, ask_upgrade_llamacpp_hours: 24 },
            persistence: { getGlobalValue: () => new Date().toISOString() },
            dialogs: { showYesNoNodontAskDialog: async () => [false, false] },
        } as unknown as Application);

        try {
            await architect['installUpgradeLlamaCpp'](false);
            assert.deepStrictEqual(commands, ['llama serve --version']);
            assert.strictEqual(server['vsCodeCommandTerminal'], undefined);
        } finally {
            server.killCommandCmd();
        }
    });

    test('other commands still open the terminal', async () => {
        const server = createServer();
        try {
            const result = await server.executeCommandWithTerminalFeedback('echo llama-test');
            assert.strictEqual(result.stdout.trim(), 'llama-test');
            assert.ok(server['vsCodeCommandTerminal']);
        } finally {
            server.killCommandCmd();
        }
    });
});
