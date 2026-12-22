/// <reference types="mocha" />
import * as assert from 'assert';
import { Application } from '../../application';
import { Prompts } from '../../prompts';
import { suite, test } from 'mocha';

suite('Prompts Test Suite', () => {
    const prompts = new Prompts({} as Application);

    test('replaceOnePlaceholder inserts "$" sequences literally', () => {
        const diff = "+pid=$$\n+s.replace(re, '$&')\n+last=$'\n+first=$`";

        const result = prompts.replaceOnePlaceholder('Diff:\n{diff}\nEnd', 'diff', diff);

        assert.strictEqual(result, 'Diff:\n' + diff + '\nEnd');
    });
});
