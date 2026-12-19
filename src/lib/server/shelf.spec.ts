import { describe, expect, it } from 'vitest';
import { DEFAULT_TTL_MS, installLink, list, lookup, manifest, publish, withdraw } from './shelf';

function fakeBucket() {
	const store = new Map<string, { body: unknown; customMetadata: Record<string, string> }>();
	return {
		store,
		async put(k: string, body: unknown, o: { customMetadata: Record<string, string> }) {
			store.set(k, { body, customMetadata: o.customMetadata });
		},
		async head(k: string) {
			return store.get(k) ?? null;
		},
		async get(k: string) {
			return store.get(k) ?? null;
		},
		async delete(k: string) {
			store.delete(k);
		},
		async list({ prefix }: { prefix: string }) {
			return {
				truncated: false,
				objects: [...store].filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, ...v }))
			};
		}
	} as never as R2Bucket & { store: typeof store };
}

const meta = { bundle: 'com.example.app', version: '1.2', build: '7', title: 'App' };

describe('shelf', () => {
	it('publishes, replaces by bundle and expires after 48 h', async () => {
		const b = fakeBucket();
		const first = await publish(b, meta, new ArrayBuffer(1), 1000);
		const second = await publish(b, { ...meta, build: '8' }, new ArrayBuffer(1), 2000);
		expect(second.expires).toBe(2000 + DEFAULT_TTL_MS);
		const live = await list(b, 3000);
		expect(live.map((e) => e.build)).toEqual(['8']);
		expect(await lookup(b, meta.bundle, first.token, 3000)).toBeNull();
		expect((await lookup(b, meta.bundle, second.token, 3000))?.build).toBe('8');
		expect(await list(b, second.expires)).toEqual([]);
		expect(b.store.size).toBe(0);
	});

	it('orders newest first and withdraws', async () => {
		const b = fakeBucket();
		await publish(b, { ...meta, bundle: 'a.one' }, new ArrayBuffer(1), 1);
		await publish(b, { ...meta, bundle: 'b.two' }, new ArrayBuffer(1), 2);
		expect((await list(b, 3)).map((e) => e.bundle)).toEqual(['b.two', 'a.one']);
		await withdraw(b, 'b.two');
		expect((await list(b, 3)).map((e) => e.bundle)).toEqual(['a.one']);
	});

	it('rejects bad bundles and expiries', async () => {
		const b = fakeBucket();
		await expect(publish(b, { ...meta, bundle: '../x' }, new ArrayBuffer(1))).rejects.toThrow();
		await expect(publish(b, { ...meta, expires: 5 }, new ArrayBuffer(1), 10)).rejects.toThrow();
		expect(await lookup(b, '../x', 't')).toBeNull();
	});

	it('builds query-free manifest links and escapes the title', async () => {
		const b = fakeBucket();
		const e = await publish(b, { ...meta, title: 'A & <B>' }, new ArrayBuffer(1), 1);
		const m = manifest(e, 'https://h');
		expect(m).toContain(`https://h/b/com.example.app/${e.token}/app.ipa`);
		expect(m).toContain('A &#38; &#60;B&#62;');
		expect(installLink(e, 'https://h')).toBe(
			`itms-services://?action=download-manifest&url=https://h/b/com.example.app/${e.token}/manifest.plist`
		);
	});
});
