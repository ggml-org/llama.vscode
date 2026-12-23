/// <reference types="mocha" />
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Utils } from '../../utils';
import { suite, test, setup, teardown } from 'mocha';

suite('File edit format', () => {
    let dir: string;
    let file: string;
    let timestamps: Map<string, number>;

    setup(async () => {
        dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'llama-edit-'));
        file = path.join(dir, 'a.txt');
        timestamps = new Map();
    });

    teardown(async () => {
        await fs.promises.rm(dir, { recursive: true, force: true });
    });

    const write = async (content: string) => {
        await fs.promises.writeFile(file, content, 'utf-8');
        timestamps.set(file, (await fs.promises.stat(file)).mtimeMs);
    };
    const read = () => fs.promises.readFile(file, 'utf-8');

    test('edit_file keeps CRLF line endings and the BOM', async () => {
        await write('\uFEFFa = 1\r\nb = 2\r\nc = 3\r\n');
        await Utils.findReplaceFile(file, 'b = 2', 'b = 20\nd = 4', false, timestamps);
        assert.strictEqual(await read(), '\uFEFFa = 1\r\nb = 20\r\nd = 4\r\nc = 3\r\n');
    });

    test('multi_edit_file keeps CRLF line endings and the BOM', async () => {
        await write('\uFEFFa = 1\r\nb = 2\r\n');
        await Utils.multiFindReplaceFile(file, [{ old_string: 'b = 2', new_string: 'b = 20' }], timestamps);
        assert.strictEqual(await read(), '\uFEFFa = 1\r\nb = 20\r\n');
    });

    test('a mostly LF file stays LF', async () => {
        await write('a = 1\nb = 2\r\nc = 3\n');
        await Utils.findReplaceFile(file, 'b = 2', 'b = 20', false, timestamps);
        assert.strictEqual(await read(), 'a = 1\nb = 20\nc = 3\n');
    });
});
