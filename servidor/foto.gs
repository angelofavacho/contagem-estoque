// v9: le a foto da folha de papel com o Gemini (Corte, Geladeiras, Makeline)
// A chave fica em Configuracoes do projeto > Propriedades do script > GEMINI_KEY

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

// o = {setor, dia:'12-dez', itens:[{n,u}], fotos:[base64 jpeg]}
// volta [{txt, ok, motivo, fora, box:[ymin,xmin,ymax,xmax] 0-1000}] na mesma ordem dos itens
function lerFolha(o) {
  var key = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!key) throw new Error('Falta a chave do Gemini (GEMINI_KEY nas Propriedades do script)');
  var lista = o.itens.map(function (x, k) { return (k + 1) + '. ' + x.n + ' (' + x.u + ')'; }).join('\n');
  var prompt =
    'Foto de uma folha de contagem de estoque de uma pizzaria, preenchida a mão. Secao: ' + o.setor + '.\n' +
    'A folha tem uma coluna por dia (ex: 9-dez, 10-dez, 11-dez). Leia SOMENTE a coluna "' + o.dia + '".\n' +
    'Ignore tudo que estiver fora dessa coluna: outras datas, numeros na margem, entre o nome e a unidade, ou escritos abaixo da tabela.\n' +
    'Os itens desta secao, na ordem das linhas da folha:\n' + lista + '\n\n' +
    'Atencao: o numero escrito a mao costuma ficar um pouco acima ou abaixo do nome impresso. Use a ordem das linhas, nao so a altura.\n' +
    'Para cada item devolva:\n' +
    '- n: o numero do item na lista acima\n' +
    '- txt: exatamente o que esta escrito na celula, sem converter (ex: "0194", "1.722", "08", "-"). Traco vira "-". Celula vazia vira "".\n' +
    '- ok: true se voce tem certeza da leitura, false se ficou em duvida (letra confusa, apagado, rasurado, numero sobre a linha)\n' +
    '- motivo: se ok=false, ate 4 palavras, ex: "1 ou 7?", "apagado", "rasurado"\n' +
    '- fora: true se a linha desse item nao aparece nesta foto\n' +
    '- box: [ymin, xmin, ymax, xmax] da celula lida, de 0 a 1000\n' +
    'Devolva todos os ' + o.itens.length + ' itens.';
  var schema = { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    n: { type: 'INTEGER' }, txt: { type: 'STRING' }, ok: { type: 'BOOLEAN' }, motivo: { type: 'STRING' },
    fora: { type: 'BOOLEAN' }, box: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['n', 'txt', 'ok', 'fora'] } };
  var body = { contents: [{ parts: [{ text: prompt }].concat(o.fotos.map(function (b) { return { inline_data: { mime_type: 'image/jpeg', data: b } }; })) }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } };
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
  var arr = JSON.parse(t), out = o.itens.map(function () { return { txt: '', ok: false, motivo: 'nao achei', fora: false }; });
  arr.forEach(function (x) { var k = (x.n | 0) - 1; if (k >= 0 && k < out.length) out[k] = { txt: String(x.txt || ''), ok: !!x.ok, motivo: String(x.motivo || ''), fora: !!x.fora, box: x.box || null }; });
  return out;
}

API_FN.lerFolha = function (a) { return lerFolha(a[0]); };
