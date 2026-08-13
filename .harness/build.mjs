import * as esbuild from 'esbuild';
import path from 'node:path';

const ROOT = path.resolve('/Users/tim/Documents/Workspace/cloudhauler');
const STUB = path.join(ROOT, '.harness/stubs.js');
const STUBBED = ['setup.js', 'ship.js', 'camera.js', 'cockpit.js', 'save.js', 'economy.js', 'sky.js', 'station.js'];

await esbuild.build({
  entryPoints: [path.join(ROOT, '.harness/sim.js')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: path.join(ROOT, '.harness/sim.bundle.mjs'),
  plugins: [{
    name: 'stub',
    setup(b) {
      b.onResolve({ filter: /\.js$/ }, args => {
        if (STUBBED.includes(path.basename(args.path))) return { path: STUB };
        return null;
      });
    }
  }]
});
console.log('built');
