const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const ROOT = __dirname;
const DATA_FILE = process.env.MICROINSURANCE_DATA_FILE || path.join(ROOT, 'data', 'policies.json');
const DATA_DIR = path.dirname(DATA_FILE);
const SUPPORT_FILE = process.env.MICROINSURANCE_SUPPORT_FILE || path.join(DATA_DIR, 'support-requests.json');
const PORT = Number(process.env.PORT || 3000);

const products = {
  property: { name: 'Защита имущества', rate: 0.012, coverage: 'Пожар, залив, кража и повреждение оборудования' },
  liability: { name: 'Ответственность бизнеса', rate: 0.009, coverage: 'Ответственность перед клиентами и третьими лицами' },
  cyber: { name: 'Киберзащита', rate: 0.016, coverage: 'Киберинциденты, утечка данных и простой сервисов' },
};

const industries = {
  retail: { name: 'Розничная торговля', risk: 1.12 },
  food: { name: 'Кафе и общепит', risk: 1.35 },
  services: { name: 'Услуги', risk: 0.9 },
  manufacturing: { name: 'Производство', risk: 1.48 },
  ecommerce: { name: 'Интернет-магазин', risk: 1.05 },
};

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadPolicies() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    } catch (error) {
      console.error('Could not read policies.json:', error.message);
    }
  }
  const sample = createSamplePolicies();
  savePolicies(sample);
  return sample;
}

function savePolicies(policies) {
  const temporaryFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(policies, null, 2));
  fs.renameSync(temporaryFile, DATA_FILE);
}

function loadSupportRequests() {
  if (!fs.existsSync(SUPPORT_FILE)) return [];
  try {
    const requests = JSON.parse(fs.readFileSync(SUPPORT_FILE, 'utf8'));
    return Array.isArray(requests) ? requests : [];
  } catch (error) {
    console.error('Could not read support-requests.json:', error.message);
    return [];
  }
}

function saveSupportRequests(requests) {
  fs.mkdirSync(path.dirname(SUPPORT_FILE), { recursive: true });
  const temporaryFile = `${SUPPORT_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(requests, null, 2));
  fs.renameSync(temporaryFile, SUPPORT_FILE);
}

function createSupportRequest(input) {
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim();
  const message = String(input.message || '').trim();
  const topic = String(input.topic || 'Вопрос по страховке').trim();
  if (name.length < 2 || name.length > 100) throw new Error('Укажите имя длиной от 2 до 100 символов.');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Укажите корректный адрес электронной почты.');
  if (message.length < 10 || message.length > 2000) throw new Error('Сообщение должно содержать от 10 до 2 000 символов.');
  const allowedTopics = ['Вопрос по страховке', 'Вопрос по полису', 'Помощь с выплатой', 'Другое'];
  if (!allowedTopics.includes(topic)) throw new Error('Выберите тему обращения из списка.');
  return {
    id: `SUP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    name, email, topic, message,
    policyId: String(input.policyId || '').trim().slice(0, 40),
    status: 'Новое', createdAt: new Date().toISOString(),
  };
}

function createSamplePolicies() {
  const samples = [
    ['ИП Иванова', 'property', 'retail', 16400, 5600000, 6, 5, 7400, 'Активен'],
    ['ООО «Зерно»', 'liability', 'food', 24000, 9800000, 12, 7, 24500, 'Активен'],
    ['ИП Соколов', 'cyber', 'ecommerce', 15200, 4200000, 3, 3, 0, 'Активен'],
    ['ООО «Точка роста»', 'property', 'services', 11200, 3100000, 4, 8, 1800, 'Активен'],
    ['ИП Ким', 'liability', 'retail', 13800, 4600000, 5, 4, 9200, 'Активен'],
    ['ООО «Литейка»', 'property', 'manufacturing', 37000, 14500000, 25, 11, 43800, 'Активен'],
    ['ИП Орлова', 'cyber', 'services', 12600, 3900000, 2, 6, 0, 'Активен'],
    ['ООО «Брусника»', 'liability', 'food', 21600, 8300000, 9, 5, 16400, 'Активен'],
  ];
  const now = Date.now();
  return samples.map((row, index) => {
    const [businessName, product, industry, premium, revenue, employees, yearsInBusiness, claimAmount, status] = row;
    const date = new Date(now);
    date.setDate(12);
    date.setMonth(date.getMonth() - (index % 6));
    return {
      id: `MI-${String(2026001 + index)}`,
      businessName, product, productName: products[product].name,
      industry, industryName: industries[industry].name,
      premium, revenue, employees, yearsInBusiness, claimAmount,
      riskScore: Math.min(92, 25 + Math.round(industries[industry].risk * 20) + Math.max(0, 5 - yearsInBusiness) * 3),
      riskLevel: 'standard', status, createdAt: date.toISOString(),
      customer: { ownerName: 'Демо-клиент', email: 'demo@example.ru', phone: '+7 900 000-00-00' },
      coverage: products[product].coverage,
      isDemo: true,
    };
  });
}

function calculateQuote(input) {
  const businessName = String(input.businessName || '').trim();
  const product = products[input.product];
  const industry = industries[input.industry];
  const requestedCoverageLimit = Number(input.coverageLimit);
  const revenue = Number(input.revenue);
  const employees = Number(input.employees);
  const yearsInBusiness = Number(input.yearsInBusiness);
  const coverageLimit = requestedCoverageLimit;

  if (businessName.length < 2 || businessName.length > 120) throw new Error('Укажите название бизнеса (от 2 до 120 символов).');
  if (!product || !industry) throw new Error('Выберите страховой продукт и сферу бизнеса.');
  if (!Number.isFinite(revenue) || revenue < 100000 || revenue > 1000000000) throw new Error('Выручка должна быть от 100 000 до 1 000 000 000 ₽.');
  if (!Number.isInteger(employees) || employees < 1 || employees > 5000) throw new Error('Количество сотрудников должно быть от 1 до 5 000.');
  if (!Number.isInteger(yearsInBusiness) || yearsInBusiness < 0 || yearsInBusiness > 100) throw new Error('Срок работы бизнеса должен быть от 0 до 100 лет.');
  if (!Number.isFinite(coverageLimit) || coverageLimit < 100000 || coverageLimit > 50000000 || coverageLimit % 100000 !== 0) throw new Error('Выберите покрытие от 100 000 до 50 000 000 ₽ с шагом 100 000 ₽.');

  let score = 30;
  score += Math.round((industry.risk - 1) * 35);
  score += yearsInBusiness < 2 ? 15 : yearsInBusiness < 5 ? 7 : -4;
  score += employees > 50 ? 8 : employees > 15 ? 4 : 0;
  score += revenue / employees > 5000000 ? 5 : 0;
  score = Math.max(10, Math.min(95, score));

  const riskFactor = 0.78 + score / 100;
  const premium = Math.max(2500, Math.round(coverageLimit * product.rate * industry.risk * riskFactor * 1.22 / 100) * 100);
  const level = score < 40 ? 'Низкий' : score < 65 ? 'Умеренный' : 'Повышенный';
  return {
    businessName, product: input.product, productName: product.name,
    industry: input.industry, industryName: industry.name,
    revenue, employees, yearsInBusiness, coverageLimit, premium,
    riskScore: score, riskLevel: level, riskFactor: Number(riskFactor.toFixed(2)),
    coverage: product.coverage,
    breakdown: { baseRate: product.rate, industryFactor: industry.risk, expenseAndAcquisitionLoading: 0.22 },
  };
}

function getAnalytics(policies, monthCount = 6) {
  const monthsToShow = Math.max(1, Math.min(24, Math.trunc(Number(monthCount) || 6)));
  const active = policies.filter((policy) => policy.status === 'Активен');
  const writtenPremium = active.reduce((sum, policy) => sum + policy.premium, 0);
  const claims = active.reduce((sum, policy) => sum + (policy.claims || []).reduce((total, claim) => total + claim.amount, 0) + (policy.claimAmount || 0), 0);
  const lossRatio = writtenPremium ? claims / writtenPremium : 0;
  const expenseRatio = 0.28;
  const breakEvenPremium = expenseRatio < 1 ? claims / (1 - expenseRatio) : 0;
  const monthly = Array.from({ length: monthsToShow }, (_, index) => {
    const month = new Date();
    month.setDate(1);
    month.setMonth(month.getMonth() - (monthsToShow - 1 - index));
    const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const items = active.filter((policy) => policy.createdAt.startsWith(key));
    return {
      label: month.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', ''),
      premium: items.reduce((sum, policy) => sum + policy.premium, 0),
      policies: items.length,
    };
  });
  const byProduct = Object.entries(products).map(([key, product]) => {
    const items = active.filter((policy) => policy.product === key);
    return { name: product.name, policies: items.length, premium: items.reduce((sum, policy) => sum + policy.premium, 0) };
  });
  return {
    totalPolicies: policies.length, activePolicies: active.length, writtenPremium, claims,
    lossRatio, expenseRatio, combinedRatio: lossRatio + expenseRatio,
    breakEvenPremium, monthly, byProduct,
  };
}

function escapePdfText(value) {
  return [...String(value)].map((character) => {
    const codePoint = character.codePointAt(0);
    return (codePoint <= 0xFFFF ? codePoint : 0xFFFD).toString(16).padStart(4, '0');
  }).join('').toUpperCase();
}

function findFontTable(fontData, tag) {
  const tableCount = fontData.readUInt16BE(4);
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16;
    if (fontData.toString('ascii', record, record + 4) === tag) return fontData.readUInt32BE(record + 8);
  }
  return -1;
}

function getGlyphIndex(fontData, codePoint) {
  const cmapOffset = findFontTable(fontData, 'cmap');
  if (cmapOffset < 0) return 0;
  const subtableCount = fontData.readUInt16BE(cmapOffset + 2);
  let format12 = -1;
  let format4 = -1;
  for (let index = 0; index < subtableCount; index += 1) {
    const record = cmapOffset + 4 + index * 8;
    const offset = cmapOffset + fontData.readUInt32BE(record + 4);
    const format = fontData.readUInt16BE(offset);
    if (format === 12) format12 = offset;
    if (format === 4) format4 = offset;
  }
  if (codePoint > 0xFFFF && format12 >= 0) {
    const groupCount = fontData.readUInt32BE(format12 + 12);
    let low = 0;
    let high = groupCount - 1;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const group = format12 + 16 + middle * 12;
      const start = fontData.readUInt32BE(group);
      const end = fontData.readUInt32BE(group + 4);
      if (codePoint < start) high = middle - 1;
      else if (codePoint > end) low = middle + 1;
      else return fontData.readUInt32BE(group + 8) + codePoint - start;
    }
  }
  if (codePoint <= 0xFFFF && format4 >= 0) {
    const segmentCount = fontData.readUInt16BE(format4 + 6) / 2;
    const endCodes = format4 + 14;
    const startCodes = endCodes + segmentCount * 2 + 2;
    const deltas = startCodes + segmentCount * 2;
    const rangeOffsets = deltas + segmentCount * 2;
    for (let index = 0; index < segmentCount; index += 1) {
      if (codePoint > fontData.readUInt16BE(endCodes + index * 2)) continue;
      if (codePoint < fontData.readUInt16BE(startCodes + index * 2)) return 0;
      const delta = fontData.readInt16BE(deltas + index * 2);
      const range = fontData.readUInt16BE(rangeOffsets + index * 2);
      if (range === 0) return (codePoint + delta) & 0xFFFF;
      const glyphOffset = rangeOffsets + index * 2 + range + (codePoint - fontData.readUInt16BE(startCodes + index * 2)) * 2;
      const glyph = fontData.readUInt16BE(glyphOffset);
      return glyph ? (glyph + delta) & 0xFFFF : 0;
    }
  }
  return 0;
}

function makeToUnicodeCMap(codePoints) {
  const entries = [...codePoints].map((codePoint) => {
    const cid = codePoint.toString(16).padStart(4, '0');
    return `<${cid}> <${cid}>`;
  });
  const groups = [];
  for (let offset = 0; offset < entries.length; offset += 100) {
    const group = entries.slice(offset, offset + 100);
    groups.push(`${group.length} beginbfchar\n${group.join('\n')}\nendbfchar`);
  }
  return Buffer.from([
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /MicroInsuranceUnicode def', '/CMapType 2 def',
    '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
    ...groups, 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
  ].join('\n'), 'ascii');
}

function makePdf(policy) {
  const startedAt = new Date(policy.createdAt);
  const expiresAt = new Date(startedAt);
  expiresAt.setFullYear(expiresAt.getFullYear() + 1);
  const date = (value) => new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' }).format(value);
  const dateShort = (value) => new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(value);
  const safe = (value) => value || 'Не указано';
  const rubles = (value) => `${Number(value || 0).toLocaleString('ru-RU')} руб.`;
  const color = {
    green: '0.16 0.34 0.25', forest: '0.12 0.27 0.20', sage: '0.91 0.94 0.89',
    paper: '0.97 0.97 0.94', ink: '0.16 0.21 0.17', muted: '0.42 0.47 0.42',
    line: '0.87 0.89 0.84', white: '1 1 1', gold: '0.71 0.56 0.36',
  };
  const commands = [];
  const fontPath = ['C:\\Windows\\Fonts\\arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((candidate) => fs.existsSync(candidate));
  const fontData = fontPath ? fs.readFileSync(fontPath) : null;
  const codePoints = new Set([0x20]);
  const rect = (x, y, width, height, fill, stroke) => {
    commands.push(`${fill ? `${color[fill]} rg` : ''} ${stroke ? `${color[stroke]} RG 0.8 w` : ''} ${x} ${y} ${width} ${height} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
  };
  const line = (x1, y1, x2, y2, stroke = 'line', width = 0.8) => {
    commands.push(`${color[stroke]} RG ${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };
  const text = (value, x, y, size = 10, font = 'F1', fill = 'ink', maxWidth = 500) => {
    const normalizedValue = [...String(safe(value))].map((character) => character.codePointAt(0) > 0xFFFF ? '�' : character).join('');
    let fittedSize = size;
    while ([...normalizedValue].length * fittedSize * 0.54 > maxWidth && fittedSize > 7) fittedSize -= 0.5;
    for (const character of normalizedValue) codePoints.add(character.codePointAt(0));
    commands.push(`BT /${font} ${fittedSize} Tf ${color[fill]} rg 1 0 0 1 ${x} ${y} Tm <${escapePdfText(normalizedValue)}> Tj ET`);
  };
  const label = (value, x, y) => text(value.toUpperCase(), x, y, 7, 'F2', 'muted');
  const shield = () => {
    commands.push(`${color.sage} rg 1.4 w ${color.green} RG 38 754 m 56 762 l 74 754 l 74 738 l 69 722 l 56 705 l 43 722 l 38 738 l h B`);
    commands.push(`${color.green} RG 1.5 w 47 736 m 53 730 l 65 743 l S`);
  };

  rect(0, 0, 595, 842, 'white');
  rect(0, 688, 595, 154, 'paper');
  rect(0, 829, 595, 13, 'green');
  shield();
  text('тихая гавань', 87, 772, 15, 'F2', 'forest');
  text('СТРАХОВАНИЕ МАЛОГО БИЗНЕСА', 87, 756, 7, 'F1', 'muted');
  text('ПОЛИС СФОРМИРОВАН', 395, 773, 7, 'F2', 'muted', 145);
  text(safe(policy.id), 395, 755, 12, 'F2', 'forest', 145);
  line(42, 718, 553, 718);
  label('ДОКУМЕНТ СТРАХОВАНИЯ', 43, 696);
  text('Ваш бизнес. Под нашей защитой.', 42, 644, 24, 'F3', 'forest', 490);
  text('Основные условия страхового покрытия собраны на одной странице.', 43, 622, 9, 'F1', 'muted');

  rect(42, 552, 511, 48, 'green');
  label('СТРАХОВАЯ ЗАЩИТА', 58, 582);
  text(policy.productName || 'Защита малого бизнеса', 58, 562, 14, 'F2', 'white', 300);
  text('Действует с', 386, 582, 7, 'white');
  text(dateShort(startedAt), 386, 566, 9, 'F2', 'white');
  text('до', 488, 582, 7, 'white');
  text(dateShort(expiresAt), 488, 566, 8, 'F2', 'white', 63);

  label('СТРАХОВАТЕЛЬ', 43, 528);
  text(policy.businessName, 43, 509, 13, 'F2', 'ink', 248);
  text(policy.industryName, 43, 493, 9, 'F1', 'muted', 248);
  label('ПРЕДСТАВИТЕЛЬ', 315, 528);
  text(policy.customer?.ownerName || 'Представитель бизнеса', 315, 509, 11, 'F2', 'ink');
  text(policy.customer?.email || '', 315, 493, 9, 'F1', 'muted', 235);
  text(policy.customer?.phone || '', 315, 480, 9, 'F1', 'muted', 235);

  line(43, 465, 552, 465);
  label('ЧТО ВХОДИТ В ПОКРЫТИЕ', 43, 444);
  text(policy.coverage || 'Условия покрытия согласно выбранному продукту.', 43, 425, 10, 'F1', 'ink', 500);
  label('СФЕРА ДЕЯТЕЛЬНОСТИ', 43, 389);
  text(policy.industryName, 43, 371, 11, 'F2', 'ink');
  label('СТРАХОВОЙ РИСК', 315, 389);
  text(`${policy.riskLevel || 'Стандартный'}  /  ${policy.riskScore || 0} из 100`, 315, 371, 11, 'F2', 'ink');

  rect(42, 276, 511, 65, 'paper');
  label('ЛИМИТ ОТВЕТСТВЕННОСТИ', 58, 319);
  text(rubles(policy.coverageLimit), 58, 291, 18, 'F2', 'forest', 235);
  line(315, 287, 315, 330, 'line');
  label('СТРАХОВАЯ ПРЕМИЯ  /  12 МЕСЯЦЕВ', 334, 319);
  text(rubles(policy.premium), 334, 291, 18, 'F2', 'forest', 205);

  label('ДАННЫЕ ДЛЯ ОФОРМЛЕНИЯ', 43, 250);
  text(`Выручка бизнеса: ${rubles(policy.revenue)} в год`, 43, 230, 9, 'F1', 'ink', 245);
  text(`Команда: ${Number(policy.employees || 0)} сотрудников`, 43, 214, 9, 'F1', 'ink', 245);
  text(`Стаж бизнеса: ${Number(policy.yearsInBusiness || 0)} лет`, 315, 230, 9, 'F1', 'ink', 235);
  text(`Дата выпуска: ${date(startedAt)}`, 315, 214, 9, 'F1', 'ink', 235);

  line(43, 184, 552, 184);
  rect(43, 96, 33, 33, 'sage');
  text('i', 56, 107, 14, 'F3', 'green');
  label('ВАЖНАЯ ИНФОРМАЦИЯ', 89, 166);
  text('Документ подтверждает оформление демонстрационного полиса.', 89, 147, 8, 'F1', 'muted');
  text('Окончательные условия, исключения и порядок выплаты определяются', 89, 133, 8, 'F1', 'muted');
  text('правилами страхования и договором, действующими для выбранного продукта.', 89, 119, 8, 'F1', 'muted');
  text('Тихая гавань  /  Страхование малого бизнеса', 43, 64, 8, 'F2', 'forest', 270);
  text('Сформировано онлайн  ·  hello@tihaya-gavan.ru', 334, 64, 8, 'F1', 'muted', 218);
  line(43, 51, 552, 51);
  text('СПОКОЙНЕЕ ДЕЛАТЬ СВОЁ.', 43, 35, 7, 'F2', 'green');
  text(safe(policy.id), 501, 35, 8, 'F2', 'green');

  const stream = Buffer.from(commands.join('\n'), 'ascii');
  let objects;
  if (fontData) {
    const maxCodePoint = Math.max(...codePoints);
    const glyphMap = Buffer.alloc((maxCodePoint + 1) * 2);
    for (const codePoint of codePoints) glyphMap.writeUInt16BE(getGlyphIndex(fontData, codePoint), codePoint * 2);
    const toUnicode = makeToUnicodeCMap(codePoints);
    const compressedUnicode = zlib.deflateSync(toUnicode);
    const compressedGlyphMap = zlib.deflateSync(glyphMap);
    const compressedFont = zlib.deflateSync(fontData);
    const compressedStream = zlib.deflateSync(stream);
    objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 4 0 R /F3 4 0 R >> >> /Contents 8 0 R >>',
      '<< /Type /Font /Subtype /Type0 /BaseFont /Arial /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 7 0 R >>',
      '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Arial /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 6 0 R /CIDToGIDMap 9 0 R /DW 560 >>',
      '<< /Type /FontDescriptor /FontName /Arial /Flags 32 /FontBBox [-665 -325 2000 1056] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 716 /StemV 80 /FontFile2 10 0 R >>',
      { dictionary: `<< /Length ${compressedUnicode.length} /Filter /FlateDecode >>`, stream: compressedUnicode },
      { dictionary: `<< /Length ${compressedStream.length} /Filter /FlateDecode >>`, stream: compressedStream },
      { dictionary: `<< /Length ${compressedGlyphMap.length} /Filter /FlateDecode >>`, stream: compressedGlyphMap },
      { dictionary: `<< /Length ${compressedFont.length} /Filter /FlateDecode /Length1 ${fontData.length} >>`, stream: compressedFont },
    ];
  } else {
    objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 4 0 R /F3 4 0 R >> >> /Contents 7 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>',
      `<< /Length ${stream.length} >>\nstream\n${stream.toString('binary')}\nendstream`,
    ];
  }
  const chunks = [Buffer.from('%PDF-1.7\n', 'ascii')];
  const offsets = [0];
  let length = chunks[0].length;
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(length);
    const item = objects[index];
    const header = Buffer.from(`${index + 1} 0 obj\n${typeof item === 'string' ? item : item.dictionary}\n${typeof item === 'string' ? '' : 'stream\n'}`, 'binary');
    chunks.push(header);
    length += header.length;
    if (typeof item !== 'string') {
      chunks.push(item.stream, Buffer.from('\nendstream\n', 'ascii'));
      length += item.stream.length + Buffer.byteLength('\nendstream\n');
    }
    const end = Buffer.from('endobj\n', 'ascii');
    chunks.push(end);
    length += end.length;
  }
  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  chunks.push(Buffer.from(xref, 'ascii'));
  return Buffer.concat(chunks);
}

function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 100_000) {
      const error = new Error('Слишком большой запрос.');
      error.statusCode = 413;
      throw error;
    }
  }
  try { return JSON.parse(body || '{}'); }
  catch {
    const error = new Error('Некорректный JSON в теле запроса.');
    error.statusCode = 400;
    throw error;
  }
}

async function handleApi(request, response, url) {
  if (request.method === 'GET' && url.pathname === '/api/health') return sendJson(response, 200, { status: 'ok' });
  if (request.method === 'POST' && url.pathname === '/api/quote') {
    try { return sendJson(response, 200, calculateQuote(await readJson(request))); }
    catch (error) { return sendJson(response, error.statusCode || 400, { error: error.message || 'Некорректные данные.' }); }
  }
  if (request.method === 'GET' && url.pathname === '/api/policies') {
    const policies = loadPolicies().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sendJson(response, 200, policies);
  }
  if (request.method === 'GET' && url.pathname === '/api/analytics') return sendJson(response, 200, getAnalytics(loadPolicies(), url.searchParams.get('months')));
  if (request.method === 'GET' && url.pathname === '/api/support') {
    return sendJson(response, 200, loadSupportRequests().sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }
  if (request.method === 'POST' && url.pathname === '/api/support') {
    try {
      const supportRequests = loadSupportRequests();
      const input = await readJson(request);
      const policyId = String(input.policyId || '').trim();
      if (policyId && !loadPolicies().some((policy) => policy.id === policyId)) {
        return sendJson(response, 400, { error: 'Выбранный полис не найден. Проверьте номер или оставьте поле пустым.' });
      }
      const supportRequest = createSupportRequest(input);
      supportRequests.push(supportRequest);
      saveSupportRequests(supportRequests);
      return sendJson(response, 201, supportRequest);
    } catch (error) { return sendJson(response, 400, { error: error.message || 'Не удалось отправить обращение.' }); }
  }
  const supportStatusMatch = url.pathname.match(/^\/api\/support\/([^/]+)\/status$/);
  if (request.method === 'POST' && supportStatusMatch) {
    try {
      const supportRequests = loadSupportRequests();
      const supportRequest = supportRequests.find((item) => item.id === decodeURIComponent(supportStatusMatch[1]));
      if (!supportRequest) return sendJson(response, 404, { error: 'Обращение не найдено.' });
      const { status } = await readJson(request);
      if (!['Новое', 'В работе', 'Решено'].includes(status)) return sendJson(response, 400, { error: 'Недопустимый статус обращения.' });
      supportRequest.status = status;
      supportRequest.updatedAt = new Date().toISOString();
      saveSupportRequests(supportRequests);
      return sendJson(response, 200, supportRequest);
    } catch (error) { return sendJson(response, 400, { error: error.message || 'Не удалось обновить обращение.' }); }
  }
  const supportDeleteMatch = url.pathname.match(/^\/api\/support\/([^/]+)$/);
  if (request.method === 'DELETE' && supportDeleteMatch) {
    const supportRequests = loadSupportRequests();
    const index = supportRequests.findIndex((item) => item.id === decodeURIComponent(supportDeleteMatch[1]));
    if (index === -1) return sendJson(response, 404, { error: 'Обращение не найдено.' });
    if (supportRequests[index].status !== 'Решено') return sendJson(response, 409, { error: 'Сначала переведите обращение в статус «Решено».' });
    const [removed] = supportRequests.splice(index, 1);
    saveSupportRequests(supportRequests);
    return sendJson(response, 200, { id: removed.id, deleted: true });
  }
  if (request.method === 'POST' && url.pathname === '/api/policies') {
    try {
      const input = await readJson(request);
      const quote = calculateQuote(input);
      const ownerName = String(input.ownerName || '').trim();
      const email = String(input.email || '').trim();
      const phone = String(input.phone || '').trim();
      if (ownerName.length < 2 || ownerName.length > 100) throw new Error('Укажите имя владельца (от 2 до 100 символов).');
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Укажите корректный email владельца.');
      const phoneDigits = phone.replace(/\D/g, '');
      if (phone.length > 30 || !/^[+\d\s().-]+$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
        throw new Error('Укажите корректный телефон: от 7 до 15 цифр.');
      }
      const policies = loadPolicies();
      const policy = {
        ...quote, id: `MI-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        createdAt: new Date().toISOString(), status: 'Активен', claimAmount: 0,
        customer: {
          ownerName,
          email,
          phone,
        },
      };
      policies.push(policy);
      savePolicies(policies);
      return sendJson(response, 201, policy);
    } catch (error) { return sendJson(response, 400, { error: error.message || 'Не удалось выпустить полис.' }); }
  }
  const policyActionMatch = url.pathname.match(/^\/api\/policies\/([^/]+)\/(claims|status)$/);
  if (policyActionMatch && request.method === 'POST') {
    try {
      const [, encodedId, action] = policyActionMatch;
      const id = decodeURIComponent(encodedId);
      const policies = loadPolicies();
      const policy = policies.find((item) => item.id === id);
      if (!policy) return sendJson(response, 404, { error: 'Полис не найден.' });
      if (policy.status !== 'Активен') return sendJson(response, 409, { error: 'Действие доступно только для активного полиса.' });
      const input = await readJson(request);
      if (action === 'claims') {
        const amount = Number(input.amount);
        if (!Number.isFinite(amount) || amount < 1 || amount > 100000000) {
          return sendJson(response, 400, { error: 'Сумма убытка должна быть от 1 до 100 000 000 ₽.' });
        }
        const settledClaims = (policy.claims || []).reduce((sum, claim) => sum + claim.amount, 0) + (policy.claimAmount || 0);
        const coverageLimit = Number(policy.coverageLimit || 0);
        if (coverageLimit > 0 && settledClaims + amount > coverageLimit) {
          return sendJson(response, 400, { error: `Сумма убытков превышает страховое покрытие. Остаток: ${Math.max(0, coverageLimit - settledClaims)} ₽.` });
        }
        const claim = {
          id: `CL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          amount: Math.round(amount),
          note: String(input.note || '').trim().slice(0, 300),
          createdAt: new Date().toISOString(),
        };
        policy.claims = [...(policy.claims || []), claim];
        savePolicies(policies);
        return sendJson(response, 201, { policy, claim });
      }
      if (input.status !== 'Отменён') return sendJson(response, 400, { error: 'Недопустимый статус полиса.' });
      policy.status = 'Отменён';
      policy.cancelledAt = new Date().toISOString();
      savePolicies(policies);
      return sendJson(response, 200, policy);
    } catch (error) { return sendJson(response, 400, { error: error.message || 'Не удалось изменить полис.' }); }
  }
  const pdfMatch = url.pathname.match(/^\/api\/policies\/([^/]+)\/pdf$/);
  if (request.method === 'GET' && pdfMatch) {
    const policy = loadPolicies().find((item) => item.id === decodeURIComponent(pdfMatch[1]));
    if (!policy) return sendJson(response, 404, { error: 'Полис не найден.' });
    response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${policy.id}.pdf"` });
    return response.end(makePdf(policy));
  }
  return sendJson(response, 404, { error: 'Маршрут не найден.' });
}

const contentTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };

function createServer() {
  return http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    try { await handleApi(request, response, url); }
    catch (error) {
      const statusCode = error.statusCode || 500;
      if (statusCode === 500) console.error(error);
      sendJson(response, statusCode, { error: statusCode === 500 ? 'Внутренняя ошибка сервера.' : error.message });
    }
    return;
  }
  const staticRoutes = { '/': 'customer.html', '/admin': 'index.html', '/admin/': 'index.html' };
  const requested = staticRoutes[url.pathname] || decodeURIComponent(url.pathname.slice(1));
  const file = path.resolve(ROOT, 'public', requested);
  if (!file.startsWith(path.resolve(ROOT, 'public') + path.sep)) {
    response.writeHead(403); response.end('Forbidden'); return;
  }
  fs.readFile(file, (error, content) => {
    if (error) { response.writeHead(404); response.end('Not found'); return; }
    response.writeHead(200, { 'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream' });
    response.end(content);
  });
  });
}

if (require.main === module) {
  createServer().listen(PORT, () => console.log(`Micro insurance platform is running at http://localhost:${PORT}`));
}

module.exports = { calculateQuote, createSamplePolicies, getAnalytics, makePdf, createServer, loadPolicies, savePolicies, createSupportRequest, loadSupportRequests, saveSupportRequests };
