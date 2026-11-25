import { defineConfig, loadEnv } from 'vite';
import { readFileSync } from 'node:fs';
import { versionManifest, parseVersion } from './src/rules.js';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const url = process.env.SUPABASE_URL || env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || '';
  if (!url.startsWith('https://') || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required for cloud login');
  }
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  // #37: package.json "version" is the single source of the app version (client constant and version.json).
  const appVersion = JSON.parse(read('./package.json')).version;
  if (!parseVersion(appVersion)) throw new Error('package.json version must be major.minor.patch');
  const manifest = JSON.stringify(versionManifest(appVersion), null, 2) + '\n';
  return {
    define: { __SUPABASE_URL__: JSON.stringify(url.replace(/\/$/, '')), __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(key), __APP_VERSION__: JSON.stringify(appVersion) },
    plugins: [{
      name: 'goddess-game-shell',
      generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: manifest }); },
      configureServer(server) {
        server.middlewares.use('/version.json', (_req, res) => { res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(manifest); });
      },
      resolveId(id) { if (id === 'virtual:game-art') return '\0game-art'; },
      load(id) {
        if (id !== '\0game-art') return null;
        const manifest = JSON.parse(read('./src/art-map.json'));
        const entries = Object.entries(manifest);
        return entries.map(([, file], i) => `import a${i} from ${JSON.stringify('/art/' + file + '?url')};`).join('\n') +
          '\nexport const art = {' + entries.map(([name], i) => `${JSON.stringify(name)}:a${i}`).join(',') + '};';
      },
      transformIndexHtml: { order: 'pre', handler() {
        const start = read('./src/cloud-start.html').replace(' style="--cloud-splash:url(\'SPLASH\')"', '');
        const conflict = read('./src/cloud-conflict.html');
        const account = read('./src/cloud-account.html');
        return read('./src/shell.html')
          .replace('<style>/*__CSS__*/</style>', '')
          .replace('<div id="balance-debug"></div>', '<div id="balance-debug"></div>' + account)
          .replace('<span id="lv-text">Lv.1</span></div>', '<span id="lv-text">Lv.1</span></div><button type="button" id="cloud-state" aria-label="클라우드 저장 상태">클라우드 연결 중</button>')
          .replace('<script>/*__ART__*/</script>', start + conflict + '<script type="module" src="/src/vite-main.js"></script>')
          .replace('<script>/*__JS__*/</script>', '');
      }},
      transform(code, id) {
        if (command !== 'build' || !id.split('?')[0].endsWith('/src/game.js')) return null;
        const flag = 'const TEST_MODE = /[?&]test(=|&|$)/.test(location.search);';
        const begin = 'window.__gs = {';
        const end = '\n\n\nfunction initializeStoredGame()';
        if (code.split(flag).length !== 2 || code.split(begin).length !== 2 || code.split(end).length !== 2) throw new Error('production game markers are missing or ambiguous');
        const [before, rest] = code.replace(flag, 'const TEST_MODE = false;').split(begin);
        return before + end + rest.split(end)[1];
      }
    }],
    build: { assetsInlineLimit: 0 }
  };
});
