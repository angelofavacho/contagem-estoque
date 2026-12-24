// v2 (23/12/2026): notas fiscais (DANFE) pro Pulse.
// O app tira foto de cada parte da nota (numero, totais, itens). O Claude le cada foto (lerNota).
// O app mostra a conferencia e manda (salvarNota). A nota fica na aba "Notas" com situacao "pedido".
// O PC do escritorio pergunta (notaProxima), digita no Pulse e avisa como foi (notaFim).
// O robo NAO clica em Aplicar: quem aplica e o Angelo.
//
// O que mudou da v1 (servidor/notas.gs do GitHub):
//  - usa a mesma chave e o mesmo modelo da leitura da folha (propriedades ANTHROPIC_KEY e CLAUDE_MODELO)
//  - a resposta do Claude vem em JSON com formato garantido (o modelo de hoje recusa temperature e tool_choice forcado)
//  - reconhece todas as bebidas que existem na lista COCA COLA do Pulse, e manda o codigo do Pulse tambem no caminhao
//  - confere quantidade x valor unitario = total em cada linha; se nao bater, le de novo, e se continuar a linha fica de fora
//  - lerNota roda sem a trava do doPost (demora); as outras ja rodam dentro da trava do doPost, por isso nao pegam trava aqui
//  - nota que o robo largou no meio vira erro sozinha; notaVolta devolve a nota pra fila (Pulse ocupado)
// ATENCAO: o app desloga se a mensagem de erro tiver a palavra codigo com acento e maiuscula. Nao usar.

var NOTA_TIPOS_ = {
  bebidas: { fornecedor: 'COCA COLA', entrega: 'Entrega de Bebidas' },
  caminhao: { fornecedor: 'PLATLOG DISTR', entrega: 'Entrega de Comida' }
};
var NOTA_ESPERA_MIN_ = 90, NOTA_TRAVADA_MIN_ = 25; // pedido que ninguem pegou / robo que parou de avisar

// Bebidas: 'sabor|embalagem' -> [nome no Pulse, codigo no Pulse]. Tudo em UN, quantidade igual a da nota.
var NOTA_BEB_ = {
  'COCA|2L': ['2LT COCA COLA', '2LTCKE'], 'COCA|600': ['600ML COCA COLA', '600MLCKE'], 'COCA|LATA': ['LATA COCA-COLA', 'LATACOKE'],
  'COCA ZERO|2L': ['2LT ZERO COCA-COLA', '2LTZERO'], 'COCA ZERO|600': ['600ML ZERO COCA-COLA', '600MLZRO'], 'COCA ZERO|LATA': ['COCA ZERO LT', 'LATAZRO'],
  'FANTA LARANJA|2L': ['2LT FANTA LARANJA', '2LTFORG'], 'FANTA LARANJA|1L': ['1 Lt Fanta Laranja', '1LTORG'], 'FANTA LARANJA|LATA': ['LATA FANTA LARANJA', 'LATAFORG'],
  'FANTA UVA|2L': ['2LT FANTA UVA', '2LFGRP'], 'FANTA UVA|LATA': ['LATA FANTA UVA', 'LATAGRP'],
  'FANTA GUARANA|2L': ['2LT FANTA GUARANA', '2LFGUAR'], 'FANTA GUARANA|LATA': ['LATA FANTA GUARANA', 'LATAGURA'],
  'FANTA MISTERIO|600': ['600ML Fanta Misterio', '600MFMST'], 'FANTA MISTERIO|LATA': ['FANTA MISTERIO LATA', 'LATAFMST'],
  'TUCHAUA|2L': ['TUCHAUA GUARANA 2L', '2LTUCHA'], 'TUCHAUA|LATA': ['TUCHAUA LATA', 'LATATUCH'],
  'SPRITE|2L': ['2LT SPRITE', '2LSPRITE'], 'SPRITE|LATA': ['LATA SPRITE', 'LATASPRT'],
  'SUCO UVA|LATA': ['Lata Uva Suco Del Valle', 'LSDVGRP'], 'SUCO PESSEGO|LATA': ['LATA PESSEGO SUCO DEL VALLE', 'LSDVPCH'], 'SUCO MARACUJA|LATA': ['LATA MARACUJA SUCO DEL VALLE', 'LSDVMAJA'],
  'SUCO LARANJA|450': ['450ML SUCO LARANJA DEL VALLE', '300MCLEM'], 'ICE TEA LIMAO|450': ['450ML ICE TEA LIMAO', '450MCLEM'],
  'AGUA SEM GAS|500': ['500ML AGUA SEM GAS', '500MWTR'], 'AGUA SEM GAS|300': ['300ML AGUA SEM GAS', '300MLWTR'],
  'HEINEKEN|LATA': ['Lata HEINEKEN', 'LATAHNKN'], 'HEINEKEN|330': ['330ML Heineken Long Neck', '330MHNKN'],
  'HEINEKEN ZERO|LATA': ['HEINEKEN ZERO LATA', 'LATAHKZR'], 'HEINEKEN ZERO|330': ['330ML Heineken 0,0% Long Neck', '330ZHNKN'],
  'AMSTEL|LATA': ['LATA AMSTEL', 'LATAAMTL'], 'AMSTEL|355': ['355ML AMSTEL LONG NECK', '355MLAMT']
};

// Caminhao: [regra, nome no Pulse, codigo no Pulse, quanto vale 1 da nota, unidade, 'fixo']. Vale a embalagem escrita na nota (NxPESO), menos no 'fixo'.
var NOTA_CAM_ = [
  [/PANE\s*ROMANO/, 'PANE ROMANO', 'SUBRL', 12, 'UN'],
  [/PEITO.*CUBOS|CUBOS.*GRELH/, 'FRANGO GRELHADO', 'GRILCHIK', 8, 'KG'],
  [/FRANGO.*DESF|PEITO.*DESF/, 'FRANGO DESFIADO', 'SHRDCHIK', 4, 'KG'],
  [/QUEIJO\s*PIZZA|PIZZA\s*CHEESE/, 'MUÇARELA', 'CHEESE', 22.5, 'KG'],
  [/CREAM\s*CHEESE/, 'CREAM CHEESE', 'CRMCHESE', 4.8, 'KG'],
  [/BACON/, 'BACON', 'BACON', 3, 'KG'],
  [/CALABRESA/, 'CALABRESA', 'CALABRES', 3, 'KG'],
  [/^(?!.*\b(CUBOS?|CUP)\b).*(PEPPERONI|PEPERONI)/, 'PEPERONI', 'PEPPERON', 3, 'KG'],
  [/MOLHO\s*CHEDDAR/, 'MOLHO CHEDDAR', 'CHEDSAU', 6, 'KG'],
  [/BUFALA/, 'MUÇARELA DE BÚFALA', 'CHEBUFF', 0.3, 'KG'],
  [/GORGONZOLA/, 'GORGONZOLA', 'GORGONZO', 3, 'KG'],
  [/PARMESAO/, 'PARMESÃO', 'PARMESAN', 10, 'KG'],
  [/CATUPIRY/, 'CREME CATUPIRY', 'CATUPIRY', 6, 'KG'],
  [/REQUEIJAO/, 'REQUEIJÃO', 'REQUEIJA', 6, 'KG'],
  [/AZEITE\b/, 'AZEITE', 'OLIVEOIL', 6, 'LT'],
  [/AZEITONA/, 'AZEITONAS PRETAS', 'BLKOLIVE', 10.1, 'KG'],
  [/CAIXA\s*12\b/, 'CAIXA 30CM - 12', '12PBOX', 50, 'UN'],
  [/CAIXA\s*14\b/, 'CAIXA 35CM - 14', '14PBOX', 50, 'UN'],
  [/CAIXA\s*16\b/, 'CAIXA 40CM - 16', '16PBOX', 50, 'UN'],
  [/CAIXA\s*7\b/, 'CAIXA 7 - 18CM', '7PBOX', 100, 'UN'],
  [/DOCE\s*DE\s*LEITE/, 'DOCE DE LEITE', 'DOCE', 4.8, 'KG'],
  [/FUBA/, 'FUBA', 'CORNML', 10, 'KG'],
  [/GORDURA/, 'GORDURA VEGETAL', 'VEGFAT', 2.5, 'KG'],
  [/MAIONESE\s*GRILL/, 'MAIONESE GRILL', 'MAYO', 0.35, 'KG'],
  [/CHIPOTLE/, 'MOLHO CHIPOTLE', 'CHIPOTLE', 0.35, 'KG'],
  [/MOLHO\s*CONC|CONCENTRADO/, 'MOLHO PIZZA', 'SAUCEZA', 32.4, 'KG', 'fixo']
];
var NOTA_FORA_ = /\bCOPOS?\b|\bSACHES?\b|MANGA\s*(DE\s*)?CONFEIT/;

function notaAgora_() { return Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'dd/MM HH:mm'); }
function notaNorm_(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_\s]+/g, ' ').trim(); }
function notaNum_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v || '').replace(/[^\d,.-]/g, '');
  if (!/\d/.test(s)) return null;
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  var n = Number(s); return isNaN(n) ? null : n;
}
function notaR_(n, c) { var p = Math.pow(10, c); return Math.round((Number(n) + 1e-9) * p) / p; }

// Quanto vem em 1 unidade da nota, pela embalagem escrita na descricao. Peso/volume em KG ou LT, ou contagem em UN.
// "9X2,5KG" = 22,5 / "12X400G" = 4,8 / "12X500ML" = 6 / "CX 3KG" = 3 / "PCT 50UN" = 50 / "12X157G" em UN = 12. Nao achou: null.
function notaEmb_(d, un) {
  var m;
  if (un === 'UN') {
    m = d.match(/\b(\d+)\s*X\s*\d+(?:[.,]\d+)?\s*(?:KG|G|ML|LT|L)\b/) || d.match(/\bPCT\s*(?:C\/?\s*|DE\s*)?(\d+)/) || d.match(/\b(\d+)\s*UN(?:D|ID)?S?\b/);
    return m ? Number(m[1]) : null;
  }
  m = d.match(/\b(\d+)\s*X\s*(\d+(?:[.,]\d+)?)\s*(KG|G|ML|LT|L)\b/) || d.match(/\b()(\d+(?:[.,]\d+)?)\s*(KG|G|ML|LT|L)\b/);
  if (!m) return null;
  var n = (m[1] ? Number(m[1]) : 1) * Number(m[2].replace(',', '.'));
  if (m[3] === 'G' || m[3] === 'ML') n = n / 1000;
  return n > 0 ? notaR_(n, 3) : null;
}

// Bebida da nota da Coca -> [nome, codigo] do Pulse, ou null se nao tem certeza. "LT" nessa nota quer dizer LATA, nao litro.
function notaBebida_(d) {
  var zero = /SEM\s*ACU|\bS\/?\s*ACU|\bZERO\b|\bDIET\b|\bLIGHT\b|\b0[.,]0/.test(d), sabor = '', emb = '';
  d = d.replace(/\b0[.,]0\s*%?/g, ' ');
  if (/HEINEKEN/.test(d)) sabor = zero ? 'HEINEKEN ZERO' : 'HEINEKEN';
  else if (/AMSTEL/.test(d)) sabor = zero ? '' : 'AMSTEL';
  else if (/\bAGUA\b|\bCRYS/.test(d)) sabor = /S\/?\s*GAS|SEM\s*GAS/.test(d) ? 'AGUA SEM GAS' : '';
  else if (/ICE\s*TEA|\bCHA\b/.test(d)) sabor = /\bLIM/.test(d) && !zero ? 'ICE TEA LIMAO' : '';
  else if (/DEL\s*VAL|\bNECTAR\b|\bNEC\b/.test(d)) sabor = zero ? '' : /\bUVA\b/.test(d) ? 'SUCO UVA' : /\bPES/.test(d) ? 'SUCO PESSEGO' : /\bMARAC/.test(d) ? 'SUCO MARACUJA' : /\bLAR/.test(d) ? 'SUCO LARANJA' : '';
  else if (/FANTA/.test(d)) sabor = zero ? '' : /\bMIST/.test(d) ? 'FANTA MISTERIO' : /\bUVA\b/.test(d) ? 'FANTA UVA' : /\bGUAR/.test(d) ? 'FANTA GUARANA' : /\bLAR/.test(d) ? 'FANTA LARANJA' : '';
  else if (/\bTUCH/.test(d)) sabor = zero ? '' : 'TUCHAUA';
  else if (/SPRITE/.test(d)) sabor = zero ? '' : 'SPRITE';
  else if (/\bCC\b|\bCOCA/.test(d)) sabor = /CAFE|COFFEE|BAUN|VANIL|CHERRY|CEREJA|\bLIM|STEVIA/.test(d) ? '' : zero ? 'COCA ZERO' : 'COCA';
  if (!sabor) return null;
  var m = d.match(/(\d+(?:[.,]\d+)?)\s*(ML|LITROS?|LTS?|L)\b/), ml = m ? Number(m[1].replace(',', '.')) * (m[2] === 'ML' ? 1 : 1000) : 0;
  if (/\b(LT|LTA|LATA)\b/.test(d.replace(/\d\s*LT\b/g, ''))) emb = ml >= 290 && ml <= 355 ? 'LATA' : '';   // lata de 220, 269 ou 473 nao e a mesma do Pulse
  else if (ml === 2000) emb = '2L';
  else if (ml === 1000) emb = '1L';
  else if (ml === 310 && sabor === 'AGUA SEM GAS') emb = '300';
  else if (ml === 300 || ml === 330 || ml === 355 || ml === 450 || ml === 500 || ml === 600) emb = String(ml);
  return (emb && NOTA_BEB_[sabor + '|' + emb]) || null;
}

// Uma linha lida da nota -> linha pronta pro app conferir e pro robo digitar
function notaMapa_(tipo, it) {
  var d = notaNorm_(it.desc), q = notaNum_(it.qtd), vt = notaNum_(it.vtot), vu = notaNum_(it.vunit), un = notaNorm_(it.un);
  var o = { desc: String(it.desc || ''), qtdNota: q, vunit: vu, vtot: vt, pulse: '', cod: '', qtd: null, un: '', cunit: null, fora: false, motivo: '' };
  var fora = function (m) { o.fora = true; o.motivo = m; return o; };
  if (q === null || vt === null || q <= 0) return fora('não consegui ler a quantidade ou o total');
  if (NOTA_FORA_.test(d)) return fora('não existe no Pulse');
  if (tipo === 'bebidas') {
    var b = notaBebida_(d);
    if (!b) return fora('não sei qual é no Pulse');
    if (/^(CX|CXA|CAIXA|PCT|PC|PACK|FD|FARDO|DZ)\b/.test(un)) return fora('a nota está em ' + un + ', não em unidade');
    o.pulse = b[0]; o.cod = b[1]; o.un = 'UN'; o.qtd = notaR_(q, 3);
  } else {
    for (var j = 0; j < NOTA_CAM_.length; j++) if (NOTA_CAM_[j][0].test(d)) {
      var c = NOTA_CAM_[j], f = c[3];
      if (!c[5]) { var e = /^(KG|QUILO)/.test(un) && c[4] === 'KG' ? 1 : notaEmb_(d, c[4]); if (e) f = e; }
      o.pulse = c[1]; o.cod = c[2]; o.un = c[4]; o.fator = f; o.qtd = notaR_(q * f, 3); break;
    }
    if (!o.pulse) return fora('não sei qual é no Pulse');
  }
  if (!notaLinhaBate_(it)) return fora('quantidade vezes preço não dá o total, tira outra foto');
  o.cunit = notaR_(vt / o.qtd, 3);
  return o;
}
// Quantidade x valor unitario = total? (sem valor unitario na foto nao da pra conferir: passa)
function notaLinhaBate_(it) {
  var q = notaNum_(it.qtd), vt = notaNum_(it.vtot), vu = notaNum_(it.vunit);
  if (q === null || vt === null || vu === null) return true;
  var c = String(it.vunit).match(/[.,](\d+)\D*$/);   // casas do valor unitario: so aceita a diferenca que o arredondamento dele explica
  return Math.abs(q * vu - vt) <= 0.03 + q * 0.5 * Math.pow(10, -(c ? c[1].length : 0));
}

// Manda as fotos (base64) pro Claude e devolve o objeto lido, no formato do schema
function notaClaude_(fotos, texto, schema) {
  if (!fotos || !fotos.length) throw new Error('Nenhuma foto');
  if (fotos.length > 6) throw new Error('No máximo 6 fotos de uma vez');
  var P = PropertiesService.getScriptProperties(), key = P.getProperty('ANTHROPIC_KEY') || P.getProperty('CLAUDE_KEY');
  if (!key) throw new Error('Falta a chave do Claude nas propriedades do script');
  var modelo = P.getProperty('CLAUDE_MODELO') || 'claude-sonnet-5-6';
  var conteudo = fotos.map(function (b) {
    var m = String(b).match(/^data:(image\/[a-z]+);base64,(.+)$/) || [null, 'image/jpeg', String(b)];
    return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } };
  }).concat([{ type: 'text', text: texto }]);
  var req = { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: modelo, max_tokens: 16000, messages: [{ role: 'user', content: conteudo }],
      output_config: { effort: /haiku/.test(modelo) ? 'medium' : 'low', format: { type: 'json_schema', schema: schema } } }) };
  for (var vez = 1; ; vez++) {
    var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', req), c = r.getResponseCode(), txt = r.getContentText() || '{}';
    if (c === 200) {
      var j = JSON.parse(txt), u = j.usage || {}, s = (j.content || []).filter(function (p) { return p.type === 'text'; }).map(function (p) { return p.text; }).join('').trim(), out = null;
      try { out = JSON.parse(s); } catch (e) {}
      console.log('Claude nota: ' + modelo + ', parou ' + j.stop_reason + ', entrada ' + u.input_tokens + ', saida ' + u.output_tokens);
      if (j.stop_reason === 'end_turn' && out) return out;
      if (vez >= 2) throw new Error('O Claude não conseguiu ler a foto. Tira outra mais de perto e sem sombra.');
    } else {
      var msg = ''; try { msg = JSON.parse(txt).error.message; } catch (e2) { msg = txt.slice(0, 200); }
      console.error('Claude nota: ' + c + ' ' + msg);
      if (/credit|balance/i.test(msg)) throw new Error('Acabou o crédito do Claude.');
      if (c === 401 || c === 403) throw new Error('A chave do Claude não funcionou.');
      if (c !== 429 && c < 500) throw new Error('Claude: ' + msg);
      if (vez >= 2) throw new Error('O Claude está ocupado. Tenta de novo em 1 minuto.');
      Utilities.sleep(4000);
    }
  }
}

function notaObj_(props) { return { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false }; }

// o = { tipo: 'bebidas'|'caminhao', parte: 'numero'|'totais'|'itens', fotos: [base64] }
function lerNota(o) {
  if (!NOTA_TIPOS_[o.tipo]) throw new Error('Tipo de nota desconhecido');
  var T = { type: 'string' }, varias = o.fotos && o.fotos.length > 1;
  var ini = (varias ? 'Fotos de partes' : 'Foto de parte') + ' de uma nota fiscal (DANFE) brasileira ' + (o.tipo === 'bebidas' ? 'de bebidas (Coca-Cola).' : 'de comida (distribuidora PLATLOG).') +
    ' Copie só o que está impresso. Campo que não aparece na foto, ou que não dá pra ler com certeza, fica "" (não adivinhe).\n';
  if (o.parte === 'numero') {
    var r1 = notaClaude_(o.fotos, ini + 'Leia o NÚMERO da nota: a caixa "Número" ou "Nº" junto da palavra DANFE. Não confunda com a Série, a Folha, a chave de acesso (44 números) ou o protocolo. ' +
      'Devolva só os algarismos, com os zeros da frente.', notaObj_({ numero: T, ok: { type: 'boolean', description: 'true se deu pra ler todos os algarismos com certeza' } }));
    var n = String(r1.numero || '').replace(/\D/g, '');
    if (!n || n.length > 9) throw new Error('Não achei o número da nota nessa foto');
    if (!r1.ok) throw new Error('O número não está nítido (li ' + n + '). Tira outra foto mais de perto.');
    return { numero: n, ok: true };
  }
  if (o.parte === 'totais') {
    var r2 = notaClaude_(o.fotos, ini + 'Leia o quadro "Cálculo do imposto": VALOR TOTAL DOS PRODUTOS (totProd) e VALOR TOTAL DA NOTA (totNota). Se aparecer, leia também o PESO LÍQUIDO (pesoLiq), que fica no quadro do transportador. ' +
      'Não confunda com base de cálculo, valor do ICMS, ICMS substituição, frete, seguro, desconto ou IPI. Números como estão na nota, no formato brasileiro, ex "2.234,19".', notaObj_({ totProd: T, totNota: T, pesoLiq: T }));
    var tp = notaNum_(r2.totProd), tn = notaNum_(r2.totNota);
    if (tp === null || tn === null || tp <= 0) throw new Error('Não achei os dois totais (dos produtos e da nota) nessa foto');
    if (tn < tp) throw new Error('O total da nota veio menor que o dos produtos. Tira outra foto do quadro de totais.');
    return { totProd: tp, totNota: tn, pesoLiq: notaNum_(r2.pesoLiq) };
  }
  if (o.parte !== 'itens') throw new Error('Parte da nota desconhecida');
  var pede = ini + 'Leia a tabela de produtos (DADOS DO PRODUTO). Uma linha por produto, na ordem da nota: desc (descrição, exatamente como está), un (unidade: UN, CX, PCT, KG...), qtd (QTDE), vunit (VALOR UNITÁRIO) e vtot (VALOR TOTAL do produto). ' +
    'Não confunda VALOR TOTAL com base de cálculo, ICMS ou IPI, que ficam do lado. Números como estão na nota, no formato brasileiro. Siga cada linha com cuidado, porque o papel pode estar torto ou dobrado. ' +
    'Leia todas as linhas que aparecem. ' + (varias ? 'As fotos podem ser pedaços da mesma tabela (lado esquerdo e lado direito, ou parte de cima e de baixo): junte cada linha pela ordem e pelas colunas que se repetem (NCM, CFOP, unidade), e não repita a mesma linha. ' : '') +
    'Se a caixa com o número da nota (junto da palavra DANFE) aparecer inteira, devolva em numero só os algarismos; senão "".';
  var schema = notaObj_({ numero: T, itens: { type: 'array', items: notaObj_({ desc: T, un: T, qtd: T, vunit: T, vtot: T }) } });
  var r3 = notaClaude_(o.fotos, pede, schema), its = r3.itens || [];
  var semNum = its.filter(function (x) { return notaNum_(x.qtd) === null || notaNum_(x.vtot) === null; }).length;
  if (!its.length) throw new Error('Não achei a tabela de itens nessa foto');
  if (semNum > its.length / 2) throw new Error('Faltou a quantidade ou o valor total na foto. Pega a linha inteira, do nome até o valor total (celular deitado). Se não couber, escolhe as duas fotos juntas.');
  if (its.some(function (x) { return !notaLinhaBate_(x); })) {   // alguma linha nao fecha a conta: le de novo e fica com a leitura que fecha mais linhas
    var r4 = notaClaude_(o.fotos, pede + ' Confira: em cada linha, quantidade vezes valor unitário tem que dar o valor total.', schema), n3 = its.filter(notaLinhaBate_).length, n4 = (r4.itens || []).filter(notaLinhaBate_).length;
    if (n4 > n3 && r4.itens.length >= its.length) { r3 = r4; its = r4.itens; }
  }
  var num = String(r3.numero || '').replace(/\D/g, '');
  return { numero: num.length === 9 ? num : '', itens: its.map(function (it) { return notaMapa_(o.tipo, it); }) };
}

function abaNotas_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('Notas');
  if (!sh) {
    sh = ss.insertSheet('Notas', ss.getNumSheets());
    sh.getRange(1, 1, sh.getMaxRows(), 13).setNumberFormat('@');
    sh.getRange(2, 4, sh.getMaxRows() - 1, 3).setNumberFormat('#,##0.00');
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

// Coluna Progresso (JSON): e = etapas, i = etapa atual, p/t = item atual/total, x = nome do item, em = ultimo aviso, p0 = hora do pedido
function notaProg_(v) { try { return JSON.parse(v || '{}') || {}; } catch (e) { return {}; } }

// Le todas as linhas e arruma as esquecidas: pedido que o PC nao pegou e robo que parou de avisar viram erro.
function notasLinhas_() {
  var sh = abaNotas_(), L = sh.getLastRow();
  if (L < 2) return { sh: sh, v: [] };
  var v = sh.getRange(2, 1, L - 1, 13).getValues(), agora = Date.now();
  v.forEach(function (l, i) {
    if (l[8] !== 'pedido' && l[8] !== 'rodando') return;
    var p = notaProg_(l[12]), min = (agora - ((l[8] === 'pedido' ? p.p0 : p.em) || 0)) / 60000, msg = '';
    if (l[8] === 'pedido' && min > NOTA_ESPERA_MIN_) msg = 'O PC não pegou a nota em ' + NOTA_ESPERA_MIN_ + ' minutos (desligado ou ocupado). Nada foi digitado. Manda de novo.';
    if (l[8] === 'rodando' && min > NOTA_TRAVADA_MIN_) msg = 'O robô começou e não avisou que terminou. Olha no Pulse antes de mandar de novo.';
    if (!msg) return;
    l[8] = 'erro'; l[10] = notaAgora_(); l[11] = msg;
    sh.getRange(i + 2, 9).setValue('erro'); sh.getRange(i + 2, 11, 1, 2).setValues([[l[10], msg]]);
  });
  return { sh: sh, v: v };
}

// o = { tipo, numero, totProd, totNota, itens: [mapeados], quem }
function salvarNota(o) {
  if (!NOTA_TIPOS_[o.tipo]) throw new Error('Tipo de nota desconhecido');
  var n = String(o.numero || '').replace(/\D/g, '');
  if (!n) throw new Error('Falta o número da nota');
  var tp = Number(o.totProd), tn = Number(o.totNota);
  if (!(tp > 0) || !(tn >= tp)) throw new Error('Confere os totais: o da nota não pode ser menor que o dos produtos');
  var x = notasLinhas_(), fat = notaFatura_(o.tipo, n), so = function (s) { return String(s).replace(/\D/g, '').replace(/^0+/, ''); };
  x.v.forEach(function (l) { if (String(l[1]) === o.tipo && so(l[2]) === so(n) && l[8] !== 'erro') throw new Error('Essa nota (' + n + ') já foi mandada'); });
  var its = (o.itens || []).filter(function (i) { return i && !i.fora && i.pulse && i.qtd > 0; })
    .map(function (i) { return { pulse: i.pulse, cod: i.cod || '', qtd: i.qtd, un: i.un, cunit: i.cunit, vtot: i.vtot, desc: i.desc }; });
  if (!its.length) throw new Error('Nenhum item pra lançar nessa nota');
  var fora = (o.itens || []).filter(function (i) { return i && i.fora; }).map(function (i) { return { desc: i.desc, vtot: i.vtot, motivo: i.motivo }; });
  var agora = notaAgora_(), r = x.sh.getLastRow() + 1;
  x.sh.getRange(r, 1, 1, 13).setNumberFormats([['@', '@', '@', '#,##0.00', '#,##0.00', '#,##0.00', '@', '@', '@', '@', '@', '@', '@']])
    .setValues([[Utilities.getUuid().slice(0, 8), o.tipo, fat, tp, tn, notaR_(tn - tp, 2), JSON.stringify({ itens: its, fora: fora }), String(o.quem || '').slice(0, 40), 'pedido', agora, agora, '', JSON.stringify({ e: [], i: 0, em: Date.now(), p0: Date.now() })]]);
  return lerNotas();
}

function lerNotas() {
  notasLinhas_();
  var sh = abaNotas_(), L = sh.getLastRow();
  if (L < 2) return [];
  var a = Math.max(2, L - 9);
  return sh.getRange(a, 1, L - a + 1, 13).getDisplayValues().map(function (l) {
    return { id: l[0], tipo: l[1], numero: l[2], frete: l[5], quem: l[7], st: l[8], pedido: l[9], at: l[10], msg: l[11], prog: l[12] };
  }).reverse();
}

function notaPcVivo_() { PropertiesService.getScriptProperties().setProperty('vigia_visto', String(Date.now())); } // o app mostra o PC ligado enquanto a nota roda

// Chamado pelo PC: devolve a proxima nota pedida (e marca "rodando") ou ''.
// Tudo ja vem pronto pra digitar: numeros com virgula, sem ponto de milhar.
function notaProxima() {
  var x = notasLinhas_();
  for (var i = 0; i < x.v.length; i++) if (x.v[i][8] === 'pedido') {
    var r = i + 2, l = x.v[i], t = NOTA_TIPOS_[l[1]], d = JSON.parse(l[6] || '{}');
    x.sh.getRange(r, 9).setValue('rodando'); x.sh.getRange(r, 11, 1, 3).setValues([[notaAgora_(), '', JSON.stringify({ e: [], i: 0, em: Date.now(), p0: notaProg_(l[12]).p0 || Date.now() })]]);
    var br = function (n, c) { return String(notaR_(n, c)).replace('.', ','); };
    return {
      id: String(l[0]), tipo: l[1], fornecedor: t.fornecedor, entrega: t.entrega,
      fatura: String(l[2]).replace(/^'/, ''), frete: br(l[5], 2), totalProdutos: br(l[3], 2), totalNota: br(l[4], 2),
      itens: (d.itens || []).map(function (y) { return { pulse: y.pulse, cod: y.cod, qtd: br(y.qtd, 3), custoUnidade: br(y.cunit, 3), totalNota: br(y.vtot, 2) }; }),
      fora: d.fora || []
    };
  }
  return '';
}

function notaLinha_(id) {
  var sh = abaNotas_(), L = sh.getLastRow();
  if (L < 2) return 0;
  var v = sh.getRange(2, 1, L - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id)) return i + 2;
  return 0;
}

// Chamado pelo PC no fim: ok = true/false, msg = texto curto (ex "Lancada, falta clicar em Aplicar. Total 2234,19")
function notaFim(id, ok, msg) {
  var sh = abaNotas_(), r = notaLinha_(id);
  if (!r) return false;
  sh.getRange(r, 9).setValue(ok ? 'feito' : 'erro');
  sh.getRange(r, 11, 1, 2).setValues([[notaAgora_(), String(msg || '').slice(0, 200)]]);
  notaPcVivo_();
  return true;
}

// Chamado pelo PC quando o Pulse esta ocupado: a nota volta pra fila sem perder nada. Conta o tempo desde o primeiro pedido.
function notaVolta(id, msg) {
  var sh = abaNotas_(), r = notaLinha_(id);
  if (!r) return false;
  var p0 = notaProg_(sh.getRange(r, 13).getValue()).p0 || Date.now();
  sh.getRange(r, 9).setValue('pedido');
  sh.getRange(r, 11, 1, 3).setValues([[notaAgora_(), String(msg || '').slice(0, 200), JSON.stringify({ e: [], i: 0, em: Date.now(), p0: p0 })]]);
  return true;
}

// Chamado pelo PC durante: mesmo formato do roboEtapa, com o id da nota na frente. So guarda se a nota estiver rodando.
function notaEtapa(id, etapas, i, pos, total, item) {
  var sh = abaNotas_(), r = notaLinha_(id);
  if (!r || sh.getRange(r, 9).getValue() !== 'rodando') return false;
  var o = { e: (Array.isArray(etapas) ? etapas : []).slice(0, 10).map(function (s) { return String(s).slice(0, 60); }), i: Number(i) || 0, em: Date.now(), p0: notaProg_(sh.getRange(r, 13).getValue()).p0 };
  if (pos !== undefined && pos !== null && pos !== '') o.p = Number(pos);
  if (total !== undefined && total !== null && total !== '') o.t = Number(total);
  if (item) o.x = String(item).slice(0, 60);
  sh.getRange(r, 13).setValue(JSON.stringify(o));
  notaPcVivo_();
  return true;
}

API_FN.lerNota = function (a) { return lerNota(a[0] || {}); };
API_FN.salvarNota = function (a) { return salvarNota(a[0] || {}); };
API_FN.lerNotas = function () { return lerNotas(); };
API_FN.notaProxima = function () { return notaProxima(); };
API_FN.notaFim = function (a) { return notaFim(a[0], a[1], a[2]); };
API_FN.notaVolta = function (a) { return notaVolta(a[0], a[1]); };
API_FN.notaEtapa = function (a) { return notaEtapa(a[0], a[1], a[2], a[3], a[4], a[5]); };
