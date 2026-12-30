/// <reference types="mocha" />
import * as assert from 'assert';
import axios from 'axios';
import { suite, test, teardown } from 'mocha';
import type { Application } from '../../application';
import { LlamaServer } from '../../llama-server';

suite('FIM sampling settings', () => {
    const originalPost = axios.post;

    teardown(() => {
        axios.post = originalPost;
    });

    const createServer = (configuration: object) => new LlamaServer({
        configuration: {
            ai_model: '',
            endpoint: 'http://localhost:9931',
            lora_completion: '',
            n_prefix: 256,
            n_suffix: 64,
            n_predict: 128,
            use_openai_endpoint: false,
            ...configuration,
        },
        getComplModel: () => undefined,
        logger: { addEventLog() {} },
        prompts: { replacePlaceholders: () => 'prompt' },
    } as unknown as Application);

    test('sends the configured top_k and top_p to /infill', async () => {
        let body: any;
        axios.post = (async (_url: string, data: unknown) => {
            body = data;
            return { status: 200, data: { content: 'x' } };
        }) as typeof axios.post;

        await createServer({ top_k: 20, top_p: 0.95 }).getFIMCompletion('', '', '', [], 0);

        assert.strictEqual(body.top_k, 20);
        assert.strictEqual(body.top_p, 0.95);
        assert.deepStrictEqual(body.samplers, ['top_k', 'top_p', 'infill']);
    });

    test('sends the configured top_p to an OpenAI compatible endpoint', async () => {
        let body: any;
        const create = async (data: unknown) => {
            body = data;
            return { choices: [{ text: 'x' }] };
        };

        await createServer({
            use_openai_endpoint: true,
            openai_client: { completions: { create } },
            top_p: 0.95,
        }).getFIMCompletion('', '', '', [], 0);

        assert.strictEqual(body.top_p, 0.95);
    });
});
