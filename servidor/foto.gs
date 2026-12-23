// v10: le a foto da folha de papel com o Claude (Corte, Geladeiras, Makeline)
// A chave fica em Configuracoes do projeto > Propriedades do script > CLAUDE_KEY
// So usa o Claude. Sem CLAUDE_KEY, a leitura avisa que falta a chave (nao usa mais o Gemini).
// Modelo: propriedade CLAUDE_MODEL (se vazia, usa claude-sonnet-5-5)

function modeloGemini_(key, forca) {
  var P = PropertiesService.getScriptProperties(), m = P.getProperty('GEMINI_MODEL');
  if (m && !forca) return m;
  var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
    { headers: { 'x-goog-api-key': key }, muteHttpExceptions: true });
  var best = null, bv = -1;
  try {
    (JSON.parse(r.getContentText()).models || []).forEach(function (x) {
      var n = String(x.name).replace('models/', ''), mm = n.match(/^gemini-(\d+(?:\.\d+)?)-flash$/);
      if (mm && (x.supportedGenerationMethods || []).indexOf('generateContent') >= 0 && +mm[1] > bv) { bv = +mm[1]; best = n; }
    });
  } catch (e) {}
  if (!best) best = 'gemini-2.5-flash';
  P.setProperty('GEMINI_MODEL', best);
  return best;
}

function promptFolha_(o) {
  var lista = o.itens.map(function (x, k) { return (k + 1) + '. ' + x.n + ' (' + x.u + ')'; }).join('\n');
  return 'Foto de uma folha de contagem de estoque de uma pizzaria, preenchida a mão. Secao: ' + o.setor + '.\n' +
    'A folha tem uma coluna por dia (ex: 9-dez, 10-dez, 11-dez). Leia SOMENTE a coluna "' + o.dia + '".\n' +
    'Ignore tudo que estiver fora dessa coluna: outras datas, numeros na margem, entre o nome e a unidade, ou escritos abaixo da tabela.\n' +
    'Os itens desta secao, na ordem das linhas da folha:\n' + lista + '\n\n' +
    'Atencao: o numero escrito a mao costuma ficar um pouco acima ou abaixo do nome impresso. Use a ordem das linhas, nao so a altura.\n' +
    'Pesos em KG sao escritos com virgula, ex: 0,502 ou 1,438. A virgula a mao as vezes parece um 1 ou um ponto: "01502" na verdade e "0,502". Quando enxergar a virgula, devolva com virgula no txt.\n' +
    'Para cada item devolva:\n' +
    '- n: o numero do item na lista acima\n' +
    '- txt: exatamente o que esta escrito na celula, sem converter (ex: "0194", "1.722", "08", "-"). Traco vira "-". Celula vazia vira "".\n' +
    '- ok: true se voce tem certeza da leitura, false se ficou em duvida (letra confusa, apagado, rasurado, numero sobre a linha)\n' +
    '- motivo: se ok=false, ate 4 palavras, ex: "1 ou 7?", "apagado", "rasurado"\n' +
    '- fora: true se a linha desse item nao aparece nesta foto\n' +
    '- box: [ymin, xmin, ymax, xmax] da celula lida, de 0 a 1000\n' +
    'Devolva todos os ' + o.itens.length + ' itens.';
}

// o = {setor, dia:'12-dez', itens:[{n,u}], fotos:[base64 jpeg]}
// volta [{txt, ok, motivo, fora, box:[ymin,xmin,ymax,xmax] 0-1000}] na mesma ordem dos itens
function lerFolhaGemini_(o) {
  var key = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!key) throw new Error('Falta a chave do Gemini (GEMINI_KEY nas Propriedades do script)');
  var prompt = promptFolha_(o);
  var schema = { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    n: { type: 'INTEGER' }, txt: { type: 'STRING' }, ok: { type: 'BOOLEAN' }, motivo: { type: 'STRING' },
    fora: { type: 'BOOLEAN' }, box: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['n', 'txt', 'ok', 'fora'] } };
  var body = { contents: [{ parts: [{ text: prompt }].concat(o.fotos.map(function (b) { return { inline_data: { mime_type: 'image/jpeg', data: b } }; })) }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0, maxOutputTokens: 16384 } };
  var chama = function (m) {
    return UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent',
      { method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body), muteHttpExceptions: true });
  };
  var r = chama(modeloGemini_(key));
  if (r.getResponseCode() === 404) r = chama(modeloGemini_(key, true));
  if (r.getResponseCode() !== 200) {
    var msg = ''; try { msg = JSON.parse(r.getContentText()).error.message; } catch (e) { msg = r.getContentText().slice(0, 200); }
    if (r.getResponseCode() === 429) throw new Error('O Gemini pediu pra esperar um pouco. Tenta de novo em 1 minuto.');
    throw new Error('Gemini: ' + msg);
  }
  var j = JSON.parse(r.getContentText()), t = '';
  try { t = j.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join(''); } catch (e) { throw new Error('O Gemini nao conseguiu ler a foto'); }
  var arr = jsonConserta_(t), out = o.itens.map(function () { return { txt: '', ok: false, motivo: 'nao achei', fora: false }; });
  arr.forEach(function (x) { var k = (x.n | 0) - 1; if (k >= 0 && k < out.length) out[k] = { txt: String(x.txt || ''), ok: !!x.ok, motivo: String(x.motivo || ''), fora: !!x.fora, box: x.box || null }; });
  return out;
}

// o = {setor, dia, itens:[{n,u}], fotos:[base64 jpeg]}
function lerFolha(o) {
  var P = PropertiesService.getScriptProperties();
  if (!P.getProperty('CLAUDE_KEY')) throw new Error('Falta a chave do Claude (CLAUDE_KEY nas Propriedades do script)');
  return lerFolhaClaude_(o);
}

function lerFolhaClaude_(o) {
  var P = PropertiesService.getScriptProperties(), key = P.getProperty('CLAUDE_KEY');
  var modelo = P.getProperty('CLAUDE_MODEL') || 'claude-sonnet-5-5';
  var ferramenta = {
    name: 'resultado',
    description: 'Devolve a leitura de cada item da folha',
    input_schema: { type: 'object', properties: { itens: { type: 'array', items: { type: 'object', properties: {
      n: { type: 'integer' }, txt: { type: 'string' }, ok: { type: 'boolean' }, motivo: { type: 'string' },
      fora: { type: 'boolean' }, box: { type: 'array', items: { type: 'integer' } } }, required: ['n', 'txt', 'ok', 'fora'] } } }, required: ['itens'] }
  };
  var conteudo = o.fotos.map(function (b) { return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b } }; })
    .concat([{ type: 'text', text: promptFolha_(o) + '\nResponda usando a ferramenta resultado.' }]);
  var body = { model: modelo, max_tokens: 8192, temperature: 0, tools: [ferramenta], tool_choice: { type: 'tool', name: 'resultado' },
    messages: [{ role: 'user', content: conteudo }] };
  var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(body), muteHttpExceptions: true });
  var c = r.getResponseCode();
  if (c !== 200) {
    var msg = ''; try { msg = JSON.parse(r.getContentText()).error.message; } catch (e) { msg = r.getContentText().slice(0, 200); }
    if (c === 429 || c === 529) throw new Error('O Claude pediu pra esperar um pouco. Tenta de novo em 1 minuto.');
    if (c === 401) throw new Error('A chave do Claude (CLAUDE_KEY) nao funcionou. Confere se colou certinho.');
    if (/credit|balance/i.test(msg)) throw new Error('Acabou o credito do Claude no Console.');
    throw new Error('Claude: ' + msg);
  }
  var j = JSON.parse(r.getContentText()), arr = null;
  (j.content || []).forEach(function (p) { if (p.type === 'tool_use' && p.input) arr = p.input.itens; });
  if (!arr) throw new Error('O Claude nao conseguiu ler a foto');
  var out = o.itens.map(function () { return { txt: '', ok: false, motivo: 'nao achei', fora: false }; });
  arr.forEach(function (x) { var k = (x.n | 0) - 1; if (k >= 0 && k < out.length) out[k] = { txt: String(x.txt || ''), ok: !!x.ok, motivo: String(x.motivo || ''), fora: !!x.fora, box: x.box || null }; });
  return out;
}

// teste: rode esta funcao no editor depois de colar a chave. Ela so confere se a chave e o modelo respondem.
function testarClaude() {
  var P = PropertiesService.getScriptProperties();
  var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json',
    headers: { 'x-api-key': P.getProperty('CLAUDE_KEY'), 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: P.getProperty('CLAUDE_MODEL') || 'claude-sonnet-5-5', max_tokens: 20, messages: [{ role: 'user', content: 'Responda so: ok' }] }), muteHttpExceptions: true });
  Logger.log(r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
}

API_FN.lerFolha = function (a) { return lerFolha(a[0]); };


// Le a resposta da IA mesmo se ela vier cortada no fim:
// guarda todos os itens completos e descarta so o ultimo pela metade.
function jsonConserta_(t) {
  t = String(t || '').trim();
  try { return JSON.parse(t); } catch (e) {}
  var i = t.lastIndexOf('}');
  while (i > 0) {
    try { var a = JSON.parse(t.slice(0, i + 1) + ']'); if (Array.isArray(a)) return a; } catch (e2) {}
    i = t.lastIndexOf('}', i - 1);
  }
  throw new Error('A leitura da foto veio cortada. Tenta de novo com menos fotos de uma vez.');
}
