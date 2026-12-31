/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import type * as vscode from 'vscode';
import type { Application } from '../../application';
import { Persistence } from '../../persistence';

function createMemento(): vscode.Memento {
    const store = new Map<string, unknown>();
    return {
        keys: () => Array.from(store.keys()),
        get: <T>(key: string, defaultValue?: T): T | undefined =>
            store.has(key) ? (store.get(key) as T) : defaultValue,
        update: async (key: string, value: unknown): Promise<void> => {
            if (value === undefined) {
                store.delete(key);
            } else {
                store.set(key, value);
            }
        },
    };
}

function createPersistence(): {
    persistence: Persistence;
    globalState: vscode.Memento;
    workspaceState: vscode.Memento;
} {
    const globalState = createMemento();
    const workspaceState = createMemento();
    const context = {
        globalState,
        workspaceState,
    } as unknown as vscode.ExtensionContext;
    const persistence = new Persistence({} as Application, context);
    return { persistence, globalState, workspaceState };
}

suite('Persistence API keys', () => {
    test('getAllApiKeys returns values stored in globalState', () => {
        const { persistence } = createPersistence();

        persistence.setApiKey('https://api.example.com/v1', 'sk-secret-12345');
        persistence.setApiKey('https://other.example.com/v1', 'tok-abcde');

        const all = persistence.getAllApiKeys();
        assert.strictEqual(all.size, 2);
        assert.strictEqual(all.get('https://api.example.com/v1'), 'sk-secret-12345');
        assert.strictEqual(all.get('https://other.example.com/v1'), 'tok-abcde');
    });

    test('getAllApiKeys returns empty map when no API keys are stored', () => {
        const { persistence } = createPersistence();

        const all = persistence.getAllApiKeys();
        assert.strictEqual(all.size, 0);
    });

    test('getAllApiKeys omits deleted keys and unrelated globalState entries', async () => {
        const { persistence } = createPersistence();

        await persistence.setGlobalValue('otherKey', 'otherValue');
        persistence.setApiKey('https://keep.example.com', 'key-99999');
        persistence.setApiKey('https://remove.example.com', 'key-00000');
        persistence.deleteApiKey('https://remove.example.com');

        const all = persistence.getAllApiKeys();
        assert.deepStrictEqual(Array.from(all.entries()), [
            ['https://keep.example.com', 'key-99999'],
        ]);
    });
});
