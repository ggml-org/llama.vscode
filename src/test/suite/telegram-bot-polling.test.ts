/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test, setup, teardown } from 'mocha';
import { Application } from '../../application';
import { TelegramBot } from '../../telegram-bot';

// The real node-telegram-bot-api runs here, only its network access (the global
// fetch) is replaced. The suite runs without a VS Code host.

const CHAT_ID = 42;

interface Poll {
    token: string;
    answer: (updates: unknown[]) => void;
}

// Answers getUpdates like Telegram does: a request stays open until there is a
// message, and a message is sent again until a later request confirms it with a
// higher offset.
class FakeTelegram {
    openPolls: Poll[] = [];
    maxOpenPolls = 0;
    calledMethods: string[] = [];
    private updates: { update_id: number }[] = [];
    private nextUpdateId = 1;

    fetch = async (url: unknown, init?: { body?: unknown }): Promise<Response> => {
        const [, token, method] = /\/bot([^/]+)\/(\w+)$/.exec(String(url)) ?? [];
        this.calledMethods.push(method);
        const result = method === 'getUpdates' ? await this.getUpdates(token, String(init?.body)) : true;
        return new Response(JSON.stringify({ ok: true, result }));
    };

    private getUpdates(token: string, body: string): Promise<unknown[]> {
        const offset = Number(new URLSearchParams(body).get('offset') ?? 0);
        this.updates = this.updates.filter(update => update.update_id >= offset);
        if (this.updates.length > 0) return Promise.resolve(this.updates);
        return new Promise(resolve => {
            const poll: Poll = {
                token,
                answer: updates => {
                    this.openPolls = this.openPolls.filter(openPoll => openPoll !== poll);
                    resolve(updates);
                }
            };
            this.openPolls.push(poll);
            this.maxOpenPolls = Math.max(this.maxOpenPolls, this.openPolls.length);
        });
    }

    sendMessage(text: string) {
        const chat = { id: CHAT_ID, type: 'private' };
        this.updates.push({ update_id: this.nextUpdateId++, message: { message_id: 1, date: 1, chat, text } } as { update_id: number });
        this.openPolls.forEach(poll => poll.answer(this.updates));
    }

    // The long polling timeout: the open requests end without a message.
    endOpenPolls() {
        this.openPolls.forEach(poll => poll.answer([]));
    }
}

const waitFor = async (condition: () => boolean, message: string) => {
    for (let i = 0; i < 200 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(condition(), message);
};

// Longer than the 300 ms, which the library waits between two getUpdates requests.
const waitForNextPoll = () => new Promise(resolve => setTimeout(resolve, 500));

suite('Telegram bot polling', () => {
    const originalFetch = globalThis.fetch;
    let telegram: FakeTelegram;
    let prompts: string[];
    let bot: TelegramBot;
    let configuration: { telegram_bot_enabled: boolean; telegram_api_token: string; telegram_bot_users: string };

    setup(async () => {
        telegram = new FakeTelegram();
        globalThis.fetch = telegram.fetch as typeof fetch;
        prompts = [];
        configuration = { telegram_bot_enabled: true, telegram_api_token: 'token1', telegram_bot_users: String(CHAT_ID) };
        bot = new TelegramBot({
            configuration,
            logger: { addEventLog: () => undefined },
            llamaAgent: {
                isAgentInProgress: () => false,
                getConfirmationState: () => undefined,
                run: async (prompt: string) => {
                    prompts.push(prompt);
                }
            }
        } as unknown as Application);
        await waitFor(() => telegram.openPolls.length === 1, 'the bot must start polling');
    });

    teardown(async () => {
        configuration.telegram_bot_enabled = false;
        bot.closeBot();
        telegram.endOpenPolls();
        await waitForNextPoll();
        globalThis.fetch = originalFetch;
    });

    test('forwards the messages to the agent while the bot is enabled', async () => {
        telegram.sendMessage('first');
        await waitFor(() => prompts.length === 1, 'the message must reach the agent');
        await waitFor(() => telegram.openPolls.length === 1, 'the polling must go on');
        telegram.sendMessage('second');
        await waitFor(() => prompts.length === 2, 'the next message must reach the agent');
        assert.deepStrictEqual(prompts, ['first', 'second']);
    });

    test('stops polling when the bot is disabled', async () => {
        configuration.telegram_bot_enabled = false;
        bot.closeBot();
        telegram.endOpenPolls();
        await waitForNextPoll();
        assert.strictEqual(telegram.openPolls.length, 0, 'getUpdates must not be requested anymore');
        assert.ok(!telegram.calledMethods.includes('close'), 'the close method of the Bot API does not stop the polling');
    });

    test('ignores a message delivered by the request, which was open when the bot was disabled', async () => {
        configuration.telegram_bot_enabled = false;
        bot.closeBot();
        telegram.sendMessage('too late');
        await waitForNextPoll();
        assert.deepStrictEqual(prompts, []);
    });

    test('polls only with the new token after the token is changed', async () => {
        configuration.telegram_api_token = 'token2';
        bot.createBot('token2');
        telegram.endOpenPolls();
        await waitForNextPoll();
        assert.deepStrictEqual(telegram.openPolls.map(poll => poll.token), ['token2']);
    });

    test('stops polling when the token is removed', async () => {
        configuration.telegram_api_token = '';
        bot.createBot('');
        telegram.endOpenPolls();
        await waitForNextPoll();
        assert.strictEqual(telegram.openPolls.length, 0);
    });

    test('never has two open requests when the bot is created again, and handles a message once', async () => {
        bot.createBot('token1');
        bot.createBot('token1');
        await waitForNextPoll();
        telegram.sendMessage('hello');
        await waitFor(() => prompts.length > 0, 'the message must reach the agent');
        await waitForNextPoll();
        assert.deepStrictEqual(prompts, ['hello']);
        assert.strictEqual(telegram.maxOpenPolls, 1);
    });

    test('does not start polling when the bot is disabled while the old one is stopping', async () => {
        bot.createBot('token1');
        configuration.telegram_bot_enabled = false;
        bot.closeBot();
        telegram.endOpenPolls();
        await waitForNextPoll();
        assert.strictEqual(telegram.openPolls.length, 0);
    });

    test('can still send messages while the old bot is stopping', async () => {
        telegram.sendMessage('hello');
        await waitFor(() => telegram.openPolls.length === 1 && prompts.length === 1, 'the message must reach the agent');
        bot.createBot('token1');
        await bot.sendResponse('answer');
        assert.ok(telegram.calledMethods.includes('sendMessage'));
    });
});
