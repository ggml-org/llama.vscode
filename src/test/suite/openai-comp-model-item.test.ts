/// <reference types="mocha" />
import * as assert from "assert";
import { suite, test } from "mocha";
import { IS_RAPID_MLX_SUPPORTED, ModelType, getOpenAiCompDiscovery, isOpenAiCompProviderAvailableForModelType, OPENAI_COMP_DISCOVERY, OPENAI_COMP_PROVIDERS, OpenAiProvidersKeys } from "../../constants";
import { formatOpenAiCompModelItem, selectOpenAiCompModelList } from "../../services/openai-comp-model-item";

suite("OpenAI-compatible model picker", () => {
    test("registers API Route without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.ApiRoute], "https://global.api-route.com");
    });

    test("registers CloudGPU without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.CloudGPU], "https://cloudgpu.app");
    });
    
    test("registers Runcrate without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Runcrate], "https://api.runcrate.ai");
    });

    test("registers llm.buzz without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.LlmBuzz], "https://api.llm.buzz/api");
    });
    
    test("registers cheapaimodel without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Cheapaimodel], "https://api.cheapaimodel.ai");
    });

    test("registers MartLLM without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.UberLLM], "https://api.martllm.com");
    });  
      
    test("registers Standard Compute without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.StandardCompute], "https://api.stdcmpt.com");
    });

    test("registers Requesty without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Requesty], "https://router.requesty.ai");
    });

    test("uses the Lunomi origin once and preserves direct and reasoning model IDs", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Lunomi];
        assert.strictEqual(endpoint + "/v1/models", "https://api.lunomi.io/v1/models");
        for (const id of [
            "deepseek-v4.1-flash-uncensored", "deepseek-v4.1-flash-uncensored-nothink",
            "qwen4-35b-a3b-uncensored", "qwen4-35b-a3b-uncensored-nothink",
        ]) {
            const item = formatOpenAiCompModelItem({ id });
            assert.strictEqual(item.label, id);
            assert.strictEqual(item.detail, id);
        }
    });

    test("registers LLMTR without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.LLMTR], "https://llmtr.com");
    });

    test("registers WorldRouter without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.WorldRouter], "https://inference-api.worldrouter.ai");
    });
      
    test("registers Morse without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Morse], "https://inference.trymorse.ai");
    });
      
    test("registers TeamoRouter without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.TeamoRouter], "https://api.teamorouter.com");
    });

    test("falls back to the model ID for a TeamoRouter catalog row without name or pricing", () => {
        const item = formatOpenAiCompModelItem({ id: "deepseek-v4-flash" });
        assert.strictEqual(item.label, "deepseek-v4-flash");
        assert.strictEqual(item.description, "Context and pricing not provided");
        assert.strictEqual(item.detail, "deepseek-v4-flash");
    });

    test("registers Straitly without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Straitly], "https://api.straitly.ai");
    });
      
    test("registers onomeo without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Onomeo], "https://onomeo.com");
    });
      
    test("registers Lazu without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Lazu], "https://api.lazu.ai");
    });
      
    test("registers AIGROW without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Aigrow], "https://aigrow.gg");
    });

    test("registers airub without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Airub], "https://api.airub.ru");
    });
      
    test("registers Nodecode without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Nodecode], "https://api.nodecode.ai");
    });

    test("formats a Nodecode catalog row using name, context length, and model ID", () => {
        const item = formatOpenAiCompModelItem({
            id: "nodecode-cyber-v1",
            name: "Cyber v1 (security model)",
            context_length: 1048576,
        });
        assert.strictEqual(item.label, "Cyber v1 (security model)");
        assert.strictEqual(item.description, "1048576 context");
        assert.strictEqual(item.detail, "nodecode-cyber-v1");
    });
      
    test("registers Impact Relay without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.ImpactRelay], "https://api.impact-relay.com");
    });
      
    test("registers AtmoRouter without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.AtmoRouter], "https://atmorouter.dev");
    });

    test("registers bf16.ai without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Bf16], "https://api.bf16.ai");
    });

    test("registers OpenLux without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.OpenLux], "https://api.openlux.ai");
    });

    test("formats a bf16.ai catalog row with context length, pricing, and model ID", () => {
        const item = formatOpenAiCompModelItem({
            id: "deepseek/deepseek-v4.1-flash-uncensored",
            name: "DeepSeek V4.1 Flash (Uncensored)",
            description: "Uncensored DeepSeek V4.1 Flash with 1M context window.",
            context_length: 1048576,
            pricing: { prompt: "0.00000026", completion: "0.000001" },
        });
        assert.strictEqual(item.label, "DeepSeek V4.1 Flash (Uncensored)");
        assert.strictEqual(item.description, "1048576 context | $0.26/M input tokens | $1.00/M output tokens");
        assert.strictEqual(
            item.detail,
            "Uncensored DeepSeek V4.1 Flash with 1M context window. | deepseek/deepseek-v4.1-flash-uncensored"
        );
    });

    test("formats a bf16.ai smart router row without pricing and preserves the model ID", () => {
        const item = formatOpenAiCompModelItem({
            id: "bf16/auto:coding",
            name: "Smart Router (Highest tool & code adherence)",
            context_length: 1048576,
        });
        assert.strictEqual(item.label, "Smart Router (Highest tool & code adherence)");
        assert.strictEqual(item.description, "1048576 context");
        assert.strictEqual(item.detail, "bf16/auto:coding");
    });

    test("registers Infer without a duplicate API version segment", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Infer];
        assert.strictEqual(endpoint, "https://infer.flow7.org");
        assert.strictEqual(endpoint + "/v1/models", "https://infer.flow7.org/v1/models");
    });

    test("registers NiceAI without a duplicate API version segment", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.NiceAI];
        assert.strictEqual(endpoint, "https://api.niceai.dev");
        assert.strictEqual(endpoint + "/v1/models", "https://api.niceai.dev/v1/models");
    });

    test("keeps an Infer model ID with its route suffix", () => {
        const id = "infer/claude-sonnet-5-5:low-cost";
        const item = formatOpenAiCompModelItem({ id });
        assert.strictEqual(item.label, id);
        assert.strictEqual(item.description, "Context and pricing not provided");
        assert.strictEqual(item.detail, id);
        assert.strictEqual(item.detail?.split("|").slice(-1)[0]?.trim(), id);
    });

    test("registers Rapid-MLX as a local endpoint on macOS only", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.RapidMlx];
        if (IS_RAPID_MLX_SUPPORTED) {
            assert.strictEqual(endpoint, "http://localhost:8000");
            assert.strictEqual(endpoint + "/v1/models", "http://localhost:8000/v1/models");
        } else {
            assert.strictEqual(endpoint, undefined);
        }
    });

    test("keeps a Rapid-MLX Hugging Face model ID", () => {
        const id = "mlx-community/Qwen3.5-4B-MLX-4bit";
        const item = formatOpenAiCompModelItem({ id });
        assert.strictEqual(item.label, id);
        assert.strictEqual(item.detail?.split("|").slice(-1)[0]?.trim(), id);
    });

    test("prefers the llama-server models list when its rows have a name", () => {
        const body = {
            models: [{ name: "gemma.gguf", model: "gemma.gguf" }],
            data: [{ id: "gemma.gguf", object: "model" }],
        };
        assert.deepStrictEqual(selectOpenAiCompModelList(body), body.models);
    });

    test("uses the OpenAI data list when the models list has no id or name", () => {
        const body = {
            object: "list",
            data: [{ id: "mlx-community/Qwen3.5-4B-MLX-4bit", object: "model" }],
            models: [{ slug: "mlx-community/Qwen3.5-4B-MLX-4bit", display_name: "mlx-community/Qwen3.5-4B-MLX-4bit" }],
        };
        assert.deepStrictEqual(selectOpenAiCompModelList(body), body.data);
        assert.deepStrictEqual(selectOpenAiCompModelList({ data: body.data }), body.data);
        assert.deepStrictEqual(selectOpenAiCompModelList(undefined), []);
    });

    test("keeps a Runcrate vendor/model ID when the catalog description is empty", () => {
        const item = formatOpenAiCompModelItem({
            id: "deepseek-ai/DeepSeek-V4.1-Flash", name: "DeepSeek V4.1 Flash", description: "",
            context_length: 1048576, pricing: { prompt: "0.00000014", completion: "0.00000042" },
        });
        assert.strictEqual(item.label, "DeepSeek V4.1 Flash");
        assert.strictEqual(item.detail, "deepseek-ai/DeepSeek-V4.1-Flash");
        assert.strictEqual(item.description, "1048576 context | $0.14/M input tokens | $0.42/M output tokens");
    });

    test("handles a standard model listing with no optional metadata", () => {
        const item = formatOpenAiCompModelItem({ id: "gpt-6.1-sol" });
        assert.strictEqual(item.label, "gpt-6.1-sol");
        assert.strictEqual(item.detail, "gpt-6.1-sol");
        assert.strictEqual(item.description, "Context and pricing not provided");
    });

    test("preserves rich metadata and string-valued token prices", () => {
        const item = formatOpenAiCompModelItem({
            id: "vendor/model", name: "Model", description: "Model description",
            context_length: "128000", pricing: { prompt: "0.000001", completion: 0 },
        });
        assert.strictEqual(item.label, "Model");
        assert.strictEqual(item.detail, "Model description | vendor/model");
        assert.strictEqual(item.description, "128000 context | $1.00/M input tokens | $0.00/M output tokens");
    });

    test("does not invent missing prices when only input pricing is available", () => {
        const item = formatOpenAiCompModelItem({ id: "model", pricing: { prompt: 0.000002 } });
        assert.strictEqual(item.description, "$2.00/M input tokens");
    });

    test("uses the Scrokroad origin once and keeps exact model IDs", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Scrokroad];
        assert.strictEqual(endpoint + "/v1/models", "https://api.scrokroad.com/v1/models");
        for (const id of ["minimax-m3.1-flash", "qwen4-35b-uncensored", "deepseek-v4.1-flash-1214"]) {
            const item = formatOpenAiCompModelItem({ id });
            assert.strictEqual(item.label, id);
            assert.strictEqual(item.detail, id);
        }
    });

    test("uses the Guts Verse origin once and keeps exact model IDs", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.GutsVerse];
        assert.strictEqual(endpoint + "/v1/models", "https://api.gutsverse.com/v1/models");
        for (const id of ["deepseek-v4.1-flash", "glm-5.4", "minimax-m3.1-flash"]) {
            const item = formatOpenAiCompModelItem({ id });
            assert.strictEqual(item.label, id);
            assert.strictEqual(item.detail, id);
        }
    });

    test("uses the GMI Cloud origin once and keeps exact model IDs", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.GmiCloud];
        assert.strictEqual(endpoint + "/v1/models", "https://api.gmi-serving.com/v1/models");
        for (const id of ["deepseek-ai/DeepSeek-V4-Flash", "zai-org/GLM-5.4", "Qwen/Qwen3.8-27B"]) {
          const item = formatOpenAiCompModelItem({ id });
            assert.strictEqual(item.label, id);
            assert.strictEqual(item.detail, id);
        }
    });
    test("uses the Voight origin once and keeps exact model IDs", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Voight];
        assert.strictEqual(endpoint + "/v1/models", "https://gateway.voight.xyz/v1/models");
        for (const id of ["qwen/qwen3.8-27b", "z-ai/glm-5.4", "openai/gpt-oss-20b"]) {
            const item = formatOpenAiCompModelItem({ id });
            assert.strictEqual(item.label, id);
            assert.strictEqual(item.detail, id);
        }
    });
  
    test("uses the DropRouter origin once and keeps exact model IDs", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.DropRouter];
        assert.strictEqual(endpoint + "/v1/models", "https://droprouter.com/v1/models");
        for (const id of ["glm-5.4", "deepseek-v4.1-flash"]) {
            const item = formatOpenAiCompModelItem({ id });
            assert.strictEqual(item.label, id);
            assert.strictEqual(item.detail, id);
        }
    });

    test("registers Atlara without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Atlara], "https://api.atlara.ai");
    });

    test("registers Hopscotch without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Hopscotch], "https://api.hopscotchlabs.ai");
    });

    test("registers Fluence Inference without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Fluence], "https://api.fluence.cloud");
    });

    test("registers Kunavo without a duplicate API version segment", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Kunavo];
        assert.strictEqual(endpoint, "https://api.kunavo.com");
        assert.strictEqual(endpoint + "/v1/models", "https://api.kunavo.com/v1/models");
    });

    test("discovers only Kunavo chat models and preserves the model ID", () => {
        const discovery = OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Kunavo]];
        assert.ok(discovery?.includeModel);
        assert.strictEqual(discovery.requireKey, true);
        assert.strictEqual(discovery.modelType, ModelType.Tools);
        const items = [
            { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", context_length: 1000000, kunavo: { endpoint: "chat" } },
            { id: "image-model", kunavo: { endpoint: "image" } },
            { id: "video-model", kunavo: { endpoint: "video" } },
            { id: "audio-model", kunavo: { endpoint: "audio" } },
            { id: "unknown" },
            { id: "missing", kunavo: null },
        ].filter(discovery.includeModel).map(formatOpenAiCompModelItem);
        assert.deepStrictEqual(items, [
            { label: "Claude Sonnet 4.6", description: "1000000 context", detail: "claude-sonnet-4-6" },
        ]);
    });

    test("registers HaryAI without a duplicate API version segment", () => {
        assert.strictEqual(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.HaryAI], "https://api.haryai.com");
    });

    test("discovers only HaryAI chat models", () => {
        const discovery = OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.HaryAI]];
        assert.ok(discovery?.includeModel);
        assert.strictEqual(discovery.requireKey, true);
        const ids = [
            { id: "deepseek-flash", model_type: "text" },
            { id: "gpt-image-2.6-flare", model_type: "image" },
            { id: "happywan", model_type: "video" },
            { id: "doubao-seed-audio-1-5-261128", model_type: "audio" },
            { id: "deepseek-v4-flash" },
        ].filter(discovery.includeModel).map(m => m.id);
        assert.deepStrictEqual(ids, ["deepseek-flash"]);
     });
    test("registers Flatkey without a duplicate API version segment", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Flatkey];
        assert.strictEqual(endpoint, "https://router.flatkey.ai");
        assert.strictEqual(endpoint + "/v1/models", "https://router.flatkey.ai/v1/models");
    });

    test("discovers only Flatkey models that answer chat completions", () => {
        const discovery = OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Flatkey]];
        assert.ok(discovery?.includeModel);
        assert.strictEqual(discovery.requireKey, true);
        assert.strictEqual(discovery.modelType, undefined);
        const items = [
            { id: "deepseek-v4-1-flash-1214", type: "text", supported_endpoint_types: ["anthropic", "openai"] },
            { id: "text-other-format", type: "text", supported_endpoint_types: ["anthropic"] },
            { id: "image-model", type: "image", supported_endpoint_types: ["image-generation", "openai"] },
            { id: "video-model", type: "video", supported_endpoint_types: ["video"] },
            { id: "audio-model", type: "audio", supported_endpoint_types: ["video-to-music"] },
            { id: "unknown" },
            { id: "missing", type: "text", supported_endpoint_types: null },
        ].filter(discovery.includeModel).map(formatOpenAiCompModelItem);
        assert.deepStrictEqual(items, [
            { label: "deepseek-v4-1-flash-1214", description: "Context and pricing not provided", detail: "deepseek-v4-1-flash-1214" },
        ]);
    });

    test("registers AI API without a duplicate API version segment", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.AiApi];
        assert.strictEqual(endpoint, "https://api.aiapi.network");
        assert.strictEqual(endpoint + "/v1/models", "https://api.aiapi.network/v1/models");
    });

    test("discovers only AI API text and embedding models and preserves the model ID", () => {
        const discovery = OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.AiApi]];
        assert.ok(discovery?.includeModel);
        assert.strictEqual(discovery.requireKey, true);
        assert.strictEqual(discovery.modelType, undefined);
        const items = [
            { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", type: "text", context_length: 1048576 },
            { id: "text-embedding-3-small", type: "embeddings" },
            { id: "image-model", type: "image" },
            { id: "video-model", type: "video" },
            { id: "audio-model", type: "audio" },
            { id: "unknown" },
        ].filter(discovery.includeModel).map(formatOpenAiCompModelItem);
        assert.deepStrictEqual(items, [
            { label: "DeepSeek V4.1 Flash", description: "1048576 context", detail: "deepseek-v4.1-flash" },
            { label: "text-embedding-3-small", description: "Context and pricing not provided", detail: "text-embedding-3-small" },
        ]);
    });

    test("registers QuickSilver Pro without a duplicate API version segment", () => {
        const endpoint = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.QuickSilverPro];
        assert.strictEqual(endpoint, "https://api.quicksilverpro.io");
        assert.strictEqual(endpoint + "/v1/models", "https://api.quicksilverpro.io/v1/models");
    });

    test("discovers only QuickSilver Pro chat models and preserves the model ID", () => {
        const discovery = OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.QuickSilverPro]];
        assert.ok(discovery?.includeModel);
        assert.strictEqual(discovery.requireKey, true);
        assert.strictEqual(discovery.modelType, undefined);
        const items = [
            { id: "qwen4-max", supported_apis: ["chat.completions", "responses"], context_length: 1000000, pricing: { prompt: "0.0000015000", completion: "0.0000045000" } },
            { id: "jev-1.13", supported_apis: ["systemone"], context_length: 32000 },
            { id: "flux.2-pro", supported_apis: ["images.generations"] },
            { id: "whisper-large-v3-turbo", supported_apis: ["audio.transcriptions"], pricing: { input_per_second: "0.000005" } },
            { id: "no-apis" },
        ].filter(discovery.includeModel).map(m => formatOpenAiCompModelItem(m as Parameters<typeof formatOpenAiCompModelItem>[0]));
        assert.deepStrictEqual(items, [
            { label: "qwen4-max", description: "1000000 context | $1.50/M input tokens | $4.50/M output tokens", detail: "qwen4-max" },
        ]);
    });

    test("offers a model type restricted provider only for that model type", () => {
        const kunavo = OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Kunavo];
        assert.strictEqual(isOpenAiCompProviderAvailableForModelType(kunavo, ModelType.Tools), true);
        assert.strictEqual(isOpenAiCompProviderAvailableForModelType(kunavo + "/", ModelType.Tools), true);
        for (const type of [ModelType.Completion, ModelType.Chat, ModelType.Embeddings]) {
            assert.strictEqual(isOpenAiCompProviderAvailableForModelType(kunavo, type), false);
        }
        // A provider without a model type (and the Custom endpoint) is offered everywhere
        for (const type of [ModelType.Completion, ModelType.Chat, ModelType.Embeddings, ModelType.Tools]) {
            assert.strictEqual(isOpenAiCompProviderAvailableForModelType(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.OpenRouter], type), true);
            assert.strictEqual(isOpenAiCompProviderAvailableForModelType(OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Custom], type), true);
        }
        assert.strictEqual(getOpenAiCompDiscovery("https://example.invalid"), undefined);
        assert.strictEqual(getOpenAiCompDiscovery(""), undefined);
    });

    test("keeps key-only discovery independent of model filtering", () => {
        for (const key of [
            OpenAiProvidersKeys.ApiRoute, OpenAiProvidersKeys.Cheapaimodel, OpenAiProvidersKeys.Lunomi,
            OpenAiProvidersKeys.Onomeo, OpenAiProvidersKeys.WorldRouter, OpenAiProvidersKeys.Airub,
            OpenAiProvidersKeys.Atlara, OpenAiProvidersKeys.Infer, OpenAiProvidersKeys.Scrokroad,
            OpenAiProvidersKeys.NiceAI, OpenAiProvidersKeys.OpenLux, OpenAiProvidersKeys.Hopscotch,
            OpenAiProvidersKeys.MoonshotAI, OpenAiProvidersKeys.Fluence, OpenAiProvidersKeys.GmiCloud,
        ]) {
            assert.deepStrictEqual(OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[key]], { requireKey: true });
        }
        assert.strictEqual(OPENAI_COMP_DISCOVERY["https://example.invalid"], undefined);
        // Providers which answer the model listing without a key are not keyed here
        for (const key of [OpenAiProvidersKeys.OpenRouter, OpenAiProvidersKeys.OrcaRouter, OpenAiProvidersKeys.GutsVerse, OpenAiProvidersKeys.Voight]) {
            assert.strictEqual(OPENAI_COMP_DISCOVERY[OPENAI_COMP_PROVIDERS[key]], undefined);
        }
    });

    test("omits invalid metadata and keeps a fully qualified model ID", () => {
        const item = formatOpenAiCompModelItem({
            id: "vendor/model", name: "", context_length: -1,
            pricing: { prompt: "unknown", completion: " " },
        });
        assert.strictEqual(item.label, "vendor/model");
        assert.strictEqual(item.detail, "vendor/model");
        assert.strictEqual(item.description, "Context and pricing not provided");
    });
});
