export const CEFR = ['A1','A2','B1','B2','C1'];
export const LANGS = [
  { c:'en', en:'English', flag:'🇬🇧', nat:'English' },
  { c:'fr', en:'French', flag:'🇫🇷', nat:'Français' },
  { c:'de', en:'German', flag:'🇩🇪', nat:'Deutsch' },
  { c:'es', en:'Spanish', flag:'🇪🇸', nat:'Español' }
];
/* [level 0-4, type g|v, prompt, options, correct index] */
export const BANK = {
  en: [
    [0,'g','My brother ___ in a bank.',['work','works','working'],1],
    [0,'v','I drink ___ in the morning.',['a chair','coffee','a window'],1],
    [1,'g','We ___ to the cinema yesterday.',['go','goes','went'],2],
    [1,'v','A person who cooks in a restaurant is a ___.',['chef','pilot','dentist'],0],
    [2,'g','If it rains tomorrow, I ___ at home.',['stay','will stay','would stayed'],1],
    [2,'v','The meeting was ___ because the manager was ill.',['postponed','prevented','promised'],0],
    [3,'g','She wishes she ___ more time last year.',['has','had had','would have'],1],
    [3,'v','His argument was so ___ that nobody could disagree.',['compelling','compulsory','compatible'],0],
    [4,'g','Had I known, I ___ differently.',['would act','will have acted','would have acted'],2],
    [4,'v','The new policy had a ___ effect on small businesses.',['detrimental','detective','decorative'],0]
  ],
  fr: [
    [0,'g','Je ___ étudiant.',['suis','es','sommes'],0],
    [0,'v','Je bois du ___ le matin.',['café','table','livre'],0],
    [1,'g','Hier, nous ___ au cinéma.',['allons','sommes allés','irons'],1],
    [1,'v','Quelqu’un qui prépare le pain est un ___.',['boulanger','médecin','pilote'],0],
    [2,'g','Si j’avais le temps, je ___ voyager.',['pourrais','peux','pourrai'],0],
    [2,'v','Je voudrais ___ un rendez-vous avec le directeur.',['prendre','porter','passer'],0],
    [3,'g','Il faut que tu ___ ton travail avant ce soir.',['finis','finisses','finiras'],1],
    [3,'v','Cette décision a eu des ___ importantes sur l’économie.',['conséquences','coïncidences','connaissances'],0],
    [4,'g','Bien qu’il ___ fatigué, il a continué à travailler.',['est','soit','serait'],1],
    [4,'v','Son discours était si ___ qu’il a convaincu tout le monde.',['éloquent','éphémère','éloigné'],0]
  ],
  de: [
    [0,'g','Ich ___ Anna.',['bin','heißt','heiße'],2],
    [0,'v','Am Morgen trinke ich ___.',['Kaffee','Tisch','Fenster'],0],
    [1,'g','Gestern ___ wir ins Kino gegangen.',['sind','haben','werden'],0],
    [1,'v','Wer im Restaurant kocht, ist ein ___.',['Koch','Pilot','Lehrer'],0],
    [2,'g','Ich möchte wissen, ___ er kommt.',['ob','dass','wenn'],0],
    [2,'v','Das Meeting wurde auf nächste Woche ___.',['verschoben','verloren','verboten'],0],
    [3,'g','Wenn ich mehr Zeit ___, würde ich Deutsch lernen.',['habe','hätte','hatte'],1],
    [3,'v','Er hat sich bei der Firma um eine Stelle ___.',['beworben','bestellt','besucht'],0],
    [4,'g','Das Buch, ___ Autor ich kenne, ist sehr bekannt.',['dessen','deren','dem'],0],
    [4,'v','Die Regierung will die Inflation ___.',['eindämmen','einladen','einkaufen'],0]
  ],
  es: [
    [0,'g','Yo ___ estudiante.',['soy','eres','es'],0],
    [0,'v','Por la mañana bebo ___.',['café','mesa','ventana'],0],
    [1,'g','Ayer nosotros ___ al cine.',['vamos','fuimos','iremos'],1],
    [1,'v','La persona que cocina en un restaurante es el ___.',['cocinero','piloto','dentista'],0],
    [2,'g','Si tengo tiempo mañana, te ___.',['llamaré','llamaría','llamé'],0],
    [2,'v','La reunión fue ___ porque el jefe estaba enfermo.',['aplazada','aplaudida','apagada'],0],
    [3,'g','Espero que ___ buen tiempo el fin de semana.',['hace','haga','hará'],1],
    [3,'v','Tiene muchas ganas de ___ su propio negocio.',['emprender','empeorar','empatar'],0],
    [4,'g','De haberlo sabido, ___ de otra manera.',['habría actuado','actuaré','actúo'],0],
    [4,'v','La nueva ley tuvo un efecto ___ en las pequeñas empresas.',['perjudicial','perjudicado','perfecto'],0]
  ]
};
export const WPROMPT = {
  en:'In 2–3 sentences, introduce yourself and say why you want to learn English.',
  fr:'En 2 ou 3 phrases, présentez-vous et dites pourquoi vous voulez apprendre le français.',
  de:'Stellen Sie sich in 2–3 Sätzen vor und sagen Sie, warum Sie Deutsch lernen möchten.',
  es:'En 2 o 3 frases, preséntate y di por qué quieres aprender español.'
};
export const TOTAL = 8;

export function shuffle(a) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

export function pickQ(code, L, used, step) {
  const want = step % 2 === 0 ? 'g' : 'v';
  const pool = BANK[code].map((q, i) => ({ q, i })).filter((o) => !used.includes(o.i));
  const score = (o) => (o.q[1] === want ? 0 : 10) + Math.abs(o.q[0] - L);
  pool.sort((a, b) => score(a) - score(b));
  const { q, i } = pool[0];
  return { i, lvl:q[0], type:q[1], prompt:q[2], opts: shuffle(q[3].map((x, k) => ({ t:x, ok:k === q[4] }))) };
}

export function evaluate(asked, L, text) {
  const sc = (ty) => { const a = asked.filter((x) => x.type === ty); const tot = a.reduce((s, x) => s + x.lvl + 1, 0); const got = a.filter((x) => x.ok).reduce((s, x) => s + x.lvl + 1, 0); return tot ? Math.round(got / tot * 100) : 0; };
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const mc = Math.max(0, ...asked.filter((x) => x.ok).map((x) => x.lvl));
  let est = Math.round((L + mc) / 2);
  if (words < 6) est -= 1;
  est = Math.max(0, Math.min(4, est));
  return { g: sc('g'), v: sc('v'), w: Math.min(100, Math.round(words / 35 * 100)), words, est };
}

/** Summary of the multiple-choice part, sent to the AI grader */
export function mcqSummary(asked, L) {
  const pct = (list) => {
    const tot = list.reduce((s, x) => s + x.lvl + 1, 0);
    const got = list.filter((x) => x.ok).reduce((s, x) => s + x.lvl + 1, 0);
    return tot ? Math.round((got / tot) * 100) : 0;
  };
  const mc = Math.max(0, ...asked.filter((x) => x.ok).map((x) => x.lvl));
  const ability = CEFR[Math.max(0, Math.min(4, Math.round((L + mc) / 2)))];
  return { score: pct(asked), grammar: pct(asked.filter((x) => x.type === 'g')), vocabulary: pct(asked.filter((x) => x.type === 'v')), ability };
}
