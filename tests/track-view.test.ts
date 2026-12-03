import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserOf, deviceOf, referrerHost, shouldTrack, trackView, viewInfo, viewPath } from '../src/lib/analytics/track-view.ts';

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
  await trackView({ url: 'https://x.supabase.co', key: 'anon' }, '/en/', undefined, ok);
  assert.equal(calls[0].url, 'https://x.supabase.co/rest/v1/rpc/track_view');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { p_path: '/en/' });

  const fail = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  await assert.doesNotReject(trackView({ url: 'https://x.supabase.co', key: 'anon' }, '/', undefined, fail));
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';

test('viewInfo: dominio de origen, dispositivo, navegador e idioma', () => {
  assert.equal(referrerHost('https://www.google.com/search?q=cloak', 'cloakstudios.app'), 'google.com');
  assert.equal(referrerHost('https://cloakstudios.app/privacidad/', 'cloakstudios.app'), '');
  assert.equal(referrerHost('', 'cloakstudios.app'), '');
  assert.equal(referrerHost('android-app://com.instagram.android', 'cloakstudios.app'), '');
  assert.equal(deviceOf(IPHONE), 'movil');
  assert.equal(deviceOf(CHROME_ANDROID), 'movil');
  assert.equal(deviceOf(IPAD, 5), 'tablet');
  assert.equal(deviceOf(IPAD, 0), 'escritorio');
  assert.equal(deviceOf(EDGE), 'escritorio');
  assert.equal(browserOf(IPHONE), 'safari');
  assert.equal(browserOf(EDGE), 'edge');
  assert.equal(browserOf(CHROME_ANDROID), 'chrome');
  assert.deepEqual(viewInfo({ referrer: 'https://t.co/abc', host: 'cloakstudios.app', userAgent: IPHONE, language: 'es-ES' }),
    { referrer: 't.co', device: 'movil', browser: 'safari', lang: 'es' });
});

test('trackView envía los datos agregados y, si la app aún no los admite, cuenta solo la visita', async () => {
  const info = viewInfo({ referrer: '', host: 'cloakstudios.app', userAgent: EDGE, language: 'en' });
  const bodies: Record<string, string>[] = [];
  const old = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return new Response(null, { status: bodies.length === 1 ? 404 : 204 });
  }) as unknown as typeof fetch;
  await trackView({ url: 'https://x.supabase.co', key: 'anon' }, '/', info, old);
  assert.deepEqual(bodies, [{ p_path: '/', p_referrer: '', p_device: 'escritorio', p_browser: 'edge', p_lang: 'en' }, { p_path: '/' }]);
});
