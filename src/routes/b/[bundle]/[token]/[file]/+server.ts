import { error } from '@sveltejs/kit';
import { ipa, lookup, manifest } from '$lib/server/shelf';
import type { RequestHandler } from './$types';

/** Manifest and .ipa for one build; the path token changes with every upload. */
export const GET: RequestHandler = async ({ params, platform, url }) => {
	const bucket = platform!.env.BUILDS;
	const entry = await lookup(bucket, params.bundle, params.token);
	if (!entry) error(404, 'no such build');
	const headers = { 'cache-control': 'private, no-store' };
	if (params.file === 'manifest.plist')
		return new Response(manifest(entry, url.origin), {
			headers: { ...headers, 'content-type': 'application/xml' }
		});
	if (params.file !== 'app.ipa') error(404, 'no such file');
	const obj = await ipa(bucket, params.bundle);
	if (!obj) error(404, 'no such build');
	return new Response(obj.body, {
		headers: {
			...headers,
			'content-type': 'application/octet-stream',
			'content-length': String(obj.size)
		}
	});
};
