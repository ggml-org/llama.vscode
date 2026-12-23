/// <reference types="mocha" />
import * as assert from 'assert';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { Readable } from 'stream';
import * as vscode from 'vscode';
import axios from 'axios';
import { suite, test, teardown } from 'mocha';
import { LlamaChatModelProvider } from '../../llama-chat-model-provider';
import { LlamaServer } from '../../llama-server';
import { Application } from '../../application';

class MockApplication {
	eventLogs: string[] = [];

	configuration = {
		ai_api_version: 'v1',
		lm_max_input_tokens: 0,
		lm_max_output_tokens: 0,
		endpoint_chat: 'http://127.0.0.1:8080',
		endpoint_tools: '',
		axiosRequestConfigChat: {},
		axiosRequestConfigTools: {},
	};

	persistence = {
		getApiKey: () => undefined,
	};

	logger = {
		addEventLog: (group: string, event: string, details: string) => {
			this.eventLogs.push([group, event, details].join(' | '));
		},
	};

	llamaServer = {
		createRequestTrace: (caller: string) => ({
			requestId: 'test-request-id',
			caller,
		}),
		countToolsPromptTokens: async () => 33135,
		logBudgetDecision: () => undefined,
		logBudgetFallback: () => undefined,
	};

	getToolsModel() {
		return undefined;
	}
}

function streamByByte(event: string): Readable {
	return Readable.from(Array.from(Buffer.from(event), byte => Buffer.from([byte])));
}

async function withErrorServer(status: number, body: string, run: (app: MockApplication) => Promise<void>) {
	const server = http.createServer((req, res) => {
		req.resume();
		res.writeHead(status, { 'Content-Type': 'application/json' }).end(body);
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	try {
		const app = new MockApplication();
		app.configuration.endpoint_chat = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		app.configuration.endpoint_tools = app.configuration.endpoint_chat;
		await run(app);
	} finally {
		server.close();
	}
}

const contextSizeError = {
	code: 400,
	message: 'request (5000 tokens) exceeds the available context size (4096 tokens), try increasing it',
	type: 'exceed_context_size_error',
	n_prompt_tokens: 5000,
	n_ctx: 4096,
};

suite('LlamaChatModelProvider Test Suite', () => {
	const originalGet = axios.get;
	const originalPost = axios.post;

	teardown(() => {
		(axios as typeof axios & { get: typeof axios.get }).get = originalGet;
		(axios as typeof axios & { post: typeof axios.post }).post = originalPost;
	});

	test('rejects exact prompt overflow before sending chat completions', async () => {
		let postCalled = false;

		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return {
					data: {
						data: [
							{
								id: 'mock-model',
								owned_by: 'llamacpp',
							},
						],
					},
				};
			}

			if (url.includes('/props')) {
				return {
					data: {
						default_generation_settings: {
							n_ctx: 32768,
						},
					},
				};
			}

			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => {
			postCalled = true;
			throw new Error('chat completions should not be called when the prompt already exceeds context');
		}) as typeof axios.post;

		const provider = new LlamaChatModelProvider(new MockApplication() as unknown as Application);
		const model: vscode.LanguageModelChatInformation = {
			id: 'mock-model',
			name: 'mock-model',
			family: 'llama-vscode',
			version: '1',
			maxInputTokens: 32768,
			maxOutputTokens: 4096,
			capabilities: {
				toolCalling: true,
				imageInput: false,
			},
		};
		const messages = [
			{
				role: vscode.LanguageModelChatMessageRole.User,
				content: [new vscode.LanguageModelTextPart('is it faster than ansible?')],
			},
		] as unknown as readonly vscode.LanguageModelChatRequestMessage[];

		await assert.rejects(
			() => provider.provideLanguageModelChatResponse(
				model,
				messages,
				{} as vscode.ProvideLanguageModelChatResponseOptions,
				{ report: () => undefined },
				new vscode.CancellationTokenSource().token,
			),
			(error: unknown) => {
				assert.ok(error instanceof Error);
				assert.strictEqual(error.name, 'LanguageModelProviderError');
				assert.match(error.message, /exceeds the model context window/i);
				assert.match(error.message, /33135/);
				assert.match(error.message, /32768/);
				assert.strictEqual(error.stack, undefined);
				return true;
			}
		);

		assert.strictEqual(postCalled, false);
	});

		test('publishes llama.cpp runtime context as a shared prompt and output budget', async () => {
			(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
				if (url.endsWith('/v1/models')) {
					return {
						data: {
							data: [
								{
									id: 'mock-model',
									owned_by: 'llamacpp',
									meta: {
										n_ctx_train: 131072,
									},
								},
							],
						},
					};
				}

				if (url.includes('/props')) {
					return {
						data: {
							default_generation_settings: {
								n_ctx: 65536,
							},
						},
					};
				}

				throw new Error(`Unexpected GET ${url}`);
			}) as typeof axios.get;

			const provider = new LlamaChatModelProvider(new MockApplication() as unknown as Application);
			const models = await provider.provideLanguageModelChatInformation(
				{} as vscode.PrepareLanguageModelChatModelOptions,
				new vscode.CancellationTokenSource().token,
			);

			assert.deepStrictEqual(models, [
				{
					id: 'mock-model',
					name: 'mock-model',
					family: 'llama-vscode',
					version: '1',
					maxInputTokens: 49152,
					maxOutputTokens: 16384,
					capabilities: {
						toolCalling: true,
						imageInput: false,
					},
				},
			]);
		});

	test('decodes split UTF-8 in the final SSE event without a trailing newline', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return {
					data: {
						data: [
							{
								id: 'mock-model',
								owned_by: 'llamacpp',
							},
						],
					},
				};
			}

			if (url.includes('/props')) {
				return {
					data: {
						default_generation_settings: {
							n_ctx: 65536,
						},
					},
				};
			}

			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: streamByByte('data: {"choices":[{"delta":{"content":"final answer: 你好🌍"}}]}'),
		})) as typeof axios.post;

		const provider = new LlamaChatModelProvider(new MockApplication() as unknown as Application);
		const reportedParts: vscode.LanguageModelResponsePart[] = [];

		await provider.provideLanguageModelChatResponse(
			{
				id: 'mock-model',
				name: 'mock-model',
				family: 'llama-vscode',
				version: '1',
				maxInputTokens: 65536,
				maxOutputTokens: 4096,
				capabilities: {
					toolCalling: true,
					imageInput: false,
				},
			},
			[
				{
					role: vscode.LanguageModelChatMessageRole.User,
					content: [new vscode.LanguageModelTextPart('say hello')],
				},
			] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
			{} as vscode.ProvideLanguageModelChatResponseOptions,
			{ report: part => reportedParts.push(part) },
			new vscode.CancellationTokenSource().token,
		);

		assert.deepStrictEqual(
			reportedParts.map(part => part instanceof vscode.LanguageModelTextPart ? part.value : part.constructor.name),
			['final answer: 你好🌍']
		);
	});

	test('keeps split UTF-8 intact in agent deltas and tool arguments', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		const args = JSON.stringify({ path: 'café/世界.txt' });
		const delta = {
			content: '你好🌍',
			tool_calls: [{ index: 0, id: 'id', function: { name: 'read', arguments: args } }],
		};
		axios.post = (async () => ({
			data: streamByByte('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\ndata: [DONE]\n\n'),
		})) as typeof axios.post;

		const reported: string[] = [];
		const result = await server.getAgentCompletion([], false, text => reported.push(text));
		assert.deepStrictEqual(reported, [delta.content]);
		assert.strictEqual(result?.choices[0].message.content, delta.content);
		assert.strictEqual(result?.choices[0].message.tool_calls?.[0].function.arguments, args);
	});

	test('returns provider errors from agent streams instead of partial tool calls', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		const error = { message: 'Context exceeded', n_prompt_tokens: 4097, n_ctx: 4096 };
		const delta = { tool_calls: [{ index: 0, id: 'id', function: { name: 'read', arguments: '{' } }] };
		for (const payload of [{ error }, { choices: [{ finish_reason: 'error', error }] }]) {
			axios.post = (async () => ({
				data: streamByByte('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n' +
					'data: ' + JSON.stringify(payload) + '\n\n' +
					'data: {"choices":[{"delta":{"content":"late"}}]}\n\ndata: [DONE]\n\n'),
			})) as typeof axios.post;

			const deltas: string[] = [];
			const result = await server.getAgentCompletion([], false, text => deltas.push(text));
			assert.deepStrictEqual(deltas, []);
			assert.deepStrictEqual(result?.error, error);
			assert.strictEqual(result?.choices[0].finish_reason, 'error');
			assert.strictEqual(result?.choices[0].message.tool_calls, undefined);
		}
	});

	const agentError = async (status: number, body: string) => {
		let result: Awaited<ReturnType<LlamaServer['getAgentCompletion']>>;
		await withErrorServer(status, body, async app => {
			const server = new LlamaServer({
				...app,
				configuration: { ...app.configuration, ai_model: 'mock-model' },
				getToolsModel: () => undefined,
				tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
			} as unknown as Application);
			result = await server.getAgentCompletion([]);
		});
		return result?.error;
	};

	test('returns the JSON error of a failed streamed agent request', async () => {
		assert.deepStrictEqual(await agentError(400, JSON.stringify({ error: contextSizeError })), contextSizeError);
		assert.deepStrictEqual(await agentError(404, '{"error":"model not found"}'), { message: 'model not found' });
	});

	test('keeps the HTTP status when the error body of an agent request is not JSON', async () => {
		assert.deepStrictEqual(await agentError(502, '<html>Bad Gateway</html>'), {
			message: 'Request failed with status code 502',
			status: 502,
		});
	});

	const chatError = async (status: number, error: object) => {
		let caught: any;
		await withErrorServer(status, JSON.stringify({ error }), async app => {
			await new LlamaChatModelProvider(app as unknown as Application).provideLanguageModelChatResponse(
				{
					id: 'mock-model',
					name: 'mock-model',
					family: 'llama-vscode',
					version: '1',
					maxInputTokens: 65536,
					maxOutputTokens: 4096,
					capabilities: {},
				},
				[
					{
						role: vscode.LanguageModelChatMessageRole.User,
						content: [new vscode.LanguageModelTextPart('say hello')],
					},
				] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
				{} as vscode.ProvideLanguageModelChatResponseOptions,
				{ report: () => undefined },
				new vscode.CancellationTokenSource().token,
			).catch(e => { caught = e; });
		});
		return caught;
	};

	test('reports a context overflow rejected by the server in a chat request', async () => {
		const error = await chatError(400, contextSizeError);
		assert.match(error.message, /exceeds the model context window \(5000 prompt tokens for a 4096-token limit\)/);
	});

	test('keeps the error kind of the HTTP status and the server message in a chat request', async () => {
		const error = await chatError(401, { code: 401, message: 'Invalid API Key', type: 'authentication_error' });
		assert.strictEqual(error.code, vscode.LanguageModelError.NoPermissions().code);
		assert.strictEqual(error.message, 'Invalid API Key');
	});

	test('logs per-turn usage from a usage-only final SSE chunk', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return {
					data: {
						data: [
							{
								id: 'mock-model',
								owned_by: 'llamacpp',
							},
						],
					},
				};
			}

			if (url.includes('/props')) {
				return {
					data: {
						default_generation_settings: {
							n_ctx: 65536,
						},
					},
				};
			}

			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"content":"final answer"}}]}\n',
				'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150,"completion_tokens_details":{"reasoning_tokens":20},"prompt_tokens_details":{"cached_tokens":7}}}\n',
				'data: [DONE]\n'
			]),
		})) as typeof axios.post;

		const app = new MockApplication();
		const provider = new LlamaChatModelProvider(app as unknown as Application);

		await provider.provideLanguageModelChatResponse(
			{
				id: 'mock-model',
				name: 'mock-model',
				family: 'llama-vscode',
				version: '1',
				maxInputTokens: 65536,
				maxOutputTokens: 4096,
				capabilities: {
					toolCalling: true,
					imageInput: false,
				},
			},
			[
				{
					role: vscode.LanguageModelChatMessageRole.User,
					content: [new vscode.LanguageModelTextPart('say hello')],
				},
			] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
			{} as vscode.ProvideLanguageModelChatResponseOptions,
			{ report: () => undefined },
			new vscode.CancellationTokenSource().token,
		);

		const usageLog = app.eventLogs.find(entry => entry.includes('CHAT_COMPLETIONS_POST_RESPONSE'));
		assert.ok(usageLog);
		assert.match(usageLog!, /prompt_tokens=100/);
		assert.match(usageLog!, /completion_tokens=50/);
		assert.match(usageLog!, /total_tokens=150/);
		assert.match(usageLog!, /reasoning_tokens=20/);
		assert.match(usageLog!, /cached_prompt_tokens=7/);
	});

	test('rejects an empty streamed response explicitly', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return {
					data: {
						data: [
							{
								id: 'mock-model',
								owned_by: 'llamacpp',
							},
						],
					},
				};
			}

			if (url.includes('/props')) {
				return {
					data: {
						default_generation_settings: {
							n_ctx: 65536,
						},
					},
				};
			}

			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{}}]}\n'
			]),
		})) as typeof axios.post;

		const provider = new LlamaChatModelProvider(new MockApplication() as unknown as Application);

		await assert.rejects(
			() => provider.provideLanguageModelChatResponse(
				{
					id: 'mock-model',
					name: 'mock-model',
					family: 'llama-vscode',
					version: '1',
					maxInputTokens: 65536,
					maxOutputTokens: 4096,
					capabilities: {
						toolCalling: true,
						imageInput: false,
					},
				},
				[
					{
						role: vscode.LanguageModelChatMessageRole.User,
						content: [new vscode.LanguageModelTextPart('say hello')],
					},
				] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
				{} as vscode.ProvideLanguageModelChatResponseOptions,
				{ report: () => undefined },
				new vscode.CancellationTokenSource().token,
			),
			(error: unknown) => {
				assert.ok(error instanceof Error);
				assert.strictEqual(error.name, 'LanguageModelProviderError');
				assert.match(error.message, /empty response/i);
				assert.strictEqual(error.stack, undefined);
				return true;
			}
		);
	});

	test('rejects reasoning-only streamed responses that exhaust the output budget', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return {
					data: {
						data: [
							{
								id: 'mock-model',
								owned_by: 'llamacpp',
							},
						],
					},
				};
			}

			if (url.includes('/props')) {
				return {
					data: {
						default_generation_settings: {
							n_ctx: 65536,
						},
					},
				};
			}

			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"reasoning_content":"thinking"}}]}\n',
				'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n',
				'data: [DONE]\n'
			]),
		})) as typeof axios.post;

		const provider = new LlamaChatModelProvider(new MockApplication() as unknown as Application);

		await assert.rejects(
			() => provider.provideLanguageModelChatResponse(
				{
					id: 'mock-model',
					name: 'mock-model',
					family: 'llama-vscode',
					version: '1',
					maxInputTokens: 65536,
					maxOutputTokens: 4096,
					capabilities: {
						toolCalling: true,
						imageInput: false,
					},
				},
				[
					{
						role: vscode.LanguageModelChatMessageRole.User,
						content: [new vscode.LanguageModelTextPart('say hello')],
					},
				] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
				{} as vscode.ProvideLanguageModelChatResponseOptions,
				{ report: () => undefined },
				new vscode.CancellationTokenSource().token,
			),
			(error: unknown) => {
				assert.ok(error instanceof Error);
				assert.strictEqual(error.name, 'LanguageModelProviderError');
				assert.match(error.message, /entire output budget on internal reasoning/i);
				assert.strictEqual(error.stack, undefined);
				return true;
			}
		);
	});

	test('rejects streamed response when truncated tool call arguments fail to parse', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return {
					data: {
						data: [
							{
								id: 'mock-model',
								owned_by: 'llamacpp',
							},
						],
					},
				};
			}

			if (url.includes('/props')) {
				return {
					data: {
						default_generation_settings: {
							n_ctx: 65536,
						},
					},
				};
			}

			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":\\"src/"}}]}}]}\n',
				'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n',
				'data: [DONE]\n'
			]),
		})) as typeof axios.post;

		const provider = new LlamaChatModelProvider(new MockApplication() as unknown as Application);
		const reportedParts: vscode.LanguageModelResponsePart[] = [];

		await assert.rejects(
			() => provider.provideLanguageModelChatResponse(
				{
					id: 'mock-model',
					name: 'mock-model',
					family: 'llama-vscode',
					version: '1',
					maxInputTokens: 65536,
					maxOutputTokens: 4096,
					capabilities: {
						toolCalling: true,
						imageInput: false,
					},
				},
				[
					{
						role: vscode.LanguageModelChatMessageRole.User,
						content: [new vscode.LanguageModelTextPart('read a file')],
					},
				] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
				{} as vscode.ProvideLanguageModelChatResponseOptions,
				{ report: part => reportedParts.push(part) },
				new vscode.CancellationTokenSource().token,
			),
			(error: unknown) => {
				assert.ok(error instanceof Error);
				assert.strictEqual(error.name, 'LanguageModelProviderError');
				assert.match(error.message, /empty response/i);
				assert.strictEqual(error.stack, undefined);
				return true;
			}
		);

		assert.strictEqual(reportedParts.length, 0);
	});
});