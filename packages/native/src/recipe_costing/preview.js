'use strict';
const el = id => document.getElementById(id);
const login = el('login'), cost = el('cost'), message = el('message');
const calculate = cost.querySelector('button');
const root = '/v1/kitchenkit/recipes/';
let tenant, grant, book, timer, pending, generation = 0;

function lock(reason) {
  generation++;
  pending?.abort();
  clearTimeout(timer);
  login.reset();
  cost.reset();
  el('recipe').replaceChildren();
  el('issues').replaceChildren();
  el('portion-heading').textContent = 'Per serving';
  el('review').open = false;
  for (const id of ['food','packaging','total','price','source']) el(id).textContent = '';
  tenant = grant = book = undefined;
  cost.hidden = el('lock').hidden = el('results').hidden = calculate.disabled = true;
  login.hidden = false;
  message.textContent = reason;
}
el('lock').onclick = () => lock('Preview locked.');
window.addEventListener('pagehide', () => lock('Sign in to start a new preview.'));

async function post(path, data, token, signal) {
  const headers = {'Content-Type':'application/json'};
  if (token) {
    headers.Authorization = 'Bearer ' + token;
    headers['X-Tenant-Id'] = tenant;
  }
  const res = await fetch(path, {
    method:'POST', credentials:'omit', redirect:'error', headers, body:JSON.stringify(data),
    signal:AbortSignal.any([signal, AbortSignal.timeout(6000)]),
  });
  if (!res.ok) throw new Error(String(res.status));
  const response = await res.json();
  if (!response.ok || !response.data) throw new Error('Invalid response');
  return response.data;
}

async function submit(event, work) {
  event.preventDefault();
  if (pending) return;
  const op = pending = new AbortController();
  const button = event.target.querySelector('button');
  button.disabled = true;
  button.setAttribute('aria-busy','true');
  message.textContent = 'Contacting server…';
  try {
    await work(op.signal);
  } catch (err) {
    if (op.signal.aborted) return;
    if (['401','403'].includes(err.message)) lock('Access denied or expired. Sign in with an owner or manager PIN.');
    else message.textContent = err.message === '429' ? 'Too many requests. Wait a minute and retry.'
      : ['400','413','422'].includes(err.message) ? 'Check the site, book, units and measurements.'
      : 'Server unavailable. Check your connection and retry.';
  } finally {
    button.removeAttribute('aria-busy');
    button.disabled = button === calculate && !book;
    pending = undefined;
  }
}

login.onsubmit = event => submit(event, async signal => {
  const pin = el('pin').value;
  el('pin').value = '';
  const tenantId = el('site').value.trim() || undefined;
  const session = await post('/v1/auth/pin-login', {tenantId, pin}, undefined, signal);
  if (signal.aborted) return;
  if (!session.token || !session.tenantId || (tenantId && tenantId !== session.tenantId)) throw new Error('403');
  tenant = session.tenantId;
  const access = await post(root + 'preview-grant', undefined, session.token, signal);
  if (signal.aborted) return;
  grant = access.token;
  timer = setTimeout(() => lock('Preview expired. Sign in again.'), access.expiresIn * 1000);
  login.hidden = true;
  cost.hidden = el('lock').hidden = false;
  message.textContent = 'Choose a book to preview.';
  el('file').focus();
});

function selectRecipe() {
  el('unit').value = book?.recipes.find(r => r.id === el('recipe').value)?.output?.unit ?? '';
}
el('recipe').onchange = selectRecipe;
cost.oninput = () => {
  generation++;
  pending?.abort();
  el('results').hidden = true;
  message.textContent = 'Calculate to see updated costs.';
};
el('file').onchange = async () => {
  const current = ++generation;
  book = undefined;
  calculate.disabled = true;
  el('recipe').replaceChildren();
  try {
    const file = el('file').files[0];
    if (!file || file.size > 65536) throw new Error();
    const data = JSON.parse(await file.text());
    if (current !== generation) return;
    if (!Array.isArray(data.packs) || !Array.isArray(data.recipes) || !data.recipes.length || data.recipes.length > 48) throw new Error();
    for (const recipe of data.recipes) el('recipe').add(new Option(recipe.id,recipe.id));
    book = data;
    selectRecipe();
    calculate.disabled = false;
    message.textContent = 'Check the serving size and unit.';
  } catch {
    if (current === generation) message.textContent = 'Choose a valid JSON book up to 64 KiB.';
  }
};

cost.onsubmit = event => submit(event, async signal => {
  el('results').hidden = true;
  const data = await post(root + 'cost-preview', {
    schemaVersion:1, book, recipeId:el('recipe').value,
    serving:{quantity:el('quantity').valueAsNumber,unit:el('unit').value},
    targetBps:Math.round(el('target').valueAsNumber * 100),
  }, grant, signal);
  if (signal.aborted) return;
  const p = data.portion;
  const money = n => n == null ? 'Unknown' : '$' + (n / 100).toFixed(2);
  el('food').textContent = money(p.foodCents);
  el('packaging').textContent = money(p.packagingCents);
  el('total').textContent = money(p.totalCents);
  el('price').textContent = money(p.targetPriceCents);
  el('portion-heading').textContent = data.recipeId + ' · Per serving';
  el('source').textContent = 'Input quality · ' + p.provenance;
  el('issues').replaceChildren();
  // Show only the selected recipe and components that contributed to it.
  const batches = new Map(data.batches.map(batch => [batch.id, batch]));
  const components = new Set([data.recipeId]);
  for (const id of components) {
    for (const line of batches.get(id).lines) {
      const source = book.recipes.find(r => r.id === id).lines.find(l => l.key === line.key);
      if (source.kind === 'component') components.add(line.refId);
    }
  }
  for (const batch of data.batches) {
    if (!components.has(batch.id)) continue;
    for (const issue of batch.issues) {
      const line = document.createElement('li');
      line.textContent = batch.id + ' · ' + issue;
      el('issues').append(line);
    }
  }
  const count = el('issues').childElementCount;
  el('review').hidden = count === 0;
  el('review').open = false;
  el('issue-count').textContent = 'Review missing inputs (' + count + ')';
  message.textContent = p.totalCents == null ? 'Incomplete costs. Review the missing measurements or quotes.' : 'Preview calculated.';
  el('results').hidden = false;
  el('results').scrollIntoView({block:'nearest'});
});
