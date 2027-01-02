/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { Application } from '../../application';
import { ChatContext } from '../../chat-context';
import { LRUCache } from '../../lru-cache';
import { LlmModel } from '../../types';

// The RAG search keeps the vector of each chunk it has embedded. These tests
// change the embeddings model between two searches, as selecting another env
// or another embeddings model does.

// What each fake model answers for the query and for the two indexed files.
const VECTORS: { [model: string]: { query: number[], login: number[], billing: number[] } } = {
    'nomic': { query: [1, 0, 0], login: [1, 0, 0], billing: [0, 1, 0] },
    // Another vector size.
    'small': { query: [0, 1], login: [1, 0], billing: [0, 1] },
    // The size of `nomic`, but the vectors of the two models are unrelated.
    'other': { query: [1, 0, 0], login: [0, 1, 0], billing: [1, 0, 0] },
};

const QUERY = 'where is the total of an invoice computed?';

const createSearch = async () => {
    let model: LlmModel = { name: 'nomic', endpoint: 'http://127.0.0.1:8010' };
    const embedded: string[] = [];

    const context = new ChatContext({
        configuration: {
            rag_chunk_max_chars: 2000,
            rag_max_lines_per_chunk: 60,
            rag_max_chars_per_chunk_line: 300,
            rag_max_chunks: 30000,
            rag_max_bm25_filter_chunks: 47,
            rag_max_embedding_filter_chunks: 1,
            endpoint_embeddings: '',
            ai_model: '',
            getUiText: (text: string) => text,
        },
        lruResultCache: new LRUCache(10),
        statusbar: { showTextInfo: () => { } },
        prompts: { CHAT_GET_KEY_WORDS: '{prompt}', replaceOnePlaceholder: () => '' },
        llamaServer: {
            getChatCompletion: async () => ({ choices: [{ message: { content: 'session|invoice' } }] }),
            getEmbeddings: async (text: string) => {
                const vectors = VECTORS[model.name];
                const kind = text === QUERY ? 'query' : text.includes('login.ts') ? 'login' : 'billing';
                embedded.push(`${model.name}:${kind}`);
                return { data: [{ embedding: vectors[kind] }] };
            },
        },
        getEmbeddingsModel: () => model,
    } as unknown as Application);

    await context.addDocument('/work/login.ts', 'export const openSession = (user) => session(user);');
    await context.addDocument('/work/billing.ts', 'export const invoiceTotal = (invoice) => sum(invoice.lines);');

    return {
        embedded,
        select: (next: LlmModel) => { model = next; },
        // The file of the best chunk for the query.
        search: async () => (await context.getRagContextChunks(QUERY)).map(chunk => chunk.uri),
    };
};

suite('RAG search after the embeddings model changes', () => {
    test('ranks with the new model when its vectors have another size', async () => {
        const { search, select } = await createSearch();
        assert.deepStrictEqual(await search(), ['/work/login.ts']);

        select({ name: 'small', endpoint: 'https://api.example.com', aiModel: 'small' });

        assert.deepStrictEqual(await search(), ['/work/billing.ts']);
    });

    test('ranks with the new model when its vectors have the same size', async () => {
        const { search, select } = await createSearch();
        assert.deepStrictEqual(await search(), ['/work/login.ts']);

        select({ name: 'other', endpoint: 'https://api.example.com', aiModel: 'other' });

        assert.deepStrictEqual(await search(), ['/work/billing.ts']);
    });

    test('ranks with the new model when only the local start command differs', async () => {
        // Two local models are served from the same address, one after the other.
        const { search, select } = await createSearch();
        select({ name: 'nomic', endpoint: 'http://127.0.0.1:8010', localStartCommand: 'llama-server -hf a/nomic --port 8010' });
        assert.deepStrictEqual(await search(), ['/work/login.ts']);

        select({ name: 'other', endpoint: 'http://127.0.0.1:8010', localStartCommand: 'llama-server -hf b/other --port 8010' });

        assert.deepStrictEqual(await search(), ['/work/billing.ts']);
    });

    test('embeds each chunk once while the model stays the same', async () => {
        const { search, embedded } = await createSearch();

        await search();
        await search();

        assert.deepStrictEqual(embedded, [
            'nomic:query', 'nomic:billing', 'nomic:login',
            'nomic:query',
        ]);
    });
});
