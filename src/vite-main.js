import './game.css';
import './cloud-start.css';
import './sfx.js'; // #74: window.Sfx, before game.js
import { createClient } from '@supabase/supabase-js';
import { createCloudSync, sameJson } from './cloud-sync.mjs';
import { holdTabLock } from './tab-lock.js';
import { CloudEmail } from './cloud-email.mjs';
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

window.__saveMigrations = saveMigrations;
window.__ART = art;
window.__HERO_ANIM = { roro:roroAnimation };
Object.assign(window, rules); // game.js reads the shared rules as globals, same as the packed build
Object.assign(window, gameData); // #67 B-2: balance tables the game script reads as globals
Object.assign(window, summon, enhance, idle, battleReward, targeting, strategy); // GS-060: pure domain functions the game script calls
window.__APP_VERSION = __APP_VERSION__; // #37: from package.json
// #243: turn on only after the events migration and matching save function are deployed.
window.__FUNNEL_EVENTS_V2 = import.meta.env.VITE_FUNNEL_EVENTS_V2 === 'true';
window.__CLOUD_CONFIG = { url: __SUPABASE_URL__, key: __SUPABASE_PUBLISHABLE_KEY__ };
// __TEST_SDK__ is only true in check builds (GAME_TEST_SDK=1); real builds drop this branch.
window.SupabaseSDK = (__TEST_SDK__ && window.__fakeSDK) || { createClient };
window.createCloudSync = createCloudSync;
window.sameJson = sameJson;
window.CloudEmail = CloudEmail;
(async () => {
  await holdTabLock();
  await import('./cloud-runtime.js');
  await import('./cloud-start.js');
  await import('virtual:game-script');
})().catch(() => { document.getElementById('cloud-start-status').textContent = '게임을 불러오지 못했습니다. 새로고침해 주세요.'; });
