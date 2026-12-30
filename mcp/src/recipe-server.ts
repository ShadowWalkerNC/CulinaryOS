import 'dotenv/config';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { callRecipe, recipeTools } from './recipe-preview.js';

const server = new Server({ name: 'RecipeOS', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: recipeTools }));
server.setRequestHandler(CallToolRequestSchema, async ({params}, extra) => {
  try {
    return await callRecipe(params.name, params.arguments ?? {}, extra.signal);
  } catch {
    return { isError: true, content: [{ type: 'text', text: 'Recipe preview failed. Check the grant, site and inputs.' }] };
  }
});
await server.connect(new StdioServerTransport());
