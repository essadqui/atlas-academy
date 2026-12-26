-- =====================================================================
--  Migration 011 – Real placement test: question bank + server-side scoring
--  Run once in Supabase > SQL Editor (after migration 010). Safe to run again.
--  The correct answers live ONLY in the database; the browser never receives them.
-- =====================================================================

alter table public.placement_results add column if not exists reading_score smallint check (reading_score between 0 and 100);
alter table public.placement_results add column if not exists session_id uuid;

create table if not exists public.placement_passages (
  id       serial primary key,
  language text not null check (language in ('en', 'fr', 'de', 'es')),
  level    smallint not null check (level between 0 and 4),
  body     text not null,
  unique (language, body)
);
create table if not exists public.placement_questions (
  id         serial primary key,
  language   text not null check (language in ('en', 'fr', 'de', 'es')),
  level      smallint not null check (level between 0 and 4),
  kind       text not null check (kind in ('g', 'v', 'r')),
  passage_id integer references public.placement_passages (id) on delete cascade,
  prompt     text not null,
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 5),
  correct    smallint not null check (correct >= 0),
  unique (language, prompt)
);
create table if not exists public.placement_sessions (
  id               uuid primary key default gen_random_uuid(),
  language         text not null check (language in ('en', 'fr', 'de', 'es')),
  level            smallint not null default 1 check (level between 0 and 4),
  step             integer not null default 0,
  pending_question integer,
  status           text not null default 'active' check (status in ('active', 'mcq_done', 'finished')),
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  result_id        uuid
);
create index if not exists placement_sessions_started_idx on public.placement_sessions (started_at);
create table if not exists public.placement_answers (
  session_id  uuid not null references public.placement_sessions (id) on delete cascade,
  question_id integer not null references public.placement_questions (id) on delete cascade,
  position    integer not null,
  level       smallint not null,
  kind        text not null,
  correct     boolean not null,
  primary key (session_id, question_id)
);

-- nobody reads these tables directly: only the SECURITY DEFINER functions below do
alter table public.placement_passages enable row level security;
alter table public.placement_questions enable row level security;
alter table public.placement_sessions enable row level security;
alter table public.placement_answers enable row level security;
revoke all on public.placement_passages, public.placement_questions, public.placement_sessions, public.placement_answers from anon, authenticated;


-- ---------------------------------------------------------------- reading passages
insert into public.placement_passages (language, level, body) values ('en', 0, $q$Tom is ten years old. He lives in a small house with his mother, his father and his dog, Max. Every morning Tom walks to school with his friend Ben. After school, he plays football in the garden.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 1, $q$Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree. Sara wanted to stay longer, but she had to take the six o’clock train because she had an exam on Monday.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 2, $q$Many people now work from home at least two days a week. This saves time and money on travel, and workers often say they are more productive. However, some employees feel lonely and miss talking to colleagues, so a lot of companies ask them to come to the office for important meetings.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 3, $q$The town council has announced plans to ban cars from the city centre at weekends. Supporters argue that the measure would reduce pollution and make the streets safer for pedestrians. Shop owners, on the other hand, fear that fewer customers will visit if they cannot drive there, and they are demanding a trial period before the ban becomes permanent.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 4, $q$Although the study found a correlation between sleep duration and academic performance, the authors caution against drawing causal conclusions. Students who sleep longer may simply have fewer commitments or more stable home environments, factors that independently influence results. The researchers therefore recommend controlled experiments before schools alter their timetables.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 0, $q$Léa a huit ans. Elle habite à Rabat avec sa famille. Le samedi, elle va au marché avec sa mère. Elle aime acheter des fruits : des oranges et des fraises.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 1, $q$Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard. Son professeur n’était pas content, mais il a compris quand Karim a expliqué qu’il avait aidé une vieille dame à traverser la rue.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 2, $q$De plus en plus de personnes font leurs courses sur Internet. C’est pratique, car on peut comparer les prix et recevoir les produits à la maison. Mais certains clients regrettent de ne pas pouvoir essayer les vêtements, et les retours sont parfois compliqués.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 3, $q$La mairie souhaite créer davantage de pistes cyclables afin de réduire la circulation automobile. Les associations de cyclistes se félicitent de ce projet, tandis que certains commerçants craignent de perdre des places de stationnement, essentielles selon eux pour leur activité.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 4, $q$Bien que les résultats de l’enquête semblent encourageants, les auteurs invitent à la prudence : l’échantillon est restreint et les participants ont été sélectionnés sur la base du volontariat, ce qui pourrait fausser les conclusions. Une étude plus large est donc jugée indispensable.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 0, $q$Anna wohnt in Berlin. Sie hat einen Bruder und eine Schwester. Am Wochenende besucht sie ihre Oma. Sie backen zusammen einen Kuchen.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 1, $q$Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen und seiner Freundin eine Nachricht geschrieben. Am Abend hat er für alle Spaghetti gekocht.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 2, $q$Immer mehr Menschen arbeiten zeitweise von zu Hause. Das spart Fahrzeit und viele fühlen sich konzentrierter. Manche vermissen jedoch den Kontakt zu den Kollegen, deshalb bitten viele Firmen ihre Mitarbeiter, zu wichtigen Besprechungen ins Büro zu kommen.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 3, $q$Die Stadt plant, im Zentrum an Wochenenden keine Autos mehr zuzulassen. Befürworter erhoffen sich weniger Lärm und sauberere Luft. Einzelhändler befürchten dagegen sinkende Umsätze und fordern, die Maßnahme zunächst in einer Testphase auszuprobieren.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 4, $q$Obwohl die Studie einen Zusammenhang zwischen Schlafdauer und Schulnoten festgestellt hat, warnen die Autoren vor voreiligen Schlüssen. Schüler, die länger schlafen, haben möglicherweise auch ein stabileres Umfeld, das ihre Leistungen unabhängig vom Schlaf beeinflusst. Vor einer Änderung der Unterrichtszeiten seien kontrollierte Experimente nötig.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 0, $q$Pablo tiene diez años. Vive en Madrid con sus padres y su gato. Cada mañana va al colegio con su hermana. Por la tarde juega al fútbol en el parque.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 1, $q$El sábado pasado, Lucía visitó a su abuela en el campo. Hacía buen tiempo, así que comieron en el jardín y después recogieron manzanas. Lucía quería quedarse más tiempo, pero tuvo que volver en tren porque tenía un examen el lunes.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 2, $q$Cada vez más personas trabajan desde casa algunos días a la semana. Ahorran tiempo en los desplazamientos y muchos dicen que se concentran mejor. Sin embargo, algunos echan de menos el contacto con sus compañeros, por eso varias empresas piden que acudan a la oficina para las reuniones importantes.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 3, $q$El ayuntamiento quiere prohibir el tráfico de coches en el centro los fines de semana. Quienes apoyan la medida creen que reducirá la contaminación y hará las calles más seguras. Los comerciantes, en cambio, temen perder clientes y piden una fase de prueba antes de aprobar la prohibición definitiva.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 4, $q$Aunque el estudio halló una relación entre las horas de sueño y el rendimiento escolar, los autores advierten contra sacar conclusiones precipitadas. Los alumnos que duermen más pueden tener, por ejemplo, un entorno familiar más estable, un factor que influye en las notas por sí mismo. Antes de modificar los horarios escolares, recomiendan realizar experimentos controlados.$q$) on conflict (language, body) do update set level = excluded.level;

-- ---------------------------------------------------------------- grammar / vocabulary questions
insert into public.placement_questions (language, level, kind, prompt, options, correct) values
  ('en', 0, 'g', $q$My brother ___ in a bank.$q$, $q$["work", "works", "working"]$q$::jsonb, 1),
  ('en', 0, 'v', $q$I drink ___ in the morning.$q$, $q$["a chair", "coffee", "a window"]$q$::jsonb, 1),
  ('en', 0, 'g', $q$She ___ a student.$q$, $q$["is", "are", "am"]$q$::jsonb, 0),
  ('en', 0, 'g', $q$They ___ from Morocco.$q$, $q$["is", "are", "am"]$q$::jsonb, 1),
  ('en', 0, 'v', $q$A ___ has four legs and you sit on it.$q$, $q$["chair", "window", "pen"]$q$::jsonb, 0),
  ('en', 0, 'v', $q$Monday, Tuesday and Wednesday are days of the ___.$q$, $q$["week", "year", "colour"]$q$::jsonb, 0),
  ('en', 1, 'g', $q$We ___ to the cinema yesterday.$q$, $q$["go", "goes", "went"]$q$::jsonb, 2),
  ('en', 1, 'v', $q$A person who cooks in a restaurant is a ___.$q$, $q$["chef", "pilot", "dentist"]$q$::jsonb, 0),
  ('en', 1, 'g', $q$I ___ TV when you called.$q$, $q$["watched", "was watching", "watch"]$q$::jsonb, 1),
  ('en', 1, 'g', $q$There ___ any milk in the fridge.$q$, $q$["isn’t", "aren’t", "don’t"]$q$::jsonb, 0),
  ('en', 1, 'v', $q$I need to ___ the bus to get to work.$q$, $q$["take", "make", "do"]$q$::jsonb, 0),
  ('en', 1, 'v', $q$My sister’s husband is my ___.$q$, $q$["brother-in-law", "uncle", "cousin"]$q$::jsonb, 0),
  ('en', 2, 'g', $q$If it rains tomorrow, I ___ at home.$q$, $q$["stay", "will stay", "would stayed"]$q$::jsonb, 1),
  ('en', 2, 'v', $q$The meeting was ___ because the manager was ill.$q$, $q$["postponed", "prevented", "promised"]$q$::jsonb, 0),
  ('en', 2, 'g', $q$I have lived here ___ 2019.$q$, $q$["for", "since", "from"]$q$::jsonb, 1),
  ('en', 2, 'g', $q$You ___ park here. It is forbidden.$q$, $q$["mustn’t", "don’t have to", "needn’t to"]$q$::jsonb, 0),
  ('en', 2, 'v', $q$Could you ___ me a favour?$q$, $q$["do", "make", "take"]$q$::jsonb, 0),
  ('en', 2, 'v', $q$The flight was ___ because of the fog.$q$, $q$["cancelled", "closed", "finished"]$q$::jsonb, 0),
  ('en', 3, 'g', $q$She wishes she ___ more time last year.$q$, $q$["has", "had had", "would have"]$q$::jsonb, 1),
  ('en', 3, 'v', $q$His argument was so ___ that nobody could disagree.$q$, $q$["compelling", "compulsory", "compatible"]$q$::jsonb, 0),
  ('en', 3, 'g', $q$By the time we arrived, the film ___.$q$, $q$["already started", "had already started", "has already started"]$q$::jsonb, 1),
  ('en', 3, 'g', $q$I’d rather you ___ me the truth.$q$, $q$["told", "tell", "will tell"]$q$::jsonb, 0),
  ('en', 3, 'v', $q$She decided to ___ her job and travel the world.$q$, $q$["give up", "give in", "give out"]$q$::jsonb, 0),
  ('en', 3, 'v', $q$The company is trying to ___ costs.$q$, $q$["reduce", "reproduce", "reserve"]$q$::jsonb, 0),
  ('en', 4, 'g', $q$Had I known, I ___ differently.$q$, $q$["would act", "will have acted", "would have acted"]$q$::jsonb, 2),
  ('en', 4, 'v', $q$The new policy had a ___ effect on small businesses.$q$, $q$["detrimental", "detective", "decorative"]$q$::jsonb, 0),
  ('en', 4, 'g', $q$Not only ___ late, but he also forgot the documents.$q$, $q$["he was", "was he", "he is"]$q$::jsonb, 1),
  ('en', 4, 'g', $q$Were she to apply, she ___ a good chance.$q$, $q$["would have", "will have", "has"]$q$::jsonb, 0),
  ('en', 4, 'v', $q$The politician’s remarks were deliberately ___, leaving room for several interpretations.$q$, $q$["ambiguous", "ambitious", "abundant"]$q$::jsonb, 0),
  ('en', 4, 'v', $q$It is ___ to expect immediate results from such a reform.$q$, $q$["unrealistic", "unwilling", "unnatural"]$q$::jsonb, 0),
  ('fr', 0, 'g', $q$Je ___ étudiant.$q$, $q$["suis", "es", "sommes"]$q$::jsonb, 0),
  ('fr', 0, 'v', $q$Je bois du ___ le matin.$q$, $q$["café", "table", "livre"]$q$::jsonb, 0),
  ('fr', 0, 'g', $q$Elle ___ une pomme.$q$, $q$["mange", "manges", "mangent"]$q$::jsonb, 0),
  ('fr', 0, 'g', $q$Nous ___ français.$q$, $q$["parlons", "parlez", "parlent"]$q$::jsonb, 0),
  ('fr', 0, 'v', $q$On utilise un ___ pour écrire.$q$, $q$["stylo", "fauteuil", "nuage"]$q$::jsonb, 0),
  ('fr', 0, 'v', $q$Le contraire de « grand » est « ___ ».$q$, $q$["petit", "long", "froid"]$q$::jsonb, 0),
  ('fr', 1, 'g', $q$Hier, nous ___ au cinéma.$q$, $q$["allons", "sommes allés", "irons"]$q$::jsonb, 1),
  ('fr', 1, 'v', $q$Quelqu’un qui prépare le pain est un ___.$q$, $q$["boulanger", "médecin", "pilote"]$q$::jsonb, 0),
  ('fr', 1, 'g', $q$Hier, j’___ un film.$q$, $q$["ai vu", "vois", "verrai"]$q$::jsonb, 0),
  ('fr', 1, 'g', $q$Il y a ___ eau dans la bouteille.$q$, $q$["de l’", "du", "des"]$q$::jsonb, 0),
  ('fr', 1, 'v', $q$Pour acheter du pain, je vais à la ___.$q$, $q$["boulangerie", "pharmacie", "bibliothèque"]$q$::jsonb, 0),
  ('fr', 1, 'v', $q$Il fait très froid : je mets mon ___.$q$, $q$["manteau", "maillot", "sandale"]$q$::jsonb, 0),
  ('fr', 2, 'g', $q$Si j’avais le temps, je ___ voyager.$q$, $q$["pourrais", "peux", "pourrai"]$q$::jsonb, 0),
  ('fr', 2, 'v', $q$Je voudrais ___ un rendez-vous avec le directeur.$q$, $q$["prendre", "porter", "passer"]$q$::jsonb, 0),
  ('fr', 2, 'g', $q$Je pense que tu ___ raison.$q$, $q$["as", "aies", "aurais"]$q$::jsonb, 0),
  ('fr', 2, 'g', $q$Quand j’étais enfant, nous ___ toujours chez ma grand-mère le dimanche.$q$, $q$["allions", "sommes allés", "irons"]$q$::jsonb, 0),
  ('fr', 2, 'v', $q$Pouvez-vous me ___ le chemin de la gare ?$q$, $q$["indiquer", "inviter", "imaginer"]$q$::jsonb, 0),
  ('fr', 2, 'v', $q$Il a perdu son travail : il est au ___.$q$, $q$["chômage", "voyage", "courage"]$q$::jsonb, 0),
  ('fr', 3, 'g', $q$Il faut que tu ___ ton travail avant ce soir.$q$, $q$["finis", "finisses", "finiras"]$q$::jsonb, 1),
  ('fr', 3, 'v', $q$Cette décision a eu des ___ importantes sur l’économie.$q$, $q$["conséquences", "coïncidences", "connaissances"]$q$::jsonb, 0),
  ('fr', 3, 'g', $q$Les fleurs que j’ai ___ sont magnifiques.$q$, $q$["acheté", "achetées", "achetés"]$q$::jsonb, 1),
  ('fr', 3, 'g', $q$Je doute qu’il ___ la vérité.$q$, $q$["dit", "dise", "dira"]$q$::jsonb, 1),
  ('fr', 3, 'v', $q$Le gouvernement a décidé de ___ une nouvelle loi.$q$, $q$["voter", "voler", "vouer"]$q$::jsonb, 0),
  ('fr', 3, 'v', $q$Elle a eu une ___ idée : partir plus tôt.$q$, $q$["brillante", "brillamment", "brûlante"]$q$::jsonb, 0),
  ('fr', 4, 'g', $q$Bien qu’il ___ fatigué, il a continué à travailler.$q$, $q$["est", "soit", "serait"]$q$::jsonb, 1),
  ('fr', 4, 'v', $q$Son discours était si ___ qu’il a convaincu tout le monde.$q$, $q$["éloquent", "éphémère", "éloigné"]$q$::jsonb, 0),
  ('fr', 4, 'g', $q$Si j’avais su, je ne ___ pas venu.$q$, $q$["serais", "suis", "étais"]$q$::jsonb, 0),
  ('fr', 4, 'g', $q$Quoi qu’il ___, nous maintiendrons notre décision.$q$, $q$["arrive", "arrivera", "arrivait"]$q$::jsonb, 0),
  ('fr', 4, 'v', $q$Ses propos ont suscité une vive ___ dans l’opinion publique.$q$, $q$["polémique", "pelouse", "politesse"]$q$::jsonb, 0),
  ('fr', 4, 'v', $q$Il a ___ toutes les objections avec habileté.$q$, $q$["réfuté", "réfléchi", "réfugié"]$q$::jsonb, 0),
  ('de', 0, 'g', $q$Ich ___ Anna.$q$, $q$["bin", "heißt", "heiße"]$q$::jsonb, 2),
  ('de', 0, 'v', $q$Am Morgen trinke ich ___.$q$, $q$["Kaffee", "Tisch", "Fenster"]$q$::jsonb, 0),
  ('de', 0, 'g', $q$Er ___ Lehrer.$q$, $q$["ist", "bist", "sind"]$q$::jsonb, 0),
  ('de', 0, 'g', $q$Wir ___ aus Marokko.$q$, $q$["kommen", "kommt", "komme"]$q$::jsonb, 0),
  ('de', 0, 'v', $q$Mit einem ___ schreibt man.$q$, $q$["Stift", "Stuhl", "Schuh"]$q$::jsonb, 0),
  ('de', 0, 'v', $q$Der Montag ist ein Tag der ___.$q$, $q$["Woche", "Farbe", "Straße"]$q$::jsonb, 0),
  ('de', 1, 'g', $q$Gestern ___ wir ins Kino gegangen.$q$, $q$["sind", "haben", "werden"]$q$::jsonb, 0),
  ('de', 1, 'v', $q$Wer im Restaurant kocht, ist ein ___.$q$, $q$["Koch", "Pilot", "Lehrer"]$q$::jsonb, 0),
  ('de', 1, 'g', $q$Ich ___ gestern keine Zeit.$q$, $q$["hatte", "habe", "haben"]$q$::jsonb, 0),
  ('de', 1, 'g', $q$Ich gehe ___ Schule.$q$, $q$["in die", "in der", "in dem"]$q$::jsonb, 0),
  ('de', 1, 'v', $q$Ich muss einen ___ beim Arzt machen.$q$, $q$["Termin", "Wetter", "Beruf"]$q$::jsonb, 0),
  ('de', 1, 'v', $q$Im Winter ist es sehr ___.$q$, $q$["kalt", "laut", "schnell"]$q$::jsonb, 0),
  ('de', 2, 'g', $q$Ich möchte wissen, ___ er kommt.$q$, $q$["ob", "dass", "wenn"]$q$::jsonb, 0),
  ('de', 2, 'v', $q$Das Meeting wurde auf nächste Woche ___.$q$, $q$["verschoben", "verloren", "verboten"]$q$::jsonb, 0),
  ('de', 2, 'g', $q$Er hat vergessen, die Tür ___ schließen.$q$, $q$["zu", "an", "auf"]$q$::jsonb, 0),
  ('de', 2, 'g', $q$Wir treffen uns, ___ der Film beginnt.$q$, $q$["bevor", "obwohl", "deshalb"]$q$::jsonb, 0),
  ('de', 2, 'v', $q$Kannst du mir bitte ___, wie ich zum Bahnhof komme?$q$, $q$["erklären", "erzählen", "erleben"]$q$::jsonb, 0),
  ('de', 2, 'v', $q$Ich möchte ein Zimmer im Hotel ___.$q$, $q$["reservieren", "rasieren", "reparieren"]$q$::jsonb, 0),
  ('de', 3, 'g', $q$Wenn ich mehr Zeit ___, würde ich Deutsch lernen.$q$, $q$["habe", "hätte", "hatte"]$q$::jsonb, 1),
  ('de', 3, 'v', $q$Er hat sich bei der Firma um eine Stelle ___.$q$, $q$["beworben", "bestellt", "besucht"]$q$::jsonb, 0),
  ('de', 3, 'g', $q$Der Mann, ___ ich gestern geholfen habe, hat mir gedankt.$q$, $q$["dem", "den", "der"]$q$::jsonb, 0),
  ('de', 3, 'g', $q$Sie tut so, als ___ sie nichts wüsste.$q$, $q$["ob", "wenn", "dass"]$q$::jsonb, 0),
  ('de', 3, 'v', $q$Die Firma will ihre Produkte ins Ausland ___.$q$, $q$["exportieren", "explodieren", "exkursieren"]$q$::jsonb, 0),
  ('de', 3, 'v', $q$Sie hat die Prüfung mit Bravour ___.$q$, $q$["bestanden", "bestellt", "bestraft"]$q$::jsonb, 0),
  ('de', 4, 'g', $q$Das Buch, ___ Autor ich kenne, ist sehr bekannt.$q$, $q$["dessen", "deren", "dem"]$q$::jsonb, 0),
  ('de', 4, 'v', $q$Die Regierung will die Inflation ___.$q$, $q$["eindämmen", "einladen", "einkaufen"]$q$::jsonb, 0),
  ('de', 4, 'g', $q$Hätte ich das gewusst, ___ ich nicht gekommen.$q$, $q$["wäre", "war", "würde"]$q$::jsonb, 0),
  ('de', 4, 'g', $q$Die Besprechung, ___ Ergebnis noch offen ist, wird verschoben.$q$, $q$["dessen", "deren", "denen"]$q$::jsonb, 1),
  ('de', 4, 'v', $q$Der Politiker wurde wegen Korruption zum ___ aufgefordert.$q$, $q$["Rücktritt", "Rückgang", "Rückblick"]$q$::jsonb, 0),
  ('de', 4, 'v', $q$Die Verhandlungen sind in eine ___ geraten.$q$, $q$["Sackgasse", "Sammlung", "Sehnsucht"]$q$::jsonb, 0),
  ('es', 0, 'g', $q$Yo ___ estudiante.$q$, $q$["soy", "eres", "es"]$q$::jsonb, 0),
  ('es', 0, 'v', $q$Por la mañana bebo ___.$q$, $q$["café", "mesa", "ventana"]$q$::jsonb, 0),
  ('es', 0, 'g', $q$Ella ___ profesora.$q$, $q$["es", "eres", "soy"]$q$::jsonb, 0),
  ('es', 0, 'g', $q$Nosotros ___ en Marruecos.$q$, $q$["vivimos", "vivo", "viven"]$q$::jsonb, 0),
  ('es', 0, 'v', $q$Escribo con un ___.$q$, $q$["bolígrafo", "plato", "zapato"]$q$::jsonb, 0),
  ('es', 0, 'v', $q$El lunes es un día de la ___.$q$, $q$["semana", "camisa", "calle"]$q$::jsonb, 0),
  ('es', 1, 'g', $q$Ayer nosotros ___ al cine.$q$, $q$["vamos", "fuimos", "iremos"]$q$::jsonb, 1),
  ('es', 1, 'v', $q$La persona que cocina en un restaurante es el ___.$q$, $q$["cocinero", "piloto", "dentista"]$q$::jsonb, 0),
  ('es', 1, 'g', $q$Ayer yo ___ la cena.$q$, $q$["preparé", "preparo", "prepararé"]$q$::jsonb, 0),
  ('es', 1, 'g', $q$Me ___ el chocolate.$q$, $q$["gusta", "gustan", "gusto"]$q$::jsonb, 0),
  ('es', 1, 'v', $q$Para comprar pan voy a la ___.$q$, $q$["panadería", "farmacia", "biblioteca"]$q$::jsonb, 0),
  ('es', 1, 'v', $q$En invierno hace mucho ___.$q$, $q$["frío", "rápido", "alto"]$q$::jsonb, 0),
  ('es', 2, 'g', $q$Si tengo tiempo mañana, te ___.$q$, $q$["llamaré", "llamaría", "llamé"]$q$::jsonb, 0),
  ('es', 2, 'v', $q$La reunión fue ___ porque el jefe estaba enfermo.$q$, $q$["aplazada", "aplaudida", "apagada"]$q$::jsonb, 0),
  ('es', 2, 'g', $q$Cuando era niño, ___ al parque todos los días.$q$, $q$["iba", "fui", "voy"]$q$::jsonb, 0),
  ('es', 2, 'g', $q$Llevo dos años ___ español.$q$, $q$["estudiando", "estudio", "estudié"]$q$::jsonb, 0),
  ('es', 2, 'v', $q$¿Me puedes ___ cómo llegar a la estación?$q$, $q$["explicar", "explotar", "expulsar"]$q$::jsonb, 0),
  ('es', 2, 'v', $q$Quiero ___ una habitación en el hotel.$q$, $q$["reservar", "reparar", "resolver"]$q$::jsonb, 0),
  ('es', 3, 'g', $q$Espero que ___ buen tiempo el fin de semana.$q$, $q$["hace", "haga", "hará"]$q$::jsonb, 1),
  ('es', 3, 'v', $q$Tiene muchas ganas de ___ su propio negocio.$q$, $q$["emprender", "empeorar", "empatar"]$q$::jsonb, 0),
  ('es', 3, 'g', $q$Si hubiera estudiado más, ___ aprobado.$q$, $q$["habría", "había", "hube"]$q$::jsonb, 0),
  ('es', 3, 'g', $q$Es importante que ___ la verdad.$q$, $q$["digas", "dices", "dirás"]$q$::jsonb, 0),
  ('es', 3, 'v', $q$La empresa quiere ___ costes este año.$q$, $q$["reducir", "producir", "traducir"]$q$::jsonb, 0),
  ('es', 3, 'v', $q$Tuvimos que ___ la reunión por la tormenta.$q$, $q$["suspender", "suponer", "suspirar"]$q$::jsonb, 0),
  ('es', 4, 'g', $q$De haberlo sabido, ___ de otra manera.$q$, $q$["habría actuado", "actuaré", "actúo"]$q$::jsonb, 0),
  ('es', 4, 'v', $q$La nueva ley tuvo un efecto ___ en las pequeñas empresas.$q$, $q$["perjudicial", "perjudicado", "perfecto"]$q$::jsonb, 0),
  ('es', 4, 'g', $q$No creo que ___ llegado todavía.$q$, $q$["hayan", "han", "habrán"]$q$::jsonb, 0),
  ('es', 4, 'g', $q$Aunque ___ mucho dinero, no sería feliz.$q$, $q$["tuviera", "tengo", "tendré"]$q$::jsonb, 0),
  ('es', 4, 'v', $q$El ministro dio una respuesta deliberadamente ___, que admitía varias interpretaciones.$q$, $q$["ambigua", "ambiciosa", "abundante"]$q$::jsonb, 0),
  ('es', 4, 'v', $q$Las negociaciones llegaron a un ___ sin salida.$q$, $q$["callejón", "camino", "jardín"]$q$::jsonb, 0)
on conflict (language, prompt) do update set level = excluded.level, kind = excluded.kind, options = excluded.options, correct = excluded.correct, passage_id = null;

-- ---------------------------------------------------------------- reading questions
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 0, 'r', p.id, $q$Who does Tom walk to school with?$q$, $q$["His dog", "His friend Ben", "His mother"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Tom is ten years old. He lives in a small house with his mother, his father and his dog, Max. Every morning Tom walks to school with his friend Ben. After school, he plays football in the garden.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 0, 'r', p.id, $q$Where does Tom play football?$q$, $q$["At school", "In the garden", "In the park"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Tom is ten years old. He lives in a small house with his mother, his father and his dog, Max. Every morning Tom walks to school with his friend Ben. After school, he plays football in the garden.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 1, 'r', p.id, $q$Why did Sara leave at six?$q$, $q$["She was tired", "She had an exam on Monday", "The weather changed"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree. Sara wanted to stay longer, but she had to take the six o’clock train because she had an exam on Monday.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 1, 'r', p.id, $q$What did they do after lunch?$q$, $q$["They took a train", "They picked apples", "They visited neighbours"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree. Sara wanted to stay longer, but she had to take the six o’clock train because she had an exam on Monday.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 2, 'r', p.id, $q$Which disadvantage is mentioned?$q$, $q$["It costs more money", "Some people feel lonely", "Meetings are longer"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Many people now work from home at least two days a week. This saves time and money on travel, and workers often say they are more productive. However, some employees feel lonely and miss talking to colleagues, so a lot of companies ask them to come to the office for important meetings.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 2, 'r', p.id, $q$Why do companies sometimes ask workers to come in?$q$, $q$["For important meetings", "To save money on travel", "Because homes are too noisy"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'en' and p.body = $q$Many people now work from home at least two days a week. This saves time and money on travel, and workers often say they are more productive. However, some employees feel lonely and miss talking to colleagues, so a lot of companies ask them to come to the office for important meetings.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 3, 'r', p.id, $q$What do the shop owners ask for?$q$, $q$["A permanent ban", "A trial period", "Cheaper parking"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$The town council has announced plans to ban cars from the city centre at weekends. Supporters argue that the measure would reduce pollution and make the streets safer for pedestrians. Shop owners, on the other hand, fear that fewer customers will visit if they cannot drive there, and they are demanding a trial period before the ban becomes permanent.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 3, 'r', p.id, $q$Which argument in favour of the ban is mentioned?$q$, $q$["It would bring more customers", "It would reduce pollution", "It would make driving faster"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$The town council has announced plans to ban cars from the city centre at weekends. Supporters argue that the measure would reduce pollution and make the streets safer for pedestrians. Shop owners, on the other hand, fear that fewer customers will visit if they cannot drive there, and they are demanding a trial period before the ban becomes permanent.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 4, 'r', p.id, $q$What do the authors warn against?$q$, $q$["Assuming that sleep alone causes better grades", "Studying late at night", "Collecting data from students"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'en' and p.body = $q$Although the study found a correlation between sleep duration and academic performance, the authors caution against drawing causal conclusions. Students who sleep longer may simply have fewer commitments or more stable home environments, factors that independently influence results. The researchers therefore recommend controlled experiments before schools alter their timetables.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 4, 'r', p.id, $q$What do the researchers suggest before timetables are changed?$q$, $q$["Controlled experiments", "Longer school days", "More homework"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'en' and p.body = $q$Although the study found a correlation between sleep duration and academic performance, the authors caution against drawing causal conclusions. Students who sleep longer may simply have fewer commitments or more stable home environments, factors that independently influence results. The researchers therefore recommend controlled experiments before schools alter their timetables.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 0, 'r', p.id, $q$Avec qui Léa va-t-elle au marché ?$q$, $q$["Avec sa mère", "Avec son père", "Avec son frère"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Léa a huit ans. Elle habite à Rabat avec sa famille. Le samedi, elle va au marché avec sa mère. Elle aime acheter des fruits : des oranges et des fraises.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 0, 'r', p.id, $q$Quand va-t-elle au marché ?$q$, $q$["Le samedi", "Le dimanche", "Le lundi"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Léa a huit ans. Elle habite à Rabat avec sa famille. Le samedi, elle va au marché avec sa mère. Elle aime acheter des fruits : des oranges et des fraises.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 1, 'r', p.id, $q$Comment Karim est-il allé à l’école ?$q$, $q$["À pied", "En voiture", "En train"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard. Son professeur n’était pas content, mais il a compris quand Karim a expliqué qu’il avait aidé une vieille dame à traverser la rue.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 1, 'r', p.id, $q$Pourquoi le professeur a-t-il compris ?$q$, $q$["Karim avait aidé une dame", "Karim a menti", "Karim était fatigué"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard. Son professeur n’était pas content, mais il a compris quand Karim a expliqué qu’il avait aidé une vieille dame à traverser la rue.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 2, 'r', p.id, $q$Quel avantage est mentionné ?$q$, $q$["Comparer les prix", "Essayer les vêtements", "Payer moins de taxes"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$De plus en plus de personnes font leurs courses sur Internet. C’est pratique, car on peut comparer les prix et recevoir les produits à la maison. Mais certains clients regrettent de ne pas pouvoir essayer les vêtements, et les retours sont parfois compliqués.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 2, 'r', p.id, $q$Quel est un inconvénient ?$q$, $q$["Les livraisons sont gratuites", "On ne peut pas essayer les vêtements", "Il n’y a pas de choix"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'fr' and p.body = $q$De plus en plus de personnes font leurs courses sur Internet. C’est pratique, car on peut comparer les prix et recevoir les produits à la maison. Mais certains clients regrettent de ne pas pouvoir essayer les vêtements, et les retours sont parfois compliqués.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 3, 'r', p.id, $q$Quelle est la crainte des commerçants ?$q$, $q$["Perdre des places de stationnement", "Voir moins de cyclistes", "Payer plus d’impôts"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$La mairie souhaite créer davantage de pistes cyclables afin de réduire la circulation automobile. Les associations de cyclistes se félicitent de ce projet, tandis que certains commerçants craignent de perdre des places de stationnement, essentielles selon eux pour leur activité.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 3, 'r', p.id, $q$Quel est l’objectif de la mairie ?$q$, $q$["Réduire la circulation automobile", "Augmenter les prix", "Construire des parkings"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$La mairie souhaite créer davantage de pistes cyclables afin de réduire la circulation automobile. Les associations de cyclistes se félicitent de ce projet, tandis que certains commerçants craignent de perdre des places de stationnement, essentielles selon eux pour leur activité.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 4, 'r', p.id, $q$Pourquoi les auteurs appellent-ils à la prudence ?$q$, $q$["L’échantillon est petit et non représentatif", "Les résultats sont négatifs", "L’enquête est trop ancienne"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Bien que les résultats de l’enquête semblent encourageants, les auteurs invitent à la prudence : l’échantillon est restreint et les participants ont été sélectionnés sur la base du volontariat, ce qui pourrait fausser les conclusions. Une étude plus large est donc jugée indispensable.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 4, 'r', p.id, $q$Que jugent-ils indispensable ?$q$, $q$["Une étude plus large", "L’arrêt de l’enquête", "Un nouveau questionnaire"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Bien que les résultats de l’enquête semblent encourageants, les auteurs invitent à la prudence : l’échantillon est restreint et les participants ont été sélectionnés sur la base du volontariat, ce qui pourrait fausser les conclusions. Une étude plus large est donc jugée indispensable.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 0, 'r', p.id, $q$Wen besucht Anna am Wochenende?$q$, $q$["Ihre Oma", "Ihren Bruder", "Ihre Lehrerin"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Anna wohnt in Berlin. Sie hat einen Bruder und eine Schwester. Am Wochenende besucht sie ihre Oma. Sie backen zusammen einen Kuchen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 0, 'r', p.id, $q$Was machen sie zusammen?$q$, $q$["Sie backen einen Kuchen", "Sie gehen einkaufen", "Sie sehen fern"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Anna wohnt in Berlin. Sie hat einen Bruder und eine Schwester. Am Wochenende besucht sie ihre Oma. Sie backen zusammen einen Kuchen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 1, 'r', p.id, $q$Warum ist Murat zu Hause geblieben?$q$, $q$["Das Wetter war schlecht", "Er war krank", "Er hatte keine Zeit"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen und seiner Freundin eine Nachricht geschrieben. Am Abend hat er für alle Spaghetti gekocht.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 1, 'r', p.id, $q$Was hat er am Abend gemacht?$q$, $q$["Er hat Spaghetti gekocht", "Er hat Freunde besucht", "Er hat Hausaufgaben gemacht"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen und seiner Freundin eine Nachricht geschrieben. Am Abend hat er für alle Spaghetti gekocht.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 2, 'r', p.id, $q$Was ist ein Vorteil?$q$, $q$["Man spart Fahrzeit", "Man verdient mehr", "Man hat mehr Kollegen"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Immer mehr Menschen arbeiten zeitweise von zu Hause. Das spart Fahrzeit und viele fühlen sich konzentrierter. Manche vermissen jedoch den Kontakt zu den Kollegen, deshalb bitten viele Firmen ihre Mitarbeiter, zu wichtigen Besprechungen ins Büro zu kommen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 2, 'r', p.id, $q$Warum sollen Mitarbeiter manchmal ins Büro kommen?$q$, $q$["Für wichtige Besprechungen", "Weil das Internet fehlt", "Um Urlaub zu nehmen"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Immer mehr Menschen arbeiten zeitweise von zu Hause. Das spart Fahrzeit und viele fühlen sich konzentrierter. Manche vermissen jedoch den Kontakt zu den Kollegen, deshalb bitten viele Firmen ihre Mitarbeiter, zu wichtigen Besprechungen ins Büro zu kommen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 3, 'r', p.id, $q$Was fordern die Einzelhändler?$q$, $q$["Eine Testphase", "Ein dauerhaftes Verbot", "Mehr Parkplätze"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Die Stadt plant, im Zentrum an Wochenenden keine Autos mehr zuzulassen. Befürworter erhoffen sich weniger Lärm und sauberere Luft. Einzelhändler befürchten dagegen sinkende Umsätze und fordern, die Maßnahme zunächst in einer Testphase auszuprobieren.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 3, 'r', p.id, $q$Was erhoffen sich die Befürworter?$q$, $q$["Weniger Lärm und bessere Luft", "Mehr Umsatz", "Schnellere Busse"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Die Stadt plant, im Zentrum an Wochenenden keine Autos mehr zuzulassen. Befürworter erhoffen sich weniger Lärm und sauberere Luft. Einzelhändler befürchten dagegen sinkende Umsätze und fordern, die Maßnahme zunächst in einer Testphase auszuprobieren.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 4, 'r', p.id, $q$Wovor warnen die Autoren?$q$, $q$["Vor dem Schluss, dass Schlaf allein die Noten verbessert", "Vor zu langem Schlaf", "Vor schlechten Noten"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Obwohl die Studie einen Zusammenhang zwischen Schlafdauer und Schulnoten festgestellt hat, warnen die Autoren vor voreiligen Schlüssen. Schüler, die länger schlafen, haben möglicherweise auch ein stabileres Umfeld, das ihre Leistungen unabhängig vom Schlaf beeinflusst. Vor einer Änderung der Unterrichtszeiten seien kontrollierte Experimente nötig.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 4, 'r', p.id, $q$Was verlangen die Autoren vor einer Änderung der Unterrichtszeiten?$q$, $q$["Kontrollierte Experimente", "Längere Ferien", "Mehr Hausaufgaben"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Obwohl die Studie einen Zusammenhang zwischen Schlafdauer und Schulnoten festgestellt hat, warnen die Autoren vor voreiligen Schlüssen. Schüler, die länger schlafen, haben möglicherweise auch ein stabileres Umfeld, das ihre Leistungen unabhängig vom Schlaf beeinflusst. Vor einer Änderung der Unterrichtszeiten seien kontrollierte Experimente nötig.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 0, 'r', p.id, $q$¿Con quién va Pablo al colegio?$q$, $q$["Con su hermana", "Con su gato", "Con su padre"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Pablo tiene diez años. Vive en Madrid con sus padres y su gato. Cada mañana va al colegio con su hermana. Por la tarde juega al fútbol en el parque.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 0, 'r', p.id, $q$¿Dónde juega al fútbol?$q$, $q$["En el parque", "En el colegio", "En casa"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Pablo tiene diez años. Vive en Madrid con sus padres y su gato. Cada mañana va al colegio con su hermana. Por la tarde juega al fútbol en el parque.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 1, 'r', p.id, $q$¿Por qué volvió Lucía?$q$, $q$["Tenía un examen el lunes", "Estaba enferma", "Perdió el tren"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El sábado pasado, Lucía visitó a su abuela en el campo. Hacía buen tiempo, así que comieron en el jardín y después recogieron manzanas. Lucía quería quedarse más tiempo, pero tuvo que volver en tren porque tenía un examen el lunes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 1, 'r', p.id, $q$¿Qué hicieron después de comer?$q$, $q$["Recogieron manzanas", "Fueron al cine", "Cogieron el tren"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El sábado pasado, Lucía visitó a su abuela en el campo. Hacía buen tiempo, así que comieron en el jardín y después recogieron manzanas. Lucía quería quedarse más tiempo, pero tuvo que volver en tren porque tenía un examen el lunes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 2, 'r', p.id, $q$¿Qué ventaja se menciona?$q$, $q$["Ahorran tiempo en los desplazamientos", "Ganan más dinero", "Tienen más vacaciones"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Cada vez más personas trabajan desde casa algunos días a la semana. Ahorran tiempo en los desplazamientos y muchos dicen que se concentran mejor. Sin embargo, algunos echan de menos el contacto con sus compañeros, por eso varias empresas piden que acudan a la oficina para las reuniones importantes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 2, 'r', p.id, $q$¿Por qué algunas empresas piden ir a la oficina?$q$, $q$["Para las reuniones importantes", "Porque no hay internet en casa", "Para controlar las vacaciones"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Cada vez más personas trabajan desde casa algunos días a la semana. Ahorran tiempo en los desplazamientos y muchos dicen que se concentran mejor. Sin embargo, algunos echan de menos el contacto con sus compañeros, por eso varias empresas piden que acudan a la oficina para las reuniones importantes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 3, 'r', p.id, $q$¿Qué piden los comerciantes?$q$, $q$["Una fase de prueba", "Una prohibición inmediata", "Más aparcamientos gratis"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El ayuntamiento quiere prohibir el tráfico de coches en el centro los fines de semana. Quienes apoyan la medida creen que reducirá la contaminación y hará las calles más seguras. Los comerciantes, en cambio, temen perder clientes y piden una fase de prueba antes de aprobar la prohibición definitiva.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 3, 'r', p.id, $q$¿Qué argumento a favor se menciona?$q$, $q$["Reduciría la contaminación", "Aumentaría las ventas", "Bajaría los impuestos"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El ayuntamiento quiere prohibir el tráfico de coches en el centro los fines de semana. Quienes apoyan la medida creen que reducirá la contaminación y hará las calles más seguras. Los comerciantes, en cambio, temen perder clientes y piden una fase de prueba antes de aprobar la prohibición definitiva.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 4, 'r', p.id, $q$¿Contra qué advierten los autores?$q$, $q$["Concluir que dormir más causa por sí solo mejores notas", "Dormir muy pocas horas", "Ignorar los horarios escolares"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Aunque el estudio halló una relación entre las horas de sueño y el rendimiento escolar, los autores advierten contra sacar conclusiones precipitadas. Los alumnos que duermen más pueden tener, por ejemplo, un entorno familiar más estable, un factor que influye en las notas por sí mismo. Antes de modificar los horarios escolares, recomiendan realizar experimentos controlados.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 4, 'r', p.id, $q$¿Qué recomiendan antes de cambiar los horarios?$q$, $q$["Experimentos controlados", "Más horas de clase", "Reducir las vacaciones"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Aunque el estudio halló una relación entre las horas de sueño y el rendimiento escolar, los autores advierten contra sacar conclusiones precipitadas. Los alumnos que duermen más pueden tener, por ejemplo, un entorno familiar más estable, un factor que influye en las notas por sí mismo. Antes de modificar los horarios escolares, recomiendan realizar experimentos controlados.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;

-- ---------------------------------------------------------------- functions
create or replace function public._placement_question_json(q public.placement_questions, p_pos integer, p_total integer)
returns jsonb language sql volatile security definer set search_path = public as $$
  select jsonb_build_object(
    'id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'position', p_pos, 'total', p_total,
    'passage', (select body from public.placement_passages where id = q.passage_id),
    'options', (select jsonb_agg(jsonb_build_object('i', o.i - 1, 't', o.t) order by random())
                  from jsonb_array_elements_text(q.options) with ordinality as o(t, i)));
$$;

-- picks the next question: 10 grammar/vocabulary questions near the current level, then one reading passage (2 questions)
create or replace function public._placement_pick(s public.placement_sessions)
returns public.placement_questions language plpgsql volatile security definer set search_path = public as $$
declare v_q public.placement_questions; v_pass integer;
begin
  if s.step < 10 then
    select q.* into v_q from public.placement_questions q
     where q.language = s.language and q.kind = case when s.step % 2 = 0 then 'g' else 'v' end
       and not exists (select 1 from public.placement_answers a where a.session_id = s.id and a.question_id = q.id)
     order by abs(q.level - s.level), random() limit 1;
  elsif s.step = 10 then
    select p.id into v_pass from public.placement_passages p where p.language = s.language order by abs(p.level - s.level), random() limit 1;
    select q.* into v_q from public.placement_questions q where q.passage_id = v_pass order by q.id limit 1;
  else
    select q.* into v_q from public.placement_questions q
     where q.passage_id = (select q2.passage_id from public.placement_questions q2
                            join public.placement_answers a on a.question_id = q2.id and a.session_id = s.id and a.position = 10)
       and not exists (select 1 from public.placement_answers a where a.session_id = s.id and a.question_id = q.id)
     order by q.id limit 1;
  end if;
  if v_q.id is null then raise exception 'no_question'; end if;
  return v_q;
end;
$$;

create or replace function public.placement_start(p_language text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; q public.placement_questions;
begin
  if p_language is null or p_language not in ('en', 'fr', 'de', 'es') then raise exception 'invalid_language'; end if;
  delete from public.placement_sessions where status <> 'finished' and started_at < now() - interval '3 days';
  if (select count(*) from public.placement_sessions where started_at > now() - interval '1 hour') > 600 then raise exception 'busy'; end if;
  insert into public.placement_sessions (language) values (p_language) returning * into s;
  q := public._placement_pick(s);
  update public.placement_sessions set pending_question = q.id where id = s.id;
  return jsonb_build_object('session', s.id, 'question', public._placement_question_json(q, 0, 12));
end;
$$;

-- records one answer; never tells the student whether it was right
create or replace function public.placement_answer(p_session uuid, p_question integer, p_choice integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; q public.placement_questions; v_ok boolean; nq public.placement_questions;
begin
  select * into s from public.placement_sessions where id = p_session for update;
  if not found then raise exception 'session_not_found'; end if;
  if s.status <> 'active' then raise exception 'session_closed'; end if;
  if now() - s.started_at > interval '40 minutes' then raise exception 'expired'; end if;
  if s.pending_question is distinct from p_question then raise exception 'wrong_question'; end if;
  select * into q from public.placement_questions where id = p_question;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(q.options) then raise exception 'invalid_choice'; end if;
  v_ok := (p_choice = q.correct);
  insert into public.placement_answers (session_id, question_id, position, level, kind, correct) values (s.id, q.id, s.step, q.level, q.kind, v_ok);
  s.level := greatest(0, least(4, s.level + case when v_ok then 1 else -1 end));
  s.step := s.step + 1;
  if s.step >= 12 then
    update public.placement_sessions set level = s.level, step = s.step, pending_question = null, status = 'mcq_done' where id = s.id;
    return jsonb_build_object('done', true);
  end if;
  nq := public._placement_pick(s);
  update public.placement_sessions set level = s.level, step = s.step, pending_question = nq.id where id = s.id;
  return jsonb_build_object('done', false, 'question', public._placement_question_json(nq, s.step, 12));
end;
$$;

-- scores of the multiple-choice part, weighted by question level (server only)
create or replace function public.placement_mcq_result(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.placement_sessions; v_maxc integer; v_ab integer;
begin
  select * into s from public.placement_sessions where id = p_session;
  if not found then raise exception 'session_not_found'; end if;
  if s.status not in ('mcq_done', 'finished') then raise exception 'not_ready'; end if;
  select coalesce(max(level) filter (where correct), 0) into v_maxc from public.placement_answers where session_id = p_session;
  v_ab := greatest(0, least(4, round((s.level + v_maxc) / 2.0)::int));
  return (
    select jsonb_build_object(
      'language', s.language, 'status', s.status, 'answered', count(*), 'started_at', s.started_at, 'ability', v_ab,
      'grammar',    coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) filter (where kind = 'g') / nullif(sum(level + 1) filter (where kind = 'g'), 0)), 0),
      'vocabulary', coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) filter (where kind = 'v') / nullif(sum(level + 1) filter (where kind = 'v'), 0)), 0),
      'reading',    coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) filter (where kind = 'r') / nullif(sum(level + 1) filter (where kind = 'r'), 0)), 0),
      'mcq',        coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) / nullif(sum(level + 1), 0)), 0))
    from public.placement_answers where session_id = p_session);
end;
$$;

-- stores the final result once per session (server only)
create or replace function public.placement_finish(
  p_session uuid, p_name text, p_phone text, p_cefr text, p_confidence integer, p_grammar integer, p_vocabulary integer,
  p_reading integer, p_writing integer, p_mcq integer, p_feedback text, p_sample text, p_ai boolean)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; v_id uuid;
begin
  select * into s from public.placement_sessions where id = p_session for update;
  if not found then raise exception 'session_not_found'; end if;
  if s.status = 'finished' then raise exception 'already_finished'; end if;
  if s.status <> 'mcq_done' then raise exception 'not_ready'; end if;
  p_name := btrim(coalesce(p_name, '')); p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) not between 2 and 100 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^\+?[0-9 ()-]{8,20}$' then raise exception 'invalid_phone'; end if;
  if p_cefr not in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2') then raise exception 'invalid_level'; end if;
  insert into public.placement_results (full_name, phone, language, cefr_level, confidence, grammar_score, vocabulary_score, reading_score,
                                        writing_score, mcq_score, feedback, writing_sample, ai_graded, session_id)
  values (p_name, p_phone, case s.language when 'en' then 'English' when 'fr' then 'French' when 'de' then 'German' else 'Spanish' end,
          p_cefr, least(100, greatest(0, p_confidence)), least(100, greatest(0, p_grammar)), least(100, greatest(0, p_vocabulary)),
          least(100, greatest(0, p_reading)), least(100, greatest(0, p_writing)), least(100, greatest(0, p_mcq)),
          left(p_feedback, 1000), left(p_sample, 2000), coalesce(p_ai, false), s.id)
  returning id into v_id;
  update public.placement_sessions set status = 'finished', finished_at = now(), result_id = v_id where id = s.id;
  return v_id;
end;
$$;

-- permissions: the student-facing pair is public; scoring and saving are for the server only
revoke all on function public._placement_question_json(public.placement_questions, integer, integer), public._placement_pick(public.placement_sessions),
  public.placement_start(text), public.placement_answer(uuid, integer, integer), public.placement_mcq_result(uuid),
  public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, text, text, boolean) from public, anon, authenticated;
grant execute on function public.placement_start(text), public.placement_answer(uuid, integer, integer) to anon, authenticated;
grant execute on function public.placement_mcq_result(uuid),
  public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, text, text, boolean) to service_role;
-- the old "trust the browser" save is closed: results can no longer be forged from the page
revoke all on function public.save_placement_result(text, text, text, text, int, int, int, int, int, text, text, boolean) from public, anon, authenticated;
