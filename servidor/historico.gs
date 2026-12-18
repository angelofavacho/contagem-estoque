// v16: historico de cada lancamento do dia (pra mostrar as varias retiradas do mesmo item)
// v16: lerHistDia mostra quem lancou cada item em dias passados
// v17: lerTudo devolve histDia (o dia que o historico esta usando), pro app saber se e da contagem atual
// Este arquivo tem que ser o ULTIMO da lista de arquivos do Apps Script.
function abaHist_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Histórico');
  if (!sh) {
    sh = ss.insertSheet('Histórico');
    sh.getRange(1, 1, 1, 6).setValues([['Dia', 'Hora', 'Linha', 'Item', 'Valor', 'Quem']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function diaLojaTxt_() { // o dia da loja vira as 10h
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  return Utilities.formatDate(new Date(Date.now() - 10 * 3600 * 1000), tz, 'dd/MM');
}
function logHist_(row, valor, quem) {
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  let item = '';
  try { item = aba_().getRange(row, 1).getDisplayValue(); } catch (e) {}
  abaHist_().appendRow([diaLojaTxt_(), Utilities.formatDate(new Date(), tz, 'HH:mm'), row, item, valor === null ? '' : valor, quem || '']);
}
var SALVAR_ORIG_ = salvarApp;
salvarApp = function (row, valor, quem) {
  const r = SALVAR_ORIG_(row, valor, quem);
  try { logHist_(row, valor, quem); } catch (e) {}
  return r;
};
API_FN.salvarApp = function (a) { return salvarApp(a[0], a[1], a[2]); };

function histHoje_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Histórico'), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  const n = Math.min(sh.getLastRow() - 1, 3000), dia = diaLojaTxt_();
  sh.getRange(sh.getLastRow() - n + 1, 1, n, 6).getDisplayValues().forEach(l => {
    if (l[0] !== dia) return;
    const r = l[2];
    (out[r] = out[r] || []).push([l[1], l[5], l[4] === '' ? null : Number(String(l[4]).replace(',', '.'))]);
  });
  return out;
}
var LER_ORIG_HIST_ = API_FN.lerTudo;
API_FN.lerTudo = function (a) {
  const d = LER_ORIG_HIST_(a);
  try { if (d) { d.hist = histHoje_(); d.histDia = diaLojaTxt_(); } } catch (e) {}
  return d;
};

// v16: historico de um dia passado (dd/MM), pra mostrar quem lancou cada item
API_FN.lerHistDia = function (a) {
  const dia = String((a && a[0]) || ''), out = {};
  const sh = SpreadsheetApp.getActive().getSheetByName('Histórico');
  if (!dia || !sh || sh.getLastRow() < 2) return out;
  const n = Math.min(sh.getLastRow() - 1, 8000);
  sh.getRange(sh.getLastRow() - n + 1, 1, n, 6).getDisplayValues().forEach(l => {
    if (l[0] !== dia) return;
    const r = l[2];
    (out[r] = out[r] || []).push([l[1], l[5], l[4] === '' ? null : Number(String(l[4]).replace(',', '.'))]);
  });
  return out;
};
