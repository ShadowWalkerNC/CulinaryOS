import { Command } from 'commander';
import { open } from 'node:fs/promises';

export const recipePreviewCommand = new Command('recipe-preview')
  .description('Preview a version 1 recipe cost request with a scoped native grant')
  .argument('<request.json>', 'JSON request containing book, recipeId and serving')
  .action(async (file: string) => {
    const token = process.env.CULINARY_RECIPE_PREVIEW_TOKEN ?? '';
    const tenant = process.env.CULINARY_RECIPE_TENANT_ID ?? '';
    const url = new URL(process.env.CULINARY_RECIPE_URL ?? '');
    const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
    if (!/^rcp_[0-9a-f]{64}$/.test(token) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || !(url.protocol === 'https:' || (loopback && url.protocol === 'http:'))) {
      throw new Error('Configure the native recipe origin, tenant and scoped preview grant');
    }
    const handle = await open(file, 'r');
    let body: Buffer;
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 65536) throw new Error('Choose a request file up to 64 KiB');
      body = await handle.readFile();
    } finally {
      await handle.close();
    }
    const res = await fetch(new URL('/v1/kitchenkit/recipes/cost-preview', url), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Tenant-Id': tenant },
      body: body.toString('utf8'),
    });
    if (!res.ok) throw new Error('Recipe preview returned HTTP ' + res.status);
    const result = await res.json() as {ok?: boolean, data?: unknown};
    if (result.ok !== true || !result.data) throw new Error('Invalid recipe response');
    console.log(JSON.stringify(result.data, null, 2));
  });
