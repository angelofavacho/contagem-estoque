// v1: corrigir pelo app o numero de um dia que ja fechou (semana atual ou semanas passadas)
// Este arquivo usa inicioSemana_, hojeTZ_, abaSemana_ e itensSemana_ (do codigo principal) e abaHist_ (do historico.gs).
// a = [desloc (0 = esta semana, -1 = semana passada...), setor, item, j (0 = sexta ... 6 = quinta), valor (numero, 'acabou' ou null), quem]
API_FN.corrigirDia = function (a) {
  const desloc = Math.min(0, Math.round(Number(a[0]) || 0)), setor = String(a[1] || ''), item = String(a[2] || ''), j = Math.round(Number(a[3]));
  const valor = a[4], quem = String(a[5] || '');
  if (!(j >= 0 && j <= 6)) throw new Error('dia invalido');
  const h = inicioSemana_(hojeTZ_()), s = new Date(h.getFullYear(), h.getMonth(), h.getDate() + 7 * desloc);
  const dia = new Date(s.getFullYear(), s.getMonth(), s.getDate() + j);
  if (dia >= hojeTZ_()) throw new Error('so da pra corrigir dias que ja passaram');
  const sh = abaSemana_(s);
  if (!sh) throw new Error('nao achei a aba dessa semana');
  const k = x => String(x || '').toLowerCase().trim();
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    // acha a linha do item na aba da semana
    let row = 0;
    itensSemana_(sh).forEach(x => { if (!row && k(x.item) === k(item) && k(x.setor) === k(setor) && x.row) row = x.row; });
    if (!row) { // plano B: procura o nome do item na coluna A depois do titulo da secao
      const col = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues().map(l => k(l[0]));
      let ini = col.indexOf(k(setor)); if (ini < 0) ini = 0;
      for (let r = ini; r < col.length; r++) if (col[r] === k(item)) { row = r + 1; break; }
    }
    if (!row) throw new Error('nao achei o item ' + item + ' na aba da semana');
    const cel = sh.getRange(row, 3 + j), antes = cel.getValue();   // colunas C..I = sexta..quinta
    cel.setValue(valor === null || valor === undefined ? '' : (valor === 'acabou' ? 0 : valor));
    try {
      const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
      abaHist_().appendRow([Utilities.formatDate(dia, tz, 'dd/MM'), Utilities.formatDate(new Date(), tz, 'HH:mm'), row, item, valor === null ? '' : valor, quem + ' (correção)']);
    } catch (e) {}
    return { ok: true, antes: antes, row: row };
  } finally { lock.releaseLock(); }
};
