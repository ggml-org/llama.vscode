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

    test('keeps one line per row when a code block is laid out as a table', () => {
        // Pygments "highlighttable" and similar line-per-row layouts
        assert.strictEqual(
            HtmlText.toText('<pre><table><tr><td>a = 1</td></tr><tr><td>  b = 2</td></tr></table></pre>'),
            'a = 1\n\n  b = 2'
        );
        assert.strictEqual(
            HtmlText.toText('<pre><table><tr><td>a = 1</td><td>b = 2</td></tr></table></pre>'),
            'a = 1\nb = 2'
        );
    });

    test('does not indent the first line of a code block after a removed button or comment', () => {
        assert.strictEqual(
            HtmlText.toText('<pre><button>Copy</button><code>a = 1\n<!-- -->b = 2</code></pre>'),
            'a = 1\nb = 2'
        );
    });

    test('keeps the lines of a code block whose lines are wrapper spans', () => {
        // Shiki / rehype-pretty-code markup: every line in its own <span class="line">,
        // minified so the newlines between the spans are gone
        assert.strictEqual(
            HtmlText.toText('<pre class="shiki"><code><span class="line"><span>const</span><span> a = 1</span></span>'
                + '<span class="line"><span>  return a</span></span></code></pre>'),
            'const a = 1\n  return a'
        );
        assert.strictEqual(
            HtmlText.toText('<pre><code><span class="line">a</span>\n<span class="line">  b</span></code></pre>'),
            'a\n  b'
        );
        // highlight.js line-numbers plugin
        assert.strictEqual(
            HtmlText.toText('<pre><code><span class="hljs-ln-line">x = 1</span><span class="hljs-ln-line">    y = 2</span></code></pre>'),
            'x = 1\n    y = 2'
        );
        // A line wrapper that starts after a space is a highlighted word, not a line start
        assert.strictEqual(
            HtmlText.toText('<pre><code>    <span class="line">if</span> x:\n        pass</code></pre>'),
            '    if x:\n        pass'
        );
        // The class is checked per token: "lines" / "outline" are no line wrappers
        assert.strictEqual(
            HtmlText.toText('<pre><code>text <span class="outline">here</span></code></pre>'),
            'text here'
        );
    });

    test('does not rescan the page for every unclosed <pre> tag', () => {
        // A lazy /<pre...>([\s\S]*?)<\/pre>/ regex needs ~30 s for this input
        const html = 'a<pre>'.repeat(60000);
        const started = Date.now();
        const text = HtmlText.toText(html);
        assert.ok(Date.now() - started < 2000, 'toText took too long on unclosed <pre> tags');
        assert.strictEqual(text, 'a '.repeat(60000).trim());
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

    test('recognizes inline tags that carry attributes', () => {
        // Attributes must not stop the tag from matching: the `>` of the attribute would
        // otherwise swallow the next and leak `<span class=...>` into the snippet
        assert.strictEqual(
            HtmlText.stripTags('Search for <span class="hl">np</span><span class="hl">.</span><span class="hl">arange</span> docs'),
            'Search for np.arange docs'
        );
        assert.strictEqual(
            HtmlText.stripTags('Hash<wbr class="x">Map and <a href="/m"><code class="c">tokio::<wbr/>sync</code></a>'),
            'HashMap and tokio::sync'
        );
        assert.strictEqual(
            HtmlText.toText('<p>Call <code class="language-python">np</code><code class="o">.</code><code class="n">arange</code>(15)</p>'),
            'Call np.arange(15)'
        );
        // Adjacent labels with attributes still need a separator
        assert.strictEqual(HtmlText.stripTags('<a class="l" href="/1">one</a><a class="l" href="/2">two</a>'), 'one two');
    });
});
