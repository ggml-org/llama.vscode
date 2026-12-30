import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Minimal replacement for html-webpack-plugin: emit src/index.html into dist/ and
// inject the bundle tag. llama-webview-provider.ts rewrites `src="bundle.js"` to a
// webview URI, so the QUOTED form is required — webpack's own HTML minifier (used from
// ~5.110 on) would strip the quotes, and keeping webpack on 5.105.x preserves them.
// Dropping the plugin also removes its pretty-error -> renderkid -> css-select chain,
// which has no fixed release.
class EmitIndexHtml {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('EmitIndexHtml', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'EmitIndexHtml',
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          const html = fs
            .readFileSync(path.resolve(__dirname, 'src/index.html'), 'utf8')
            .replace('</body>', '    <script defer src="bundle.js"></script>\n</body>');
          compilation.emitAsset('index.html', new compiler.webpack.sources.RawSource(html));
        }
      );
    });
  }
}

// The webview loads bundle.js with a plain `<script>` (no type="module"), so the
// bundle MUST stay a classic script. A stray top-level `export{}` (which webpack
// emits when outputModule is on) is a SyntaxError at load time and the UI renders
// blank with no build error — fail the build instead of shipping that.
class AssertClassicScript {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('AssertClassicScript', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'AssertClassicScript',
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT,
        },
        (assets) => {
          for (const [name, asset] of Object.entries(assets)) {
            if (!name.endsWith('.js')) {
              continue;
            }
            const code = asset.source().toString();
            try {
              // Parsing as a classic script throws on import/export syntax.
              new Function(code);
            } catch (err) {
              const e = new compiler.webpack.WebpackError(
                `${name} is not valid classic-script JavaScript (${err.message}). ` +
                `The webview loads it with a plain <script> tag, so ESM output ` +
                `(experiments.outputModule / libraryTarget:'module') must not be enabled.`
              );
              compilation.errors.push(e);
            }
          }
        }
      );
    });
  }
}

export default {
  entry: './src/index.tsx',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.js',
    clean: true,
    // NOTE: must stay a CLASSIC script (no outputModule/libraryTarget:'module').
    // llama-webview-provider.ts injects this bundle with a plain
    // `<script defer src="bundle.js">` — no type="module". With webpack >= 5.105
    // an ESM output ends in a top-level `export{…}` which is a SyntaxError in a
    // classic script, and the webview renders blank.
  },
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: {
          loader: 'ts-loader',
          options: {
            transpileOnly: true,
          },
        },
        exclude: /node_modules/,
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader'],
      },
    ],
  },
  plugins: [
    new EmitIndexHtml(),
    new AssertClassicScript(),
  ],
  devServer: {
    static: {
      directory: path.join(__dirname, 'dist'),
    },
    compress: true,
    port: 3000,
  },
  optimization: {
    usedExports: true,
    minimize: true,
  }
}; 