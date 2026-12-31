/// <reference types="mocha" />
import * as assert from "assert";
import Module = require("module");
import { suite, test } from "mocha";
import type { QuickPickItem } from "vscode";
import type { HfModelStrategy as HfModelStrategyType } from "../../services/hf-model-strategy";

function loadHfModelStrategy(): typeof HfModelStrategyType {
    const mod = Module as unknown as {
        _load: (request: string, parent: NodeModule | undefined, isMain: boolean) => unknown;
    };
    const origLoad = mod._load;
    mod._load = function (request: string, parent: NodeModule | undefined, isMain: boolean) {
        if (request === "vscode") {
            try {
                return origLoad.call(this, request, parent, isMain);
            } catch {
                return {};
            }
        }
        return origLoad.call(this, request, parent, isMain);
    };
    try {
        return require("../../services/hf-model-strategy").HfModelStrategy;
    } finally {
        mod._load = origLoad;
    }
}

interface HfFile {
    type: string;
    path: string;
    size: number;
}

interface HfStrategyTestable {
    getFilesOfModel(selModel: QuickPickItem, modelFiles: HfFile[]): Promise<QuickPickItem[]>;
    getHfModelSubforlderFiles(modelId: string, subfolder: string): Promise<HfFile[]>;
}

function createStrategy(subfolders: Record<string, HfFile[]> = {}): HfStrategyTestable {
    const HfModelStrategy = loadHfModelStrategy();
    const strategy = new HfModelStrategy({} as never) as unknown as HfStrategyTestable;
    strategy.getHfModelSubforlderFiles = async (_modelId: string, subfolder: string) =>
        subfolders[subfolder] ?? [];
    return strategy;
}

suite("HfModelStrategy.getFilesOfModel", () => {
    const selModel: QuickPickItem = { label: "org/my-model-GGUF" };

    test("returns empty list when no files match .gguf", async () => {
        const strategy = createStrategy();
        const items = await strategy.getFilesOfModel(selModel, [
            { type: "file", path: "README.md", size: 1024 },
            { type: "file", path: ".gitattributes", size: 512 },
        ]);
        assert.deepStrictEqual(items, []);
    });

    test("returns empty list for empty file list", async () => {
        const strategy = createStrategy();
        const items = await strategy.getFilesOfModel(selModel, []);
        assert.deepStrictEqual(items, []);
    });

    test("omits directories without .gguf files and does not add bogus 0-file root entry", async () => {
        const strategy = createStrategy({
            docs: [{ type: "file", path: "docs/guide.md", size: 2048 }],
            Q4_K_M: [
                { type: "file", path: "Q4_K_M/my-model-Q4_K_M-00001-of-00002.gguf", size: 1_000_000_000 },
                { type: "file", path: "Q4_K_M/my-model-Q4_K_M-00002-of-00002.gguf", size: 1_500_000_000 },
            ],
        });
        const items = await strategy.getFilesOfModel(selModel, [
            { type: "directory", path: "docs", size: 0 },
            { type: "directory", path: "Q4_K_M", size: 0 },
        ]);
        assert.deepStrictEqual(items, [
            {
                label: "org/my-model-GGUF:Q4_K_M",
                description: "size: 2.5 GB | files: 2",
            },
        ]);
    });

    test("keeps combined entry for multi-part root .gguf files", async () => {
        const strategy = createStrategy();
        const items = await strategy.getFilesOfModel(selModel, [
            { type: "file", path: "my-model-00001-of-00002.gguf", size: 1073741824 },
            { type: "file", path: "my-model-00002-of-00002.gguf", size: 1073741824 },
        ]);
        assert.deepStrictEqual(items, [
            {
                label: "org/my-model-GGUF",
                description: "size: 2 GB | files: 2",
            },
        ]);
    });

    test("keeps individual entries for non-multipart root .gguf files", async () => {
        const strategy = createStrategy();
        const items = await strategy.getFilesOfModel(selModel, [
            { type: "file", path: "my-model-Q4_K_M.gguf", size: 2_000_000_000 },
            { type: "file", path: "my-model-Q8_0.gguf", size: 4_000_000_000 },
        ]);
        assert.deepStrictEqual(items, [
            { label: "org/my-model-GGUF:Q4_K_M", description: "size: 2GB" },
            { label: "org/my-model-GGUF:Q8_0", description: "size: 4GB" },
        ]);
    });
});
