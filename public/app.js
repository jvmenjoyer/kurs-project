const state = { policies: [], analytics: null, supportRequests: [], quote: null, modalStep: 1, chartMonths: 6 };
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = (value, compact = false) => new Intl.NumberFormat('ru-RU', compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }).format(value || 0) + ' ₽';
const productColors = ['#4d795c', '#a3c3a3', '#d6e2d4'];
const initials = (name) => String(name || 'Бизнес').replace(/^(ИП|ООО|АО|ЗАО|ПАО)\s*[«"]?/i, '').trim().replace(/[»"«]/g, '').split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'Б';
const dateLabel = (date) => new Date(date).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' }).replace('.', '');
const riskClass = (score) => score >= 65 ? 'high' : score >= 40 ? 'medium' : '';
const riskLabel = (score) => score >= 65 ? 'Повышенный' : score >= 40 ? 'Умеренный' : 'Низкий';
$('#today-label').textContent = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).toLocaleUpperCase('ru-RU');

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json', ...options.headers }, ...options });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.blob();
  if (!response.ok) throw new Error(data.error || 'Не удалось выполнить запрос.');
  return data;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove('visible'), 2800);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function setView(name) {
  $$('.view').forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
  $$('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.view === name));
  const labels = { overview: 'Обзор', policies: 'Полисы', clients: 'Клиенты', support: 'Обращения', analytics: 'Аналитика' };
  $('#breadcrumb-current').textContent = labels[name] || 'Обзор';
  $('#sidebar').classList.remove('mobile-open');
  if (name === 'policies') renderPolicyTable();
  if (name === 'clients') renderClients();
  if (name === 'analytics') renderAnalytics();
  if (name === 'support') renderSupportRequests();
}

function showModal(id) {
  const modal = $(`#${id}`);
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function hideModal(id) {
  const modal = $(`#${id}`);
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  if (!$('.modal-backdrop.open')) document.body.style.overflow = '';
}

function renderNotifications() {
  const events = [
    ...state.policies.slice(0, 5).map((policy) => ({ date: policy.createdAt, title: `Полис ${policy.id}`, detail: `${policy.businessName} · ${money(policy.premium)}`, type: 'Полис' })),
    ...state.policies.flatMap((policy) => (policy.claims || []).map((claim) => ({ date: claim.createdAt, title: `Убыток по ${policy.id}`, detail: `${policy.businessName} · ${money(claim.amount)}`, type: 'Убыток' }))),
    ...state.supportRequests.slice(0, 5).map((request) => ({ date: request.createdAt, title: `Обращение ${request.id}`, detail: `${request.name} · ${request.topic}`, type: 'Поддержка' })),
  ].sort((first, second) => second.date.localeCompare(first.date)).slice(0, 8);
  $('#notification-list').innerHTML = events.length ? events.map((event) => `<article class="notification-item"><span class="notification-type">${escapeHtml(event.type)}</span><span class="notification-copy"><strong>${escapeHtml(event.title)}</strong><small>${escapeHtml(event.detail)}</small></span><time>${dateLabel(event.date)}</time></article>`).join('') : '<div class="empty-state">Новых событий пока нет.</div>';
  const lastRead = Date.parse(localStorage.getItem('microinsurance-notifications-read') || '');
  $('#notification-dot').hidden = events.every((event) => new Date(event.date).getTime() <= lastRead);
}

function openProfileModal() {
  $('#profile-form').elements.name.value = localStorage.getItem('microinsurance-admin-name') || 'Александра Климова';
  $('#profile-error').textContent = '';
  showModal('profile-modal');
}

function setChartPeriod(monthCount) {
  state.chartMonths = monthCount === 12 ? 12 : 6;
  refreshData();
  showToast(`Показываем последние ${state.chartMonths} месяцев.`);
}

function renderMetrics() {
  const analytics = state.analytics;
  if (!analytics) return;
  $('#metric-policies').textContent = analytics.activePolicies;
  $('#metric-premium').textContent = money(analytics.writtenPremium, true);
  $('#metric-loss').textContent = `${(analytics.lossRatio * 100).toFixed(1)}%`;
  $('#metric-combined').textContent = `${(analytics.combinedRatio * 100).toFixed(1)}%`;
  $('#loss-progress').style.width = `${Math.min(analytics.lossRatio * 100, 100)}%`;
  $('#combined-progress').style.width = `${Math.min(analytics.combinedRatio / 1.5 * 100, 100)}%`;
  $('#nav-policy-count').textContent = analytics.totalPolicies;
}

function renderChart(barsId, monthsId, monthly) {
  const bars = $(`#${barsId}`);
  const max = Math.max(1, ...monthly.map((item) => item.premium));
  bars.innerHTML = monthly.map((item) => {
    const premiumHeight = Math.max(item.premium ? 5 : 0, item.premium / max * 90);
    const countHeight = Math.max(item.policies ? 5 : 0, item.policies / Math.max(1, ...monthly.map((entry) => entry.policies)) * 60);
    return `<div class="bar-group"><i class="bar secondary" style="height:${countHeight}%" data-tip="${item.policies} полисов"></i><i class="bar" style="height:${premiumHeight}%" data-tip="${money(item.premium)}"></i></div>`;
  }).join('');
  $(`#${monthsId}`).innerHTML = monthly.map((item) => `<span>${escapeHtml(item.label)}</span>`).join('');
}

function renderProducts() {
  const products = state.analytics.byProduct;
  const total = products.reduce((sum, product) => sum + product.policies, 0);
  $('#donut-total').textContent = total;
  let angle = 0;
  const segments = products.map((product, index) => {
    const next = angle + (total ? product.policies / total * 360 : 0);
    const segment = `${productColors[index]} ${angle}deg ${next}deg`;
    angle = next;
    return segment;
  });
  $('#product-donut').style.background = `conic-gradient(${segments.join(', ')})`;
  $('#product-legend').innerHTML = products.map((product, index) => `<div class="legend-row"><span class="legend-name"><i style="background:${productColors[index]}"></i>${escapeHtml(product.name)} <small>${product.policies}</small></span><strong>${money(product.premium, true)}</strong></div>`).join('');
}

function businessCell(policy) {
  return `<div class="business-cell"><span class="business-avatar">${escapeHtml(initials(policy.businessName))}</span><span class="business-copy"><strong>${escapeHtml(policy.businessName)}</strong><small>${escapeHtml(policy.id)}</small></span></div>`;
}

function renderRecentPolicies() {
  const rows = state.policies.slice(0, 5);
  $('#policies-table').innerHTML = rows.length ? rows.map((policy) => `<tr><td>${businessCell(policy)}</td><td><span class="product-cell"><i class="product-dot"></i>${escapeHtml(policy.productName)}</span></td><td>${escapeHtml(policy.industryName)}</td><td class="premium-cell">${money(policy.premium)}</td><td><span class="risk-score"><i class="risk-dot ${riskClass(policy.riskScore)}"></i>${riskLabel(policy.riskScore)}</span></td><td><span class="status-pill">${escapeHtml(policy.status)}</span></td><td><button class="row-more" data-download="${escapeHtml(policy.id)}" aria-label="Скачать полис">↓</button></td></tr>`).join('') : '<tr><td colspan="7" class="empty-state">Пока нет оформленных полисов.</td></tr>';
}

function renderPolicyTable() {
  if (!$('#all-policies-table')) return;
  const filtered = getFilteredPolicies();
  $('#all-policies-table').innerHTML = filtered.length ? filtered.map((policy) => {
    const claims = (policy.claims || []).reduce((sum, claim) => sum + claim.amount, 0) + (policy.claimAmount || 0);
    const actions = policy.status === 'Активен'
      ? `<button class="table-action" data-claim="${escapeHtml(policy.id)}">+ Убыток</button><button class="table-action cancel-action" data-cancel="${escapeHtml(policy.id)}">Отменить</button>`
      : '<span class="archived-note">Полис закрыт</span>';
    return `<tr><td>${businessCell(policy)}</td><td>${escapeHtml(policy.id)}</td><td>${escapeHtml(policy.productName)}</td><td>${escapeHtml(policy.industryName)}</td><td class="premium-cell">${money(policy.premium)}</td><td>${claims ? money(claims) : '—'}</td><td>${dateLabel(policy.createdAt)}</td><td><span class="${policy.status === 'Активен' ? 'status-pill' : 'status-pill status-cancelled'}">${escapeHtml(policy.status)}</span></td><td><div class="table-row-actions"><button class="download-link" data-download="${escapeHtml(policy.id)}" aria-label="Скачать полис">↓ PDF</button>${actions}</div></td></tr>`;
  }).join('') : '<tr><td colspan="9" class="empty-state">Полисов по вашему запросу не найдено.</td></tr>';
  $('#table-count').textContent = `Показано ${filtered.length} из ${state.policies.length} полисов`;
}

function getFilteredPolicies() {
  const search = ($('#policy-search')?.value || '').trim().toLowerCase();
  const product = $('#product-filter')?.value || '';
  const status = $('#status-filter')?.value || '';
  return state.policies.filter((policy) => {
    const searchable = `${policy.businessName} ${policy.id} ${policy.productName} ${policy.industryName}`.toLowerCase();
    return searchable.includes(search) && (!product || policy.product === product) && (!status || policy.status === status);
  });
}

function renderClients() {
  const clients = new Map();
  state.policies.forEach((policy) => {
    const current = clients.get(policy.businessName) || { ...policy, policyCount: 0, totalPremium: 0, lastDate: policy.createdAt };
    current.policyCount += 1;
    current.totalPremium += policy.premium;
    if (policy.createdAt > current.lastDate) current.lastDate = policy.createdAt;
    clients.set(policy.businessName, current);
  });
  $('#client-grid').innerHTML = [...clients.values()].map((client) => `<article class="client-card"><div class="client-card-top"><span class="business-avatar">${escapeHtml(initials(client.businessName))}</span><span><strong>${escapeHtml(client.businessName)}</strong><small>${escapeHtml(client.industryName)}</small></span></div><div class="client-stats"><span>Полисов<strong>${client.policyCount}</strong></span><span>Премии<strong>${money(client.totalPremium)}</strong></span><span>Риск<strong>${riskLabel(client.riskScore)}</strong></span></div><div class="client-card-footer"><span>Последнее оформление ${dateLabel(client.lastDate)}</span><span class="status-pill">Клиент</span></div></article>`).join('') || '<div class="panel empty-state">Клиенты появятся после оформления первого полиса.</div>';
}

function renderAnalytics() {
  const analytics = state.analytics;
  if (!analytics) return;
  const kpis = [
    ['Loss Ratio', `${(analytics.lossRatio * 100).toFixed(1)}%`, `Убытки ${money(analytics.claims, true)} / премии`],
    ['Расходы', `${(analytics.expenseRatio * 100).toFixed(0)}%`, 'Плановая доля от премий'],
    ['Combined Ratio', `${(analytics.combinedRatio * 100).toFixed(1)}%`, analytics.combinedRatio < 1 ? 'Портфель ниже точки безубыточности' : 'Требует внимания'],
    ['Активные полисы', analytics.activePolicies, `Из ${analytics.totalPolicies} в портфеле`],
  ];
  $('#analytics-kpis').innerHTML = kpis.map(([label, value, note]) => `<article class="analytics-kpi"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join('');
  const monthly = analytics.monthly;
  renderChart('analytics-chart-bars', 'analytics-chart-months', monthly);
  $('#breakeven-value').textContent = money(analytics.breakEvenPremium, true);
  $('#breakeven-current').textContent = money(analytics.writtenPremium, true);
  const attainment = analytics.breakEvenPremium ? analytics.writtenPremium / analytics.breakEvenPremium : 1;
  $('#breakeven-line-fill').style.width = `${Math.min(attainment * 100, 100)}%`;
  const maxPremium = Math.max(1, ...analytics.byProduct.map((product) => product.premium));
  $('#product-analytics-list').innerHTML = analytics.byProduct.map((product) => `<div class="product-analytics-item"><strong>${escapeHtml(product.name)}</strong><div class="product-bar"><i style="width:${product.premium / maxPremium * 100}%"></i></div><span>${product.policies} полисов</span><span>${money(product.premium)}</span></div>`).join('');
}

async function refreshData() {
  try {
    const [policies, analytics, supportRequests] = await Promise.all([
      api('/api/policies'), api(`/api/analytics?months=${state.chartMonths}`), api('/api/support'),
    ]);
    state.policies = policies;
    state.analytics = analytics;
    state.supportRequests = supportRequests;
    renderMetrics();
    renderProducts();
    renderChart('chart-bars', 'chart-months', analytics.monthly);
    renderRecentPolicies();
    if ($('#view-policies').classList.contains('active')) renderPolicyTable();
    if ($('#view-clients').classList.contains('active')) renderClients();
    if ($('#view-analytics').classList.contains('active')) renderAnalytics();
    renderSupportCount();
    if ($('#view-support').classList.contains('active')) renderSupportRequests();
  } catch (error) {
    showToast(error.message || 'Не удалось загрузить данные.');
  }
}

function renderSupportCount() {
  const activeCount = state.supportRequests.filter((request) => request.status !== 'Решено').length;
  $('#nav-support-count').textContent = activeCount;
}

function renderSupportRequests() {
  const search = ($('#support-search')?.value || '').trim().toLowerCase();
  const status = $('#support-status-filter')?.value || '';
  const filtered = state.supportRequests.filter((request) => {
    const searchable = `${request.id} ${request.name} ${request.email} ${request.topic} ${request.message} ${request.policyId}`.toLowerCase();
    return searchable.includes(search) && (!status || request.status === status);
  });
  const counts = [
    ['Всего обращений', state.supportRequests.length],
    ['Новые', state.supportRequests.filter((request) => request.status === 'Новое').length],
    ['В работе', state.supportRequests.filter((request) => request.status === 'В работе').length],
    ['Решены', state.supportRequests.filter((request) => request.status === 'Решено').length],
  ];
  $('#support-summary').innerHTML = counts.map(([label, value]) => `<article class="support-stat"><span>${label}</span><strong>${value}</strong></article>`).join('');
  $('#support-list').innerHTML = filtered.length ? filtered.map((request) => `<article class="support-request-card"><div class="support-request-main"><div class="support-request-heading"><div><span class="support-request-id">${escapeHtml(request.id)}</span><h3>${escapeHtml(request.topic)}</h3></div><span class="support-request-status status-${request.status === 'Новое' ? 'new' : request.status === 'В работе' ? 'working' : 'done'}">${escapeHtml(request.status)}</span></div><p>${escapeHtml(request.message)}</p><div class="support-request-meta"><span><strong>${escapeHtml(request.name)}</strong> · <a href="mailto:${escapeHtml(request.email)}">${escapeHtml(request.email)}</a></span>${request.policyId ? `<span>Полис ${escapeHtml(request.policyId)}</span>` : ''}<span>${new Date(request.createdAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })}</span></div></div><div class="support-request-actions"><a class="button button-secondary" href="mailto:${escapeHtml(request.email)}?subject=${encodeURIComponent(`Обращение ${request.id}`)}">Ответить ↗</a><select data-support-status="${escapeHtml(request.id)}" aria-label="Статус обращения"><option ${request.status === 'Новое' ? 'selected' : ''}>Новое</option><option ${request.status === 'В работе' ? 'selected' : ''}>В работе</option><option ${request.status === 'Решено' ? 'selected' : ''}>Решено</option></select>${request.status === 'Решено' ? `<button class="table-action cancel-action" data-delete-support="${escapeHtml(request.id)}">Удалить</button>` : ''}</div></article>`).join('') : '<div class="empty-state">По выбранным фильтрам обращений нет. Новые вопросы появятся здесь после отправки формы клиентом.</div>';
}

function openModal() {
  $('#quote-modal').classList.add('open');
  $('#quote-modal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setModalStep(1);
}

function closeModal() {
  $('#quote-modal').classList.remove('open');
  $('#quote-modal').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

function setModalStep(step) {
  state.modalStep = step;
  $$('.form-step').forEach((section) => section.classList.toggle('active', Number(section.dataset.step) === step));
  $$('.step[data-step-indicator]').forEach((indicator) => {
    const value = Number(indicator.dataset.stepIndicator);
    indicator.classList.toggle('active', value === step);
    indicator.classList.toggle('done', value < step);
  });
  $('#form-error').textContent = '';
  $('#result-error').textContent = '';
  $('#issue-error').textContent = '';
}

function quotePayload() {
  const form = $('#quote-form');
  const data = new FormData(form);
  return Object.fromEntries(['businessName', 'industry', 'product', 'revenue', 'employees', 'yearsInBusiness', 'coverageLimit'].map((key) => [key, data.get(key)]));
}

function renderQuote(quote) {
  $('#quote-result').innerHTML = `<div class="quote-result-card"><div class="result-business"><strong>${escapeHtml(quote.businessName)}</strong><span class="risk-chip">${escapeHtml(quote.riskLevel)} риск · ${quote.riskScore}/100</span></div><div class="quote-price-label">Страховая премия за год</div><div class="quote-price">${money(quote.premium)} <small>/ год</small></div><div class="quote-summary"><div><span>Страховое покрытие</span><strong>${money(quote.coverageLimit)}</strong></div><div><span>Продукт</span><strong>${escapeHtml(quote.productName)}</strong></div><div><span>Сфера деятельности</span><strong>${escapeHtml(quote.industryName)}</strong></div><div><span>Скоринговый коэффициент</span><strong>× ${quote.riskFactor}</strong></div></div><div class="quote-coverage"><strong>Что защищаем:</strong> ${escapeHtml(quote.coverage)}. Тариф рассчитан с учётом сферы бизнеса, срока работы и операционных параметров.</div></div>`;
}

async function downloadPolicy(id) {
  try {
    const blob = await api(`/api/policies/${encodeURIComponent(id)}/pdf`);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${id}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  } catch (error) { showToast(error.message || 'Не удалось скачать полис.'); }
}

function openClaimModal(policyId = '') {
  const activePolicies = state.policies.filter((policy) => policy.status === 'Активен');
  if (!activePolicies.length) return showToast('Нет активных полисов для регистрации убытка.');
  $('#claim-policy').innerHTML = activePolicies.map((policy) => `<option value="${escapeHtml(policy.id)}">${escapeHtml(policy.businessName)} · ${escapeHtml(policy.id)}</option>`).join('');
  if (policyId) $('#claim-policy').value = policyId;
  $('#claim-error').textContent = '';
  showModal('claim-modal');
}

function closeClaimModal() {
  hideModal('claim-modal');
}

function openSupportModal() {
  $('#support-form').hidden = false;
  $('#support-success').hidden = true;
  $('#support-error').textContent = '';
  $('#support-policy').innerHTML = '<option value="">Не относится к конкретному полису</option>' + state.policies.map((policy) => `<option value="${escapeHtml(policy.id)}">${escapeHtml(policy.businessName)} · ${escapeHtml(policy.id)}</option>`).join('');
  showModal('support-modal');
}

function closeSupportModal() {
  hideModal('support-modal');
}

function exportPolicies() {
  const filteredPolicies = getFilteredPolicies();
  if (!filteredPolicies.length) return showToast('Нет полисов для экспорта по текущим фильтрам.');
  const columns = ['Номер полиса', 'Бизнес', 'Продукт', 'Сфера', 'Премия, ₽', 'Убытки, ₽', 'Статус', 'Дата оформления'];
  const rows = filteredPolicies.map((policy) => [
    policy.id, policy.businessName, policy.productName, policy.industryName, policy.premium,
    (policy.claims || []).reduce((sum, claim) => sum + claim.amount, 0) + (policy.claimAmount || 0),
    policy.status, new Date(policy.createdAt).toLocaleDateString('ru-RU'),
  ]);
  const csv = [columns, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `polisy-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  showToast(`Экспортировано полисов: ${filteredPolicies.length}.`);
}

async function cancelPolicy(id) {
  const policy = state.policies.find((item) => item.id === id);
  if (!policy || !window.confirm(`Отменить полис ${id} для «${policy.businessName}»?`)) return;
  try {
    await api(`/api/policies/${encodeURIComponent(id)}/status`, { method: 'POST', body: JSON.stringify({ status: 'Отменён' }) });
    await refreshData();
    showToast('Полис отменён. Портфельная аналитика обновлена.');
  } catch (error) { showToast(error.message); }
}

$$('.nav-item').forEach((button) => button.addEventListener('click', () => setView(button.dataset.view)));
$$('[data-go]').forEach((button) => button.addEventListener('click', () => setView(button.dataset.go)));
$('#mobile-menu').addEventListener('click', () => $('#sidebar').classList.toggle('mobile-open'));
$('#open-quote').addEventListener('click', openModal);
$('#open-quote-policies').addEventListener('click', openModal);
$('#close-quote').addEventListener('click', closeModal);
$('#quote-modal').addEventListener('click', (event) => { if (event.target === $('#quote-modal')) closeModal(); });
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && $('#quote-modal').classList.contains('open')) closeModal();
  if (event.key === 'Escape' && $('#claim-modal').classList.contains('open')) closeClaimModal();
  if (event.key === 'Escape' && $('#support-modal').classList.contains('open')) closeSupportModal();
  if (event.key === 'Escape' && $('#profile-modal').classList.contains('open')) hideModal('profile-modal');
  if (event.key === 'Escape' && $('#notifications-modal').classList.contains('open')) hideModal('notifications-modal');
});
$('#calculate-quote').addEventListener('click', async () => {
  const form = $('#quote-form');
  const fields = [...form.querySelectorAll('[name="businessName"], [name="industry"], [name="revenue"], [name="employees"], [name="yearsInBusiness"], [name="product"], [name="coverageLimit"]')];
  const invalid = fields.find((field) => !field.checkValidity());
  if (invalid) { invalid.reportValidity(); return; }
  const button = $('#calculate-quote');
  button.disabled = true;
  button.textContent = 'Считаем тариф…';
  try {
    state.quote = await api('/api/quote', { method: 'POST', body: JSON.stringify(quotePayload()) });
    renderQuote(state.quote);
    setModalStep(2);
  } catch (error) { $('#form-error').textContent = error.message; }
  finally { button.disabled = false; button.innerHTML = 'Рассчитать стоимость <span>→</span>'; }
});
$('#edit-quote').addEventListener('click', () => setModalStep(1));
$('#continue-issue').addEventListener('click', () => setModalStep(3));
$('#quote-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.quote) return setModalStep(1);
  const form = $('#quote-form');
  const fields = ['ownerName', 'email', 'phone'].map((name) => form.elements.namedItem(name));
  const invalid = fields.find((field) => !field.checkValidity());
  if (invalid) { invalid.reportValidity(); return; }
  const button = $('#issue-policy');
  button.disabled = true;
  button.textContent = 'Оформляем полис…';
  try {
    const data = new FormData(form);
    const policy = await api('/api/policies', { method: 'POST', body: JSON.stringify({ ...quotePayload(), ownerName: data.get('ownerName'), email: data.get('email'), phone: data.get('phone') }) });
    $('#success-message').textContent = `Полис ${policy.id} для «${policy.businessName}» оформлен. PDF-документ уже готов.`;
    $('#download-policy').href = `/api/policies/${encodeURIComponent(policy.id)}/pdf`;
    $('#download-policy').onclick = async (downloadEvent) => { downloadEvent.preventDefault(); await downloadPolicy(policy.id); };
    setModalStep(4);
    await refreshData();
  } catch (error) { $('#issue-error').textContent = error.message; }
  finally { button.disabled = false; button.innerHTML = 'Выпустить полис <span>→</span>'; }
});
$('#back-to-dashboard').addEventListener('click', () => { closeModal(); setView('overview'); });
$('#policy-search').addEventListener('input', renderPolicyTable);
$('#status-filter').addEventListener('change', renderPolicyTable);
$('#product-filter').addEventListener('change', renderPolicyTable);
$$('[data-close-support]').forEach((button) => button.addEventListener('click', closeSupportModal));
$('#support-modal').addEventListener('click', (event) => { if (event.target === $('#support-modal')) closeSupportModal(); });
$('#open-support').addEventListener('click', openSupportModal);
$('#support-search').addEventListener('input', renderSupportRequests);
$('#support-status-filter').addEventListener('change', renderSupportRequests);
$('#support-reload').addEventListener('click', async () => { await refreshData(); showToast('Список обращений обновлён.'); });
$('#support-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const button = $('#support-submit');
  button.disabled = true;
  button.textContent = 'Отправляем обращение…';
  try {
    const values = Object.fromEntries(new FormData(form).entries());
    const supportRequest = await api('/api/support', { method: 'POST', body: JSON.stringify(values) });
    $('#support-success-text').textContent = `Номер обращения ${supportRequest.id}. Оно уже появилось в списке команды поддержки.`;
    $('#support-form').hidden = true;
    $('#support-success').hidden = false;
    await refreshData();
  } catch (error) { $('#support-error').textContent = error.message; }
  finally { button.disabled = false; button.innerHTML = 'Отправить обращение <span>→</span>'; }
});
$('#claim-modal').addEventListener('click', (event) => { if (event.target === $('#claim-modal')) closeClaimModal(); });
$('[data-close-claim]').addEventListener('click', closeClaimModal);
$$('[data-action="claim"]').forEach((button) => button.addEventListener('click', () => openClaimModal()));
$$('[data-action="export"]').forEach((button) => button.addEventListener('click', exportPolicies));
$('#claim-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    await api(`/api/policies/${encodeURIComponent(values.get('policyId'))}/claims`, {
      method: 'POST', body: JSON.stringify({ amount: values.get('amount'), note: values.get('note') }),
    });
    closeClaimModal();
    form.reset();
    await refreshData();
    showToast('Убыток зарегистрирован. Аналитика портфеля обновлена.');
  } catch (error) { $('#claim-error').textContent = error.message; }
  finally { button.disabled = false; }
});
document.addEventListener('click', (event) => {
  const downloadButton = event.target.closest('[data-download]');
  if (downloadButton) downloadPolicy(downloadButton.dataset.download);
  const claimButton = event.target.closest('[data-claim]');
  if (claimButton) openClaimModal(claimButton.dataset.claim);
  const cancelButton = event.target.closest('[data-cancel]');
  if (cancelButton) cancelPolicy(cancelButton.dataset.cancel);
  const deleteSupportButton = event.target.closest('[data-delete-support]');
  if (deleteSupportButton) deleteSupportRequest(deleteSupportButton.dataset.deleteSupport);
});
if ($('#chart-period')) $('#chart-period').addEventListener('change', (event) => setChartPeriod(Number(event.target.value)));
$('#products-more').addEventListener('click', () => setView('analytics'));
$('#open-notifications').addEventListener('click', () => { renderNotifications(); showModal('notifications-modal'); });
$('#clear-notifications').addEventListener('click', () => {
  localStorage.setItem('microinsurance-notifications-read', new Date().toISOString());
  renderNotifications();
  showToast('События отмечены как просмотренные. Новые появятся после обновления портфеля.');
});
$('#chart-period').value = String(state.chartMonths);
$('#open-profile').addEventListener('click', openProfileModal);
$('#open-profile-top').addEventListener('click', openProfileModal);
$('#profile-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const name = event.currentTarget.elements.name.value.trim();
  if (name.length < 2) { $('#profile-error').textContent = 'Имя должно содержать хотя бы два символа.'; return; }
  localStorage.setItem('microinsurance-admin-name', name);
  $('#profile-name').textContent = name;
  $('#profile-avatar').textContent = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  $('#open-profile-top').textContent = $('#profile-avatar').textContent;
  hideModal('profile-modal');
  showToast('Имя администратора сохранено в этом браузере.');
});
$$('[data-close-profile]').forEach((button) => button.addEventListener('click', () => hideModal('profile-modal')));
$$('[data-close-notifications]').forEach((button) => button.addEventListener('click', () => hideModal('notifications-modal')));
['profile-modal', 'notifications-modal'].forEach((id) => $(`#${id}`).addEventListener('click', (event) => {
  if (event.target.id === id) hideModal(id);
}));
const storedAdminName = localStorage.getItem('microinsurance-admin-name');
if (storedAdminName) {
  $('#profile-name').textContent = storedAdminName;
  $('#profile-avatar').textContent = storedAdminName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  $('#open-profile-top').textContent = $('#profile-avatar').textContent;
}
document.addEventListener('change', async (event) => {
  const statusSelect = event.target.closest('[data-support-status]');
  if (!statusSelect) return;
  statusSelect.disabled = true;
  try {
    await api(`/api/support/${encodeURIComponent(statusSelect.dataset.supportStatus)}/status`, {
      method: 'POST', body: JSON.stringify({ status: statusSelect.value }),
    });
    await refreshData();
    showToast('Статус обращения обновлён.');
  } catch (error) { showToast(error.message); }
  finally { statusSelect.disabled = false; }
});
$('#claim-form').elements.namedItem('policyId').addEventListener('change', () => { $('#claim-error').textContent = ''; });
$('#claim-form').elements.namedItem('amount').addEventListener('input', () => { $('#claim-error').textContent = ''; });

async function deleteSupportRequest(id) {
  if (!window.confirm(`Удалить решённое обращение ${id}?`)) return;
  try {
    await api(`/api/support/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshData();
    showToast('Решённое обращение удалено.');
  } catch (error) { showToast(error.message); }
}

refreshData();
