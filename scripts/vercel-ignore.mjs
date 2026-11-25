#!/usr/bin/env node
// Vercel "Ignored Build Step" (vercel.json ignoreCommand). Exit 0 skips the build, exit 1 builds.
// Production builds only the release commit the release workflow pushes after deploying the server, so the
// client never goes out ahead of its server or without a version bump (#55, DEPLOY.md). Previews always build.
// Escape hatch: set GAME_DEPLOY_ANY_COMMIT=1 in the Vercel project to build every main commit again.
const { VERCEL_ENV, VERCEL_GIT_COMMIT_MESSAGE = '', GAME_DEPLOY_ANY_COMMIT } = process.env;
const release = VERCEL_GIT_COMMIT_MESSAGE.startsWith('release: v');
if (VERCEL_ENV === 'production' && !release && GAME_DEPLOY_ANY_COMMIT !== '1') {
  console.log('skip: production deploys only "release: v..." commits from the release workflow');
  process.exit(0);
}
console.log(`build: ${VERCEL_ENV || 'local'}${release ? ' release' : ''}`);
process.exit(1);
