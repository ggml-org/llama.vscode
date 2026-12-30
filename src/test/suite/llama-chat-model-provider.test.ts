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
	// Token bookings that reached the chat (total, prompt, completion, cached, cost).
	tokenBookings: number[][] = [];
	lastReqTokens: number | undefined;
	requestsInfoUpdates = 0;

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

	llamaAgent = {
		setLastReqTokens: (tokens: number) => {
			this.lastReqTokens = tokens;
		},
	};

	chatService = {
		updateChatTokens: (_chat: unknown, total: number, prompt: number, completion: number, cached: number, cost: number) => {
			this.tokenBookings.push([total, prompt, completion, cached, cost]);
		},
	};

	llamaWebviewProvider = {
		updateRequestsInfoInView: () => {
			this.requestsInfoUpdates += 1;
		},
	};

	// Arrow properties (not methods): tests build a LlamaServer app with
	// `{ ...app, ... }`, which drops prototype methods.
	getChat = () => {
		return { id: 'test-chat' };
	};

	getToolsModel = () => {
		return undefined;
	};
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

		// The final event carries the finish reason: a stream that ends without
		// any marker is treated as an incomplete answer (see the test below).
		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: streamByByte('data: {"choices":[{"delta":{"content":"final answer: 你好🌍"},"finish_reason":"stop"}]}'),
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
		assert.deepStrictEqual(await agentError(400, JSON.stringify({ error: contextSizeError })), {
			message: contextSizeError.message,
			type: 'exceed_context_size_error',
			status: 400,
			n_prompt_tokens: 5000,
			n_ctx: 4096,
		});
		assert.deepStrictEqual(await agentError(404, '{"error":"model not found"}'), { message: 'model not found', status: 404 });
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

	test('streams content deltas of a failing agent turn but discards the partial answer', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		axios.post = (async () => ({
			data: streamByByte(
				'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Here is the ' } }] }) + '\n\n' +
				'data: ' + JSON.stringify({ choices: [{ delta: { content: 'answer' } }] }) + '\n\n' +
				'data: ' + JSON.stringify({ error: { message: 'Server crashed' } }) + '\n\n' +
				'data: {"choices":[{"delta":{"content":"late"}}]}\n\ndata: [DONE]\n\n'
			),
		})) as typeof axios.post;

		const deltas: string[] = [];
		const result = await server.getAgentCompletion([], false, text => deltas.push(text));

		// The user saw the tokens as they arrived...
		assert.deepStrictEqual(deltas, ['Here is the ', 'answer']);
		// ...but the unfinished answer never becomes the assistant message.
		assert.strictEqual(result?.error?.message, 'Server crashed');
		assert.strictEqual(result?.choices[0].finish_reason, 'error');
		assert.strictEqual(result?.choices[0].message.content, null);
		// Nothing after the error is streamed.
		assert.ok(!deltas.includes('late'));
	});

	test('reports an agent stream that closes before the answer is complete', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		const chunk = (choice: unknown) => 'data: ' + JSON.stringify({ choices: [choice] }) + '\n\n';
		const text = chunk({ delta: { content: 'I will now' } });
		const toolCall = chunk({ delta: { tool_calls: [{ index: 0, id: 'id', function: { name: 'read', arguments: '{"path":' } }] } });

		// Closed without a finish reason and without [DONE]: not an answer.
		for (const body of [text, text + toolCall, '']) {
			axios.post = (async () => ({ data: streamByByte(body) })) as typeof axios.post;
			const result = await server.getAgentCompletion([], false);
			assert.strictEqual(result?.choices[0].finish_reason, 'error');
			assert.match(result?.error?.message ?? '', /before the answer was complete/);
			assert.strictEqual(result?.choices[0].message.content, null);
			assert.strictEqual(result?.choices[0].message.tool_calls, undefined);
		}

		// Either marker is enough: some servers send only one of them.
		for (const end of [chunk({ delta: {}, finish_reason: 'stop' }), 'data: [DONE]\n\n', 'data: [DONE]']) {
			axios.post = (async () => ({ data: streamByByte(text + end) })) as typeof axios.post;
			const result = await server.getAgentCompletion([], false);
			assert.strictEqual(result?.error, undefined);
			assert.strictEqual(result?.choices[0].message.content, 'I will now');
		}
	});

	test('normalises stream errors of any shape into a printable message', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);

		// A bare string, an empty object and an object without `message` are the
		// three shapes the old `typeof message === 'string' ? ... : String(...)`
		// handling turned into "[object Object]".
		const cases: { sent: unknown; message: string }[] = [
			{ sent: 'upstream is down', message: 'upstream is down' },
			{ sent: {}, message: '{}' },
			{ sent: { code: 500 }, message: '{"code":500}' },
		];
		for (const { sent, message } of cases) {
			axios.post = (async () => ({
				data: streamByByte('data: ' + JSON.stringify({ error: sent }) + '\n\ndata: [DONE]\n\n'),
			})) as typeof axios.post;

			const result = await server.getAgentCompletion([], false);
			assert.strictEqual(result?.error?.message, message);
			assert.strictEqual(result?.choices[0].finish_reason, 'error');
			assert.strictEqual(result?.choices[0].message.content, null);
		}
	});

	test('books the spent tokens and keeps usage when an agent stream fails', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		const usage = {
			prompt_tokens: 3000,
			completion_tokens: 20,
			total_tokens: 3020,
			prompt_tokens_details: { cached_tokens: 12 },
			cost_usd: 0.5,
		};
		const timings = { prompt_n: 3000, predicted_n: 20, cache_n: 0 };
		const error = { message: 'Context exceeded', type: 'exceed_context_size_error', n_prompt_tokens: 4097, n_ctx: 4096 };
		axios.post = (async () => ({
			data: streamByByte(
				'data: ' + JSON.stringify({ choices: [{ delta: { content: 'partial' } }] }) + '\n\n' +
				'data: ' + JSON.stringify({ usage, timings }) + '\n\n' +
				'data: ' + JSON.stringify({ error }) + '\n\n' +
				'data: [DONE]\n\n'
			),
		})) as typeof axios.post;

		const result = await server.getAgentCompletion([], false);

		// The response still carries the error (with the fields the agent
		// branches on) AND the usage that was already reported by the provider.
		assert.deepStrictEqual(result?.error, error);
		assert.deepStrictEqual(result?.usage, usage);
		assert.deepStrictEqual(result?.timings, timings);
		// The prompt was sent, so the tokens must be booked despite the failure.
		assert.deepStrictEqual(app.tokenBookings, [[3020, 3000, 20, 12, 0.5]]);
		assert.strictEqual(app.lastReqTokens, 3020);
	});

	test('books the spent tokens when a failing agent stream reports only timings', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		const timings = { prompt_n: 3000, predicted_n: 20, cache_n: 150 };
		axios.post = (async () => ({
			data: streamByByte(
				'data: ' + JSON.stringify({ timings }) + '\n\n' +
				'data: ' + JSON.stringify({ error: { message: 'Server crashed' } }) + '\n\n' +
				'data: [DONE]\n\n'
			),
		})) as typeof axios.post;

		const result = await server.getAgentCompletion([], false);

		assert.strictEqual(result?.error?.message, 'Server crashed');
		assert.deepStrictEqual(result?.timings, timings);
		// prompt_n + predicted_n + cache_n, with the prompt side as
		// prompt_n + cache_n - the same split a successful turn books.
		assert.deepStrictEqual(app.tokenBookings, [[3170, 3150, 20, 150, 0]]);
		assert.strictEqual(app.lastReqTokens, 3170);
	});

	test('does not book tokens on the chat when the session is a background one', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		axios.post = (async () => ({
			data: streamByByte(
				'data: ' + JSON.stringify({ usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }) + '\n\n' +
				'data: ' + JSON.stringify({ error: { message: 'Context exceeded' } }) + '\n\ndata: [DONE]\n\n'
			),
		})) as typeof axios.post;

		const result = await server.getAgentCompletion([], false, undefined, undefined, '', 0, { trackChatTokens: false });

		assert.strictEqual(result?.error?.message, 'Context exceeded');
		// Background sessions must not touch the chat the user is looking at.
		assert.deepStrictEqual(app.tokenBookings, []);
		assert.strictEqual(app.lastReqTokens, undefined);
	});

	test('logs the normalised stream error with the context numbers', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);
		const error = { message: 'Context exceeded', type: 'exceed_context_size_error', n_prompt_tokens: 4097, n_ctx: 4096 };
		axios.post = (async () => ({
			data: streamByByte('data: ' + JSON.stringify({ error }) + '\n\ndata: [DONE]\n\n'),
		})) as typeof axios.post;

		await server.getAgentCompletion([], false);

		const errorLog = app.eventLogs.find(entry => entry.includes('TOOLS_STREAM_POST_ERROR'));
		assert.ok(errorLog, `expected a TOOLS_STREAM_POST_ERROR event, got: ${JSON.stringify(app.eventLogs)}`);
		assert.match(errorLog!, /error=Context exceeded/);
		assert.match(errorLog!, /type=exceed_context_size_error/);
		assert.match(errorLog!, /n_prompt_tokens=4097/);
		assert.match(errorLog!, /n_ctx=4096/);

		// No spurious "Stream error during generation" from the teardown.
		assert.ok(!app.eventLogs.some(entry => entry.includes('Stream error during generation')));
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

	test('rejects a chat stream that closes before the answer is complete', async () => {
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

		const text = 'data: {"choices":[{"delta":{"content":"I will now"}}]}\n';
		const toolCall = 'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":"}}]}}]}\n';

		// Closed without a finish reason and without [DONE]: the partial answer
		// must not be presented as a finished one, and a half-received tool call
		// must not be executed.
		for (const body of [text, text + toolCall]) {
			const app = new MockApplication();
			(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
				data: streamByByte(body),
			})) as typeof axios.post;

			const provider = new LlamaChatModelProvider(app as unknown as Application);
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
							content: [new vscode.LanguageModelTextPart('say hello')],
						},
					] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
					{} as vscode.ProvideLanguageModelChatResponseOptions,
					{ report: part => reportedParts.push(part) },
					new vscode.CancellationTokenSource().token,
				),
				(error: unknown) => {
					assert.ok(error instanceof Error);
					assert.strictEqual(error.name, 'LanguageModelProviderError');
					assert.match(error.message, /before the answer was complete/i);
					assert.strictEqual(error.stack, undefined);
					return true;
				}
			);

			assert.ok(reportedParts.every(part => part instanceof vscode.LanguageModelTextPart));
			assert.ok(app.eventLogs.some(entry => entry.includes('CHAT_COMPLETIONS_STREAM_ERROR')));
			// No spurious "Stream error during generation" from the teardown.
			assert.ok(!app.eventLogs.some(entry => entry.includes('Stream error during generation')));
		}

		// Either marker is enough: some servers send only one of them.
		for (const end of ['data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n', 'data: [DONE]\n', 'data: [DONE]']) {
			(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
				data: streamByByte(text + end),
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
				['I will now']
			);
		}

		// A tool call that did reach the end is still reported.
		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: streamByByte(
				'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":\\"README.md\\"}"}}]}}]}\n' +
				'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n' +
				'data: [DONE]\n'
			),
		})) as typeof axios.post;

		const reported: vscode.LanguageModelResponsePart[] = [];
		await new LlamaChatModelProvider(new MockApplication() as unknown as Application).provideLanguageModelChatResponse(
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
			{ report: part => reported.push(part) },
			new vscode.CancellationTokenSource().token,
		);

		assert.deepStrictEqual(
			reported.map(part =>
				part instanceof vscode.LanguageModelToolCallPart
					? [part.callId, part.name, part.input]
					: part.constructor.name
			),
			[['call_1', 'read_file', { path: 'README.md' }]]
		);
	});

	test('accumulates streamed tool_calls without index field as separate tool calls', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return { data: { data: [{ id: 'mock-model', meta: { n_ctx_train: 65536 } }] } };
			}
			if (url.includes('/props')) {
				return { data: { default_generation_settings: { n_ctx: 65536 } } };
			}
			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":"}}]}}]}\n',
				'data: {"choices":[{"delta":{"tool_calls":[{"type":"function","function":{"arguments":"\\"a.ts\\"}"}}]}}]}\n',
				'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_2","type":"function","function":{"name":"list_dir","arguments":"{\\"dir\\":\\"src\\"}"}}]}}]}\n',
				'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n',
				'data: [DONE]\n',
			]),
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
				capabilities: { toolCalling: true, imageInput: false },
			},
			[
				{
					role: vscode.LanguageModelChatMessageRole.User,
					content: [new vscode.LanguageModelTextPart('read and list')],
				},
			] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
			{} as vscode.ProvideLanguageModelChatResponseOptions,
			{ report: part => reportedParts.push(part) },
			new vscode.CancellationTokenSource().token,
		);

		assert.strictEqual(reportedParts.length, 2);
		const first = reportedParts[0] as vscode.LanguageModelToolCallPart;
		const second = reportedParts[1] as vscode.LanguageModelToolCallPart;
		assert.strictEqual(first.callId, 'call_1');
		assert.strictEqual(first.name, 'read_file');
		assert.deepStrictEqual(first.input, { path: 'a.ts' });
		assert.strictEqual(second.callId, 'call_2');
		assert.strictEqual(second.name, 'list_dir');
		assert.deepStrictEqual(second.input, { dir: 'src' });
	});

	test('handles sparse tool_calls indices without throwing in finalize', async () => {
		(axios as typeof axios & { get: typeof axios.get }).get = (async (url: string) => {
			if (url.endsWith('/v1/models')) {
				return { data: { data: [{ id: 'mock-model', meta: { n_ctx_train: 65536 } }] } };
			}
			if (url.includes('/props')) {
				return { data: { default_generation_settings: { n_ctx: 65536 } } };
			}
			throw new Error(`Unexpected GET ${url}`);
		}) as typeof axios.get;

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"call_sparse","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":\\"b.ts\\"}"}}]}}]}\n',
				'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n',
				'data: [DONE]\n',
			]),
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
				capabilities: { toolCalling: true, imageInput: false },
			},
			[
				{
					role: vscode.LanguageModelChatMessageRole.User,
					content: [new vscode.LanguageModelTextPart('read b.ts')],
				},
			] as unknown as readonly vscode.LanguageModelChatRequestMessage[],
			{} as vscode.ProvideLanguageModelChatResponseOptions,
			{ report: part => reportedParts.push(part) },
			new vscode.CancellationTokenSource().token,
		);

		assert.strictEqual(reportedParts.length, 1);
		const part = reportedParts[0] as vscode.LanguageModelToolCallPart;
		assert.strictEqual(part.callId, 'call_sparse');
		assert.strictEqual(part.name, 'read_file');
		assert.deepStrictEqual(part.input, { path: 'b.ts' });
	});

	test('LlamaServer accumulates streamed tool_calls without index and compacts sparse indices', async () => {
		const app = new MockApplication();
		const server = new LlamaServer({
			...app,
			configuration: { ...app.configuration, ai_model: 'mock-model', endpoint_tools: 'http://127.0.0.1:8080' },
			getToolsModel: () => undefined,
			tools: { addSelectedTools() {}, getTools: () => [], vscodeTools: [], clearToolSearch() {} },
		} as unknown as Application);

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_a","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":"}}]}}]}\n',
				'data: {"choices":[{"delta":{"tool_calls":[{"type":"function","function":{"arguments":"\\"x.ts\\"}"}}]}}]}\n',
				'data: {"choices":[{"delta":{"tool_calls":[{"id":"call_b","type":"function","function":{"name":"list_dir","arguments":"{\\"dir\\":\\"src\\"}"}}]}}]}\n',
				'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n',
				'data: [DONE]\n',
			]),
		})) as typeof axios.post;

		const resNoIndex = await server.getAgentCompletion([], false);
		const noIndexToolCalls = resNoIndex?.choices[0].message.tool_calls as Array<{ id: string; function: { name: string; arguments: string } }> | undefined;
		assert.strictEqual(noIndexToolCalls?.length, 2);
		assert.strictEqual(noIndexToolCalls?.[0].id, 'call_a');
		assert.strictEqual(noIndexToolCalls?.[0].function.name, 'read_file');
		assert.strictEqual(noIndexToolCalls?.[0].function.arguments, '{"path":"x.ts"}');
		assert.strictEqual(noIndexToolCalls?.[1].id, 'call_b');
		assert.strictEqual(noIndexToolCalls?.[1].function.name, 'list_dir');
		assert.strictEqual(noIndexToolCalls?.[1].function.arguments, '{"dir":"src"}');

		(axios as typeof axios & { post: typeof axios.post }).post = (async () => ({
			data: Readable.from([
				'data: {"choices":[{"delta":{"tool_calls":[{"index":2,"id":"call_s","type":"function","function":{"name":"read_file","arguments":"{}"}}]}}]}\n',
				'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n',
				'data: [DONE]\n',
			]),
		})) as typeof axios.post;

		const resSparse = await server.getAgentCompletion([], false);
		assert.strictEqual(resSparse?.choices[0].message.tool_calls?.length, 1);
		assert.strictEqual(resSparse?.choices[0].message.tool_calls?.[0].id, 'call_s');
		assert.strictEqual(resSparse?.choices[0].message.tool_calls?.[0].function.name, 'read_file');
	});
});