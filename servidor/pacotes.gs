// v14: aba "Pacotes" fixa. O app le o tamanho do pacote daqui (na unidade do item), em vez da coluna J da semana.
// Rodar criarAbaPacotes() uma vez: cria a aba com todos os itens e copia o que ja estiver na coluna J.
function chavePac_(setor, item) { return String(setor).toLowerCase().trim() + '|' + String(item).toLowerCase().trim(); }

function criarAbaPacotes() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Pacotes');
  const ja = {};
  if (sh) { if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(l => { ja[chavePac_(l[1], l[0])] = l[3]; }); }
  else sh = ss.insertSheet('Pacotes');
  const d = API_FN_ORIG_LER_ ? API_FN_ORIG_LER_([]) : API_FN.lerTudo([]);
  const rows = d.itens.map(x => [x.item, x.setor, String(x.un || '').toUpperCase(),
    ja[chavePac_(x.setor, x.item)] !== undefined && ja[chavePac_(x.setor, x.item)] !== '' ? ja[chavePac_(x.setor, x.item)] : (x.pct > 0 ? x.pct : '')]);
  sh.clear();
  sh.getRange(1, 1, 1, 4).setValues([['Item', 'Seção', 'Unidade', 'Quanto vem no pacote']]).setFontWeight('bold').setBackground('#eeeeee');
  if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
  sh.setFrozenRows(1); sh.setColumnWidth(1, 200); sh.setColumnWidth(2, 160); sh.setColumnWidth(4, 170);
  sh.getRange(2, 1, Math.max(rows.length, 1), 3).setFontColor('#666666');
  ss.toast('Aba Pacotes pronta: preencha a coluna D (na unidade do item)', 'Estoque');
}

function mapaPacotes_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Pacotes'), m = {};
  if (!sh || sh.getLastRow() < 2) return null;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(l => { const v = Number(String(l[3]).replace(',', '.')); m[chavePac_(l[1], l[0])] = v > 0 ? v : 0; });
  return m;
}

var API_FN_ORIG_LER_ = API_FN.lerTudo;
API_FN.lerTudo = function (a) {
  const d = API_FN_ORIG_LER_(a), m = mapaPacotes_();
  if (m && d && d.itens) d.itens.forEach(x => { const k = chavePac_(x.setor, x.item); if (k in m) x.pct = m[k]; });
  return d;
};
