// v11: o robo avisa em que etapa esta (roboEtapa), e o app mostra a lista de etapas (coluna G "Progresso").
// v10: botoes dos robos no app. O app deixa um pedido na aba "Robos"; o PC do escritorio
// pergunta a cada minuto (roboProximo), roda o robo e avisa como foi (roboFim).

var ROBOS_ = ['inventario', 'saida'];

function abaRob_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('Robôs');
  if (!sh) {
    sh = ss.insertSheet('Robôs');
    sh.getRange(1, 1, 1, 6).setValues([['Robô', 'Situação', 'Pedido em', 'Quem pediu', 'Atualizado em', 'Mensagem']]).setFontWeight('bold');
    sh.getRange(2, 1, ROBOS_.length, 1).setValues(ROBOS_.map(function (r) { return [r]; }));
    sh.setFrozenRows(1);
  }
  return sh;
}

function linhaRob_(sh, nome) {
  var v = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === nome) return i + 2;
  sh.appendRow([nome]); return sh.getLastRow();
}

function agora_() { return Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'dd/MM HH:mm'); }

function lerRobos() {
  var sh = abaRob_(), n = sh.getLastRow() - 1, out = {};
  if (n < 1) return out;
  if (sh.getRange(1, 7).getValue() !== 'Progresso') sh.getRange(1, 7).setValue('Progresso').setFontWeight('bold');
  sh.getRange(2, 1, n, 7).getDisplayValues().forEach(function (l) {
    out[l[0]] = { st: l[1], pedido: l[2], quem: l[3], at: l[4], msg: l[5], prog: l[6] };
  });
  return out;
}

function pedirRobo(nome, quem) {
  if (ROBOS_.indexOf(nome) < 0) throw new Error('Robô desconhecido');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var sh = abaRob_(), r = linhaRob_(sh, nome), st = sh.getRange(r, 2).getValue();
    if (st === 'pedido' || st === 'rodando') return lerRobos();
    sh.getRange(r, 2, 1, 5).setValues([['pedido', agora_(), quem || '', agora_(), '']]);
  } finally { lock.releaseLock(); }
  return lerRobos();
}

// Chamado pelo PC: devolve o nome do robo pedido (e marca "rodando") ou ''.
function roboProximo() {
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var sh = abaRob_(), n = sh.getLastRow() - 1;
    if (n < 1) return '';
    var v = sh.getRange(2, 1, n, 2).getValues();
    for (var i = 0; i < v.length; i++) if (v[i][1] === 'pedido') {
      sh.getRange(i + 2, 2).setValue('rodando'); sh.getRange(i + 2, 5).setValue(agora_()); sh.getRange(i + 2, 7).setValue('');
      return String(v[i][0]);
    }
    return '';
  } finally { lock.releaseLock(); }
}

// Chamado pelo PC no fim: ok = true/false, msg = texto curto
function roboFim(nome, ok, msg) {
  var sh = abaRob_(), r = linhaRob_(sh, nome);
  sh.getRange(r, 2).setValue(ok ? 'feito' : 'erro');
  sh.getRange(r, 5, 1, 2).setValues([[agora_(), String(msg || '').slice(0, 200)]]);
  return true;
}

// v11: chamado pelo PC durante o robo. etapas = lista com os nomes das etapas (sem acento tudo bem),
// i = indice da etapa atual (0 = primeira), pos/total = andamento dentro da etapa (opcional), item = item atual (opcional)
function roboEtapa(nome, etapas, i, pos, total, item) {
  var sh = abaRob_(), r = linhaRob_(sh, nome);
  var o = { e: etapas || [], i: Number(i) || 0 };
  if (pos !== undefined && pos !== null && pos !== '') o.p = Number(pos);
  if (total !== undefined && total !== null && total !== '') o.t = Number(total);
  if (item) o.x = String(item).slice(0, 60);
  sh.getRange(r, 7).setValue(JSON.stringify(o));
  return true;
}
API_FN.roboEtapa = function (a) { return roboEtapa(a[0], a[1], a[2], a[3], a[4], a[5]); };
API_FN.lerRobos = function () { return lerRobos(); };
API_FN.pedirRobo = function (a) { return pedirRobo(a[0], a[1]); };
API_FN.roboProximo = function () { return roboProximo(); };
API_FN.roboFim = function (a) { return roboFim(a[0], a[1], a[2]); };
