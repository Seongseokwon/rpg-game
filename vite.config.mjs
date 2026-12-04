import { defineConfig, loadEnv } from 'vite';
import { readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionManifest, parseVersion } from './src/rules.js';
import { gameParts, gameSource } from './src/game-source.mjs';

// Build kinds (#55, docs: DEPLOY.md):
// - cloud: `vite build` for production and the fixed preview branch. Login and cloud save on, ?test and __gs removed.
// - device: `vite build --mode device`, and every other Vercel preview (per-PR URLs). No login, saves stay on the
//   device, ?test and __gs kept. The Playwright checks run on this build.
const PREVIEW_BRANCH = process.env.GAME_PREVIEW_BRANCH || 'preview';
const GAME_SCRIPT_DEV_URL = '/@game-script.js';

export function buildKind(mode, env = process.env) {
  if (mode === 'device') return 'device';
  if (env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF !== PREVIEW_BRANCH) return 'device';
  return 'cloud';
}

export default defineConfig(({ command, mode }) => {
  const kind = buildKind(mode);
  const cloud = kind === 'cloud';
  let outDir;   // set by configResolved; closeBundle trims the production output
  const env = loadEnv(mode, process.cwd(), '');
  const url = process.env.SUPABASE_URL || env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || '';
  if (cloud && (!url.startsWith('https://') || !key)) {
    throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required for the cloud build (or use --mode device)');
  }
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  // #37: package.json "version" is the single source of the app version (client constant and version.json).
  // The release workflow bumps it on every deploy (scripts/release.mjs).
  const appVersion = JSON.parse(read('./package.json')).version;
  if (!parseVersion(appVersion)) throw new Error('package.json version must be major.minor.patch');
  const manifest = JSON.stringify(versionManifest(appVersion), null, 2) + '\n';
  return {
    define: {
      __SUPABASE_URL__: JSON.stringify(cloud ? url.replace(/\/$/, '') : ''),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(cloud ? key : ''),
      __APP_VERSION__: JSON.stringify(appVersion),
      // Checks only: lets a Playwright page swap in a fake Supabase client. Off (and removed) in real builds.
      __TEST_SDK__: JSON.stringify(process.env.GAME_TEST_SDK === '1'),
    },
    plugins: [{
      name: 'goddess-game-shell',
      configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
      // #271's cutout rig preview (public/roro-rig-preview/) is an inspection page for check and PR (device) builds.
      // The production build leaves it out: it is not part of the game, its parts' terms are still open (#197), and
      // every file outside assets/ must be one the cache rules list (check-update).
      closeBundle() { if (cloud && command === 'build') rmSync(join(outDir, 'roro-rig-preview'), { recursive: true, force: true }); },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: manifest });
        // Keep the prepared app icons in both builds for a future installation manifest.
        for (const name of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
          this.emitFile({ type: 'asset', name, source: readFileSync(new URL(`./art/app/${name}`, import.meta.url)) });
        }
      },
      configureServer(server) {
        server.middlewares.use('/version.json', (_req, res) => { res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(manifest); });
        server.middlewares.use(GAME_SCRIPT_DEV_URL, (_req, res) => { res.setHeader('Content-Type', 'text/javascript'); res.setHeader('Cache-Control', 'no-store'); res.end(gameSource()); });
      },
      resolveId(id) {
        if (id === 'virtual:game-art') return '\0game-art';
        // #67 B-2: the game script joined from src/game/ (src/game-source.mjs). As a module for the cloud build,
        // as the URL of a classic script for the device build.
        if (id === 'virtual:game-script') return '\0game-script';
        if (id === 'virtual:game-script-url') return '\0game-script-url';
      },
      load(id) {
        if (id === '\0game-script' || id === '\0game-script-url') for (const u of gameParts()) this.addWatchFile(fileURLToPath(u));
        if (id === '\0game-script') return gameSource();
        if (id === '\0game-script-url') {
          if (command !== 'build') return `export default ${JSON.stringify(GAME_SCRIPT_DEV_URL)};`;
          const ref = this.emitFile({ type: 'asset', name: 'game.js', source: gameSource() });
          return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
        }
        if (id !== '\0game-art') return null;
        const manifest = JSON.parse(read('./src/art-map.json'));
        const entries = Object.entries(manifest);
        return entries.map(([, file], i) => `import a${i} from ${JSON.stringify('/art/' + file + '?url')};`).join('\n') +
          '\nexport const art = {' + entries.map(([name], i) => `${JSON.stringify(name)}:a${i}`).join(',') + '};';
      },
      transformIndexHtml: { order: 'pre', handler() {
        const shell = read('./src/shell.html').replace('<style>/*__CSS__*/</style>', '').replace('<script>/*__JS__*/</script>', '');
        if (!cloud) return shell.replace('<script>/*__ART__*/</script>', '<script type="module" src="/src/vite-device.js"></script>');
        const start = read('./src/cloud-start.html');
        const conflict = read('./src/cloud-conflict.html');
        const account = read('./src/cloud-account.html');
        const banner = '<div id="link-banner" hidden><button type="button" id="link-banner-go">계정을 연결하면 기기를 바꿔도 진행이 이어지고 랭킹에도 오릅니다. 연결 선물: 별 구슬 1,000개</button><button type="button" id="link-banner-close" aria-label="계정 연결 안내 닫기">×</button></div>';
        // #263: the test tools (shown only on ?test pages, which this build does not have) are left out of the markup.
        const tools = /\n *<section class="settings-section" id="settings-test-tools"[\s\S]*?<\/section>/;
        if (shell.split('id="settings-test-tools"').length !== 2 || !tools.test(shell)) throw new Error('settings test tools markup not found');
        return shell
          .replace(tools, '')
          .replace('<div id="battle-scene">', '<div id="battle-scene">' + banner)
          .replace('<!--__SETTINGS_ACCOUNT__-->', account)
          .replace('<span id="lv-text">Lv.1</span></div>', '<span id="lv-text">Lv.1</span></div><button type="button" id="cloud-state" aria-label="클라우드 저장 상태">클라우드 연결 중</button>')
          .replace('<script>/*__ART__*/</script>', start + conflict + '<script type="module" src="/src/vite-main.js"></script>');
      }},
      transform(code, id) {
        // Only the cloud build strips the test entry points; the device build keeps ?test and __gs for checks.
        if (command !== 'build' || !cloud || id !== '\0game-script') return null;
        const flag = 'const TEST_MODE = /[?&]test(=|&|$)/.test(location.search);';
        const begin = 'window.__gs = {';
        const end = '\n\n\nfunction initializeStoredGame()';
        if (code.split(flag).length !== 2 || code.split(begin).length !== 2 || code.split(end).length !== 2) throw new Error('production game markers are missing or ambiguous');
        const [before, rest] = code.replace(flag, 'const TEST_MODE = false;').split(begin);
        return before + end + rest.split(end)[1];
      }
    }],
    // The device build stays unminified so checks can read and probe the game source.
    build: { assetsInlineLimit: 0, minify: cloud }
  };
});
