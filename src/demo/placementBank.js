/* DEMO ONLY – this small bank is bundled in the demo build, never in the real app (the real questions and answers stay in the database). */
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
export function shuffle(a) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

export const WPROMPT_DEMO = {
  en: { level: 1, text: 'Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree.', qs: [['Where did Sara go?', ['To the city', 'To the countryside', 'To the sea'], 1], ['What did they do after lunch?', ['Picked apples', 'Took a train', 'Watched TV'], 0]] },
  fr: { level: 1, text: 'Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard.', qs: [['Comment Karim est-il allé à l’école ?', ['À pied', 'En voiture', 'En train'], 0], ['Comment est-il arrivé ?', ['En retard', 'En avance', 'Malade'], 0]] },
  de: { level: 1, text: 'Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen.', qs: [['Warum ist Murat zu Hause geblieben?', ['Das Wetter war schlecht', 'Er war krank', 'Er hatte Besuch'], 0], ['Was hat er gemacht?', ['Er hat ein Buch gelesen', 'Er ist gelaufen', 'Er hat gekocht'], 0]] },
  es: { level: 1, text: 'El sábado pasado, Lucía visitó a su abuela en el campo. Comieron en el jardín y después recogieron manzanas.', qs: [['¿A quién visitó Lucía?', ['A su abuela', 'A su tío', 'A su amiga'], 0], ['¿Qué hicieron después de comer?', ['Recogieron manzanas', 'Fueron al cine', 'Cogieron el tren'], 0]] }
};
