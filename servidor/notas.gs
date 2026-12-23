// v1: notas fiscais (DANFE) pro Pulse.
// O app tira foto de cada parte da nota (numero, totais, itens). O Claude le cada foto (lerNota).
// O app mostra a conferencia e manda (salvarNota). A nota fica na aba "Notas" com situacao "pedido".
// O PC do escritorio pergunta (notaProxima), digita no Pulse e avisa como foi (notaFim).
// O robo NAO clica em Aplicar: quem aplica e o Angelo.
// Usa a mesma chave do Claude da leitura da folha (CLAUDE_KEY nas Propriedades do script).

var NOTA_TIPOS_ = {
  bebidas: { fornecedor: 'COCA COLA', entrega: 'Entrega de Bebidas' },
  caminhao: { fornecedor: 'PLATLOG DISTR', entrega: 'Entrega de Comida' }
};

// Bebidas: tudo em UN, quantidade igual a da nota
var NOTA_BEB_ = [
  [/CC\s*ORIG.*2\s*L/, '2LT COCA COLA', '2LTCKE'],
  [/(CC|COCA).*(SEM\s*ACUCAR|ZERO).*2\s*L/, '2LT ZERO COCA-COLA', '2LTZERO'],
  [/TUCH.*GUAR.*2\s*L/, 'TUCHAUA GUARANA 2L', '2LTUCHA'],
  [/^COCA[\s-]*COLA\s*LT/, 'LATA COCA-COLA', 'LATACOKE'],
  [/FANTA\s*LAR.*LT/, 'LATA FANTA LARANJA', 'LATAFORG'],
  [/FANTA\s*UVA.*LT/, 'LATA FANTA UVA', 'LATAGRP']
];

// Caminhao: [regra, nome no Pulse, quanto vale 1 da nota, unidade]. Se a nota trouxer outra embalagem (NxPESO), vale a da nota.
var NOTA_CAM_ = [
  [/PANE\s*ROMANO/, 'PANE ROMANO', 12, 'UN'],
  [/PEITO.*CUBOS|CUBOS.*GRELH/, 'FRANGO GRELHADO', 8, 'KG'],
  [/FRANGO.*DESF|PEITO.*DESF/, 'FRANGO DESFIADO', 4, 'KG'],
  [/QUEIJO\s*PIZZA|PIZZA\s*CHEESE/, 'MUÇARELA', 22.5, 'KG'],
  [/CREAM\s*CHEESE/, 'CREAM CHEESE', 4.8, 'KG'],
  [/BACON/, 'BACON', 3, 'KG'],
  [/CALABRESA/, 'CALABRESA', 3, 'KG'],
  [/PEPPERONI|PEPERONI/, 'PEPERONI', 3, 'KG'],
  [/MOLHO\s*CHEDDAR/, 'MOLHO CHEDDAR', 6, 'KG'],
  [/BUFALA/, 'MUÇARELA DE BÚFALA', 0.3, 'KG'],
  [/GORGONZOLA/, 'GORGONZOLA', 3, 'KG'],
  [/PARMESAO/, 'PARMESÃO', 10, 'KG'],
  [/CATUPIRY/, 'CREME CATUPIRY', 6, 'KG'],
  [/REQUEIJAO/, 'REQUEIJÃO', 6, 'KG'],
  [/AZEITE/, 'AZEITE', 6, 'LT'],
  [/AZEITONA/, 'AZEITONAS PRETAS', 10.1, 'KG'],
  [/CAIXA\s*12\b/, 'CAIXA 30CM - 12', 50, 'UN'],
  [/CAIXA\s*14\b/, 'CAIXA 35CM - 14', 50, 'UN'],
  [/CAIXA\s*16\b/, 'CAIXA 40CM - 16', 50, 'UN'],
  [/CAIXA\s*7\b/, 'CAIXA 7 - 18CM', 100, 'UN'],
  [/DOCE\s*DE\s*LEITE/, 'DOCE DE LEITE', 4.8, 'KG'],
  [/FUBA/, 'FUBA', 10, 'KG'],
  [/GORDURA/, 'GORDURA VEGETAL', 2.5, 'KG'],
  [/MAIONESE\s*GRILL/, 'MAIONESE GRILL', 0.35, 'KG'],
  [/CHIPOTLE/, 'MOLHO CHIPOTLE', 0.35, 'KG'],
  [/MOLHO\s*CONC|CONCENTRADO/, 'MOLHO PIZZA', 32.4, 'KG', 'fixo']
];
var NOTA_FORA_ = /COPO|SACHE|SACHÊ|MANGA\s*DE\s*CONFEITO/;

function notaNorm_(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
function notaNum_(v) {
  if (typeof v === 'number') return v;
  var s = String(v || '').replace(/[^\d,.-]/g, '');
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  var n = Number(s); return isNaN(n) ? null : n;
}
function notaR_(n, c) { var p = Math.pow(10, c); return Math.round(n * p) / p; }

// Embalagem escrita na nota, ex "9X2,5KG" = 22,5 / "12X400G" = 4,8 / "12X500ML" = 6 / "PCT 50UN" = 50
function notaEmb_(d) {
  var m = d.match(/(\d+)\s*X\s*(\d+(?:[.,]\d+)?)\s*(KG|G|ML|L|LT)\b/);
  if (m) {
    var n = Number(m[1]) * Number(m[2].replace(',', '.')), u = m[3];
    if (u === 'G' || u === 'ML') n = n / 1000;
    return notaR_(n, 3);
  }
  return null;
}

function notaMapa_(tipo, it) {
  var d = notaNorm_(it.desc), q = notaNum_(it.qtd), vt = notaNum_(it.vtot), vu = notaNum_(it.vunit);
  var o = { desc: it.desc, qtdNota: q, vunit: vu, vtot: vt, pulse: '', cod: '', qtd: null, un: '', cunit: null, fora: false, motivo: '' };
  if (q === null || vt === null) { o.fora = true; o.motivo = 'nao consegui ler'; return o; }
  if (NOTA_FORA_.test(d)) { o.fora = true; o.motivo = 'nao existe no Pulse'; return o; }
  if (tipo === 'bebidas') {
    for (var i = 0; i < NOTA_BEB_.length; i++) if (NOTA_BEB_[i][0].test(d)) { o.pulse = NOTA_BEB_[i][1]; o.cod = NOTA_BEB_[i][2]; o.qtd = q; o.un = 'UN'; break; }
  } else {
    for (var j = 0; j < NOTA_CAM_.length; j++) if (NOTA_CAM_[j][0].test(d)) {
      var c = NOTA_CAM_[j], f = c[2];
      if (!c[4]) { var e = notaEmb_(d); if (e && c[3] !== 'UN') f = e; }
      o.pulse = c[1]; o.un = c[3]; o.fator = f; o.qtd = notaR_(q * f, 3); break;
    }
  }
  if (!o.pulse) { o.fora = true; o.motivo = 'nao sei o nome no Pulse'; return o; }
  o.cunit = notaR_(vt / o.qtd, 3);
  return o;
}

function notaClaude_(fotos, texto, schema) {
  var P = PropertiesService.getScriptProperties(), key = P.getProperty('CLAUDE_KEY');
  if (!key) throw new Error('Falta a chave do Claude (CLAUDE_KEY nas Propriedades do script)');
  var modelo = P.getProperty('CLAUDE_MODEL') || 'claude-sonnet-5-5';
  var conteudo = fotos.map(function (b) { return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b } }; })
    .concat([{ type: 'text', text: texto + '\nResponda usando a ferramenta resultado.' }]);
  var body = { model: modelo, max_tokens: 8192, temperature: 0,
    tools: [{ name: 'resultado', description: 'Devolve o que foi lido da nota', input_schema: schema }],
    tool_choice: { type: 'tool', name: 'resultado' }, messages: [{ role: 'user', content: conteudo }] };
  var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', { method: 'post', contentType: 'application/json',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(body), muteHttpExceptions: true });
  var c = r.getResponseCode();
  if (c !== 200) {
    var msg = ''; try { msg = JSON.parse(r.getContentText()).error.message; } catch (e) { msg = r.getContentText().slice(0, 200); }
    if (c === 429 || c === 529) throw new Error('O Claude pediu pra esperar um pouco. Tenta de novo em 1 minuto.');
    if (c === 401) throw new Error('A chave do Claude (CLAUDE_KEY) nao funcionou.');
    if (/credit|balance/i.test(msg)) throw new Error('Acabou o credito do Claude no Console.');
    throw new Error('Claude: ' + msg);
  }
  var j = JSON.parse(r.getContentText()), out = null;
  (j.content || []).forEach(function (p) { if (p.type === 'tool_use' && p.input) out = p.input; });
  if (!out) throw new Error('O Claude nao conseguiu ler a foto');
  return out;
}

// o = { tipo: 'bebidas'|'caminhao', parte: 'numero'|'totais'|'itens', fotos: [base64] }
function lerNota(o) {
  var ini = 'Foto de parte de uma nota fiscal (DANFE) brasileira, ' + (o.tipo === 'bebidas' ? 'de bebidas da COMPAR (Coca-Cola).' : 'de comida da PLATLOG.') + '\n';
  if (o.parte === 'numero') {
    var r1 = notaClaude_(o.fotos, ini + 'Leia o NUMERO da nota (a caixa "Nº" ou "Número" ao lado de DANFE). Nao confunda com a Serie, a chave de acesso ou o protocolo. Devolva so os digitos, com os zeros da frente. Se nao achar, numero = "".',
      { type: 'object', properties: { numero: { type: 'string' }, ok: { type: 'boolean' } }, required: ['numero', 'ok'] });
    var n = String(r1.numero || '').replace(/\D/g, '');
    if (!n) throw new Error('Nao achei o numero da nota nessa foto');
    return { numero: n, ok: !!r1.ok };
  }
  if (o.parte === 'totais') {
    var r2 = notaClaude_(o.fotos, ini + 'Leia o quadro "Calculo do imposto": V. TOTAL PRODUTOS e V. TOTAL DA NOTA. Se aparecer, leia tambem o PESO LIQUIDO. Numeros no formato brasileiro, ex "2.234,19". Se nao achar um campo, devolva "".',
      { type: 'object', properties: { totProd: { type: 'string' }, totNota: { type: 'string' }, pesoLiq: { type: 'string' } }, required: ['totProd', 'totNota'] });
    var tp = notaNum_(r2.totProd), tn = notaNum_(r2.totNota);
    if (tp === null || tn === null) throw new Error('Nao achei os totais nessa foto');
    return { totProd: tp, totNota: tn, pesoLiq: notaNum_(r2.pesoLiq) };
  }
  var r3 = notaClaude_(o.fotos, ini + 'Leia a tabela de produtos. Para cada linha devolva: desc (a descricao exatamente como esta), un (unidade, ex CX, UN, PCT), qtd (QTDE), vunit (VALOR UNITARIO), vtot (VALOR TOTAL). Numeros no formato brasileiro, como estao na nota. Leia todas as linhas que aparecem. Se o numero da nota aparecer nessa foto, devolva em numero.',
    { type: 'object', properties: { numero: { type: 'string' }, itens: { type: 'array', items: { type: 'object', properties: {
      desc: { type: 'string' }, un: { type: 'string' }, qtd: { type: 'string' }, vunit: { type: 'string' }, vtot: { type: 'string' } }, required: ['desc', 'qtd', 'vtot'] } } }, required: ['itens'] });
  return { numero: String(r3.numero || '').replace(/\D/g, ''), itens: (r3.itens || []).map(function (it) { return notaMapa_(o.tipo, it); }) };
}

function abaNotas_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('Notas');
  if (!sh) {
    sh = ss.insertSheet('Notas');
    sh.getRange(1, 1, 1, 13).setValues([['ID', 'Tipo', 'Número', 'Total produtos', 'Total nota', 'Frete', 'Itens', 'Quem', 'Situação', 'Pedido em', 'Atualizado em', 'Mensagem', 'Progresso']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function notaFatura_(tipo, n) {
  n = String(n).replace(/\D/g, '');
  while (n.length < 9) n = '0' + n;
  if (tipo === 'caminhao') return n.replace(/(\d{3})(\d{3})(\d{3})$/, '$1.$2.$3');
  return n;
}

// o = { tipo, numero, totProd, totNota, itens: [mapeados], quem }
function salvarNota(o) {
  if (!NOTA_TIPOS_[o.tipo]) throw new Error('Tipo de nota desconhecido');
  var n = String(o.numero || '').replace(/\D/g, '');
  if (!n) throw new Error('Falta o numero da nota');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var sh = abaNotas_(), L = sh.getLastRow();
    if (L > 1) {
      var v = sh.getRange(2, 1, L - 1, 9).getValues();
      for (var i = 0; i < v.length; i++) if (String(v[i][1]) === o.tipo && String(v[i][2]).replace(/\D/g, '') === n && v[i][8] !== 'erro')
        throw new Error('Essa nota (' + n + ') ja foi mandada');
    }
    var frete = notaR_(Number(o.totNota) - Number(o.totProd), 2);
    var its = (o.itens || []).filter(function (x) { return x && !x.fora && x.pulse && x.qtd > 0; })
      .map(function (x) { return { pulse: x.pulse, cod: x.cod || '', qtd: x.qtd, un: x.un, cunit: x.cunit, vtot: x.vtot, desc: x.desc }; });
    var fora = (o.itens || []).filter(function (x) { return x && x.fora; }).map(function (x) { return { desc: x.desc, vtot: x.vtot, motivo: x.motivo }; });
    var id = Utilities.getUuid().slice(0, 8);
    sh.appendRow([id, o.tipo, "'" + notaFatura_(o.tipo, n), o.totProd, o.totNota, frete, JSON.stringify({ itens: its, fora: fora }), o.quem || '', 'pedido', agora_(), agora_(), '', '']);
  } finally { lock.releaseLock(); }
  return lerNotas();
}

function lerNotas() {
  var sh = abaNotas_(), L = sh.getLastRow();
  if (L < 2) return [];
  var a = Math.max(2, L - 9);
  return sh.getRange(a, 1, L - a + 1, 13).getDisplayValues().map(function (l) {
    return { id: l[0], tipo: l[1], numero: l[2], frete: l[5], quem: l[7], st: l[8], pedido: l[9], at: l[10], msg: l[11], prog: l[12] };
  }).reverse();
}

// Chamado pelo PC: devolve a proxima nota pedida (e marca "rodando") ou ''.
// Tudo ja vem pronto pra digitar: numeros com virgula, sem ponto de milhar.
function notaProxima() {
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var sh = abaNotas_(), L = sh.getLastRow();
    if (L < 2) return '';
    var v = sh.getRange(2, 1, L - 1, 9).getValues();
    for (var i = 0; i < v.length; i++) if (v[i][8] === 'pedido') {
      var r = i + 2, l = sh.getRange(r, 1, 1, 7).getValues()[0], t = NOTA_TIPOS_[l[1]], d = JSON.parse(l[6] || '{}');
      sh.getRange(r, 9).setValue('rodando'); sh.getRange(r, 11).setValue(agora_()); sh.getRange(r, 13).setValue('');
      var br = function (x, c) { return String(notaR_(Number(x), c)).replace('.', ','); };
      return {
        id: String(l[0]), tipo: l[1], fornecedor: t.fornecedor, entrega: t.entrega,
        fatura: String(l[2]).replace(/^'/, ''), frete: br(l[5], 2), totalProdutos: br(l[3], 2), totalNota: br(l[4], 2),
        itens: (d.itens || []).map(function (x) { return { pulse: x.pulse, cod: x.cod, qtd: br(x.qtd, 3), custoUnidade: br(x.cunit, 3), totalNota: br(x.vtot, 2) }; }),
        fora: d.fora || []
      };
    }
    return '';
  } finally { lock.releaseLock(); }
}

function notaLinha_(id) {
  var sh = abaNotas_(), L = sh.getLastRow();
  if (L < 2) return 0;
  var v = sh.getRange(2, 1, L - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id)) return i + 2;
  return 0;
}

// Chamado pelo PC no fim: ok = true/false, msg = texto curto (ex "Lancada, falta clicar em Aplicar")
function notaFim(id, ok, msg) {
  var sh = abaNotas_(), r = notaLinha_(id);
  if (!r) return false;
  sh.getRange(r, 9).setValue(ok ? 'feito' : 'erro');
  sh.getRange(r, 11, 1, 2).setValues([[agora_(), String(msg || '').slice(0, 200)]]);
  return true;
}

// Chamado pelo PC durante: mesmo formato do roboEtapa
function notaEtapa(id, etapas, i, pos, total, item) {
  var sh = abaNotas_(), r = notaLinha_(id);
  if (!r) return false;
  var o = { e: etapas || [], i: Number(i) || 0 };
  if (pos !== undefined && pos !== null && pos !== '') o.p = Number(pos);
  if (total !== undefined && total !== null && total !== '') o.t = Number(total);
  if (item) o.x = String(item).slice(0, 60);
  sh.getRange(r, 13).setValue(JSON.stringify(o));
  return true;
}

API_FN.lerNota = function (a) { return lerNota(a[0]); };
API_FN.salvarNota = function (a) { return salvarNota(a[0]); };
API_FN.lerNotas = function () { return lerNotas(); };
API_FN.notaProxima = function () { return notaProxima(); };
API_FN.notaFim = function (a) { return notaFim(a[0], a[1], a[2]); };
API_FN.notaEtapa = function (a) { return notaEtapa(a[0], a[1], a[2], a[3], a[4], a[5]); };
