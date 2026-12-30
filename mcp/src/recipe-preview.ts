import type { Tool } from '@modelcontextprotocol/sdk/types.js';

const positive = { type: 'number', exclusiveMinimum: 0 };
const cents = { type: ['integer', 'null'], minimum: 0 };
const bridges = {
  type: 'object', additionalProperties: false,
  properties: {densityGPerMl: positive, gramsPerEach: positive, mlPerEach: positive},
};
const provenance = {enum: ['proposed', 'observed', 'verified']};
const measurement = {quantity: {type: ['number','null']}, unit: {type: 'string'}};
const pack = {
  type: 'object', additionalProperties: false,
  required: ['id','ingredientId','selected','priceCents','quantity','unit','provenance'],
  properties: {
    id: {type: 'string'}, ingredientId: {type: 'string'}, selected: {type: 'boolean'},
    priceCents: cents, ...measurement, yieldDecimal: {type: ['number','null'], exclusiveMinimum: 0, maximum: 1},
    provenance, bridges,
  },
};
const recipe = {
  type: 'object', additionalProperties: false, required: ['id','output','lines','provenance'],
  properties: {
    id: {type: 'string'}, provenance,
    output: {type: ['object','null'], additionalProperties: false, required: ['quantity','unit','provenance'],
      properties: {...measurement, provenance}},
    lines: {type: 'array', maxItems: 512, items: {
      type: 'object', additionalProperties: false, required: ['key','kind','quantity','unit'],
      properties: {
        key: {type:'string'}, kind: {enum:['ingredient','component','packaging','nonpurchase','marker']},
        refId: {type:'string'}, ...measurement, basis: {enum:['AP','EP','as-served']},
        optional: {type:'boolean'}, bridges,
      },
    }},
  },
};
const preview: Tool = {
  name: 'get_recipe_cost',
  description: 'Preview the supplied book only. Use integer cents and basis points. Unknown amounts must be null. No stored book lookup or writes.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['book','recipeId','serving'],
    properties: {
      book: {type: 'object', additionalProperties: false, required: ['packs','recipes'], properties: {
        packs: {type: 'array', maxItems:128, items:pack},
        recipes: {type:'array', minItems:1, maxItems:48, items:recipe},
        decisions: {type:'object', additionalProperties:{type:'boolean'}, description:'recipeId:lineKey to inclusion decision'},
      }},
      recipeId: {type:'string'},
      serving: {type:'object',additionalProperties:false,required:['quantity','unit'],properties:{quantity:positive,unit:{type:'string'},bridges}},
      targetBps: {type:'integer', minimum:1, maximum:10000, default:3000},
      scenario: {type:'object', additionalProperties:false, properties:{
        fixedPerDayCents:cents, feeBps:{type:['integer','null'],minimum:0,maximum:9999},
        volume:{type:['integer','null'],minimum:1,maximum:1000000}, profitPerDayCents:cents,menuPriceCents:cents,
      }},
    },
  },
};
export const recipeTools: Tool[] = [
  {
    name: 'convert_units',
    description: 'Convert g, kg, oz, lb, ml, l, fl oz, tsp, tbsp, cup, qt, gal or each. Supply a measured bridge across dimensions.',
    inputSchema: {
      type: 'object', additionalProperties: false, required:['amount','from_unit','to_unit'],
      properties: {
        amount: {type:'number',minimum:0}, from_unit:{type:'string'}, to_unit:{type:'string'},
        density_g_per_ml:positive, grams_per_each:positive, ml_per_each:positive,
      },
    },
  },
  preview, {...preview, name:'cost_recipe_preview'},
];

export async function callRecipe(name:string, args:Record<string,unknown>, signal:AbortSignal) {
  const tool = recipeTools.find(t => t.name === name);
  if (!tool || Object.keys(args).some(k => !Object.hasOwn(tool.inputSchema.properties ?? {}, k))) {
    throw new Error('Unknown recipe tool or argument');
  }
  const token = process.env.CULINARY_RECIPE_PREVIEW_TOKEN ?? '';
  const tenant = process.env.CULINARY_RECIPE_TENANT_ID ?? '';
  const url = new URL(process.env.CULINARY_RECIPE_URL ?? '');
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (!/^rcp_[0-9a-f]{64}$/.test(token) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error('Configure a native recipe origin, tenant and scoped preview grant');
  }
  url.pathname = '/v1/kitchenkit/recipes/' + (name === 'convert_units' ? 'convert' : 'cost-preview');
  const body = JSON.stringify({...args, schemaVersion:1});
  if (Buffer.byteLength(body) > 65536) throw new Error('Recipe request exceeds 64 KiB');
  const response = await fetch(url, {
    method:'POST', redirect:'error', signal:AbortSignal.any([signal,AbortSignal.timeout(4000)]),
    headers:{'Content-Type':'application/json', Authorization:'Bearer ' + token,'X-Tenant-Id':tenant}, body,
  });
  if (!response.ok) throw new Error('Recipe API returned HTTP ' + response.status);
  const payload = await response.json() as {ok?:boolean, data?:unknown};
  if (payload?.ok !== true || !payload.data || typeof payload.data !== 'object') throw new Error('Invalid recipe response');
  return {content:[{type:'text' as const, text:JSON.stringify(payload.data)}]};
}
