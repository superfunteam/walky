import type { Store } from './store';
import {
  ApiError,
  body,
  handle,
  json,
  logWalk,
  sameOrigin,
  status,
} from './core';
import { validDay } from '../lib/walky/dates';
import { codeFromInput } from '../lib/walky/invite';
import {
  archiveChallenge,
  challengeFeed,
  claimReward,
  completeChallengeItem,
  createChallenge,
} from './challenges';
import {
  createCouple,
  deleteCouple,
  joinedDevices,
  noteJoin,
  resolve,
  resolveCode,
  rotateCouple,
  signupGate,
  updateCouple,
  type Couple,
  type Env,
  type Scope,
} from './couples';
import {
  deleteTrack,
  exportTracks,
  getTrack,
  listTracks,
  saveTrack,
  TRACK_BODY_LIMIT,
} from './tracks';
export function createApi(root: Store, env: Env, ip = '') {
  return (request: Request) =>
    handle(async () => {
      const url = new URL(request.url);
      const route = url.pathname.replace(
        /^\/\.netlify\/functions\/api/,
        '/api',
      );
      const method = request.method;
      const cookie = (code: string) => ({
        'Set-Cookie': `walky=${encodeURIComponent(code)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${code ? 31536000 : 0}${url.protocol === 'https:' ? '; Secure' : ''}`,
      });
      const session = (scope: Scope = 'owner') =>
        resolve(request, root, scope, env);
      const withDevices = async (couple: Couple) => ({
        ...couple,
        joinedDevices: await joinedDevices(root, couple),
      });
      const pastedCode = async () => {
        const input = await body(request);
        if (typeof input.token !== 'string' || !input.token.trim())
          throw new ApiError(400, 'Paste your Walky link.');
        // Legacy codes are opaque strings, so fall back to the raw text.
        return codeFromInput(input.token) || input.token.trim();
      };
      if (route === '/api/couples' && method === 'POST') {
        sameOrigin(request);
        const input = await body(request);
        // Validate before counting, so typos do not use up the allowance.
        await createCouple(new NullStore(), input);
        await signupGate(root, ip, env);
        const created = await createCouple(root, input);
        return json(
          { couple: await withDevices(created.couple), code: created.code },
          201,
          cookie(created.code),
        );
      }
      if (route === '/api/couple') {
        const { couple } = await session();
        if (method === 'GET')
          return json({ couple: await withDevices(couple) });
        if (method === 'PATCH') {
          sameOrigin(request);
          return json({
            couple: await withDevices(
              await updateCouple(root, couple, await body(request)),
            ),
          });
        }
        if (method === 'DELETE') {
          sameOrigin(request);
          await deleteCouple(root, couple);
          return json({ deleted: true }, 200, cookie(''));
        }
      }
      if (route === '/api/couple/rotate' && method === 'POST') {
        sameOrigin(request);
        const rotated = await rotateCouple(root, (await session()).couple);
        return json(
          { couple: await withDevices(rotated.couple), code: rotated.code },
          200,
          cookie(rotated.code),
        );
      }
      if (route === '/api/couple/export' && method === 'GET') {
        const { couple, store, cfg } = await session();
        return json(
          {
            exportedAt: new Date().toISOString(),
            couple: {
              names: couple.names,
              timezone: couple.timezone,
              createdAt: couple.createdAt,
            },
            walks: (await status(store, cfg)).dates,
            challenges: (await challengeFeed(store, cfg)).challenges,
            mappedWalks: await exportTracks(store),
          },
          200,
          { 'Content-Disposition': 'attachment; filename="walky.json"' },
        );
      }
      if (route === '/api/household/preview' && method === 'POST') {
        sameOrigin(request);
        const found = await resolveCode(await pastedCode(), root, 'owner', env);
        return json({ names: found.couple.names });
      }
      if (route === '/api/signout' && method === 'POST') {
        sameOrigin(request);
        return json({ signedOut: true }, 200, cookie(''));
      }
      if (route === '/api/rewards/next' && method === 'GET') {
        const { store, cfg } = await session('reward');
        return json({
          nextReward: (await challengeFeed(store, cfg)).nextReward,
        });
      }
      if (
        route === '/api/challenges' &&
        (method === 'GET' || method === 'POST')
      ) {
        const { store, cfg } = await session();
        if (method === 'GET') return json(await challengeFeed(store, cfg));
        sameOrigin(request);
        return json(
          await createChallenge(store, cfg, await body(request)),
          201,
        );
      }
      const challengeRoute = route.match(
        /^\/api\/challenges\/([^/]+)(?:\/(claim|items)(?:\/([^/]+))?)?$/,
      );
      if (challengeRoute) {
        const { store, cfg } = await session();
        sameOrigin(request);
        const [, id, action, itemId] = challengeRoute;
        if (!action && method === 'DELETE')
          return json(await archiveChallenge(store, cfg, id));
        if (action === 'claim' && !itemId && method === 'POST')
          return json(await claimReward(store, cfg, id));
        if (
          action === 'items' &&
          itemId &&
          (method === 'POST' || method === 'DELETE')
        )
          return json(
            await completeChallengeItem(
              store,
              cfg,
              id,
              itemId,
              method === 'POST',
            ),
          );
      }
      if (route === '/api/tracks' && (method === 'GET' || method === 'POST')) {
        const { store, cfg } = await session();
        if (method === 'GET') return json(await listTracks(store, cfg));
        sameOrigin(request);
        const saved = await saveTrack(
          store,
          cfg,
          await body(request, TRACK_BODY_LIMIT),
        );
        return json(saved.body, saved.created ? 201 : 200);
      }
      const trackRoute = route.match(/^\/api\/tracks\/([^/]+)$/);
      if (trackRoute && (method === 'GET' || method === 'DELETE')) {
        const { store, cfg } = await session();
        if (method === 'GET') return json(await getTrack(store, trackRoute[1]));
        sameOrigin(request);
        return json(await deleteTrack(store, cfg, trackRoute[1]));
      }
      if (route === '/api/household' && method === 'POST') {
        sameOrigin(request);
        const code = await pastedCode();
        const found = await resolveCode(code, root, 'owner', env);
        await noteJoin(root, found.couple);
        return json(
          { connected: true, names: found.couple.names },
          200,
          cookie(code),
        );
      }
      if (route === '/api/status' && method === 'GET') {
        const { store, cfg } = await session('read');
        return json(await status(store, cfg));
      }
      if (route === '/api/settings' && method === 'GET') {
        const { cfg, couple, keys } = await session();
        return json({
          timezone: cfg.timezone,
          connectionCode: cfg.token,
          ...keys,
          couple: await withDevices(couple),
          ...(couple.legacy
            ? {
                reminders: {
                  hour: 16,
                  timezone: 'America/Chicago',
                  configured: !!(
                    env.CLARK &&
                    env.ANGIE &&
                    (env.TEXBELT || env.TEXTBELT)
                  ),
                },
              }
            : {}),
        });
      }
      if (route === '/api/log' && (method === 'GET' || method === 'POST')) {
        // The private ?key= link is meant to work from anywhere (NFC, voice).
        // A signed-in browser's cookie is not: another site must not be able
        // to log a walk by sending the visitor here.
        if (
          !url.searchParams.get('key') &&
          !request.headers.get('Authorization')
        )
          sameOrigin(request);
        const { store, cfg } = await session('log');
        return json(await logWalk(store, cfg));
      }
      if (
        route === '/api/walks' &&
        (method === 'POST' || method === 'DELETE')
      ) {
        sameOrigin(request);
        const { store, cfg } = await session();
        const input = await body(request);
        if (method === 'POST')
          return json(await logWalk(store, cfg, input.date));
        if (!validDay(input.date))
          throw new ApiError(400, 'Choose a real date.');
        await store.remove(`walk/${input.date}`);
        return json(await status(store, cfg));
      }
      return json({ error: 'Endpoint or method not found.' }, 404);
    });
}

/** Lets sign-up validate its input without writing anything. */
class NullStore implements Store {
  async get() {
    return null;
  }
  async set() {
    return true;
  }
  async remove() {}
  async list() {
    return [];
  }
}
