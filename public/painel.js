/* UltraVision - painel administrativo (admin + paineis de revendedor) */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  session: null,
  data: null,
  credits: null,
  tab: 'overview',
  search: ''
};

const TITLES = {
  overview: ['Visão geral', 'Resumo dos clientes, créditos e acessos do seu painel.'],
  clients: ['Clientes', 'Crie, renove e controle o acesso de cada cliente.'],
  panels: ['Painéis', 'Aprove cadastros e gerencie créditos dos revendedores.'],
  credits: ['Créditos', 'Compre créditos via Pix para criar e renovar clientes.'],
  sessions: ['Conexões', 'Sessões ativas agora. Limite de 2 acessos por cliente, 1 por IP.'],
  account: ['Minha conta', 'Dados de acesso e segurança do seu painel.']
};

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3600);
}

async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    location.replace('/painel');
    throw new Error('Sessão expirada');
  }
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

async function getMe() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = await res.json();
    return data.session || null;
  } catch {
    return null;
  }
}

async function logout() {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {
    /* sai localmente mesmo assim */
  }
  location.replace('/entrar');
}

function randomPassword(length = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return [...values].map((value) => chars[value % chars.length]).join('');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copiado para a área de transferência');
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('Copiado para a área de transferência');
    } catch {
      toast('Não foi possível copiar');
    }
    area.remove();
  }
}

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');
const fmtMoney = (cents) =>
  (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function uaLabel(ua) {
  const text = String(ua || '');
  if (/android/i.test(text)) return 'Android';
  if (/iphone|ipad|ipod/i.test(text)) return 'iOS';
  if (/windows/i.test(text)) return 'Windows';
  if (/mac os|macintosh/i.test(text)) return 'Mac';
  if (/linux/i.test(text)) return 'Linux';
  return text ? 'Navegador' : 'Desconhecido';
}

function monthOptions(selected = 1) {
  return Array.from({ length: 12 }, (_, index) => index + 1)
    .map(
      (n) =>
        `<option value="${n}" ${n === selected ? 'selected' : ''}>${n} ${n === 1 ? 'mês' : 'meses'} · ${
          n * 30
        } dias</option>`
    )
    .join('');
}

function showModal(html) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-back">${html}</div>`;
  const back = root.querySelector('.modal-back');
  const close = () => {
    root.innerHTML = '';
  };
  back.addEventListener('click', (event) => {
    if (event.target === back) close();
  });
  root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));
  return { root, close };
}

function bindGenAll() {
  $$('#modal-root [data-gen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = btn.closest('.copy-row')?.querySelector('input');
      if (input) input.value = randomPassword(10);
    });
  });
}

function openForm({ title, sub = '', fields = '', submitLabel = 'Salvar', danger = false, onSubmit }) {
  const { root, close } = showModal(`<form class="modal-card" id="modal-form" novalidate>
    <h2>${esc(title)}</h2>
    ${sub ? `<p>${esc(sub)}</p>` : ''}
    ${fields}
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-close>Cancelar</button>
      <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(submitLabel)}</button>
    </div>
  </form>`);
  const form = root.querySelector('#modal-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled || submit.dataset.busy) return;
    const data = Object.fromEntries(new FormData(form).entries());
    submit.dataset.busy = '1';
    submit.disabled = true;
    try {
      const after = await onSubmit(data, form, close);
      close();
      if (typeof after === 'function') after();
    } catch (err) {
      toast(err.message || 'Não foi possível salvar');
      submit.disabled = false;
      delete submit.dataset.busy;
    }
  });
  const first = form.querySelector('input:not([readonly]):not([type="checkbox"]), select');
  first?.focus();
  return { form, close };
}

/* ── render ───────────────────────────────────────────────────────────── */

function statCard(label, value, hint) {
  return `<article class="stat"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(
    hint
  )}</small></article>`;
}

function clientActions(client) {
  return `<div class="row-actions">
    <button class="btn accent" data-act="renew" data-id="${client.id}" title="Adicionar meses de acesso">Renovar</button>
    <button class="btn ghost" data-act="adult" data-id="${client.id}" title="Alternar acesso ao conteúdo adulto">${
      client.adult ? 'Tirar 18+' : 'Liberar 18+'
    }</button>
    <button class="btn ghost" data-act="block" data-id="${client.id}">${
      client.enabled ? 'Bloquear' : 'Liberar'
    }</button>
    <button class="btn ghost" data-act="access" data-id="${client.id}">Acesso</button>
    <button class="btn danger" data-act="delete" data-id="${client.id}">Excluir</button>
  </div>`;
}

function expiryCell(client) {
  if (!client.expiresAt) return '<span class="dim">sem prazo</span>';
  const date = fmtDate(client.expiresAt);
  if (client.expired) return `<span class="badge bad">expirado</span><br><small class="dim">${date}</small>`;
  return `<b>${client.daysLeft} ${client.daysLeft === 1 ? 'dia' : 'dias'}</b><br><small class="dim">${date}</small>`;
}

function clientRow(client, admin) {
  const who = `<b>${esc(client.username)}</b><br><small class="dim">${esc(client.label || '—')}${
    admin && client.panelEmail ? ` · ${esc(client.panelEmail)}` : ''
  }</small>`;
  const adult = client.adult
    ? '<span class="badge adult">18+ liberado</span>'
    : '<span class="badge safe">sem adulto</span>';
  const status = !client.enabled
    ? '<span class="badge bad">bloqueado</span>'
    : client.expired
      ? '<span class="badge warn">expirado</span>'
      : '<span class="badge ok">ativo</span>';
  const online = client.online
    ? `<span class="badge ok">${client.online} online</span>`
    : '<span class="dim">—</span>';
  return `<tr>
    <td>${who}</td>
    <td>${adult}</td>
    <td>${status}</td>
    <td>${expiryCell(client)}</td>
    <td>${online}</td>
    <td>${clientActions(client)}</td>
  </tr>`;
}

function clientsTable() {
  const data = state.data;
  if (!data) return '';
  const query = state.search.trim().toLowerCase();
  const list = data.clients.filter(
    (client) =>
      !query ||
      [client.username, client.label, client.panelEmail]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query)
  );
  if (!list.length) {
    return `<div class="empty">${
      query
        ? 'Nenhum cliente encontrado para essa busca.'
        : 'Nenhum cliente ainda. Use "Novo cliente" para criar o primeiro acesso.'
    }</div>`;
  }
  const admin = data.role === 'admin';
  return `<table>
    <thead><tr><th>Cliente</th><th>Adulto</th><th>Status</th><th>Expira</th><th>Online</th><th>Ações</th></tr></thead>
    <tbody>${list.map((client) => clientRow(client, admin)).join('')}</tbody>
  </table>`;
}

function renderOverview() {
  const el = $('#tab-overview');
  if (!el || !state.data) return;
  const data = state.data;
  const admin = data.role === 'admin';
  const stats = data.stats;
  const cards = admin
    ? [
        ['Painéis', stats.panels, 'revendedores cadastrados'],
        ['Aguardando aprovação', stats.pending, 'cadastros para liberar'],
        ['Clientes ativos', stats.active, `de ${stats.clients} clientes`],
        ['Online agora', stats.online, 'conexões ativas']
      ]
    : [
        ['Créditos', stats.credits, '1 crédito = 30 dias'],
        ['Clientes ativos', stats.active, `de ${stats.clients} clientes`],
        ['Expirados', stats.expired, 'precisam renovar'],
        ['Online agora', stats.online, 'limite de 2 por cliente']
      ];
  const recent = data.clients
    .slice()
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 6);

  el.innerHTML = `
    <div class="stat-grid">${cards.map(([label, value, hint]) => statCard(label, value, hint)).join('')}</div>

    <div class="panel-card">
      <div class="card-head">
        <div><h2>Últimos clientes</h2><p>Os acessos criados mais recentemente.</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ghost" data-goto="clients">Ver todos</button>
          ${admin ? '' : '<button class="btn accent" data-goto="credits">Comprar créditos</button>'}
          <button class="btn primary" data-act="new-client">Novo cliente</button>
          ${admin ? '<button class="btn accent" data-act="new-panel">Novo painel</button>' : ''}
        </div>
      </div>
      <div class="table-wrap">
        ${
          recent.length
            ? `<table>
                <thead><tr><th>Cliente</th><th>Adulto</th><th>Status</th><th>Expira</th><th>Online</th><th>Ações</th></tr></thead>
                <tbody>${recent.map((client) => clientRow(client, admin)).join('')}</tbody>
              </table>`
            : '<div class="empty">Nenhum cliente ainda. Crie o primeiro acesso em "Novo cliente".</div>'
        }
      </div>
    </div>

    <div class="panel-card">
      <div class="card-head"><div><h2>Como funciona</h2></div></div>
      <div class="muted" style="font-size:12.5px;line-height:1.8">
        • Cada cliente criado ou renovado consome <b>1 crédito por mês (30 dias)</b>.<br>
        • Limite de <b>2 acessos simultâneos</b> por cliente, sendo <b>1 por IP</b>.<br>
        • O cliente entra em <b>/entrar</b> (ou pelo app Android) com o usuário e a senha criados aqui.<br>
        • Use <b>Liberar 18+</b> para permitir a seção Adulto; sem isso ela fica bloqueada no portal e no app.<br>
        ${admin ? '• Ao aprovar um cadastro em <b>Painéis</b>, o revendedor recebe <b>5 créditos grátis</b>. Confirme pedidos de crédito em <b>Créditos</b>.' : '• Compre mais créditos em <b>Créditos</b> via Pix; o saldo é liberado após a confirmação do administrador.'}
      </div>
    </div>
  `;
}

function renderClients() {
  const el = $('#tab-clients');
  if (!el || !state.data) return;
  const data = state.data;
  const count = data.clients.length;
  el.innerHTML = `
    <div class="panel-card">
      <div class="card-head">
        <div><h2>Clientes</h2><p>${count} ${count === 1 ? 'cliente cadastrado' : 'clientes cadastrados'} no seu painel.</p></div>
        <button class="btn primary" data-act="new-client">Novo cliente</button>
      </div>
      <div class="toolbar">
        <input class="input" id="client-search" type="search" placeholder="Buscar por usuário, nome${data.role === 'admin' ? ' ou painel' : ''}..." value="${esc(state.search)}" autocomplete="off">
      </div>
      <div class="table-wrap" id="clients-table">${clientsTable()}</div>
    </div>
  `;
}

function renderPanels() {
  const el = $('#tab-panels');
  if (!el || !state.data) return;
  if (state.data.role !== 'admin') {
    el.innerHTML = '';
    return;
  }
  const panels = state.data.panels || [];
  const pending = panels.filter((panel) => panel.status === 'pending');
  const pendingHtml = pending.length
    ? `<div class="panel-card">
        <div class="card-head"><div><h2>Cadastros aguardando aprovação</h2><p>Ao aprovar, o painel recebe 5 créditos grátis.</p></div></div>
        <div class="pending-list">
          ${pending
            .map(
              (panel) => `<div class="pending-item">
                <div><b>${esc(panel.email)}</b><small>${esc(panel.name || '')} · cadastrado em ${fmtDate(
                  panel.createdAt
                )}</small></div>
                <div class="pending-actions">
                  <button class="btn ghost small" data-act="reject-panel" data-id="${panel.id}">Recusar</button>
                  <button class="btn primary small" data-act="approve-panel" data-id="${panel.id}">Aprovar e liberar 5 créditos</button>
                </div>
              </div>`
            )
            .join('')}
        </div>
      </div>`
    : '';

  const rows = panels.length
    ? panels
        .map((panel) => {
          const status =
            panel.status === 'approved'
              ? '<span class="badge ok">aprovado</span>'
              : panel.status === 'pending'
                ? '<span class="badge warn">pendente</span>'
                : panel.status === 'blocked'
                  ? '<span class="badge bad">bloqueado</span>'
                  : '<span class="badge bad">recusado</span>';
          return `<tr>
            <td><b>${esc(panel.email)}</b><br><small class="dim">${esc(panel.name || '—')}</small></td>
            <td>${status}</td>
            <td><b>${panel.credits}</b></td>
            <td>${panel.active} ativos<br><small class="dim">${panel.clients} no total</small></td>
            <td><small class="dim">${fmtDate(panel.createdAt)}</small></td>
            <td>
              <div class="row-actions">
                <button class="btn accent" data-act="credits" data-id="${panel.id}">Créditos</button>
                ${
                  panel.status === 'blocked'
                    ? `<button class="btn ghost" data-act="panel-unblock" data-id="${panel.id}">Liberar</button>`
                    : `<button class="btn ghost" data-act="panel-block" data-id="${panel.id}">Bloquear</button>`
                }
                <button class="btn ghost" data-act="panel-password" data-id="${panel.id}">Senha</button>
              </div>
            </td>
          </tr>`;
        })
        .join('')
    : '';

  el.innerHTML = `
    ${pendingHtml}
    <div class="panel-card">
      <div class="card-head">
        <div><h2>Painéis de revendedor</h2><p>Cada painel começa com 5 créditos grátis após aprovação. 1 crédito = 1 mês para um cliente.</p></div>
        <button class="btn primary" data-act="new-panel">Novo painel</button>
      </div>
      <div class="table-wrap">
        ${
          panels.length
            ? `<table>
                <thead><tr><th>Painel</th><th>Status</th><th>Créditos</th><th>Clientes</th><th>Criado</th><th>Ações</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>`
            : '<div class="empty">Nenhum painel cadastrado ainda. Divulgue /cadastro para novos revendedores ou crie um em "Novo painel".</div>'
        }
      </div>
    </div>
  `;
}

function renderSessions() {
  const el = $('#tab-sessions');
  if (!el || !state.data) return;
  const list = state.data.sessions || [];
  el.innerHTML = `
    <div class="panel-card">
      <div class="card-head">
        <div><h2>Conexões</h2><p>Sessões de clientes nas últimas 24h. Cada cliente pode ter 2 acessos simultâneos, 1 por IP.</p></div>
      </div>
      <div class="table-wrap">
        ${
          list.length
            ? `<table>
                <thead><tr><th>Cliente</th><th>IP</th><th>Dispositivo</th><th>Entrou</th><th>Último acesso</th><th>Status</th><th>Ação</th></tr></thead>
                <tbody>${list
                  .map(
                    (entry) => `<tr>
                      <td><b>${esc(entry.username)}</b><br><small class="dim">${esc(entry.label || '—')}</small></td>
                      <td class="mono">${esc(entry.ip)}</td>
                      <td>${esc(uaLabel(entry.ua))}</td>
                      <td><small class="dim">${fmtDateTime(entry.createdAt)}</small></td>
                      <td><small class="dim">${fmtDateTime(entry.lastSeen)}</small></td>
                      <td>${
                        entry.online ? '<span class="badge ok">online</span>' : '<span class="badge warn">inativa</span>'
                      }</td>
                      <td><button class="btn danger small" data-act="kick" data-id="${entry.sid}">Encerrar</button></td>
                    </tr>`
                  )
                  .join('')}</tbody>
              </table>`
            : '<div class="empty">Nenhuma sessão de cliente registrada ainda.</div>'
        }
      </div>
    </div>
  `;
}

function renderAccount() {
  const el = $('#tab-account');
  if (!el || !state.data || !state.session) return;
  const session = state.session;
  const data = state.data;
  el.innerHTML = `
    <div class="panel-card">
      <div class="card-head"><div><h2>Dados da conta</h2><p>Informações do seu acesso ao painel.</p></div></div>
      <div class="stat-grid">
        <article class="stat"><span>Email</span><strong style="font-size:14px;word-break:break-all">${esc(
          session.email
        )}</strong><small>${session.role === 'admin' ? 'Administrador' : 'Painel de revendedor'}</small></article>
        ${
          session.role === 'panel'
            ? `<article class="stat"><span>Créditos</span><strong>${data.credits ?? session.credits ?? 0}</strong><small>1 crédito = 30 dias</small></article>`
            : ''
        }
        <article class="stat"><span>Clientes</span><strong>${data.stats.clients}</strong><small>vinculados a este painel</small></article>
      </div>
    </div>
    <div class="panel-card">
      <div class="card-head"><div><h2>Trocar senha</h2><p>Use pelo menos 8 caracteres.</p></div></div>
      <div class="field"><label for="pw-current">Senha atual</label><input class="input" id="pw-current" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="pw-next">Nova senha</label><input class="input" id="pw-next" type="password" autocomplete="new-password"></div>
      <div class="field"><label for="pw-confirm">Confirmar nova senha</label><input class="input" id="pw-confirm" type="password" autocomplete="new-password"></div>
      <button class="btn primary" data-act="change-password">Salvar nova senha</button>
    </div>
  `;
}

/* ── créditos / pix ───────────────────────────────────────────────────── */

const ORDER_STATUS = {
  pending: ['Aguardando pagamento', 'warn'],
  paid: ['Pago', 'ok'],
  cancelled: ['Cancelado', 'bad'],
  rejected: ['Recusado', 'bad']
};

function pixQrDataUrl(payload) {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    return qr.createDataURL(5, 2);
  } catch {
    return '';
  }
}

function orderStatusBadge(status) {
  const [label, tone] = ORDER_STATUS[status] || [status, 'warn'];
  return `<span class="badge ${tone}">${esc(label)}</span>`;
}

function updateBuyTotal() {
  const input = $('#buy-credits');
  const total = $('#buy-total');
  if (!input || !total) return;
  const price = state.credits?.priceCents ?? 300;
  const value = Number(input.value);
  const qty = Number.isFinite(value) ? Math.floor(value) : 0;
  total.textContent = fmtMoney(Math.max(0, qty) * price);
  $$('#credit-packs [data-n]').forEach((btn) => btn.classList.toggle('active', Number(btn.dataset.n) === qty));
  const submit = $('#buy-submit');
  if (submit) submit.disabled = qty < 1 || qty > 999;
}

function pendingOrderCard(order, admin) {
  const qr = !admin && order.pix ? pixQrDataUrl(order.pix) : '';
  const title = admin
    ? `<b>${esc(order.panelEmail)}</b>`
    : `<b>${order.credits} ${order.credits === 1 ? 'crédito' : 'créditos'}</b>`;
  const value = admin
    ? `${order.credits} ${order.credits === 1 ? 'crédito' : 'créditos'} · ${fmtMoney(order.totalCents)}`
    : fmtMoney(order.totalCents);
  return `<article class="pix-order">
    ${
      admin
        ? ''
        : `<div class="pix-qr-wrap">${
            qr
              ? `<img class="pix-qr" src="${qr}" width="188" height="188" alt="QR Code Pix do pedido ${esc(order.code)}">`
              : '<span class="dim">QR Code indisponível</span>'
          }</div>`
    }
    <div class="pix-info">
      <div class="pix-head">
        <div>${title}<span class="pix-value">${value}</span></div>
        ${orderStatusBadge(order.status)}
      </div>
      <p class="dim">Pedido <b class="mono">${esc(order.code)}</b> · criado em ${fmtDateTime(order.createdAt)}</p>
      ${
        admin
          ? `<div class="pix-actions">
              <button type="button" class="btn primary" data-act="confirm-order" data-id="${esc(order.id)}">Confirmar pagamento (+${order.credits})</button>
              <button type="button" class="btn danger" data-act="reject-order" data-id="${esc(order.id)}">Recusar</button>
            </div>`
          : order.pix
            ? `<div class="field pix-field">
                <label for="pix-${esc(order.id)}">Pix copia e cola</label>
                <textarea class="input mono pix-code" id="pix-${esc(order.id)}" rows="3" readonly>${esc(order.pix)}</textarea>
              </div>
              <div class="pix-actions">
                <button type="button" class="btn primary" data-act="copy-pix" data-id="${esc(order.id)}">Copiar código Pix</button>
                <button type="button" class="btn ghost" data-act="cancel-order" data-id="${esc(order.id)}">Cancelar pedido</button>
              </div>
              <p class="dim credit-hint">Pague com o app do seu banco e avise o administrador informando o código <b>${esc(order.code)}</b>. Os créditos são liberados após a confirmação do pagamento.</p>`
            : '<p class="dim credit-hint">O Pix não está mais disponível para este pedido. Cancele e gere um novo pedido.</p>'
      }
    </div>
  </article>`;
}

function ordersHistoryTable(orders, admin) {
  const history = orders.filter((order) => order.status !== 'pending');
  if (!history.length) return '<div class="empty">Nenhum pedido finalizado ainda.</div>';
  return `<table>
    <thead><tr><th>Data</th><th>Pedido</th>${admin ? '<th>Painel</th>' : ''}<th>Créditos</th><th>Valor</th><th>Status</th></tr></thead>
    <tbody>${history
      .map(
        (order) => `<tr>
          <td><small class="dim">${fmtDateTime(order.createdAt)}</small></td>
          <td class="mono">${esc(order.code)}</td>
          ${admin ? `<td>${esc(order.panelEmail)}</td>` : ''}
          <td><b>${order.credits}</b></td>
          <td>${fmtMoney(order.totalCents)}</td>
          <td>${orderStatusBadge(order.status)}</td>
        </tr>`
      )
      .join('')}</tbody>
  </table>`;
}

function renderCredits() {
  const el = $('#tab-credits');
  if (!el || !state.data) return;
  const admin = state.data.role === 'admin';
  const store = state.credits;
  const orders = store?.orders || [];
  const pending = orders.filter((order) => order.status === 'pending');
  const price = store?.priceCents ?? 300;
  const available = !!store?.available;

  if (admin) {
    const settings = store?.settings || { pixKey: '', pixName: '', pixCity: '' };
    const paid = orders.filter((order) => order.status === 'paid');
    el.innerHTML = `
      <div class="stat-grid">
        ${statCard('Pedidos aguardando', pending.length, 'pagamentos para confirmar')}
        ${statCard('Pedidos pagos', paid.length, 'créditos já liberados')}
        ${statCard('Créditos vendidos', paid.reduce((sum, order) => sum + order.credits, 0), 'total confirmado')}
        ${statCard('Valor por crédito', fmtMoney(price), 'cobrado no Pix')}
      </div>

      <div class="panel-card">
        <div class="card-head">
          <div><h2>Pagamento Pix</h2><p>Chave usada nos QR Codes gerados pelos revendedores. Sem chave, a compra fica desativada.</p></div>
          <span class="badge ${available ? 'ok' : 'warn'}">${available ? 'Pix configurado' : 'Pix não configurado'}</span>
        </div>
        <form id="pix-settings" class="pix-form" novalidate>
          <div class="field"><label for="pix-key">Chave Pix</label><input class="input mono" id="pix-key" name="pixKey" value="${esc(
            settings.pixKey || ''
          )}" placeholder="CPF/CNPJ, email, telefone ou chave aleatória" autocomplete="off" spellcheck="false"></div>
          <div class="pix-form-row">
            <div class="field"><label for="pix-name">Nome do recebedor</label><input class="input" id="pix-name" name="pixName" maxlength="25" value="${esc(
              settings.pixName || ''
            )}" placeholder="ULTRAVISION" autocomplete="off"></div>
            <div class="field"><label for="pix-city">Cidade</label><input class="input" id="pix-city" name="pixCity" maxlength="15" value="${esc(
              settings.pixCity || ''
            )}" placeholder="SAO PAULO" autocomplete="off"></div>
            <button class="btn primary" type="submit" id="pix-save">Salvar Pix</button>
          </div>
          <p class="dim credit-hint">A chave fica salva apenas no servidor. Deixe o campo em branco para desativar a venda de créditos. Nome e cidade aparecem no Pix (sem acentos).</p>
        </form>
      </div>

      <div class="panel-card">
        <div class="card-head"><div><h2>Pedidos aguardando confirmação</h2><p>Confira o Pix recebido e confirme para adicionar os créditos ao painel do revendedor.</p></div></div>
        ${
          pending.length
            ? `<div class="order-list">${pending.map((order) => pendingOrderCard(order, true)).join('')}</div>`
            : '<div class="empty">Nenhum pedido aguardando pagamento.</div>'
        }
      </div>

      <div class="panel-card">
        <div class="card-head"><div><h2>Histórico de pedidos</h2><p>Pedidos já confirmados, cancelados ou recusados.</p></div></div>
        <div class="table-wrap">${ordersHistoryTable(orders, true)}</div>
      </div>
    `;
    return;
  }

  const balance = state.data.credits ?? 0;
  const paid = orders.filter((order) => order.status === 'paid');
  el.innerHTML = `
    <div class="stat-grid">
      ${statCard('Saldo de créditos', balance, '1 crédito = 30 dias')}
      ${statCard('Valor por crédito', fmtMoney(price), 'pagamento via Pix')}
      ${statCard('Aguardando pagamento', pending.length, 'liberados após confirmação')}
      ${statCard('Créditos comprados', paid.reduce((sum, order) => sum + order.credits, 0), 'total já confirmado')}
    </div>

    <div class="panel-card">
      <div class="card-head"><div><h2>Comprar créditos</h2><p>Cada crédito custa ${fmtMoney(
        price
      )} e libera 30 dias para um cliente.</p></div></div>
      ${
        available
          ? `<div class="credit-buy">
              <div class="credit-packs" id="credit-packs">
                ${[5, 10, 25, 50]
                  .map(
                    (n) =>
                      `<button type="button" class="btn ghost small" data-act="pack" data-n="${n}">${n} créditos</button>`
                  )
                  .join('')}
              </div>
              <div class="credit-qty">
                <div class="field"><label for="buy-credits">Quantidade de créditos</label><input class="input" id="buy-credits" type="number" min="1" max="999" step="1" inputmode="numeric" value="5"></div>
                <div class="credit-total"><span>Total</span><strong id="buy-total">${fmtMoney(5 * price)}</strong></div>
                <button class="btn primary" type="button" data-act="create-order" id="buy-submit">Gerar Pix</button>
              </div>
              <p class="dim credit-hint">O Pix é gerado no valor exato. Os créditos entram no seu saldo após a confirmação do pagamento pelo administrador.</p>
            </div>`
          : '<div class="alert bad show">Pagamento Pix indisponível no momento: o administrador ainda não configurou a chave Pix. Fale com o suporte para comprar créditos.</div>'
      }
    </div>

    ${
      pending.length
        ? `<div class="panel-card">
            <div class="card-head"><div><h2>Pedidos aguardando pagamento</h2><p>Pague o Pix abaixo. Cada pedido tem um código próprio.</p></div></div>
            <div class="order-list">${pending.map((order) => pendingOrderCard(order, false)).join('')}</div>
          </div>`
        : ''
    }

    <div class="panel-card">
      <div class="card-head"><div><h2>Histórico de pedidos</h2><p>Seus pedidos de crédito.</p></div></div>
      <div class="table-wrap">${ordersHistoryTable(orders, false)}</div>
    </div>
  `;
  updateBuyTotal();
}

function renderAll() {
  if (!state.data) return;
  renderOverview();
  renderClients();
  renderPanels();
  renderCredits();
  renderSessions();
  renderAccount();
}

async function load() {
  try {
    const [data, credits] = await Promise.all([
      api('/api/panel/overview'),
      api('/api/panel/credits').catch(() => state.credits)
    ]);
    state.data = data;
    state.credits = credits;
    if (state.tab === 'panels' && state.session?.role !== 'admin') state.tab = 'overview';
    renderAll();
  } catch (err) {
    toast(err.message || 'Não foi possível carregar o painel');
  }
}

/* ── modais ───────────────────────────────────────────────────────────── */

function openNewClient() {
  const admin = state.data.role === 'admin';
  const credits = state.data.credits ?? 0;
  const { form } = openForm({
    title: 'Novo cliente',
    sub: admin
      ? 'Crie o login que o cliente vai usar no portal e no app Android.'
      : `Cada mês consome 1 crédito. Saldo atual: ${credits}.`,
    fields: `
      <div class="field"><label>Nome / identificação</label><input class="input" name="label" placeholder="Ex.: João Silva" autocomplete="off"></div>
      <div class="field"><label>Usuário</label><input class="input mono" name="username" placeholder="joao.silva" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,23}" required autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <div class="field"><label>Senha</label><div class="copy-row"><input class="input mono" name="password" placeholder="deixe vazio para gerar" autocomplete="off"><button type="button" class="btn ghost" data-gen>Gerar</button></div></div>
      <div class="field"><label>Tempo de acesso</label><select class="input" name="months">${monthOptions(1)}</select></div>
      <div class="auth-note" id="cost-note" style="margin:0 0 14px"></div>
      <label class="switch"><input type="checkbox" name="adult"><span><b>Liberar conteúdo adulto</b><small>Sem essa opção o cliente não vê a seção Adulto no portal nem no app.</small></span></label>
    `,
    submitLabel: 'Criar cliente',
    onSubmit: async (data) => {
      const res = await api('/api/panel/clients', {
        method: 'POST',
        body: {
          username: String(data.username || '').trim(),
          password: data.password || '',
          label: data.label || '',
          months: Number(data.months),
          adult: data.adult === 'on'
        }
      });
      toast(`Cliente ${res.client.username} criado`);
      await load();
      return () => openAccess(res.client);
    }
  });
  bindGenAll();

  const username = form.elements.username;
  const label = form.elements.label;
  const months = form.elements.months;
  const note = form.querySelector('#cost-note');
  const submit = form.querySelector('button[type="submit"]');

  const slug = (text) =>
    String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 24);
  let touched = false;
  label.addEventListener('input', () => {
    if (touched) return;
    const value = slug(label.value);
    if (value.length >= 3) username.value = value;
  });
  username.addEventListener('input', () => {
    touched = true;
  });

  const updateCost = () => {
    const value = Number(months.value);
    if (admin) {
      note.innerHTML = `Acesso de <b>${value * 30} dias</b> a partir de hoje.`;
      submit.disabled = false;
    } else {
      const left = credits - value;
      note.innerHTML =
        left >= 0
          ? `Custo: <b>${value} ${value === 1 ? 'crédito' : 'créditos'}</b> · saldo após: <b>${left}</b>`
          : `<span style="color:#fca5a5">Créditos insuficientes: você tem ${credits} e precisa de ${value}.</span>`;
      submit.disabled = left < 0;
    }
  };
  months.addEventListener('change', updateCost);
  updateCost();
}

function openRenew(client) {
  const admin = state.data.role === 'admin';
  const credits = state.data.credits ?? 0;
  openForm({
    title: `Renovar · ${client.username}`,
    sub: admin
      ? 'O novo prazo é somado à validade atual do cliente.'
      : `Cada mês consome 1 crédito. Saldo atual: ${credits}.`,
    fields: `<div class="field"><label>Tempo de acesso</label><select class="input" name="months">${monthOptions(1)}</select></div>`,
    submitLabel: 'Renovar acesso',
    onSubmit: async (data) => {
      const res = await api(`/api/panel/clients/${client.id}`, {
        method: 'POST',
        body: { addMonths: Number(data.months) }
      });
      toast(`Acesso renovado até ${fmtDate(res.client.expiresAt)}`);
      await load();
    }
  });
}

function openAccess(client) {
  const expiry = client.expiresAt ? fmtDateTime(client.expiresAt) : 'sem prazo';
  const { root, close } = showModal(`<div class="modal-card">
    <h2>Acesso do cliente</h2>
    <p>Estes dados são usados no portal e no app Android (botão Entrar).</p>
    <div class="field"><label>Usuário</label><input class="input mono" id="acc-user" readonly value="${esc(client.username)}"></div>
    <div class="field"><label>Senha</label><input class="input mono" id="acc-pass" readonly value="${esc(client.password)}"></div>
    <div class="field"><label>Validade</label><input class="input" readonly value="${esc(expiry)}"></div>
    <div class="field"><label>Conteúdo adulto</label><input class="input" readonly value="${client.adult ? 'Liberado' : 'Bloqueado'}"></div>
    <div class="modal-actions">
      <button class="btn ghost" data-close>Fechar</button>
      <button class="btn accent" id="acc-copy">Copiar acesso</button>
      <button class="btn primary" id="acc-reset">Nova senha</button>
    </div>
  </div>`);
  root.querySelector('#acc-copy').addEventListener('click', () =>
    copyText(`UltraVision\nUsuário: ${client.username}\nSenha: ${client.password}\nPortal: ${location.origin}/entrar`)
  );
  root.querySelector('#acc-reset').addEventListener('click', () => {
    close();
    openClientPassword(client);
  });
}

function openClientPassword(client) {
  openForm({
    title: `Nova senha · ${client.username}`,
    sub: 'Ao trocar a senha, as sessões abertas deste cliente são encerradas.',
    fields: `<div class="field"><label>Nova senha</label><div class="copy-row"><input class="input mono" name="password" value="${esc(
      randomPassword(10)
    )}" required minlength="4" autocomplete="off"><button type="button" class="btn ghost" data-gen>Gerar</button></div></div>`,
    submitLabel: 'Salvar senha',
    onSubmit: async (data) => {
      await api(`/api/panel/clients/${client.id}`, { method: 'POST', body: { password: data.password } });
      toast('Senha atualizada');
      await load();
    }
  });
  bindGenAll();
}

function openCredits(panel) {
  const { root, close } = showModal(`<div class="modal-card">
    <h2>Créditos · ${esc(panel.email)}</h2>
    <p>Saldo atual: <b>${panel.credits}</b>. Cada crédito libera 1 mês (30 dias) para um cliente.</p>
    <div class="field"><label>Quantidade</label><input class="input" id="credit-amount" type="number" min="1" max="999" value="5"></div>
    <div class="modal-actions">
      <button class="btn ghost" data-close>Cancelar</button>
      <button class="btn accent" data-mode="add">Adicionar</button>
      <button class="btn primary" data-mode="set">Definir saldo</button>
    </div>
  </div>`);
  const amount = root.querySelector('#credit-amount');
  root.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const value = Math.round(Number(amount.value));
      if (!Number.isFinite(value) || value < 0) return toast('Informe um número válido');
      try {
        await api(`/api/panel/panels/${panel.id}/credits`, {
          method: 'POST',
          body: btn.dataset.mode === 'add' ? { add: value } : { set: value }
        });
        toast(btn.dataset.mode === 'add' ? `+${value} créditos para ${panel.email}` : `Saldo definido em ${value}`);
        close();
        await load();
      } catch (err) {
        toast(err.message || 'Não foi possível alterar os créditos');
      }
    });
  });
}

function openNewPanel() {
  openForm({
    title: 'Novo painel',
    sub: 'O revendedor entra em /painel com este email e senha.',
    fields: `
      <div class="field"><label>Email</label><input class="input" name="email" type="email" placeholder="revendedor@email.com" required autocomplete="off"></div>
      <div class="field"><label>Nome (opcional)</label><input class="input" name="name" autocomplete="off"></div>
      <div class="field"><label>Senha</label><div class="copy-row"><input class="input mono" name="password" value="${esc(
        randomPassword(12)
      )}" required minlength="8" autocomplete="off"><button type="button" class="btn ghost" data-gen>Gerar</button></div></div>
      <div class="field"><label>Créditos iniciais</label><input class="input" name="credits" type="number" min="0" max="999" value="5"></div>
    `,
    submitLabel: 'Criar painel',
    onSubmit: async (data) => {
      await api('/api/panel/panels', {
        method: 'POST',
        body: {
          email: String(data.email || '').trim(),
          name: data.name || '',
          password: data.password,
          credits: Number(data.credits)
        }
      });
      toast(`Painel ${String(data.email || '').trim()} criado`);
      await load();
    }
  });
  bindGenAll();
}

function openPanelPassword(panel) {
  openForm({
    title: `Nova senha do painel · ${panel.email}`,
    sub: 'O revendedor passa a entrar com a nova senha.',
    fields: `<div class="field"><label>Nova senha</label><div class="copy-row"><input class="input mono" name="password" value="${esc(
      randomPassword(10)
    )}" required minlength="8" autocomplete="off"><button type="button" class="btn ghost" data-gen>Gerar</button></div></div>`,
    submitLabel: 'Salvar senha',
    onSubmit: async (data) => {
      await api(`/api/panel/panels/${panel.id}/password`, { method: 'POST', body: { password: data.password } });
      toast('Senha do painel atualizada');
    }
  });
  bindGenAll();
}

/* ── ações ────────────────────────────────────────────────────────────── */

async function changeOwnPassword() {
  const current = $('#pw-current')?.value || '';
  const next = $('#pw-next')?.value || '';
  const confirmValue = $('#pw-confirm')?.value || '';
  if (!current || !next) return toast('Preencha a senha atual e a nova senha');
  if (next.length < 8) return toast('A nova senha precisa ter pelo menos 8 caracteres');
  if (next !== confirmValue) return toast('A confirmação da nova senha não confere');
  await api('/api/panel/password', { method: 'POST', body: { current, next } });
  toast('Senha alterada com sucesso');
  ['#pw-current', '#pw-next', '#pw-confirm'].forEach((selector) => {
    const input = $(selector);
    if (input) input.value = '';
  });
}

async function savePixSettings(form) {
  const submit = form.querySelector('button[type="submit"]');
  if (submit?.disabled) return;
  const data = Object.fromEntries(new FormData(form).entries());
  if (submit) submit.disabled = true;
  try {
    await api('/api/panel/credits/settings', {
      method: 'POST',
      body: { pixKey: data.pixKey || '', pixName: data.pixName || '', pixCity: data.pixCity || '' }
    });
    toast('Configuração Pix salva');
    await load();
  } catch (err) {
    toast(err.message || 'Não foi possível salvar a configuração Pix');
    if (submit) submit.disabled = false;
  }
}

async function onClick(event) {
  const goto = event.target.closest('[data-goto]');
  if (goto) return setTab(goto.dataset.goto);

  const btn = event.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const id = btn.dataset.id;
  const client = id ? state.data?.clients.find((entry) => entry.id === id) : null;
  const panel = id ? state.data?.panels.find((entry) => entry.id === id) : null;

  try {
    if (act === 'new-client') return openNewClient();
    if (act === 'new-panel') return openNewPanel();
    if (act === 'renew' && client) return openRenew(client);
    if (act === 'access' && client) return openAccess(client);
    if (act === 'adult' && client) {
      await api(`/api/panel/clients/${client.id}`, { method: 'POST', body: { adult: !client.adult } });
      toast(client.adult ? 'Conteúdo adulto bloqueado para este cliente' : 'Conteúdo adulto liberado');
      return await load();
    }
    if (act === 'block' && client) {
      await api(`/api/panel/clients/${client.id}`, { method: 'POST', body: { enabled: !client.enabled } });
      toast(client.enabled ? 'Cliente bloqueado' : 'Cliente liberado');
      return await load();
    }
    if (act === 'delete' && client) {
      if (!confirm(`Excluir o cliente ${client.username}? O acesso será encerrado imediatamente.`)) return;
      await api(`/api/panel/clients/${client.id}`, { method: 'DELETE' });
      toast('Cliente excluído');
      return await load();
    }
    if (act === 'approve-panel' && panel) {
      await api(`/api/panel/panels/${panel.id}/approve`, { method: 'POST', body: {} });
      toast(`Painel ${panel.email} aprovado com 5 créditos`);
      return await load();
    }
    if (act === 'reject-panel' && panel) {
      if (!confirm(`Recusar o cadastro de ${panel.email}?`)) return;
      await api(`/api/panel/panels/${panel.id}/reject`, { method: 'POST', body: {} });
      toast('Cadastro recusado');
      return await load();
    }
    if (act === 'credits' && panel) return openCredits(panel);
    if (act === 'panel-block' && panel) {
      await api(`/api/panel/panels/${panel.id}/block`, { method: 'POST', body: {} });
      toast('Painel bloqueado');
      return await load();
    }
    if (act === 'panel-unblock' && panel) {
      await api(`/api/panel/panels/${panel.id}/unblock`, { method: 'POST', body: {} });
      toast('Painel liberado');
      return await load();
    }
    if (act === 'panel-password' && panel) return openPanelPassword(panel);
    if (act === 'kick') {
      await api(`/api/panel/sessions/${id}/kick`, { method: 'POST', body: {} });
      toast('Sessão encerrada');
      return await load();
    }
    if (act === 'pack') {
      const input = $('#buy-credits');
      if (input) {
        input.value = btn.dataset.n;
        updateBuyTotal();
      }
      return;
    }
    if (act === 'create-order') {
      if (!state.credits?.available) return toast('Pagamento Pix indisponível no momento');
      const credits = Math.round(Number($('#buy-credits')?.value));
      if (!Number.isFinite(credits) || credits < 1 || credits > 999) {
        return toast('Informe uma quantidade entre 1 e 999 créditos');
      }
      btn.disabled = true;
      try {
        const res = await api('/api/panel/credits/orders', { method: 'POST', body: { credits } });
        toast(`Pedido ${res.order.code} criado. Pague o Pix para liberar os créditos.`);
        await load();
      } catch (err) {
        toast(err.message || 'Não foi possível gerar o pedido');
        btn.disabled = false;
      }
      return;
    }
    if (act === 'copy-pix') {
      const order = state.credits?.orders.find((entry) => entry.id === id);
      if (order?.pix) return await copyText(order.pix);
      return toast('Código Pix indisponível');
    }
    if (act === 'cancel-order') {
      const order = state.credits?.orders.find((entry) => entry.id === id);
      if (!order) return;
      if (!confirm(`Cancelar o pedido ${order.code} de ${order.credits} créditos?`)) return;
      await api(`/api/panel/credits/orders/${id}/cancel`, { method: 'POST', body: {} });
      toast('Pedido cancelado');
      return await load();
    }
    if (act === 'confirm-order') {
      const order = state.credits?.orders.find((entry) => entry.id === id);
      if (!order) return;
      if (
        !confirm(
          `Confirmar o pagamento de ${order.credits} créditos (${fmtMoney(order.totalCents)}) de ${order.panelEmail}? Os créditos serão adicionados ao painel.`
        )
      ) {
        return;
      }
      const res = await api(`/api/panel/credits/orders/${id}/confirm`, { method: 'POST', body: {} });
      toast(`Pagamento confirmado: +${res.order.credits} créditos para ${res.order.panelEmail}`);
      return await load();
    }
    if (act === 'reject-order') {
      const order = state.credits?.orders.find((entry) => entry.id === id);
      if (!order) return;
      if (!confirm(`Recusar o pedido ${order.code} de ${order.panelEmail} (${fmtMoney(order.totalCents)})?`)) return;
      await api(`/api/panel/credits/orders/${id}/reject`, { method: 'POST', body: {} });
      toast('Pedido recusado');
      return await load();
    }
    if (act === 'change-password') return await changeOwnPassword();
  } catch (err) {
    toast(err.message || 'Erro inesperado');
  }
}

function setTab(tab) {
  if (!TITLES[tab]) tab = 'overview';
  if (tab === 'panels' && state.session?.role !== 'admin') tab = 'overview';
  state.tab = tab;
  $$('#panel-nav [data-tab]').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
  $$('.tab-panel').forEach((el) => {
    el.hidden = el.id !== `tab-${tab}`;
  });
  const [title, sub] =
    tab === 'credits' && state.session?.role === 'admin'
      ? ['Créditos · Pix', 'Configure a chave Pix, confirme pagamentos e libere créditos.']
      : TITLES[tab];
  $('#page-title').textContent = title;
  $('#page-sub').textContent = sub;
  if (state.data) renderAll();
}

/* ── boot ─────────────────────────────────────────────────────────────── */

function bindStatic() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $('#modal-root').innerHTML = '';
  });
}

function bindGate() {
  const form = $('#gate-form');
  const alertBox = $('#gate-alert');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    alertBox.classList.remove('show');
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    if (!email || !password) {
      alertBox.textContent = 'Informe o email e a senha.';
      alertBox.classList.add('show');
      return;
    }
    const submit = $('#gate-submit');
    submit.disabled = true;
    submit.textContent = 'Entrando...';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'panel', identifier: email, password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não foi possível entrar.');
      location.reload();
    } catch (err) {
      alertBox.textContent = err.message || 'Não foi possível entrar.';
      alertBox.classList.add('show');
      submit.disabled = false;
      submit.textContent = 'Entrar no painel';
    }
  });
}

function showClientGate(session) {
  $('#gate-sub').textContent = 'Você está logado como cliente. O painel administrativo é para administradores e revendedores.';
  $('#gate-form').innerHTML = `
    <div class="auth-note" style="margin:0 0 16px">Conta: <b>${esc(session.username)}</b></div>
    <a class="btn primary block" href="/">Abrir o portal</a>
    <button class="btn ghost block" id="client-logout" type="button" style="margin-top:10px">Sair desta conta</button>
  `;
  $('#gate-extra').hidden = true;
  $('#client-logout').addEventListener('click', logout);
}

function showApp() {
  $('#gate').hidden = true;
  const app = $('#app');
  app.hidden = false;
  const session = state.session;
  $('#panel-email').textContent = session.email;
  const badge = $('#role-badge');
  badge.textContent = session.role === 'admin' ? 'Administrador' : 'Painel';
  badge.className = `badge ${session.role === 'admin' ? 'adult' : 'ok'}`;
  $('#side-role').textContent = session.role === 'admin' ? 'Admin' : 'Painel';
  $$('[data-admin]').forEach((el) => {
    el.hidden = session.role !== 'admin';
  });
  setTab('overview');
}

function bindApp() {
  $('#panel-nav').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tab]');
    if (!btn) return;
    if (btn.dataset.tab === 'panels' && state.session.role !== 'admin') return;
    setTab(btn.dataset.tab);
  });
  $('#app').addEventListener('click', onClick);
  $('#app').addEventListener('submit', (event) => {
    if (event.target.id !== 'pix-settings') return;
    event.preventDefault();
    savePixSettings(event.target);
  });
  $('#app').addEventListener('input', (event) => {
    if (event.target.id === 'buy-credits') {
      updateBuyTotal();
      return;
    }
    if (event.target.id !== 'client-search') return;
    state.search = event.target.value;
    const wrap = $('#clients-table');
    if (wrap) wrap.innerHTML = clientsTable();
  });
  $('#top-logout').addEventListener('click', logout);
  $('#side-logout').addEventListener('click', logout);
}

async function boot() {
  bindStatic();
  const session = await getMe();
  if (session && (session.role === 'admin' || session.role === 'panel')) {
    state.session = session;
    showApp();
    bindApp();
    await load();
  } else if (session && session.role === 'client') {
    showClientGate(session);
  } else {
    bindGate();
  }
}

boot();
