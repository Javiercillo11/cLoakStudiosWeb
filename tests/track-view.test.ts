import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldTrack, trackView, viewPath } from '../src/lib/analytics/track-view.ts';

test('viewPath quita la base del sitio, la query y el hash', () => {
  assert.equal(viewPath('/cLoakStudiosWeb/en/', '/cLoakStudiosWeb'), '/en/');
  assert.equal(viewPath('/cLoakStudiosWeb', '/cLoakStudiosWeb/'), '/');
  assert.equal(viewPath('/servicios?x=1#a', '/'), '/servicios');
  assert.equal(viewPath('', '/'), '/');
  assert.equal(viewPath(`/${'a'.repeat(300)}`).length, 200);
});

test('shouldTrack respeta desarrollo, bots y Do Not Track', () => {
  assert.equal(shouldTrack({ dev: false }), true);
  assert.equal(shouldTrack({ dev: true }), false);
  assert.equal(shouldTrack({ dev: false, webdriver: true }), false);
  assert.equal(shouldTrack({ dev: false, doNotTrack: '1' }), false);
});

test('trackView llama a rpc/track_view y nunca lanza', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const ok = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  await trackView({ url: 'https://x.supabase.co', key: 'anon' }, '/en/', ok);
  assert.equal(calls[0].url, 'https://x.supabase.co/rest/v1/rpc/track_view');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { p_path: '/en/' });

  const fail = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  await assert.doesNotReject(trackView({ url: 'https://x.supabase.co', key: 'anon' }, '/', fail));
});
