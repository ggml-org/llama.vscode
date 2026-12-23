/// <reference types="mocha" />
import * as assert from 'assert';
import axios from 'axios';
import { suite, test, teardown } from 'mocha';
import type { Application } from '../../application';
import { LlamaServer } from '../../llama-server';

suite('FIM warm-up request', () => {
    const originalPost = axios.post;

    teardown(() => {
        axios.post = originalPost;
    });

    const warmUpBody = (aiModel: string) => {
        let body: any;
        axios.post = (async (_url: string, data: unknown) => {
            body = data;
            return { data: {} };
        }) as typeof axios.post;
        const server = new LlamaServer({
            configuration: {
                ai_model: aiModel,
                endpoint: 'http://localhost:9931',
                lora_completion: '',
                use_openai_endpoint: false,
            },
            getComplModel: () => undefined,
            logger: { addEventLog() {} },
        } as unknown as Application);
        server.updateExtraContext([]);
        return body;
    };

    test('sends the model so a router can route it', () => {
        assert.strictEqual(warmUpBody('qwen-fim').model, 'qwen-fim');
    });

    test('omits the model when none is configured', () => {
        assert.ok(!('model' in warmUpBody('')));
    });
});
