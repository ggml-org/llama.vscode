/// <reference types="mocha" />
import * as assert from 'assert';
import { suite, test } from 'mocha';
import { HtmlText } from '../../web-browser';

suite('HtmlText', () => {
    test('keeps the indentation and line breaks of a highlighted code block', () => {
        const html = '<p>Create a file:</p>'
            + '<pre><span></span><code><span class="nd">@app</span><span class="o">.</span><span class="n">get</span>'
            + '<span class="p">(</span><span class="s2">&quot;/&quot;</span><span class="p">)</span>\n'
            + '<span class="k">def</span><span class="w"> </span><span class="nf">root</span><span class="p">():</span>\n'
            + '    <span class="k">if</span> <span class="n">ready</span><span class="p">:</span>\n\n\n'
            + '        <span class="k">return</span> <span class="p">[</span><span class="mi">1</span><span class="p">]</span>\n'
            + '</code></pre><p>Then run it.</p>';

        assert.strictEqual(
            HtmlText.toText(html),
            'Create a file:\n\n@app.get("/")\ndef root():\n    if ready:\n\n\n        return [1]\n\nThen run it.'
        );
    });

    test('keeps one line per element when a code block has no line breaks', () => {
        const lines = '<div class="line">a:</div><div class="line"><br/></div><div class="line">  - <span>b</span></div>';

        assert.strictEqual(HtmlText.toText(`<pre><code>${lines}</code></pre>`), 'a:\n\n  - b');
        assert.strictEqual(HtmlText.toText('<pre>a:<br>  - b<br/>  - c</pre>'), 'a:\n  - b\n  - c');
    });

    test('does not indent the first line of a code block after a removed button or comment', () => {
        assert.strictEqual(
            HtmlText.toText('<pre><button>Copy</button><code>a = 1\n<!-- -->b = 2</code></pre>'),
            'a = 1\nb = 2'
        );
    });

    test('keeps inline code in its sentence and without extra spaces', () => {
        const html = '<h2>Use <code><span>np</span><span>.</span><span>arange</span></code></h2>'
            + '<p>Call <code><span>np</span><span>.</span><span>arange</span><span>(</span><span>15</span><span>)</span></code>'
            + ' or <a href="/r"><code>range()</code></a>, <strong>not</strong> both.</p>';

        assert.strictEqual(HtmlText.toText(html), '## Use np.arange\nCall np.arange(15) or range(), not both.');
    });

    test('does not split a word at a <wbr>', () => {
        assert.strictEqual(HtmlText.toText('<p>A <a href="/m"><code>Hash<wbr>Map</code></a> or <code>tokio::<wbr/>sync</code></p>'), 'A HashMap or tokio::sync');
        assert.strictEqual(HtmlText.stripTags('Hash<wbr>Map'), 'HashMap');
    });

    test('still separates adjacent labels and collapses the whitespace of prose', () => {
        assert.strictEqual(HtmlText.toText('<p><a href="/a">one</a><a href="/b">two</a> <span>Issues</span><span>51</span></p>'), 'one two Issues 51');
        assert.strictEqual(HtmlText.toText('<div>  some \t  text&nbsp; here </div>\n\n\n<ul><li>item</li></ul>'), 'some text here\n\n- item');
        assert.strictEqual(HtmlText.toText('<p>a</p><pre> \n </pre><p>b</p>'), 'a\n\nb');
        assert.strictEqual(HtmlText.toText(''), '');
    });

    test('keeps highlighted words of a search result in place', () => {
        assert.strictEqual(HtmlText.stripTags('<b>numpy</b>.<b>reshape</b>(a, <b>shape</b>)  # docs'), 'numpy.reshape(a, shape) # docs');
        assert.strictEqual(HtmlText.stripTags('<div>one</div><div>two</div>'), 'one two');
        assert.strictEqual(HtmlText.stripTags(''), '');
    });
});
