const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const customerState = { quote: null, issuedPolicy: null, step: 1 };
const formatMoney = (value) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value || 0)} ₽`;

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Не удалось выполнить запрос.');
  return data;
}

function getFormValues() {
  return Object.fromEntries(new FormData($('#customer-form')).entries());
}

function showStep(step) {
  customerState.step = step;
  $$('.customer-step').forEach((element) => {
    element.classList.toggle('active', Number(element.dataset.customerStep) === step);
  });
  $$('.progress-step').forEach((element) => {
    const number = Number(element.dataset.progressStep);
    element.classList.toggle('active', number === Math.min(step, 3));
    element.classList.toggle('done', number < step);
  });
  ['quote-error', 'issue-error', 'issue-details-error'].forEach((id) => { $(`#${id}`).textContent = ''; });
  $('#quote-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function validateFields(step) {
  const fieldNames = step === 1
    ? ['businessName', 'industry', 'revenue']
    : step === 2
      ? ['product', 'coverageLimit', 'employees', 'yearsInBusiness']
      : ['ownerName', 'email', 'phone'];
  const form = $('#customer-form');
  const invalidField = fieldNames.map((name) => form.elements.namedItem(name)).find((field) => !field.checkValidity());
  if (invalidField) {
    invalidField.reportValidity();
    return false;
  }
  return true;
}

function fillQuoteResult(quote) {
  $('#quote-business-summary').textContent = `${quote.businessName} · ${quote.industryName}`;
  $('#customer-quote-result').innerHTML = `
    <div class="quote-result">
      <div class="quote-result-top"><strong>${escapeHtml(quote.businessName)}</strong><span class="risk-tag">${escapeHtml(quote.riskLevel)} риск · ${quote.riskScore}/100</span></div>
      <div class="quote-result-label">Премия за год — без скрытых платежей</div>
      <div class="quote-result-price">${formatMoney(quote.premium)} <small>/ год</small></div>
      <div class="quote-result-facts">
        <span>Покрытие<strong>${formatMoney(quote.coverageLimit)}</strong></span>
        <span>Защита<strong>${escapeHtml(quote.productName)}</strong></span>
        <span>Сфера<strong>${escapeHtml(quote.industryName)}</strong></span>
        <span>Коэффициент риска<strong>× ${quote.riskFactor}</strong></span>
      </div>
      <div class="quote-result-coverage"><strong>Включено:</strong> ${escapeHtml(quote.coverage)}. Стоимость рассчитана по вашему бизнесу, а не «для всех сразу».</div>
    </div>`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

async function calculateCustomerQuote() {
  if (!validateFields(2)) return;
  const button = $('#calculate-customer-quote');
  button.disabled = true;
  button.textContent = 'Считаем честный тариф…';
  try {
    customerState.quote = await requestJson('/api/quote', {
      method: 'POST', body: JSON.stringify(getFormValues()),
    });
    fillQuoteResult(customerState.quote);
    showStep(3);
  } catch (error) {
    $('#quote-error').textContent = error.message;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Узнать стоимость <span>→</span>';
  }
}

async function issueCustomerPolicy(event) {
  event.preventDefault();
  if (!customerState.quote) return showStep(2);
  if (!validateFields(4)) return;
  const form = $('#customer-form');
  const values = getFormValues();
  const button = $('#submit-customer-policy');
  button.disabled = true;
  button.textContent = 'Готовим вашу защиту…';
  try {
    const policy = await requestJson('/api/policies', {
      method: 'POST',
      body: JSON.stringify({ ...customerState.quote, ...values }),
    });
    customerState.issuedPolicy = policy;
    $('#customer-success-message').textContent = `Полис ${policy.id} для «${policy.businessName}» оформлен. Скачайте документ — он уже готов.`;
    $('#customer-download-link').href = `/api/policies/${encodeURIComponent(policy.id)}/pdf`;
    showStep(5);
  } catch (error) {
    $('#issue-details-error').textContent = error.message;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Получить полис <span>→</span>';
  }
}

$$('[data-start-quote]').forEach((button) => button.addEventListener('click', () => {
  $('#calculator').scrollIntoView({ behavior: 'smooth', block: 'start' });
  window.setTimeout(() => $('#business-name').focus({ preventScroll: true }), 450);
}));

$$('[data-product]').forEach((button) => button.addEventListener('click', () => {
  $('#business-product').value = button.dataset.product;
  $('#calculator').scrollIntoView({ behavior: 'smooth', block: 'start' });
  window.setTimeout(() => $('#business-name').focus({ preventScroll: true }), 450);
}));

$$('[data-next-step]').forEach((button) => button.addEventListener('click', () => {
  const currentStep = customerState.step;
  if (!validateFields(currentStep)) return;
  showStep(Number(button.dataset.nextStep));
}));

$$('[data-prev-step]').forEach((button) => button.addEventListener('click', () => showStep(Number(button.dataset.prevStep))));
$('#calculate-customer-quote').addEventListener('click', calculateCustomerQuote);
$('#customer-form').addEventListener('submit', issueCustomerPolicy);
$('#customer-download-link').addEventListener('click', async (event) => {
  event.preventDefault();
  if (!customerState.issuedPolicy) return;
  try {
    const response = await fetch(`/api/policies/${encodeURIComponent(customerState.issuedPolicy.id)}/pdf`);
    if (!response.ok) throw new Error('Не удалось скачать полис. Обновите страницу и попробуйте ещё раз.');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${customerState.issuedPolicy.id}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    $('#customer-success-message').textContent = error.message;
  }
});
$('#mobile-nav-button').addEventListener('click', () => $('.header-links').classList.toggle('open'));
$$('.header-links a').forEach((link) => link.addEventListener('click', () => $('.header-links').classList.remove('open')));

const customerSupportModal = $('#customer-support-modal');

function openCustomerSupport() {
  $('#customer-support-form').hidden = false;
  $('#customer-support-success').hidden = true;
  $('#customer-support-error').textContent = '';
  customerSupportModal.classList.add('open');
  customerSupportModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeCustomerSupport() {
  customerSupportModal.classList.remove('open');
  customerSupportModal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

$('#faq-support-button').addEventListener('click', openCustomerSupport);
$('#close-customer-support').addEventListener('click', closeCustomerSupport);
$('#finish-customer-support').addEventListener('click', closeCustomerSupport);
customerSupportModal.addEventListener('click', (event) => { if (event.target === customerSupportModal) closeCustomerSupport(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && customerSupportModal.classList.contains('open')) closeCustomerSupport(); });
$('#customer-support-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const button = $('#customer-support-submit');
  button.disabled = true;
  button.textContent = 'Отправляем вашей команде…';
  try {
    const result = await requestJson('/api/support', {
      method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries())),
    });
    $('#customer-support-success-message').textContent = `Номер обращения ${result.id}. Команда ответит на вашу почту.`;
    $('#customer-support-form').hidden = true;
    $('#customer-support-success').hidden = false;
  } catch (error) {
    $('#customer-support-error').textContent = error.message;
  } finally {
    button.disabled = false;
    if (!$('#customer-support-form').hidden) button.innerHTML = 'Отправить обращение <span>→</span>';
  }
});
