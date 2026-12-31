const path = require('path');

/**
 * The Logseq AI helper app (`../helper/`): its main process, its preload and its window, built into
 * `helper/` beside the plugin's own bundle. The Orchestrator points the helper app's loader at `helper/main.js`.
 * `electron` is never bundled: the helper runs inside the Electron release the Orchestrator pinned.
 */
const helperSource = path.resolve(__dirname, '..', 'helper', 'src');
const output = path.resolve(__dirname, 'helper');

const typescript = {
  test: /\.ts$/,
  use: { loader: 'ts-loader', options: { transpileOnly: true, onlyCompileBundledFiles: true } },
  exclude: /node_modules/,
};
const resolve = { extensions: ['.ts', '.js'], modules: [path.resolve(__dirname, 'node_modules'), 'node_modules'] };

function nodeSide(name, target, entry) {
  return {
    name,
    target,
    entry: { [name]: path.join(helperSource, entry) },
    devtool: false,
    output: { path: output, filename: '[name].js', library: { type: 'commonjs2' }, clean: false },
    externals: { electron: 'commonjs electron' },
    node: { __dirname: false, __filename: false },
    resolve,
    module: { rules: [typescript] },
    performance: { hints: false },
  };
}

const renderer = {
  name: 'renderer',
  target: 'web',
  entry: { renderer: path.join(helperSource, 'renderer', 'index.ts') },
  devtool: false,
  output: { path: path.join(output, 'renderer'), filename: '[name].js', clean: true },
  resolve: {
    ...resolve,
    // The same choices as the plugin's bundle (webpack.config.js) for transformers.js in the GPU worker.
    conditionNames: ['onnxruntime-web-use-extern-wasm', '...'],
    alias: { 'onnxruntime-node': false, sharp: false },
  },
  module: {
    rules: [
      {
        test: /[\\/](?:transformers\.web\.js|pdf\.mjs)$/,
        use: path.resolve(__dirname, 'scripts/browser-module-url.cjs'),
      },
      typescript,
      { test: /\.(css|svg)$/, type: 'asset/source' },
      {
        test: /ort-wasm-simd-threaded(?:\.asyncify)?\.(?:wasm|mjs)$/,
        type: 'asset/resource',
        generator: { filename: 'assets/[name][ext]' },
      },
    ],
  },
  performance: { hints: false },
};

module.exports = () => [
  nodeSide('main', 'electron-main', path.join('main', 'index.ts')),
  nodeSide('preload', 'electron-preload', path.join('preload', 'index.ts')),
  renderer,
];
