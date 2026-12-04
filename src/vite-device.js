// Device-only build (`vite build --mode device`, per-PR previews and the Playwright checks): no login, no cloud save.
import './game.css';
import './sfx.js'; // #74: window.Sfx, before game.js
import * as rules from './rules.js';
import * as gameData from './game-data.js';
import * as summon from './domain/summon.js';
import * as enhance from './domain/enhance.js';
import * as idle from './domain/idle.js';
import * as battleReward from './domain/battle-reward.js';
import * as targeting from './domain/targeting.js';
import * as strategy from './domain/strategy-challenges.js';
import * as saveMigrations from './save-migrations.js';
import { art } from 'virtual:game-art';
import roroAnimation from '../art/anim/roro/roro.json';
import gameUrl from 'virtual:game-script-url';
import { holdTabLock } from './tab-lock.js';

window.__saveMigrations = saveMigrations;
window.__ART = art;
window.__HERO_ANIM = { roro:roroAnimation };
Object.assign(window, rules); // game.js reads the shared rules as globals
Object.assign(window, gameData); // #67 B-2: balance tables the game script reads as globals
Object.assign(window, summon, enhance, idle, battleReward, targeting, strategy); // GS-060: pure domain functions the game script calls
window.__APP_VERSION = __APP_VERSION__; // #37: from package.json
// game.js runs as a classic script here (as the old single-file build did), so its top-level names such as S
// are page globals the Playwright checks can read. The cloud build imports it as a module instead.
const script = document.createElement('script');
script.src = gameUrl;
holdTabLock().then(() => document.head.append(script));
