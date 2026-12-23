// Prévia estável para medições: mesma config e env de scripts/dev/timer-demo.mjs, sem HMR e sem observar arquivos.
// Uso: node demo-sem-hmr.mjs <pasta-do-app> <porta>
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [app, port = '5261'] = process.argv.slice(2);
Object.assign(process.env, { PORT: port, BASE_PATH: '/', VITE_ZERO3_DEMO: '1', NODE_ENV: 'development' });
process.chdir(app);
const { createServer } = await import(pathToFileURL(resolve(app, 'node_modules/vite/dist/node/index.js')).href);
const server = await createServer({ configFile: resolve(app, 'vite.config.ts'), server: { host: '127.0.0.1', port: Number(port), strictPort: true, hmr: false, watch: null } });
await server.listen();
console.log(`prévia sem HMR em http://127.0.0.1:${port}/ (hmr=${server.config.server.hmr}, watch=${server.config.server.watch})`);
