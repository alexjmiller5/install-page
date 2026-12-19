<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { IconDownload } from '@tabler/icons-svelte';

	let { data } = $props();
	const until = (ms: number) =>
		new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<Seo title="Install" description="Signed iPhone builds ready to install" />

<main class="mx-auto flex max-w-md flex-col gap-4 px-4 py-10">
	<h1 class="text-2xl font-semibold">Install</h1>
	{#each data.builds as b (b.bundle)}
		<Card.Root>
			<Card.Header>
				<Card.Title>{b.title} {b.version}{b.build ? ` (${b.build})` : ''}</Card.Title>
				<Card.Description>Available until {until(b.expires)}</Card.Description>
			</Card.Header>
			<Card.Content>
				<Button href={b.install} size="lg" class="w-full"><IconDownload /> Install</Button>
			</Card.Content>
		</Card.Root>
	{:else}
		<p class="text-muted-foreground">Nothing to install right now.</p>
	{/each}
</main>
