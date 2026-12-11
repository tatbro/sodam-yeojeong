import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

const store = getStore('sodam-yeojeong');

const initial = {
  interval: 30,
  participants: [],
  groups: [],
  running: false,
  endsAt: null,
  revision: 1,
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

async function read() {
  const saved = await store.get('state', { type: 'json' });
  return saved ? { ...initial, ...saved } : { ...initial };
}

async function write(s) {
  s.revision = (s.revision || 0) + 1;
  await store.setJSON('state', s);
  return s;
}

function tokenFor(password) {
  return crypto
    .createHmac('sha256', process.env.ADMIN_PASSWORD || '')
    .update(String(password) + '|sodam-admin')
    .digest('hex');
}

function authorized(req) {
  const secret = process.env.ADMIN_PASSWORD || '';
  if (!secret) return false;
  const h = req.headers.get('authorization') || '';
  const got = h.replace(/^Bearer\s+/i, '').trim();
  const expected = tokenFor(secret);
  if (!got || got.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeGroups(names) {
  const mixed = shuffle(names);
  const groups = [];
  for (let i = 0; i < mixed.length; i += 4) {
    groups.push({
      name: `${groups.length + 1}ë² íì´ë¸`,
      members: mixed.slice(i, i + 4),
    });
  }
  return groups;
}

export default async (req) => {
  try {
    const url = new URL(req.url);
    const routeParam = url.searchParams.get('route');
    const path = routeParam
      ? '/' + routeParam.replace(/^\/+/, '')
      : url.pathname.replace(/^\/\.netlify\/functions\/api/, '').replace(/^\/api/, '') || '/';

    if (path === '/state' && req.method === 'GET') {
      let s = await read();
      if (s.running && s.endsAt && Date.now() >= s.endsAt && s.participants.length > 0) {
        s.groups = makeGroups(s.participants);
        s.endsAt = Date.now() + s.interval * 60000;
        s = await write(s);
      }
      return json(s);
    }

    if (path === '/login' && req.method === 'POST') {
      if (!process.env.ADMIN_PASSWORD) {
        return json(
          { error: 'Netlify íê²½ë³ì ADMIN_PASSWORDë¥¼ ë¨¼ì  ì¤ì í´ ì£¼ì¸ì.' },
          503
        );
      }
      const body = await req.json().catch(() => ({}));
      const password = String(body.password || '');
      const a = Buffer.from(password);
      const b = Buffer.from(process.env.ADMIN_PASSWORD);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return json({ error: 'ë¹ë°ë²í¸ê° ì¬ë°ë¥´ì§ ììµëë¤.' }, 401);
      }
      return json({ token: tokenFor(password) });
    }

    if (!authorized(req)) {
      return json(
        { error: 'ì´ìì ì¸ì¦ì´ íìí©ëë¤. ë¤ì ë¡ê·¸ì¸í´ ì£¼ì¸ì.' },
        401
      );
    }

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    let s = await read();

    if (path === '/interval') {
      const n = Number(body.interval);
      if (!Number.isInteger(n) || n < 1 || n > 600) {
        return json({ error: 'ê°ê²©ì 1~600ë¶ ì¬ì´ë¡ ìë ¥í´ ì£¼ì¸ì.' }, 400);
      }
      s.interval = n;
      if (s.running) {
        s.endsAt = Date.now() + n * 60000;
      }
    } else if (path === '/start') {
      if (!s.participants.length) {
        return json({ error: 'ë¨¼ì  ì°¸ìì ì´ë¦ì ì¶ê°í´ ì£¼ì¸ì.' }, 400);
      }
      if (!s.groups.length) {
        s.groups = makeGroups(s.participants);
      }
      s.running = true;
      s.endsAt = Date.now() + s.interval * 60000;
    } else if (path === '/participant/add') {
      const name = String(body.name || '').trim().slice(0, 40);
      if (!name) {
        return json({ error: 'ì°¸ìì ì´ë¦ì ìë ¥í´ ì£¼ì¸ì.' }, 400);
      }
      if (s.participants.includes(name)) {
        return json({ error: 'ì´ë¯¸ ë±ë¡ë ì´ë¦ìëë¤.' }, 400);
      }
      s.participants.push(name);
    } else if (path === '/participant/remove') {
      const idx = Number(body.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= s.participants.length) {
        return json({ error: 'ì­ì í  ì°¸ììë¥¼ ì°¾ì ì ììµëë¤.' }, 400);
      }
      s.participants.splice(idx, 1);
    } else if (path === '/participants/clear') {
      s.participants = [];
      s.groups = [];
      s.running = false;
      s.endsAt = null;
    } else if (path === '/shuffle') {
      if (!s.participants.length) {
        return json({ error: 'ë¨¼ì  ì°¸ìì ì´ë¦ì ì¶ê°í´ ì£¼ì¸ì.' }, 400);
      }
      s.groups = makeGroups(s.participants);
      s.running = true;
      s.endsAt = Date.now() + s.interval * 60000;
    } else {
      return json({ error: 'ì§ìíì§ ìë ìì²­ìëë¤.' }, 404);
    }

    return json(await write(s));
  } catch (err) {
    return json(
      { error: err?.message || 'ìë² ì²ë¦¬ ì¤ ì¤ë¥ê° ë°ìíìµëë¤.' },
      500
    );
  }
};
