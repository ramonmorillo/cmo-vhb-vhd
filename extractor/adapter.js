// Adaptador CMO VHB/VHD para el CMO Clinical Extractor (núcleo común, DS 0.4.0).
// Propone 'yes'/'no' para los 12 factores puntuables de APP_CONFIG (app.js) y el tipo de paciente (VHB / VHB-VHD).
// NO asigna puntos, umbrales ni reglas de seguridad: el único motor es calculateStratification (app.js, sin cambios).
// La ausencia de información NUNCA se propone como «No». Solo se aplican los cortes que define el propio modelo
// (cirrosis descompensada: últimos 3 meses; cambio de antiviral: <12 meses; polimedicación: ≥5 crónicos).
// Sin umbral definido en el modelo (función renal, fibrosis, adherencia en %): revisión profesional [PENDIENTE].
// Alcance de idioma: español (léxico del núcleo). El texto de familiares nunca se atribuye al paciente (lo gestiona el núcleo).
import {evidenceOf, contextOf as coreContextOf} from '../vendor/cmo-ds/cmo-extractor-core.js';

export const ADAPTER_VERSION = '1.0.0';
const NUM_WORDS = {un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, ningun: 0, ninguno: 0, ninguna: 0, cero: 0};
const NUM = '(\\d+|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|cero|ningun|ninguno|ninguna)';
const toNumber = s => { if (s == null) return null; const k = String(s).trim(); if (k in NUM_WORDS) return NUM_WORDS[k]; const n = Number(k.replace(',', '.')); return Number.isFinite(n) ? n : null; };
const sentenceText = (doc, i) => { const s = doc.sentenceAt(i); return doc.t.slice(s.start, s.end); };
const fn = f => (m, doc, opts) => f(m, doc, opts, sentenceText(doc, m.index));
const rev = (reason, value = null) => ({review: true, value, reason});
const ok = (value, reason) => ({value, reason});

const ANTIVIRAL = '(?:antiviral(?:es)?|tratamiento antiviral|analogos? de (?:los )?nucle[os]+idos?|entecavir|etv|tenofovir(?: disoproxilo| alafenamida)?|tdf|taf|vemlidy|viread|baraclude|lamivudina|adefovir|telbivudina)';
const ANTI_NAME = '(?:antiviral(?:es)?|peg-?interferon|entecavir|etv|tenofovir(?: disoproxilo| alafenamida)?|tdf|taf|vemlidy|viread|baraclude|lamivudina|adefovir|bulevirtida|hepcludex)';
const CHANGE_V = '(?:inicio|inicia|iniciado|iniciada|inicie|comienzo|comienza|comenzado|cambio|cambia|cambiado|switch|sustitucion|sustituido|sustituye|modificacion|modificado|rotacion|rotado|introducido|introduce|escalado)';


// Descompensación: términos generales (la negación del término general cuenta como «No») y signos concretos (la negación de uno solo no basta: revisión).
const GENERIC_DESC = /\b(?:cirrosis descompensada|descompensacion(?: hepatica| ascitica| de la cirrosis)?|descompensad[oa])\b/;
const SPECIFIC_DESC = /\b(?:ascitis|encefalopatia hepatica|encefalopatia|hemorragia (?:digestiva )?(?:variceal|por varices)|peritonitis bacteriana espontanea|sindrome hepatorrenal|ictericia (?:progresiva|clinica))\b/;
const CURRENT_W = '(?:actual|actualmente|reciente|recientemente|ultimo mes|este mes|en curso|ingreso (?:actual|reciente)|ingresad[oa] por)';
const DATEISH = '(?:hace (?:\\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce) (?:dias?|semanas?|meses|mes|anos?)|(?:19|20)\\d{2}|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|mes pasado)';
const NOT_DATED_CURRENT = new RegExp('^(?!.*' + DATEISH + ').*\\b(?:compensad[oa]s? sin|cirrosis compensada|' + CURRENT_W + ')\\b', 's');
const CURRENT_ONLY = new RegExp('^(?!.*' + DATEISH + ').*\\b' + CURRENT_W + '\\b', 's');

// Estado del VHD en el documento (ignora familiares): 'pos' | 'pend' | 'neg' | 'none'.
const VHD_RE = /\b(?:vhd|hdv|hepatitis d|hepatitis delta|virus delta|anti-?(?:vhd|hdv))\b/g;
function vhdStatus(doc, opts) {
  let st = 'none'; const rank = {none: 0, neg: 1, pend: 2, pos: 3};
  for (const m of doc.t.matchAll(VHD_RE)) {
    const c = coreContextOf(doc, m.index, m.index + m[0].length, {referenceDate: opts && opts.referenceDate}); if (c.family) continue;
    const sent = sentenceText(doc, m.index);
    // La negación debe estar en la misma cláusula que la mención de VHD (no en cualquier parte de la frase): «No hay dudas: VHB-VHD» no descarta el VHD.
    const clause = doc.t.slice(doc.sentenceAt(m.index).start, m.index).split(/[,;:]/).pop() + ' ' + doc.t.slice(m.index, m.index + m[0].length + 40).split(/[,;:.]/)[0];
    const v = /\b(?:negativ[oa]|no reactiv[oa]|no detect\w+|sin (?:coinfeccion|infeccion)|descarta\w*|no (?:presenta|tiene|hay)|ausencia|niega)\b/.test(clause) ? 'neg'
      : /\b(?:pendiente|solicit\w+|serologia|\banti-?(?:vhd|hdv)\b|a descartar|estudio de)\b/.test(sent) || c.uncertain ? 'pend' : 'pos';
    if (rank[v] > rank[st]) st = v;
  }
  return st;
}

const RULES = {
  patientType: [
    {id: 'patientType.1', ignoreNegation: true, description: 'Coinfección/mención expresa de VHD (hepatitis delta)', re: /\b(?:vhb[-\/ ]?vhd|vhd|hdv|hepatitis d|hepatitis delta|virus delta|coinfeccion (?:por )?(?:vhd|delta)|(?:coinfeccion|sobreinfeccion) (?:por )?(?:el )?(?:virus )?(?:de la hepatitis )?(?:d|delta))\b/,
      exclude: /\b(?:negativ[oa]|no reactiv[oa]|sin (?:coinfeccion|infeccion)|descarta\w*|no (?:presenta|tiene|hay)|ausencia|pendiente|solicit\w+|serologia|\banti-?(?:vhd|hdv)\b)\b/, value: 'VHB-VHD'},
    {id: 'patientType.2', description: 'Mención expresa de VHB', whenNegated: 'review', re: /\b(?:vhb|hepatitis b|hbv|aghbs(?: positivo)?|infeccion cronica por (?:el )?(?:virus de la )?hepatitis b)\b/,
      value: fn((m, doc, opts) => { const st = vhdStatus(doc, opts); return st === 'pos' ? undefined : st === 'pend' ? rev('VHB mencionado; el estado del VHD está pendiente o sin resultado: confirmar el tipo de paciente', 'VHB') : ok('VHB', st === 'neg' ? 'Infección por VHB; VHD descartado' : 'Infección por VHB mencionada; no consta VHD'); })}],
  cirrosis: [
    {id: 'cirrosis.1', description: 'Cirrosis declarada', whenNegated: 'no', re: /\b(?:cirrosis|cirrotic[oa]s?|hepatopatia cronica avanzada|child-?pugh\s*[abc]|fibrosis f-?4|f4 metavir|\bf4\b)\b/,
      exclude: /(?:cirrosis|hepatopatia)[^.;]{0,60}(?:motivo|origen|indicacion)[^.;]{0,25}trasplante|trasplant\w+[^.;]{0,30}(?:por|secundario a|debido a) (?:una )?cirrosis|\bsin cirrosis\b|\bno (?:hay |existe |presenta )?cirrosis\b/, value: 'yes'},
    {id: 'cirrosis.2', ignoreNegation: true, ignoreTemporal: true, description: 'Cirrosis citada como causa del trasplante (situación previa)', re: /(?:cirrosis|hepatopatia)[^.;]{0,60}(?:motivo|origen|indicacion)[^.;]{0,25}trasplante|trasplant\w+[^.;]{0,30}(?:por|secundario a|debido a) (?:una )?cirrosis/, reviewOnly: true},
    {id: 'cirrosis.3', ignoreNegation: true, description: 'Fibrosis / elastografía sin cirrosis expresa: el modelo no fija el corte [PENDIENTE]', re: /\b(?:fibroscan|elastografia|rigidez hepatica|fibrosis (?:f-?[0-3]|avanzada|significativa)|\d+(?:[.,]\d+)?\s*kpa)\b/, exclude: /\b(?:cirrosis|cirrotic[oa]|f4)\b/, reviewOnly: true},
    {id: 'cirrosis.4', ignoreNegation: true, description: 'Hígado sin cirrosis / fibrosis ausente', re: /\b(?:sin cirrosis|no (?:hay |existe |presenta |tiene )?(?:datos de )?cirrosis|sin datos de cirrosis|hepatopatia sin cirrosis|fibrosis (?:f-?0|ausente))\b/, value: 'no'}],
  cirrosis_descompensada: [
    {id: 'cirrosis_descompensada.1', description: 'Descompensación hepática (término general) dentro de la ventana del modelo (3 meses)', whenNegated: 'no', re: GENERIC_DESC,
      exclude: NOT_DATED_CURRENT, window: {months: 3, whenOut: 'no'}, whenHistorical: 'review', value: 'yes'},
    {id: 'cirrosis_descompensada.2', description: 'Signo de descompensación (ascitis, encefalopatía, hemorragia variceal…) dentro de la ventana del modelo (3 meses)', whenNegated: 'review', re: SPECIFIC_DESC,
      exclude: NOT_DATED_CURRENT, window: {months: 3, whenOut: 'no'}, whenHistorical: 'review', value: 'yes'},
    {id: 'cirrosis_descompensada.3', ignoreTemporal: true, whenNegated: 'no', description: 'Descompensación (término general) expresamente actual/reciente', re: GENERIC_DESC, value: fn((m, doc, o, s) => CURRENT_ONLY.test(s) ? ok('yes', 'Descompensación descrita como actual/reciente (ventana del modelo: 3 meses)') : undefined)},
    {id: 'cirrosis_descompensada.4', ignoreTemporal: true, whenNegated: 'review', description: 'Signo de descompensación expresamente actual/reciente', re: SPECIFIC_DESC, value: fn((m, doc, o, s) => CURRENT_ONLY.test(s) ? ok('yes', 'Signo de descompensación descrito como actual/reciente (ventana del modelo: 3 meses)') : undefined)},
    {id: 'cirrosis_descompensada.5', ignoreNegation: true, description: 'Cirrosis compensada / sin descompensaciones', re: /\b(?:cirrosis compensada|hepatopatia compensada|compensad[oa] (?:desde|sin)|sin (?:episodios de )?descompensacion(?:es)?(?: hepatica(?:s)?)?|nunca (?:ha )?(?:presentado|tenido) descompensacion|no (?:ha )?(?:presentado|tenido) (?:ningun )?(?:episodio de )?descompensacion(?:es)?|sin ascitis ni encefalopatia)\b/, value: 'no'}],
  trasplante: [
    {id: 'trasplante.1', description: 'Trasplante hepático declarado', whenNegated: 'no', whenPlanned: 'review', re: /\b(?:trasplante hepatico|transplante hepatico|trasplantad[oa] hepatic[oa]|trasplantado de higado|trasplante de higado|postrasplante hepatico|post-?trasplante hepatico|th ortotopico|receptor de (?:un )?(?:injerto|trasplante) hepatico)\b/,
      exclude: /\b(?:lista de espera|candidato|evaluacion (?:para|pre)|valoracion (?:para|pre)|pendiente de|pretrasplante|descarta\w* (?:el )?trasplante|considerar (?:el )?trasplante|indicacion de trasplante)\b/, value: 'yes'},
    {id: 'trasplante.2', ignoreNegation: true, ignoreTemporal: true, description: 'Trasplante en lista de espera / sin especificar órgano: confirmar', re: /\b(?:lista de espera (?:de |para )?(?:trasplante|transplante)|candidato a (?:trasplante|transplante)|valoracion (?:para|pre)\w* (?:de )?(?:trasplante|transplante)|pendiente de (?:trasplante|transplante))/, reviewOnly: true},
    {id: 'trasplante.3', ignoreNegation: true, ignoreTemporal: true, description: 'Trasplante de otro órgano o sin especificar: confirmar si es hepático', re: /\b(?:trasplante (?:renal|cardiaco|pulmonar|de medula osea|de progenitores)|trasplantad[oa] (?:renal|cardiac[oa]|pulmonar|de medula osea|de progenitores))\b/, reviewOnly: true},
    {id: 'trasplante.4', whenNegated: 'no', description: 'Trasplantado sin especificar órgano: confirmar si es hepático', re: /\btrasplantad[oa]\b(?! (?:renal|cardiac|pulmonar|de medula|de progenitores|hepatic))/, exclude: /hepatic|higado|renal|cardiac|pulmon|medula|progenitor|lista de espera|candidato/, value: rev('Trasplante sin especificar órgano: el modelo puntúa solo el trasplante hepático', 'yes')}],
  vih_coinfeccion: [
    {id: 'vih_coinfeccion.1', description: 'Infección por VIH declarada', whenNegated: 'no', re: /\b(?:vih(?:-?[12])?|virus de la inmunodeficiencia humana|sida)\b/,
      exclude: /\b(?:negativ[oa]|no reactiv[oa]|descartad[oa]|pendiente|solicit\w+|serologia|\bcribado\b|realizar(?:se)?)\b/, value: 'yes'},
    {id: 'vih_coinfeccion.2', description: 'Infección por VHD (hepatitis delta) declarada', whenNegated: 'no', re: /\b(?:vhd|hdv|hepatitis d|hepatitis delta|virus delta|coinfeccion (?:por )?(?:vhd|delta)|vhb[-\/ ]vhd)\b/,
      exclude: /\b(?:negativ[oa]|no reactiv[oa]|no detect\w+|indetectable|descartad[oa]|pendiente|solicit\w+|serologia|\banti-?(?:vhd|hdv)\b|ausencia)\b/, value: 'yes'},
    {id: 'vih_coinfeccion.3', ignoreNegation: true, description: 'Serología VIH/VHD negativa', re: /\b(?:(?:serologia|anti-?|ac\.? anti-?|ag\.?)\s*(?:de\s+)?(?:vih|vhd|hdv)[^.;]{0,25}(?:negativ[oa]|no reactiv[oa])|(?:vih|vhd|hdv)\s*:?\s*(?:negativ[oa]|no reactiv[oa]|-)\b|(?:vih|vhd|hdv) negativ[oa]|sin coinfeccion(?: por (?:vih|vhd|delta))?)\b/, exclude: /\b(?:vih|vhd|hdv)[^.;]{0,25}negativ[^.;]{0,30}(?:vih|vhd|hdv)[^.;]{0,15}positiv|\b(?:vih|vhd|hdv)\b[^.;]{0,15}\b(?:positiv|reactiv)/, value: 'no'},
    {id: 'vih_coinfeccion.4', ignoreNegation: true, description: 'Serología VIH/VHD solicitada o pendiente; ARN VHD indetectable', re: /\b(?:(?:serologia|cribado|despistaje)[^.;]{0,20}(?:vih|vhd|delta)|(?:vih|vhd|delta)[^.;]{0,25}(?:pendiente|por solicitar|a solicitar)|arn (?:de |del )?(?:vhd|hdv)[^.;]{0,25}(?:indetectable|no detect\w+))\b/, exclude: /negativ|no reactiv|sin coinfeccion/, reviewOnly: true}],
  insuficiencia_renal: [
    {id: 'insuficiencia_renal.1', description: 'Insuficiencia/enfermedad renal declarada', whenNegated: 'no', re: /\b(?:insuficiencia renal(?: cronica| aguda)?|enfermedad renal(?: cronica)?|\berc\b|\birc\b|nefropatia|hemodialisis|dialisis|dialisis peritoneal|fracaso renal|funcion renal (?:alterada|deteriorada|disminuida|reducida)|deterioro (?:de la )?funcion renal|disfuncion renal|filtrado glomerular (?:reducido|disminuido|alterado))\b/,
      exclude: /\b(?:funcion renal (?:normal|conservada|preservada|adecuada)|sin (?:alteracion|deterioro))\b/, value: 'yes'},
    {id: 'insuficiencia_renal.2', ignoreNegation: true, description: 'Función renal normal/conservada', re: /\b(?:funcion renal (?:normal|conservada|preservada|adecuada)|sin (?:alteracion(?:es)?|deterioro) (?:de la )?funcion renal|funcion renal sin alteraciones|renal sin alteraciones|sin (?:insuficiencia|enfermedad) renal|no (?:presenta|tiene|refiere) (?:insuficiencia|enfermedad) renal)\b/, exclude: /\bno (?:es )?normal\b/, value: 'no'},
    {id: 'insuficiencia_renal.3', ignoreNegation: true, description: 'Dato analítico renal (FG/creatinina): el modelo no fija el corte [PENDIENTE]', re: /\b(?:fg|filtrado glomerular|egfr|ckd-?epi|mdrd|aclaramiento(?: de creatinina)?|clcr|creatinina)\b[^.;\d]{0,25}\d+(?:[.,]\d+)?/, exclude: /\b(?:insuficiencia renal|enfermedad renal|\berc\b|\birc\b|funcion renal (?:normal|conservada|preservada|alterada|deteriorada|disminuida)|dialisis|nefropatia)\b/,
      reviewOnly: true}],
  tratamiento_complejo: [
    {id: 'tratamiento_complejo.1', description: 'Bulevirtida o interferón (pegilado) en tratamiento', whenNegated: 'review', whenHistorical: 'review', whenSuspended: 'review', whenResolved: 'review', whenPlanned: 'review',
      re: /\b(?:bulevirtida|hepcludex|peg-?interferon(?: alfa)?(?: 2[ab])?|pegasys|interferon(?: alfa| pegilado)?(?! beta))\b/, exclude: /\b(?:previo|previamente|antes de|en el pasado|prueba de|ciclo previo)\b/, value: 'yes'},
    {id: 'tratamiento_complejo.3', ignoreNegation: true, ignoreTemporal: true, description: 'Interferón/bulevirtida en el pasado: confirmar que no está vigente', re: /\b(?:bulevirtida|hepcludex|peg-?interferon|pegasys|interferon)\b/, exclude: /^(?:(?!\b(?:previo|previamente|antes de|en el pasado|prueba de|ciclo previo)\b).)*$/s, reviewOnly: true},
    {id: 'tratamiento_complejo.2', ignoreNegation: true, description: 'Fármaco de nueva comercialización (<12 meses): el listado no está incorporado [PENDIENTE]', re: /\b(?:farmaco(?:s)? de nueva comercializacion|nueva comercializacion|recien comercializad[oa]|farmaco nuevo|medicamento nuevo|nuevo farmaco)\b/, reviewOnly: true}],
  cambio_antiviral: [
    {id: 'cambio_antiviral.1', description: 'Inicio o cambio de antiviral (ventana del modelo: <12 meses)', whenNegated: 'no', window: {months: 12, whenOut: 'no'},
      re: new RegExp('\\b(?:' + CHANGE_V + '\\b[^.;]{0,50}\\b' + ANTI_NAME + '|' + ANTI_NAME + '\\b[^.;]{0,40}\\b(?:iniciado|iniciada|de reciente inicio|recien iniciado|nuevo|cambiado)|(?:se (?:ha )?(?:iniciado|comenzado|cambiado|modificado|sustituido|rotado) (?:a |el |al )?(?:tratamiento )?)' + ANTI_NAME + ')\\b'),
      exclude: new RegExp('\\b(?:sin cambios?|no (?:ha )?(?:habido|precisado|requerido) cambio|estable|mantiene)\\b|^(?!.*' + DATEISH + ').*\\b(?:reciente|recientemente)\\b', 's'), value: 'yes'},
    {id: 'cambio_antiviral.2', ignoreNegation: true, description: 'Antiviral estable sin cambios', re: new RegExp('\\b(?:sin (?:cambios?|modificaciones?) (?:en |de |del )?(?:el |la )?(?:tratamiento )?(?:antiviral|' + ANTI_NAME + ')|mantiene (?:el )?(?:mismo )?(?:tratamiento )?(?:antiviral|' + ANTI_NAME + ')|' + ANTI_NAME + ' (?:estable|sin cambios|sin modificaciones))\\b'),
      value: fn((m, doc, o, s) => /\b(?:ultimo ano|ultimos (?:12|doce) meses|desde hace (?:mas de )?(?:un ano|\d+ anos|(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez) anos|(?:doce|\d{2}) meses)|desde (?:19|20)\d{2})\b/.test(s) ? ok('no', 'Antiviral sin cambios en el periodo evaluado por el modelo (<12 meses)') : rev('Sin cambios de antiviral: no se indica el periodo (el modelo evalúa los últimos 12 meses)', 'no'))},
    {id: 'cambio_antiviral.3', ignoreNegation: true, ignoreTemporal: true, description: 'Antiviral en uso con fecha de inicio (desde…)', window: {months: 12, whenOut: 'no'},
      re: new RegExp('\\b(?:(?:en tratamiento con|tratado con|recibe|toma|con|en tto con|tto con)\\s+)?' + ANTI_NAME + '[^.;]{0,25}\\b(?:desde|iniciado en|inicio en)\\b'), exclude: /\b(?:cambio|cambiado|sustitu|switch|modific)\w*/, value: 'yes'},
    {id: 'cambio_antiviral.4', ignoreNegation: true, ignoreTemporal: true, description: 'Cambio/inicio de antiviral descrito como reciente (el propio modelo lo define como <12 meses)', re: new RegExp('\\b(?:(?:' + CHANGE_V + ')[^.;]{0,25}\\b(?:reciente|recientemente)|(?:reciente|recientemente)[^.;]{0,25}(?:' + CHANGE_V + ')|(?:inicio|cambio) reciente de (?:antiviral|tratamiento antiviral))\\b'),
      value: fn((m, doc, o, s) => new RegExp('\\b' + ANTI_NAME + '\\b').test(s) && !new RegExp(DATEISH).test(s) && !/\b(?:sin cambios?|no hay cambio)\b/.test(s) ? ok('yes', 'Cambio/inicio de antiviral descrito como reciente (el modelo lo define como <12 meses)') : undefined)}],
  polimedicacion: [
    {id: 'polimedicacion.1', ignoreNegation: true, description: 'Recuento de medicamentos (corte del modelo: ≥5 crónicos)', re: new RegExp('\\b(?:toma|tomando|polimedicad[oa] con|en tratamiento con|tratamiento con|con|total de|mas de|recibe)\\s+' + NUM + '\\s+(?:medicamentos|farmacos|principios activos|medicaciones|tratamientos cronicos|farmacos cronicos|medicamentos cronicos)\\b'),
      value: fn((m, doc, o, s) => { const n = toNumber(m[1]); if (n === null) return undefined; if (/mas de/.test(m[0]) && n >= 4) return ok('yes', `Más de ${n} medicamentos (corte del modelo: ≥5 crónicos)`); if (/\b(?:si precisa|a demanda|puntual(?:mente)?|ocasional\w*)\b/.test(s)) return rev(`${n} medicamentos con alguno a demanda: el modelo cuenta solo los crónicos`, n >= 5 ? 'yes' : null); return ok(n >= 5 ? 'yes' : 'no', `${n} medicamentos (corte del modelo: ≥5 crónicos)`); })},
    {id: 'polimedicacion.2', description: 'Polimedicación declarada sin cifra', whenNegated: 'review', re: /\bpolimedicad[oa]\b|\bpolimedicacion\b/, exclude: new RegExp(NUM + '\\s+(?:medicamentos|farmacos|principios activos|medicaciones)'), value: rev('Polimedicación declarada sin cifra: el modelo exige ≥5 medicamentos crónicos', 'yes')}],
  interacciones: [
    {id: 'interacciones.1', ignoreNegation: true, description: 'Interacción mencionada: la relevancia clínica es criterio profesional (no hay listado en el modelo)', re: /\binteraccion(?:es)?(?: farmacologica(?:s)?| medicamentosa(?:s)?)?\b/, exclude: /\bsin (?:interaccion|interacciones)|no (?:se )?(?:detecta|detectan|identifica|identifican|observa|observan|hay|existen|presenta|presentan)[^.;]{0,25}interaccion/, reviewOnly: true},
    {id: 'interacciones.2', ignoreNegation: true, description: 'Sin interacciones (declarado): sigue requiriendo revisión del listado completo', re: /\b(?:sin (?:interacciones?|interacciones farmacologicas)(?: relevantes| significativas| clinicamente relevantes)?|no (?:se )?(?:detecta|detectan|identifica|identifican|observa|observan|hay|existen|presenta|presentan)[^.;]{0,25}interaccion(?:es)?(?: farmacologica(?:s)?)?)\b/, reviewOnly: true}],
  adherencia_suboptima: [
    {id: 'adherencia_suboptima.1', description: 'Adherencia subóptima documentada', whenNegated: 'no', re: /\b(?:sospecha de (?:falta de )?(?:mala )?adherencia|falta de adherencia|(?:mala|baja|escasa|irregular|deficiente|suboptima|pobre) adherencia|adherencia (?:suboptima|insuficiente|baja|mala|deficiente|irregular)|no adherente|incumplimiento(?: terapeutico)?|abandono (?:del )?tratamiento|olvid(?:a|o|os) (?:de )?(?:alguna |varias |frecuentes )?(?:dosis|tomas)|toma irregular|omite (?:dosis|tomas)|suspende por su cuenta|interrumpe (?:el )?tratamiento por (?:su cuenta|decision propia))\b/, whenSuspected: 'yes', value: 'yes'},
    {id: 'adherencia_suboptima.2', description: 'Buena adherencia documentada', whenNegated: 'review', re: /\b(?:(?:buena|correcta|adecuada|optima|excelente) adherencia|adherencia (?:buena|correcta|adecuada|optima|excelente|total)|adherente|cumplimiento (?:correcto|adecuado|optimo)|toma(?: correctamente)? (?:toda )?la medicacion segun lo pautado)\b/, exclude: /\bno adherente\b/, value: 'no'},
    {id: 'adherencia_suboptima.3', ignoreNegation: true, description: 'Adherencia cuantificada (PDC/MPR/%): el modelo no fija el corte [PENDIENTE]', re: /\b(?:adherencia|pdc|mpr|adhefar|tasa de dispensacion|morisky|smaq)\b[^.;]{0,25}\d+(?:[.,]\d+)?\s*(?:%|puntos?)?/, exclude: /\b(?:buena|mala|baja|suboptima|optima|correcta|adecuada|deficiente) adherencia|adherencia (?:buena|mala|baja|suboptima|optima|correcta|adecuada|deficiente)/, reviewOnly: true}],
  autoadministracion: [
    {id: 'autoadministracion.1', description: 'Dificultades de autoadministración', whenNegated: 'no', re: /\b(?:dificultad(?:es)? (?:de |para |con )?(?:la )?(?:autoadministracion|autoadministrarse|autoinyeccion|administracion|administrarse|inyectarse|pincharse|manejo del dispositivo|manejo de (?:la )?(?:pluma|jeringa|medicacion inyectable))|no (?:sabe|puede|es capaz de) (?:inyectarse|administrarse|pincharse)|precisa ayuda para (?:administrarse|inyectarse|pincharse)|necesita (?:ayuda|que (?:le|se la) )?(?:para )?(?:administrarse|inyectarse|pincharse)|depende (?:de|del) (?:cuidador|familiar)\w* para (?:administrar|la administracion|inyectar)\w*|temblor[^.;]{0,25}(?:inyectar|administrar|pluma)|limitacion visual para (?:administrar|inyectar))\b/, value: 'yes'},
    {id: 'autoadministracion.2', ignoreNegation: true, description: 'Se autoadministra correctamente', re: /\b(?:se (?:auto)?administra (?:\w+ )?(?:correctamente|sin dificultad(?:es)?|de forma autonoma|con soltura)|se (?:auto)?inyecta (?:\w+ )?(?:correctamente|sin dificultad(?:es)?|de forma autonoma)|autoadministracion (?:correcta|adecuada|autonoma)|tecnica de (?:autoadministracion|inyeccion) correcta|autonom[oa] (?:para|en) (?:la )?(?:administracion|inyeccion|medicacion))\b/, value: 'no'}],
  barreras_seguimiento: [
    {id: 'barreras_seguimiento.1', description: 'Barreras de seguimiento declaradas (idioma, vulnerabilidad social, acceso)', whenNegated: 'no', exclude: /\bno (?:habla|domina|entiende)\b/,
      re: /\b(?:barreras? (?:de )?(?:seguimiento|idiom\w+|linguistic\w+|comunicacion|acceso|sociales?)|desconocimiento del (?:idioma|espanol)|necesita interprete|precisa interprete|requiere interprete|analfabet\w+|vulnerabilidad social|riesgo social|exclusion social|situacion de calle|sin hogar|sin domicilio fijo|situacion administrativa irregular|sin tarjeta sanitaria|dificultad(?:es)? (?:de |para )?(?:el )?(?:acceso|desplazamiento|transporte|acudir)|problemas? de transporte|no (?:puede|consigue) acudir a (?:las )?(?:consultas|citas|revisiones)|incumple (?:las )?citas|no acude a (?:las )?(?:citas|consultas|revisiones)|perdido de seguimiento|perdida de seguimiento|trabajador(?:a)? social|servicios sociales)\b/, value: 'yes'},
    {id: 'barreras_seguimiento.2', ignoreNegation: true, description: 'No habla el idioma del centro', re: /\bno (?:habla|domina|entiende) (?:bien )?(?:el )?(?:espanol|castellano|idioma)\b/, value: 'yes'},
    {id: 'barreras_seguimiento.3', ignoreNegation: true, description: 'Distancia/centro penitenciario/consumo activo: el modelo no fija el corte [PENDIENTE]', re: /\b(?:vive a \d+\s*km|a \d+\s*km del (?:hospital|centro)|centro penitenciario|prision|internad[oa] en (?:centro|instituciones?)|usuario de drogas(?: parenterales)?|consumo activo|adiccion activa|adp\b|situacion socioeconomica (?:desfavorable|precaria)|precariedad (?:economica|laboral)|inmigrante|migrante)\b/, reviewOnly: true},
    {id: 'barreras_seguimiento.4', ignoreNegation: true, description: 'Sin barreras de seguimiento', re: /\b(?:sin barreras(?: de seguimiento| de acceso| idiomaticas| sociales)?|no (?:presenta|refiere|tiene|existen|hay) barreras(?: de seguimiento| de acceso| idiomaticas| sociales)?|no precisa interprete|sin barrera idiomatica|sin vulnerabilidad social|no refiere vulnerabilidad social)\b/, value: 'no'}]
};

const MANUAL = new Set(['interacciones']);
const DERIVABLE = new Set(['tratamiento_complejo', 'polimedicacion']);
const IV = {
  patientType: ['clinical', '¿El paciente es VHB o VHB-VHD (coinfección delta)?', 'Se registra en el informe; no puntúa en el modelo.'],
  cirrosis: ['clinical', '¿Tiene cirrosis (clínica, elastografía o histología)?', 'Puntúa 4 en el modelo.'],
  cirrosis_descompensada: ['clinical', '¿Ha tenido descompensación (ascitis, encefalopatía, hemorragia variceal…) en los últimos 3 meses?', 'Ventana de 3 meses del modelo; activa regla de seguridad (nivel ≥2).'],
  trasplante: ['clinical', '¿Es receptor de trasplante hepático?', 'Puntúa 3 y participa en una regla de seguridad.'],
  vih_coinfeccion: ['clinical', '¿Tiene coinfección por VIH y/o VHD?', 'Puntúa 3 en el modelo.'],
  insuficiencia_renal: ['clinical', '¿Tiene función renal alterada o insuficiencia renal? (el modelo no fija un corte de FG) [PENDIENTE]', 'Puntúa 3; sin criterio numérico definido.'],
  tratamiento_complejo: ['clinical', '¿Recibe bulevirtida, interferón o un fármaco de nueva comercialización (últimos 12 meses)?', 'Puntúa 3 y participa en una regla de seguridad.'],
  cambio_antiviral: ['clinical', '¿Ha iniciado o cambiado el antiviral en los últimos 12 meses?', 'Ventana de 12 meses del modelo.'],
  polimedicacion: ['clinical', '¿Cuántos medicamentos crónicos toma (≥5)?', 'Corte del modelo.'],
  interacciones: ['clinical', 'Revise las interacciones farmacológicas potencialmente significativas (el modelo no incluye un listado) [PENDIENTE].', 'Juicio profesional; puntúa 3.'],
  adherencia_suboptima: ['adherence', 'Valore la adherencia (dispensación, entrevista, cuestionario del centro) [PENDIENTE: instrumento no definido].', 'Puntúa 4 y participa en una regla de seguridad.'],
  autoadministracion: ['adherence', '¿Tiene dificultades para autoadministrarse la medicación (inyectables, dispositivos)?', 'Puntúa 2.'],
  barreras_seguimiento: ['socialSupport', '¿Hay barreras de seguimiento (idioma, vulnerabilidad social, acceso, distancia)?', 'Puntúa 3 y participa en una regla de seguridad.']
};

const FACTOR_IDS = ['cirrosis', 'cirrosis_descompensada', 'trasplante', 'vih_coinfeccion', 'insuficiencia_renal', 'tratamiento_complejo', 'cambio_antiviral', 'polimedicacion', 'interacciones', 'adherencia_suboptima', 'autoadministracion', 'barreras_seguimiento'];
const LABELS = {patientType: 'Tipo de paciente (VHB / VHB-VHD)'};

export const variables = ['patientType', ...FACTOR_IDS].map(id => ({
  id, label: LABELS[id] || id, dimension: id === 'patientType' ? 'context' : id.startsWith('cirrosis') || id === 'trasplante' ? 'severidad' : id === 'vih_coinfeccion' || id === 'insuficiencia_renal' ? 'comorbilidad' : ['tratamiento_complejo', 'cambio_antiviral', 'polimedicacion', 'interacciones'].includes(id) ? 'farmacoterapia' : id === 'barreras_seguimiento' ? 'contexto' : 'adherencia',
  kind: id === 'patientType' ? 'choice' : 'yesno',
  resolution: MANUAL.has(id) ? 'manual' : DERIVABLE.has(id) ? 'derivable' : 'extractable',
  interview: {category: IV[id][0], question: IV[id][1], why: IV[id][2]},
  windowMonths: id === 'cirrosis_descompensada' ? 3 : id === 'cambio_antiviral' ? 12 : undefined, rules: RULES[id] || []
}));

export const adapter = {
  id: 'cmo-vhb-vhd', name: 'CMO VHB/VHD', version: ADAPTER_VERSION,
  vocabulary: ['cirrosis', 'descompensacion', 'ascitis', 'encefalopatia', 'trasplante', 'hepatico', 'bulevirtida', 'interferon', 'entecavir', 'tenofovir', 'adherencia', 'polimedicado', 'interaccion', 'interacciones', 'insuficiencia', 'coinfeccion', 'vulnerabilidad', 'autoadministracion', 'compensada'],
  variables,
  derive() { return []; },
  fromMeds(meds, api) {
    const out = [], ev = e => evidenceOf(api.doc, e.start, e.end, null);
    const active = meds.entries.filter(e => e.status === 'active'), chronic = active.filter(e => e.regimen !== 'prn');
    const keys = new Set(chronic.map(e => (e.principles || []).slice().sort().join('+')));
    if (keys.size >= 5) out.push(api.derived('polimedicacion', {rule: 'polimedicacion.lista', value: 'yes', evidence: ev(chronic[0]), reason: `${keys.size} principios activos crónicos distintos con estado activo (≥5) (derivado del listado; revisar si son crónicos).`, supporting: chronic.slice(0, 12).map(e => ({text: e.product, rule: 'principio activo crónico'}))}));
    for (const e of active.filter(e => /bulevirtida/i.test((e.principles || []).join(' ') + ' ' + (e.product || '')))) out.push(api.derived('tratamiento_complejo', {rule: 'tratamiento_complejo.farmaco', value: 'yes', derived: false, evidence: ev(e), reason: `${e.product}: bulevirtida activa (criterio expreso del modelo).`}));
    return out;
  },
  uncertainty: null
};

/**
 * Puntuación con el motor ORIGINAL calculateStratification de app.js (se recibe como parámetro; no se reimplementa).
 * engine = {calculateStratification, findItem}. values = {factorId: 'yes'|'no'}; lo no informado equivale a «pendiente» (no puntúa).
 */
export function scoreWith(engine, values) {
  const factors = {}, activeFactors = [];
  for (const id of FACTOR_IDS) { factors[id] = values[id] === 'yes'; if (factors[id]) { const it = engine.findItem(id); activeFactors.push({id, label: it.label, points: it.points}); } }
  const r = engine.calculateStratification({patientType: values.patientType || 'VHB', patientId: '', notes: '', factors, domainScores: {}, activeFactors, pendingFactors: []});
  return {total: r.totalScore, level: r.assignedLevel};
}

/** Incertidumbre con el motor original. Restricción: una descompensación implica cirrosis (coherencia clínica, no modifica el modelo). */
export function withCase(engine) {
  const domain = Object.fromEntries(FACTOR_IDS.map(id => [id, ['yes', 'no']]));
  return {...adapter, uncertainty: {domain, levelOrder: ['N3', 'N2', 'N1'],
    constraints: v => !(v.cirrosis_descompensada === 'yes' && v.cirrosis === 'no'),
    evaluate: values => { const r = scoreWith(engine, values); return {score: r.total, level: `N${r.level}`}; }}};
}
