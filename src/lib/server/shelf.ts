/** The install shelf: one R2 object per app, keyed by bundle id; newest upload wins. */

export const DEFAULT_TTL_MS = 48 * 3600 * 1000;
const MAX_RETAIN_MS = 400 * 24 * 3600 * 1000; // Ad Hoc profiles last at most a year

export type Entry = {
	bundle: string;
	version: string;
	build: string;
	title: string;
	added: number;
	expires: number;
	token: string;
};

type Bucket = Pick<R2Bucket, 'put' | 'get' | 'head' | 'delete' | 'list'>;

const BUNDLE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/;
export const validBundle = (b: string) => BUNDLE.test(b);
const key = (bundle: string) => `builds/${bundle}`;

function toEntry(bundle: string, m: Record<string, string> | undefined): Entry | null {
	if (!m?.token) return null;
	return {
		bundle,
		version: m.version ?? '',
		build: m.build ?? '',
		title: m.title || bundle,
		added: Number(m.added),
		expires: Number(m.expires),
		token: m.token
	};
}

export type Upload = {
	bundle: string;
	version: string;
	build: string;
	title: string;
	expires?: number;
};

export async function publish(
	bucket: Bucket,
	meta: Upload,
	body: ReadableStream | ArrayBuffer,
	now = Date.now()
): Promise<Entry> {
	if (!validBundle(meta.bundle)) throw new RangeError('invalid bundle identifier');
	const expires = meta.expires ?? now + DEFAULT_TTL_MS;
	if (!Number.isFinite(expires) || expires <= now || expires > now + MAX_RETAIN_MS)
		throw new RangeError('expiry must be a future time within 400 days');
	const token = [...crypto.getRandomValues(new Uint8Array(16))]
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
	const entry: Entry = { ...meta, title: meta.title || meta.bundle, added: now, expires, token };
	const { bundle: _b, ...stored } = entry;
	await bucket.put(key(meta.bundle), body, {
		httpMetadata: { contentType: 'application/octet-stream' },
		customMetadata: Object.fromEntries(Object.entries(stored).map(([k, v]) => [k, String(v)]))
	});
	return entry;
}

/** Live entries, newest first; expired ones are deleted on the way. */
export async function list(bucket: Bucket, now = Date.now()): Promise<Entry[]> {
	const found: Entry[] = [];
	let cursor: string | undefined;
	do {
		const page = await bucket.list({ prefix: 'builds/', cursor, include: ['customMetadata'] });
		for (const o of page.objects) {
			const e = toEntry(o.key.slice('builds/'.length), o.customMetadata);
			if (!e) continue;
			if (now >= e.expires) await bucket.delete(o.key);
			else found.push(e);
		}
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor);
	return found.sort((a, b) => b.added - a.added);
}

/** The entry for a file link, only while live and only with the current build's token. */
export async function lookup(bucket: Bucket, bundle: string, token: string, now = Date.now()) {
	if (!validBundle(bundle)) return null;
	const head = await bucket.head(key(bundle));
	const e = head && toEntry(bundle, head.customMetadata);
	return e && e.token === token && now < e.expires ? e : null;
}

export const ipa = (bucket: Bucket, bundle: string) => bucket.get(key(bundle));

export async function withdraw(bucket: Bucket, bundle: string) {
	if (!validBundle(bundle)) throw new RangeError('invalid bundle identifier');
	await bucket.delete(key(bundle));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** itms-services manifest; iOS ignores manifest URLs with a query string, so links are plain paths. */
export function manifest(e: Entry, origin: string) {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${esc(fileUrl(e, origin, 'app.ipa'))}</string></dict></array>
<key>metadata</key><dict><key>bundle-identifier</key><string>${esc(e.bundle)}</string><key>bundle-version</key><string>${esc(e.version)}</string><key>kind</key><string>software</string><key>title</key><string>${esc(e.title)}</string></dict>
</dict></array></dict></plist>
`;
}

export const fileUrl = (e: Entry, origin: string, name: 'app.ipa' | 'manifest.plist') =>
	`${origin}/b/${e.bundle}/${e.token}/${name}`;

export const installLink = (e: Entry, origin: string) =>
	`itms-services://?action=download-manifest&url=${fileUrl(e, origin, 'manifest.plist')}`;
