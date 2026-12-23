const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'microinsurance-tests-'));
process.env.MICROINSURANCE_DATA_FILE = path.join(dataDirectory, 'policies.json');
process.env.MICROINSURANCE_SUPPORT_FILE = path.join(dataDirectory, 'support-requests.json');

const { calculateQuote, createSamplePolicies, getAnalytics, makePdf, createServer, savePolicies, saveSupportRequests } = require('../server');
const server = createServer();
let baseUrl;

const validQuote = {
  businessName: 'ИП Тестова',
  industry: 'retail',
  product: 'property',
  revenue: 5_000_000,
  employees: 5,
  yearsInBusiness: 3,
  coverageLimit: 1_000_000,
};

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  savePolicies(createSamplePolicies());
  saveSupportRequests([]);
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  fs.rmSync(dataDirectory, { recursive: true, force: true });
  delete process.env.MICROINSURANCE_DATA_FILE;
  delete process.env.MICROINSURANCE_SUPPORT_FILE;
});

test('calculates a positive premium and a bounded risk score', () => {
  const quote = calculateQuote(validQuote);

  assert.ok(quote.premium >= 2_500);
  assert.ok(quote.riskScore >= 10 && quote.riskScore <= 95);
  assert.equal(quote.coverageLimit, 1_000_000);
  assert.equal(quote.industryName, 'Розничная торговля');
});

test('higher-risk business profile receives a higher score and premium', () => {
  const stable = calculateQuote({ ...validQuote, industry: 'services', yearsInBusiness: 12 });
  const higherRisk = calculateQuote({ ...validQuote, industry: 'manufacturing', yearsInBusiness: 0, employees: 80 });

  assert.ok(higherRisk.riskScore > stable.riskScore);
  assert.ok(higherRisk.premium > stable.premium);
});

test('rejects invalid quote inputs', () => {
  assert.throws(() => calculateQuote({ ...validQuote, revenue: 0 }), /Выручка/);
  assert.throws(() => calculateQuote({ ...validQuote, industry: 'unknown' }), /Выберите/);
  assert.throws(() => calculateQuote({ ...validQuote, employees: 1.5 }), /сотрудников/);
});

test('accepts tariff values at all documented lower and upper boundaries', () => {
  const lowest = calculateQuote({ ...validQuote, businessName: 'IP', revenue: 100_000, employees: 1, yearsInBusiness: 0, coverageLimit: 100_000 });
  const highest = calculateQuote({ ...validQuote, businessName: 'ООО ' + 'Я'.repeat(116), revenue: 1_000_000_000, employees: 5_000, yearsInBusiness: 100, coverageLimit: 50_000_000 });

  assert.equal(lowest.revenue, 100_000);
  assert.equal(lowest.coverageLimit, 100_000);
  assert.equal(highest.revenue, 1_000_000_000);
  assert.equal(highest.coverageLimit, 50_000_000);
  assert.ok(highest.riskScore <= 95);
});

test('rejects non-step coverage and quote values just outside supported boundaries', () => {
  assert.throws(() => calculateQuote({ ...validQuote, businessName: 'Бизнес', coverageLimit: 150_001 }), /шагом 100 000/);
  assert.throws(() => calculateQuote({ ...validQuote, revenue: 99_999 }), /Выручка/);
  assert.throws(() => calculateQuote({ ...validQuote, revenue: 1_000_000_001 }), /Выручка/);
  assert.throws(() => calculateQuote({ ...validQuote, employees: 5_001 }), /сотрудников/);
  assert.throws(() => calculateQuote({ ...validQuote, yearsInBusiness: -1 }), /Срок работы/);
  assert.throws(() => calculateQuote({ ...validQuote, yearsInBusiness: 101 }), /Срок работы/);
});

test('calculates portfolio loss, combined ratio, and break-even premium', () => {
  const analytics = getAnalytics([
    { premium: 100_000, claimAmount: 20_000, status: 'Активен', createdAt: new Date().toISOString(), product: 'property' },
    { premium: 100_000, claimAmount: 10_000, status: 'Активен', createdAt: new Date().toISOString(), product: 'cyber' },
    { premium: 500_000, claimAmount: 490_000, status: 'Отменён', createdAt: new Date().toISOString(), product: 'liability' },
  ]);

  assert.equal(analytics.writtenPremium, 200_000);
  assert.equal(analytics.claims, 30_000);
  assert.equal(analytics.lossRatio, 0.15);
  assert.ok(Math.abs(analytics.combinedRatio - 0.43) < 1e-12);
  assert.ok(Math.abs(analytics.breakEvenPremium - 30_000 / 0.72) < 1e-9);
  assert.equal(analytics.monthly.length, 6);
});

test('supports bounded analytics periods including one and twenty-four months', () => {
  const sample = createSamplePolicies();
  assert.equal(getAnalytics(sample, 1).monthly.length, 1);
  assert.equal(getAnalytics(sample, 24).monthly.length, 24);
  assert.equal(getAnalytics(sample, 500).monthly.length, 24);
  assert.equal(getAnalytics(sample, -5).monthly.length, 1);
});

test('creates a downloadable PDF with a valid header and cross-reference table', () => {
  const policy = {
    ...calculateQuote(validQuote), id: 'MI-TEST0001', createdAt: new Date().toISOString(),
    customer: { ownerName: 'Анна Иванова', email: 'anna@example.ru', phone: '+7 900 000-00-00' },
  };
  const pdf = makePdf(policy);
  const contents = pdf.toString('ascii');
  const startXref = Number(contents.match(/startxref\n(\d+)/)[1]);
  const contentStream = contents.match(/8 0 obj\n<< \/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/);
  const contentStart = contentStream.index + contentStream[0].length;
  const decodedContent = zlib.inflateSync(pdf.subarray(contentStart, contentStart + Number(contentStream[1]))).toString('ascii');

  assert.equal(pdf.subarray(0, 8).toString(), '%PDF-1.7');
  assert.ok(pdf.includes(Buffer.from('xref')));
  assert.ok(pdf.includes(Buffer.from('/Subtype /Type0')));
  assert.ok(pdf.includes(Buffer.from('/FontFile2')));
  assert.ok(decodedContent.includes(Buffer.from('Анна Иванова', 'utf16le').swap16().toString('hex').toUpperCase()));
  assert.ok(contents.startsWith('xref\n', startXref));
  assert.ok(decodedContent.includes(Buffer.from('СТРАХОВАЯ ПРЕМИЯ  /  12 МЕСЯЦЕВ', 'utf16le').swap16().toString('hex').toUpperCase()));
});

test('serves the customer storefront, separate admin panel, and support controls', async () => {
  const [pageResponse, adminResponse, customerScriptResponse, adminScriptResponse, policiesResponse, analyticsResponse, supportStylesResponse] = await Promise.all([
    fetch(`${baseUrl}/`), fetch(`${baseUrl}/admin`), fetch(`${baseUrl}/customer.js`), fetch(`${baseUrl}/app.js`),
    fetch(`${baseUrl}/api/policies`), fetch(`${baseUrl}/api/analytics`), fetch(`${baseUrl}/support.css`),
  ]);
  const [page, adminPage, customerScript, adminScript, policies, analytics, supportStyles] = await Promise.all([
    pageResponse.text(), adminResponse.text(), customerScriptResponse.text(), adminScriptResponse.text(), policiesResponse.json(), analyticsResponse.json(), supportStylesResponse.text(),
  ]);

  assert.equal(pageResponse.status, 200);
  assert.match(page, /id="customer-form"/);
  assert.match(page, /data-customer-step="4"/);
  assert.match(page, /customer-support-form/);
  assert.match(customerScript, /calculateCustomerQuote/);
  assert.match(customerScript, /api\/support/);
  assert.equal(adminResponse.status, 200);
  assert.match(adminPage, /Зарегистрировать убыток/);
  assert.match(adminPage, /id="view-support"/);
  assert.match(adminScript, /function renderSupportRequests/);
  assert.match(adminScript, /function exportPolicies/);
  assert.match(adminScript, /clear-notifications/);
  assert.match(adminScript, /function openProfileModal/);
  assert.match(adminPage, /notification-clear/);
  assert.equal(policies.length, 8);
  assert.equal(analytics.activePolicies, 8);
  const yearResponse = await fetch(`${baseUrl}/api/analytics?months=12`);
  const yearAnalytics = await yearResponse.json();
  assert.equal(yearAnalytics.monthly.length, 12);
  assert.equal((await fetch(`${baseUrl}/admin/`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/customer.css`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/missing-route`)).status, 404);
});

test('quotes over HTTP and returns a validation error for bad input', async () => {
  const quoteResponse = await fetch(`${baseUrl}/api/quote`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(validQuote),
  });
  const quote = await quoteResponse.json();
  const invalidResponse = await fetch(`${baseUrl}/api/quote`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...validQuote, revenue: 1 }),
  });
  const error = await invalidResponse.json();

  assert.equal(quoteResponse.status, 200);
  assert.ok(quote.premium > 0);
  assert.equal(invalidResponse.status, 400);
  assert.match(error.error, /Выручка/);
});

test('handles malformed JSON and oversized API payloads with client error responses', async () => {
  const malformed = await fetch(`${baseUrl}/api/quote`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not-json',
  });
  const malformedError = await malformed.json();
  const oversized = await fetch(`${baseUrl}/api/quote`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(100_001),
  });
  const oversizedError = await oversized.json();

  assert.equal(malformed.status, 400);
  assert.match(malformedError.error, /JSON/);
  assert.equal(oversized.status, 413);
  assert.match(oversizedError.error, /Слишком большой/);
});

test('issues a policy, records a claim, and updates portfolio analytics', async () => {
  const issueResponse = await fetch(`${baseUrl}/api/policies`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...validQuote, ownerName: 'Анна Тестова', email: 'anna@example.ru', phone: '+7 900 000-00-00' }),
  });
  const policy = await issueResponse.json();
  const claimResponse = await fetch(`${baseUrl}/api/policies/${policy.id}/claims`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: 45_000, note: 'Повреждено оборудование' }),
  });
  const claimResult = await claimResponse.json();
  const analytics = await (await fetch(`${baseUrl}/api/analytics`)).json();

  assert.equal(issueResponse.status, 201);
  assert.equal(policy.customer.email, 'anna@example.ru');
  assert.equal(claimResponse.status, 201);
  assert.equal(claimResult.claim.amount, 45_000);
  assert.equal(analytics.claims, createSamplePolicies().reduce((sum, item) => sum + item.claimAmount, 0) + 45_000);
});

test('policy issuance validates contact fields without persisting partial records', async () => {
  const originalCount = (await (await fetch(`${baseUrl}/api/policies`)).json()).length;
  const cases = [
    [{ ...validQuote }, /имя владельца/],
    [{ ...validQuote, ownerName: 'А', email: 'anna@example.ru', phone: '+79000000000' }, /имя владельца/],
    [{ ...validQuote, ownerName: 'Анна', email: 'bad-email', phone: '+79000000000' }, /email/],
    [{ ...validQuote, ownerName: 'Анна', email: 'anna@example.ru', phone: 'letters-only' }, /телефон/],
    [{ ...validQuote, ownerName: 'Анна', email: 'anna@example.ru', phone: '+7900000000000000' }, /телефон/],
  ];

  for (const [body, expectedMessage] of cases) {
    const response = await fetch(`${baseUrl}/api/policies`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, 400);
    assert.match(result.error, expectedMessage);
  }
  assert.equal((await (await fetch(`${baseUrl}/api/policies`)).json()).length, originalCount);
});

test('cancels a policy and rejects invalid or duplicate claims', async () => {
  const policy = createSamplePolicies()[0];
  const invalidClaim = await fetch(`${baseUrl}/api/policies/${policy.id}/claims`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: -2 }),
  });
  const cancellation = await fetch(`${baseUrl}/api/policies/${policy.id}/status`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'Отменён' }),
  });
  const duplicateClaim = await fetch(`${baseUrl}/api/policies/${policy.id}/claims`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 500 }),
  });
  const [cancelledPolicy, duplicateError] = await Promise.all([cancellation.json(), duplicateClaim.json()]);

  assert.equal(invalidClaim.status, 400);
  assert.equal(cancellation.status, 200);
  assert.equal(cancelledPolicy.status, 'Отменён');
  assert.equal(duplicateClaim.status, 409);
  assert.match(duplicateError.error, /активного полиса/);
});

test('limits aggregate claims to policy coverage and accepts the exact remaining limit', async () => {
  const policy = { ...calculateQuote(validQuote), id: 'MI-LIMITTEST', status: 'Активен', claims: [{ amount: 250_000 }] };
  savePolicies([policy]);
  const exactLimitResponse = await fetch(`${baseUrl}/api/policies/${policy.id}/claims`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 750_000 }),
  });
  const exactLimitResult = await exactLimitResponse.json();
  const overLimitResponse = await fetch(`${baseUrl}/api/policies/${policy.id}/claims`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 1 }),
  });
  const overLimitResult = await overLimitResponse.json();

  assert.equal(exactLimitResponse.status, 201);
  assert.equal(exactLimitResult.claim.amount, 750_000);
  assert.equal(overLimitResponse.status, 400);
  assert.match(overLimitResult.error, /превышает страховое покрытие/);
});

test('downloads PDF for an existing policy and returns 404 for a missing one', async () => {
  const policy = createSamplePolicies()[0];
  const pdfResponse = await fetch(`${baseUrl}/api/policies/${policy.id}/pdf`);
  const missingResponse = await fetch(`${baseUrl}/api/policies/MI-MISSING/pdf`);
  const pdf = Buffer.from(await pdfResponse.arrayBuffer());

  assert.equal(pdfResponse.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.subarray(0, 8).toString(), '%PDF-1.7');
  assert.equal(missingResponse.status, 404);
});

test('creates support requests, validates input, and updates request status', async () => {
  const invalidResponse = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'А', email: 'invalid', topic: 'Вопрос по полису', message: 'коротко' }),
  });
  const invalidError = await invalidResponse.json();
  const createResponse = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Анна Иванова', email: 'anna@example.ru', topic: 'Вопрос по полису', policyId: createSamplePolicies()[0].id, message: 'Подскажите, как изменить данные полиса?' }),
  });
  const request = await createResponse.json();
  const list = await (await fetch(`${baseUrl}/api/support`)).json();
  const updateResponse = await fetch(`${baseUrl}/api/support/${request.id}/status`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'В работе' }),
  });
  const updated = await updateResponse.json();

  assert.equal(invalidResponse.status, 400);
  assert.match(invalidError.error, /имя/);
  assert.equal(createResponse.status, 201);
  assert.match(request.id, /^SUP-/);
  assert.equal(request.policyId, createSamplePolicies()[0].id);
  assert.equal(list.length, 1);
  assert.equal(updateResponse.status, 200);
  assert.equal(updated.status, 'В работе');
});

test('validates support message, email, topic, and linked policy boundaries', async () => {
  const valid = { name: 'Анна', email: 'anna@example.ru', topic: 'Вопрос по страховке', message: 'Это сообщение содержит десять символов.' };
  const validResponse = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid),
  });
  const validRequest = await validResponse.json();
  const tooLongMessage = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...valid, message: 'я'.repeat(2001) }),
  });
  const invalidTopic = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...valid, topic: 'Неизвестная тема' }),
  });
  const unknownPolicy = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...valid, policyId: 'MI-DOES-NOT-EXIST' }),
  });

  assert.equal(validResponse.status, 201);
  assert.equal(validRequest.name, 'Анна');
  assert.equal(tooLongMessage.status, 400);
  assert.equal(invalidTopic.status, 400);
  assert.equal(unknownPolicy.status, 400);
  assert.equal((await (await fetch(`${baseUrl}/api/support`)).json()).length, 1);
});

test('only deletes solved support requests and reports missing identifiers', async () => {
  const create = await fetch(`${baseUrl}/api/support`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Иван', email: 'ivan@example.ru', topic: 'Другое', message: 'Нужна помощь с документами по страховке.' }),
  });
  const request = await create.json();
  const prematureDelete = await fetch(`${baseUrl}/api/support/${request.id}`, { method: 'DELETE' });
  const missingDelete = await fetch(`${baseUrl}/api/support/SUP-MISSING1`, { method: 'DELETE' });
  await fetch(`${baseUrl}/api/support/${request.id}/status`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'Решено' }),
  });
  const deleteResponse = await fetch(`${baseUrl}/api/support/${request.id}`, { method: 'DELETE' });
  const deleted = await deleteResponse.json();

  assert.equal(prematureDelete.status, 409);
  assert.equal(missingDelete.status, 404);
  assert.equal(deleteResponse.status, 200);
  assert.equal(deleted.deleted, true);
  assert.equal((await (await fetch(`${baseUrl}/api/support`)).json()).length, 0);
});
