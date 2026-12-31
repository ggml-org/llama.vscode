/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { Application } from '../../application';
import { TELEGRAM_BOT_COMMANDS, UI_TEXT_KEYS } from '../../constants';
import { TelegramBot } from '../../telegram-bot';

const CHAT_ID = 42;

function createTestBot() {
    const updated: Array<{ key: string; value: unknown }> = [];
    const responses: string[] = [];

    const app = {
        configuration: {
            telegram_bot_enabled: false,
            telegram_api_token: '',
            telegram_bot_users: String(CHAT_ID),
            getUiText: (key: string) => key,
            updateConfigValue: async (key: string, value: unknown) => {
                updated.push({ key, value });
            }
        },
        logger: { addEventLog: () => undefined },
        llamaAgent: {
            isAgentInProgress: () => false,
            getConfirmationState: () => undefined
        }
    } as unknown as Application;

    const bot = new TelegramBot(app);
    bot.sendResponse = async (msg: string) => {
        responses.push(msg);
    };

    const send = async (text: string) => {
        await (bot as unknown as { handleMessage: (msg: unknown) => Promise<void> }).handleMessage({
            chat: { id: CHAT_ID },
            text
        });
    };

    return { bot, updated, responses, send };
}

suite('Telegram bot /setlang command', () => {
    test('accepts cn for Chinese as listed in available languages', async () => {
        const { updated, responses, send } = createTestBot();

        await send(`${TELEGRAM_BOT_COMMANDS.SET_LANGUAGE} cn`);

        assert.deepStrictEqual(updated, [{ key: 'language', value: 'cn' }]);
        assert.deepStrictEqual(responses, [`${UI_TEXT_KEYS.telegramLanguageSetTo} cn`]);
    });

    test('accepts every language code advertised by getAvailableLanguagesMsg', async () => {
        const { bot, updated, send } = createTestBot();
        const availableMsg = bot.getAvailableLanguagesMsg();
        const expectedCodes = ['bg', 'cn', 'en', 'fr', 'de', 'ru', 'es'];

        for (const code of expectedCodes) {
            assert.ok(availableMsg.includes(`${code} - `), `help message should list ${code}`);
            await send(`${TELEGRAM_BOT_COMMANDS.SET_LANGUAGE} ${code}`);
        }

        assert.deepStrictEqual(
            updated.map(entry => entry.value),
            expectedCodes
        );
    });

    test('rejects invalid code ch and missing language argument', async () => {
        const { bot, updated, responses, send } = createTestBot();
        const expectedError = `${UI_TEXT_KEYS.telegramEnterCorrectLanguage} ${bot.getAvailableLanguagesMsg()}`;

        await send(`${TELEGRAM_BOT_COMMANDS.SET_LANGUAGE} ch`);
        await send(TELEGRAM_BOT_COMMANDS.SET_LANGUAGE);
        await send(`${TELEGRAM_BOT_COMMANDS.SET_LANGUAGE} `);

        assert.deepStrictEqual(updated, []);
        assert.deepStrictEqual(responses, [expectedError, expectedError, expectedError]);
    });
});
