// v1: avisos de envio que NAO chegou na planilha, pra aparecer em todos os celulares.
// Este arquivo tem que ficar DEPOIS do historico.gs na lista de arquivos do Apps Script.
function abaFalhas_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Envios com falha');
  if (!sh) {
    sh = ss.insertSheet('Envios com falha');
    sh.getRange(1, 1, 1, 7).setValues([['Dia', 'Hora', 'Linha', 'Item', 'Valor', 'Quem', 'Motivo']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
// a[0] = lista de {row, v, quem, hora, mot}
API_FN.registrarFalha = function (a) {
  const lista = (a && a[0]) || [];
  if (!lista.length) return true;
  const sh = abaFalhas_(), dia = diaLojaTxt_(), linhas = [];
  lista.slice(0, 50).forEach(f => {
    let item = '';
    try { item = aba_().getRange(Number(f.row), 1).getDisplayValue(); } catch (e) {}
    linhas.push([dia, String(f.hora || ''), Number(f.row), item, f.v === null || f.v === undefined ? '' : f.v, String(f.quem || ''), String(f.mot || '')]);
  });
  sh.getRange(sh.getLastRow() + 1, 1, linhas.length, 7).setValues(linhas);
  return true;
};
function falhasHoje_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Envios com falha'), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  const n = Math.min(sh.getLastRow() - 1, 500), dia = diaLojaTxt_();
  sh.getRange(sh.getLastRow() - n + 1, 1, n, 7).getDisplayValues().forEach(l => {
    if (l[0] !== dia) return;
    out.push([l[1], Number(l[2]), l[3], l[4], l[5], l[6]]); // hora, linha, item, valor, quem, motivo
  });
  return out;
}
var LER_ORIG_FALHAS_ = API_FN.lerTudo;
API_FN.lerTudo = function (a) {
  const d = LER_ORIG_FALHAS_(a);
  try { if (d) d.falhas = falhasHoje_(); } catch (e) {}
  return d;
};
