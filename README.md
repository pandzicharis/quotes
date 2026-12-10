# Poruka dana · Ammar Bašić

Statična PWA: jedna poruka po danu iz knjiga hafiza Ammara Bašića.
Bez build koraka — HTML, CSS i JavaScript. Dnevne notifikacije idu preko
Web Pusha koji okida cron (`/api/send`).

---

## Lokalno pokretanje

```bash
python3 -m http.server 8123 --directory public
```

Otvori <http://localhost:8123>. Izmjena fajla + refresh = odmah vidljivo
(service worker koristi *mreža-prvo* strategiju, pa keš ne zadržava izmjene).

U Claude Code radi i `.claude/launch.json` konfiguracija `poruka-dana`.

---

## Struktura

```
public/                     ← statični root (Vercel outputDirectory)
  index.html                markup + SVG sprite
  css/app.css               dizajn sistem (tokeni, komponente, teme)
  js/app.js                 sva logika, bez zavisnosti
  js/kako.js + css/kako.css „Pogledaj kako“ — animacija instalacije (učitava se na zahtjev)
  grafike/                  /grafike — grafike za mreže (zelena i bijela), za preuzimanje
  _promo/                   izvor tih grafika (ne objavljuje se, vidi .vercelignore)
  data/poruke.json          SADRŽAJ — poruke, knjige, autor
  manifest.webmanifest      PWA manifest
  sw.js                     service worker: offline + push
  assets/books|brand|icons

api/                        Vercel serverless funkcije
  config.js                 javni VAPID ključ za klijenta
  subscribe.js              upis push pretplate
  unsubscribe.js            brisanje pretplate
  send.js                   DNEVNO SLANJE (poziva cron)
  test.js                   test notifikacija na jedan uređaj
  status.js                 dijagnostika konfiguracije
  _lib/auth.js              provjera CRON_SECRET tajne
  _lib/baza.js              Supabase (Postgres) preko PostgREST-a
  _lib/push.js              VAPID, izbor poruke, slanje

sql/shema.sql               tabele + RLS, zalijepi u Supabase SQL Editor
sql/predavanja-prva.sql     prva predavanja pri puštanju u produkciju — bez
                            obavijesti; korisnici ih vide na ekranu „Nova predavanja“
scripts/vapid.js            generiše VAPID ključeve
scripts/prebaci.js          jednokratna seoba starih pretplata iz Redisa
scripts/promo.sh            izvoz grafika u public/grafike/ (objava 4:5, story 9:16, zelena i bijela)
vercel.json                 cache zaglavlja
```

---

## Dodavanje poruka

Uredi `public/data/poruke.json`:

```json
{ "id": 36, "tekst": "…", "knjiga": "na-putu-ka-milosti", "poglavlje": "Sudbina" }
```

- `id` — jedinstven broj, nikad se ne mijenja (sačuvane poruke se vežu za njega)
- `knjiga` — `id` iz liste `knjige`
- `poglavlje` — poglavlje knjige, ispisuje se ispod naslova

Poruka dana se bira **determinisano po datumu**: `broj_dana % broj_poruka`.
Isti dan uvijek daje istu poruku, i klijent i server koriste istu formulu.
Poruke se smiju ponavljati — kad ih ima manje od 365, ciklus se vrti.

**Redoslijed liste jeste redoslijed dana**, pa su knjige izmiješane: nikad
više od **dvije poruke iste knjige jedna za drugom**, računajući i prelaz s
kraja liste na početak. Nove poruke uklopi u to miješanje i daj im novi id —
ne moraju ići na kraj liste, jer sačuvane poruke prate id, ne poziciju.
Poredak se lako provjeri razvojnom trakom (vidi „Razvojne alatke“).

Knjige imaju svoj `url` (`/knjiga/...`), pa klik na izvor vodi direktno na
tu knjigu. `autor.knjige_url` je fallback (`/shop`).

### Poruka van knjiga: dizajner

Tab „Dizajner“ u `/admin` je lista sačuvanih poruka van knjiga. „Nova
poruka“ ili dodir na poruku otvara dizajner u draweru: hafiz upiše poruku, a
pregled odmah crta objavu 4:5 ili story 9:16 (tabovi), zelenu ili krem, istom
rukom kao plakat predavanja (`nacrtajPoruku` u `js/plakat.js`): logo gore,
hafiz diskretno u pozadini, dolje poruka s velikim providnim navodnicima koji
vise uz početak i kraj rečenice (kao na kartici), bez potpisa. Redovi su kao u tekstu
(prazan red je prazan red i na slici). Duža
poruka dobije sitnija slova i uvijek cijela stane. Slika se preuzima u duploj
veličini (2160 × 2700 i 2160 × 3840), a na telefonu ide kroz meni za
dijeljenje (Instagram, Viber, „Sačuvaj sliku“).

Poruka se piše u uređivaču: označene riječi mogu biti bold, italic,
podvučene ili zlatne (u bazi kao `**…**`, `*…*`, `__…__`, `==…==`). „Izgled
teksta“ bira font (šest Google fontova s našim slovima), debljinu, veličinu,
prored, razmak slova i poravnanje — lijevo, sredina ili obostrano
(`urediIzgled` u `js/plakat.js`). Veličina slova ide do „Max“: najveća pri
kojoj cijela poruka stane. Izgled
se čuva uz poruku (kolona `izgled`); zadnji korišteni se pamti sam i nova
poruka počinje s njim, a izgledi sačuvanih poruka su pod „Tvoji izgledi“.

„Sačuvaj“ upisuje poruku u tabelu `vlastite_poruke` (`sql/shema.sql`,
`/api/poruke?vlastite=1`), odvojeno od poruka dana: ne ide u krug i
aplikacija je ne vidi. Lokalno, bez servera, čuvaju se u pregledniku.

---

## Deploy na Vercel

### 1. Poveži repo
Vercel sam prepozna `public/` kao statični root i `api/` kao funkcije.
Nema build koraka.

### 2. Baza pretplata
Supabase → **SQL Editor** → zalijepi [`sql/shema.sql`](sql/shema.sql) → Run.
Pravi dvije tabele, `pretplate` i `instalacije`, i zaključava ih RLS-om.

Onda Supabase → **Project Settings → API keys**, pa u Vercel → Settings →
Environment Variables:

```
SUPABASE_URL          https://<projekat>.supabase.co
SUPABASE_SECRET_KEY   sb_secret_…   (ili stari service_role JWT)
```

**Tajni ključ, ne publishable.** Tabele su pod RLS-om bez ijedne politike, pa
publishable/anon ključu Postgres ne da ni jedan red — i tako mora ostati: u
`pretplate` stoje kriptografski ključevi tuđih uređaja. Ako se na server ipak
postavi javni ključ, `/api/status` to prepozna i kaže imenom.

Kod prihvata i imena `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`,
a `/api/status` u polju `bazaVarijable` kaže koje je zaista našao.

Staro stanje iz Upstash Redisa (ako ga još ima) prelazi jednom komandom —
popuni `KV_REST_API_*` u `.env` i pokreni:

```bash
npm run prebaci            # probni hod, samo broji
npm run prebaci -- --upisi # stvarni upis
```

Seoba nije uslov: aplikacija pri svakom otvaranju ponovo prijavi pretplatu
(`app.js`, na kraju `pokreni()`), pa se tabela sama popuni čim korisnici uđu.
Prelazak je tu zbog onih koji aplikaciju neće otvoriti skoro.

### 3. VAPID ključevi

```bash
npm install
npm run vapid
```

Ispisane vrijednosti unesi u Vercel → Settings → Environment Variables:

| Varijabla           | Vrijednost                     |
| ------------------- | ------------------------------ |
| `VAPID_PUBLIC_KEY`  | iz `npm run vapid`             |
| `VAPID_PRIVATE_KEY` | iz `npm run vapid`             |
| `VAPID_SUBJECT`     | `mailto:info@ammarbasic.ba`    |
| `CRON_SECRET`       | isti niz koji cron servis šalje kao `x-cron-secret` |

Bez `CRON_SECRET` endpointi `/api/send` i `/api/test` rade **samo lokalno** —
na deployu vraćaju 401, da ih neovlašćeno niko ne može okinuti.

### 4. Cron

Dnevno slanje okida vanjski cron servis (cron-job.org i sl.):

```
GET  https://<domen>/api/send
zaglavlje:  x-cron-secret: <CRON_SECRET>
```

`/api/send` prihvata tajnu u tri oblika — `x-cron-secret`,
`Authorization: Bearer <tajna>` i `?secret=<tajna>` — pa radi s bilo kojim
servisom, uključujući Vercel Cron.

**Preporučeno: nadoknada, da poruka stigne do svakoga.** U cron servisu
postavi poziv svaki sat, u punih sat, od 7 do 21 h (vremenska zona
Europe/Sarajevo):

```
GET  https://<domen>/api/send?nadoknadi=1
zaglavlje:  x-cron-secret: <CRON_SECRET>
raspored:   0 7-21 * * *
```

**Ili dva odvojena posla** — kad poruka dana i predavanja trebaju svoj raspored
(npr. na testu, gdje poruka dana ide u vrijeme posla):

```
Poruka dana:  GET https://<domen>/api/send?nadoknadi=1    0-3 10 * * *  (10:00, nadoknada do 10:03)
Predavanja:   GET https://<domen>/api/send?predavanja=1   0 7-9,11-21 * * *  (u puni sat, bez 10 h)
```

`?predavanja=1` šalje **samo** obavijesti o predavanjima — podsjetnik na dan
predavanja onima koji su označili „Planiram ići“ i dovršetak „Novo predavanje“ —
i poruku dana nikad ne dira. Bez 10 h: dva slanja nikad ne idu istovremeno,
pa bi se u 10:00 sudarila s porukom dana — a poziv poruke dana
(`?nadoknadi=1`) u 10 h ionako odradi i predavanja. Svaki sat je namjerno: podsjetnik izlazi u 9 h
po vremenu mjesta predavanja (London je sat iza Sarajeva, Amerika šest do
devet sati), a dnevnik isporuka pazi da ga niko ne dobije dvaput.

Poruka dana kreće u **10 h po Sarajevu**: poziv u 10 h pošalje je svima, a
pozivi u 7, 8 i 9 h nje ne diraju. Test radi isto, s istim pragom. Varijabla
`SAT_PORUKE` u Vercelu mijenja prag u bilo kojem okruženju (`0` = bez praga).

**Simulacija na testu:** na test adresi (Vercel Preview) poziv može glumiti
vrijeme — `&sat=7` i `&dan=YYYY-MM-DD` — pa se cijeli dan (7 h, 10 h, 20 h…)
provjeri za par minuta, s pravim obavijestima na test uređajima. Skripta
`scripts/simulacija-test.sh` prođe sve korake redom. U produkciji se ovi
parametri ne čitaju. **Proba opterećenja:** `scripts/proba-1300.mjs` prijavi
~1300 lažnih korisnika preko weba, pošalje im poruku dana kao cron (10:00,
10:01, 10:03) i kaže kome je stiglo; lažne adrese vode na `/api/proba-push`,
koji glumi push servis (samo na testu), pa nijedan telefon ništa ne dobija. Obavijest „Novo predavanje“
ide odmah kad se predavanje doda u adminu (u bilo koje doba), a podsjetnik onima
koji planiraju ići — na dan predavanja oko 9 h po vremenu mjesta. U 7–9 h idu samo
obavijesti o predavanjima. Svaki poziv od 11 h dalje šalje poruku dana samo
uređajima koji je još nisu dobili: onima kod kojih je push servis pao,
onima koji nisu stigli na red prije isteka vremena, i novim pretplatama.
Ko je šta dobio piše u tabeli `isporuke`, pa niko ne dobije istu poruku
dvaput. Kad je sve dostavljeno, poziv iz baze čita samo id-eve pretplata
(par bajtova po uređaju) i traje nekoliko milisekundi; pune pretplate i
poruke čita tek kad ima kome slati. Kašnjenje je moguće, ali poruka stigne
do svih.

Uz `PREDAVANJA_PUSH=1` isti poziv dovršava obavijesti „Novo predavanje“ (dva
dana od objave) — ali **samo uređajima koji su bili prijavljeni kad je
obavijest krenula** (pao push servis, istekao rok slanja iz admina). Nova
pretplata ne dobija najave od prije; ranije su nove pretplate u 7 h dobijale
„Novo“ za sva predavanja iz zadnja dva dana odjednom. Obavijest o novom
predavanju kreće samo kad je u adminu uključen prekidač „Pošalji obavijest“;
bez njega je predavanje samo vidljivo u aplikaciji.

Isti poziv šalje i **podsjetnik na dan predavanja**
(ključ `danas:<id>`), onima koji planiraju ići: od 9 h po vremenu mjesta (sat
prije početka kad predavanje počinje prije 10 h, ali ne prije 7 h) do 12 h.
Za BiH i Evropu to je poziv u 9 h, London u 10 h po našem, Zaljev u 7 h po
našem, Amerika popodne ili navečer po našem. Poslije 12 h se ne šalje — ko
tek tada označi „Planiram ići“ ili mu se pretplata obnovi, ne dobija
obavijest usred dana. Gdje cron tamošnje jutro ne dočeka (Malezija,
Australija), ide prvim pozivom tog dana između 7 i 22 h njihovih. Podsjetnik
dan prije više ne postoji.

Nadoknada usput čisti: stare isporuke (14 dana), brojače pregleda starije
od 7 dana i **prošla predavanja — dva dana poslije datuma brišu se iz baze**.

Nadoknada traži tabele iz `sql/shema.sql` (`isporuke`, `slanja`,
`dogadjaji`). Bez njih ne šalje ništa i vraća 503, da niko ne dobija istu
poruku svakih 15 minuta. Šema se smije pokrenuti više puta — sve je
`if not exists`.

**`/api/send` bez parametra šalje na svaki poziv**, kao i ranije: ne provjerava
je li danas već slao. To je zgodno za probu, a isporuke se ipak bilježe. Poruka
je ista cijeli dan (bira se po datumu) i nosi isti `tag`, pa u traci
notifikacija ne gomila: nova zamijeni prethodnu.

Ako radije hoćeš Vercelov cron, dodaj blok u `vercel.json` (Hobby plan dopušta
jedan dnevno, u približno zadano vrijeme) — Vercel sam šalje `CRON_SECRET`:

```json
{ "crons": [{ "path": "/api/send", "schedule": "0 6 * * *" }] }
```

### 5. Provjera

```bash
curl https://<domen>/api/status
```

Vraća je li VAPID postavljen, je li baza povezana i koliko je pretplata.
`"spremno": true` znači da dnevno slanje radi; ako nije, polje `nedostaje`
imenuje varijable koje treba dodati.

**Statistika:** tab „Statistika“ u `/admin` (ugrađena stranica
`https://<domen>/analytics`, koja radi i sama, ali nije povezana iz
aplikacije). Traži admin šifru (`ADMIN_SECRET`, ista kao u `/admin`) i za
zadnjih 30 dana pokazuje:
- **predato** — koliko je obavijesti primio Apple/Google push servis, koliko
  nije i šta je palo, sa svakim pozivom crona;
- **stiglo** — koliko je telefona javilo da je obavijest prikazana (donja
  granica: ugašeni telefoni ne jave odmah);
- **otvorilo** — koliko je ljudi dodirnulo notifikaciju;
- **aktivni** — koliko uređaja dnevno otvori aplikaciju (svaki jednom
  dnevno), posebno instalirana aplikacija i preglednik;
- dijeljenja, preuzimanja i kopiranja po poruci, i najdijeljenije poruke;
- za predavanja: obavijesti, otvaranja, „Planiram ići“, dodavanja u kalendar
  i preuzete plakate.

U adminu, uz svaku poruku, piše koliko je puta bila poruka dana, kad zadnji
put, kad dolazi sljedeći put i koliko je podijeljena.

Brojanje ne zna ništa o osobi ni uređaju: telefon javi samo vrstu događaja i
ključ (npr. `dijeljenje`, `poruka:12`), a u bazi je jedan red po danu i vrsti,
s brojem. Javljanje ne čeka niko — ako ne prođe, aplikacija radi isto.
Lokalno, bez servera, stranica pokazuje primjer s izmišljenim brojkama.

### Koliko je ljudi instaliralo aplikaciju

```bash
curl "https://<domen>/api/instalacije?secret=<CRON_SECRET>"
```

Vraća obican tekst, spreman za zabilješku u pregledniku:

```
PORUKA DANA — instalacije
osvježeno: 2026-08-30 05:40 UTC

iPhone / iPad          2
Android                1
Računar / ostalo       0
------------------------
Ukupno                 3

Pretplaćeno na notifikacije: 0
```

Aplikacija se javi na `POST /api/instalacije` prvi put kad radi sa početnog
ekrana, i pošalje samo platformu i nasumičnu oznaku koju sama napravi. Oznake
stoje u tabeli `instalacije`, gdje je primarni ključ par (platforma, uređaj),
pa isti uređaj ne može ući dvaput — broj redova je broj uređaja.
Otvaranje u pregledniku se ne broji — instalacija je tek početni ekran.

Brojka je donja granica, ne apsolutna istina: ko obriše podatke preglednika i
instalira ponovo dobija novu oznaku. Za osjećaj rasta je sasvim dovoljna.

Ručno pokretanje slanja:

```bash
curl -H "x-cron-secret: <CRON_SECRET>" https://<domen>/api/send
```

Odgovor kaže i zašto ništa nije izašlo — `pretplata: 0` znači da nijedan
uređaj nije registrovan u bazi. Isti poziv smije se ponavljati koliko treba;
svaki šalje notifikaciju.

Polja odgovora koja vrijedi gledati:

| polje         | znači                                                        |
|---------------|--------------------------------------------------------------|
| `ok`          | `false` ako slanje nije stiglo do kraja (vidi `preskoceno`)   |
| `poslano`     | push servis je primio notifikaciju                           |
| `palo`        | nije primio — razlozi su u `greske`                           |
| `ocisceno`    | mrtvih pretplata obrisano iz baze                            |
| `preskoceno`  | koliko je ostalo neobrađeno jer je istekao rok                |
| `trajanjeMs`  | koliko je krug trajao — rezerva do `maxDuration`             |
| `greske`      | po HTTP kodu: `{ "503": { broj, primjer } }`                  |

`poslano + palo + preskoceno` se uvijek zatvara na `pretplata`.

### Testno okruženje

Grana `test` na Vercelu je zasebna aplikacija na telefonu: svoja adresa
(`<projekat>-git-test-<tim>.vercel.app`), svoja Supabase baza i svoji
ključevi. Ništa odatle ne dira produkciju — ni bazu, ni pretplate korisnika.

- **Baza je odvojena:** produkcijski `SUPABASE_URL` i `SUPABASE_SECRET_KEY`
  važe samo za *Production*. Za *Preview* su postavljeni oni iz test projekta
  (sa `sql/shema.sql`), uz `ADMIN_SECRET` i `PREDAVANJA_PUSH=1`.
- `VAPID_*` i `CRON_SECRET` su zajednički (*Production and Preview*). To ne
  smeta: test šalje samo uređajima iz test baze.
- **Deployment Protection → Vercel Authentication** je isključen, inače
  instalirana aplikacija traži prijavu u Vercel.
- Na test adresi gore stoji oznaka **TEST**, a predavanja su uključena sama
  (bez `?predavanja=1`) — vidi `TEST` u `js/app.js`.

### Puštanje predavanja u produkciju

Prva predavanja ne idu kroz admin, da korisnici ne dobiju niz notifikacija:
upišu se u [`sql/predavanja-prva.sql`](sql/predavanja-prva.sql) i pokrenu u
SQL editoru produkcijske baze (poslije `shema.sql`). Tako nemaju započetu
obavijest, a aplikacija nove verzije ih pri prvom otvaranju sama ponudi na
ekranu „Nova predavanja“. Svako sljedeće predavanje dodaje se kroz admin i
uz „Pošalji obavijest“ šalje notifikaciju kao i do sada.
- Cron na test ne ide: poruka dana se šalje ručno,
  `https://<test adresa>/api/send?secret=<CRON_SECRET>` — samo uređajima
  iz test baze.

Tok: šta se pusha na `test`, odmah je na test adresi; produkcija se mijenja
tek kad se `test` spoji u `trunk`.

---

## Kapacitet

Slanje ide u bazenu od 100 paralelnih zahtjeva, ne u serijama — spor uređaj
drži samo svoje mjesto u bazenu umjesto da zaustavi cijelu grupu. Uz
`maxDuration` od 300 s (postavljen u `vercel.json`) i rok od 240 s, mjereno na
realističnoj distribuciji latencija:

| pretplata | krug  | rezerva do roka |
|-----------|-------|-----------------|
| 4.000     | ~15 s | 16×             |
| 7.000     | ~20 s | 12×             |
| 25.000    | ~55 s | 4,5×            |

Vrijeme je, dakle, prva granica — a bila je druga dok su pretplate stajale u
Redis skupu: `SMEMBERS` je cijeli set vraćao u jednom odgovoru, pa je na
25.000 pretplata to bilo ~9,5 MB, na ivici Upstashovog limita veličine. U
Postgresu te granice nema: `svePretplate()` čita stranicama po 1000 redova
(`Range` zaglavlje), koliko god ih bilo.

Tri stvari koje čuvaju dostavu:

- **`timeout` od 8 s** na svakom push zahtjevu (`_lib/push.js`). Bez njega
  Node čeka na visećem socketu neograničeno.
- **Jedan ponovni pokušaj** na prolazne kodove (429, 5xx, mrežni prekid).
  404/410 se ne ponavljaju — pretplata više ne postoji, briše se.
- **Rok od 240 s**: kad se približi granici, funkcija prestaje uzimati nove
  pretplate i vraća izvještaj s `preskoceno` umjesto da je platforma
  presiječe na 504 bez podatka dokle se stiglo.

Krug od minutu je duži od onoga koliko vanjski cron servisi čekaju odgovor
(obično 30–60 s), pa će konzola prijaviti timeout iako je slanje prošlo.
**Isključi „retry on failure"** na cron servisu — drugi poziv ponovo zvoni
svima. Vercelov cron nema taj problem jer ne čeka odgovor.

---

## Uvod (onboarding)

Uvod ima dva odvojena toka, svaki sa svojom verzijom u `localStorage` pa
nadogradnja jednog ne tjera korisnika ponovo kroz drugi. Podjela je po
namjeni: u pregledniku je jedini cilj da aplikacija dođe na početni ekran,
sve ostalo (izgled, dozvola za notifikacije) čeka dok se prvi put ne otvori
odatle.

**Tok `web`** — prikaže se pri prvom otvaranju u pregledniku i ponovo kad se
podigne `UVOD_VERZIJA` u `public/js/app.js` (`VERZIJA` je odvojena i ne dira
uvod). Samo dva ekrana:

1. **Dobrodošlica**
2. **Na telefonu:** *Jedna poruka, svaki dan* — isti tekst i ponašanje kao u
   Stihu dana: zlatna crta, tri koraka (sistemski natpisi na engleskom: *Add
   to Home Screen*, *Add*, *Install*) i **Pogledaj kako** — animacija cijele
   instalacije na iPhoneu ili Androidu (`js/kako.js`), u krug, s korakom koji
   se upravo odigrava ispod telefona. Gdje preglednik nudi
   `beforeinstallprompt` (Android Chrome) umjesto koraka stoji jedno dugme
   *Dodaj na početni ekran*. Kad je dodano, ekran kaže *Poruka je na tvom
   ekranu* i šalje na ikonu — u aplikaciju u pregledniku se ne ulazi.
   **Na računaru:** *Sve je spremno* — instalacije nema (vidi ispod), pa nema
   ni koraka za nju; podsjetnik ostaje dostupan u postavkama.

**Tok `pwa`** — prikaže se kad se aplikacija prvi put otvori sa početnog
ekrana. Dozvola za notifikacije se u pregledniku **ne traži** — na iPhoneu
push iz Safari taba i ne radi, a na Androidu je uredniji jedan zahtjev, u
aplikaciji:

1. **Dozvoli podsjetnik** — prvi dodir samo traži dozvolu, ne pušta dalje.
   Kad je preglednik trajno odbije (`denied`) ili notifikacije nisu podržane,
   korak se otključa uz objašnjenje umjesto da ostane zaglavljen bez izlaza.
2. **Odaberi izgled** — Sistem / Dnevna / Noćna, primjenjuje se odmah; isti
   izbor kao u Postavkama, gdje se uvijek može promijeniti kasnije.
3. **Sve je spremno**

## Notifikacije

- Prekidač u **Postavke → Podsjetnik** traži dozvolu i registruje push pretplatu.
- **Pošalji test notifikaciju** je razvojna alatka i vidi se **samo na
  `localhost`**. Na objavljenoj verziji dugmeta nema, a `/api/test` vraća 404
  bez `CRON_SECRET` — inače bi svako ko zna endpoint pretplate mogao gurati
  notifikacije korisnicima.
- Notifikacija nosi ikonicu aplikacije, naslov „Nova poruka dana“, tekst poruke
  i naslov knjige. Klik fokusira otvorenu aplikaciju ili je otvara.
- Mrtve pretplate (HTTP 404/410) se automatski brišu pri slanju.

**iOS:** Web Push radi od iOS 16.4, ali **samo ako je aplikacija dodana na
početni ekran**. U Safari tabu prekidač neće raditi — zato je u postavkama
„Instaliraj aplikaciju“ sa uputom za Podijeli → Dodaj na početni ekran.

---

## Kartica: „Danas“ i dvostruki dodir

- **„Danas“** uz hidžretski datum vraća na današnju poruku; vidi se samo dok
  se gleda neki drugi dan. Stoji u istom redu, pa se kartica ne pomjera.
- **Dvostruki dodir** bilo gdje po kartici čuva poruku — pod prstom procvjeta
  zvijezda. Već sačuvanu ne uklanja. Uz `prefers-reduced-motion` nema iskri ni
  animacije zvijezde.

## Sačuvane poruke

Čuvaju se u `localStorage`, po uređaju. Nema računa ni servera — svaki
korisnik ima svoju zbirku i ona ne izlazi s uređaja.

Otvaraju se u draweru odozdo (pilula *Sačuvano* u zaglavlju, s brojem), kao i
dijeljenje. Svaki drawer se spušta prstom za ručku ili zaglavlje. Iza svake
poruke — na kartici, u listi i u detalju — tiho stoji korica knjige iz koje
je (`.korica`, jačina u `--korica-op`).

## Značka na ikonici

Svaka push poruka koja stigne dok aplikacija nije otvorena podigne broj na
ikonici za jedan (`setAppBadge`, brojač u kešu `poruka-dana-znacka`). Kad se
aplikacija otvori, broj se briše. Radi u instaliranoj aplikaciji na iOS-u
16.4+ i Chromeu na računaru. Android `setAppBadge` nema — tačku na ikonici
sistem crta sam dok notifikacija stoji u traci, pa aplikacija pri otvaranju
zatvara i notifikacije (`ocistiZnacku`).

---

## Nadogradnja i brisanje sa uređaja

Instalirana aplikacija ne uzima novi kod sama od sebe: novi service worker
ostaje u stanju `waiting`, a korisnik dobije traku **„Nova verzija je
spremna“** na dnu ekrana (i red u postavkama, ako traku odgodi). Dodir na
**Instaliraj** pošalje workeru `PRESKOCI_CEKANJE`, on preuzme kontrolu i
stranica se osvježi. Provjera se traži pri svakom vraćanju u aplikaciju i
svakih 30 minuta, jer instalirana aplikacija zna ostati otvorena danima.

**Pri objavi nove verzije podigni dvije stvari:** `IZDANJE` u `public/sw.js`
(mijenja ime keša i pokreće nadogradnju) i `VERZIJA` u `public/js/app.js`
(ispisuje se u postavkama). Aktivna verzija keša piše pored nje, npr.
`Verzija 1.3.0 · keš v6` — po tome se vidi šta uređaj stvarno ima.

**Postavke → Obriši verziju sa ovog uređaja** skida service worker, sve
keševe i sve `pd.*` zapise, pa se aplikacija pri sljedećem otvaranju
preuzima ispočetka i uvod ide od početka. Traži dva dodira (potvrda sama
istekne). Dugme je u aplikaciji, a ne samo `?reset` u URL-u, jer instalirana
aplikacija na iPhoneu ima svoj prostor odvojen od Safarija — brisanje iz
preglednika njene podatke ne dodiruje.

---

## Instalacija aplikacije

Instalacija je **samo telefonska** — iPhone i Android. Na računaru se red
**Postavke → Instaliraj aplikaciju** sakrije i uvod nema korak instalacije:
podsjetnik ionako pripada telefonu, a dugme koje ništa ne može uraditi je
gore od nikakvog. Red se sakrije i kad je aplikacija instalirana ili kad
preglednik instalaciju ne podržava (`display-mode: standalone`,
`navigator.standalone`, `appinstalled`, nema `serviceWorker`).

| Platforma | Ponašanje |
| --- | --- |
| Android Chrome | `beforeinstallprompt` → **preglednikov vlastiti dijalog**. Nikad se ne traži da korisnik sam otvara meni kad dijalog postoji. |
| Android bez dijaloga | Vodič: ⋮ → Instaliraj aplikaciju → potvrda. |
| Android, Samsung Internet | Dijalog postoji, ali Play Protect odbija ono što taj preglednik instalira — prvi korak vodi u Chrome (uz dugme za kopiranje adrese), pa ista tri koraka. Vidi ispod. |
| iPhone / iPad (Safari) | iOS ne dopušta programsko dodavanje na ekran — **vodič u tri koraka** sa maketom: Podijeli → Dodaj na početni ekran → Dodaj. |
| iPhone, ali Chrome/Firefox | Isti WebKit, ali „Dodaj na početni ekran“ ima samo Safari — prvi korak vodi u Safari (uz dugme za kopiranje adrese), pa ista tri koraka. |
| Preglednik u Instagramu/FB-u | Jedan korak: otvori u pravom pregledniku (instalacije odatle nema). |
| Računar | Nema instalacije — ni reda u postavkama ni koraka u uvodu. |

Vodič je HTML + CSS + postojeće SVG ikone — **bez ijedne nove biblioteke**.

Maketa oponaša pravi sistem, jer se ekran po tim detaljima i prepoznaje: iOS
lista dijeljenja ima ručku, zaglavlje stranice, red aplikacija i glif **desno**
od natpisa; Chromeov meni visi ispod ⋮, poravnat desno, sa ikonicom **lijevo**.

**Pokazivač** je dvodijelan i namjerno različit po vrsti cilja:

- **Sitan cilj** (ikonica Podijeli, ⋮, dugme potvrde) — puna zlatna kontura
  plus **oblačić sa strelicom** („Dodirni ovdje“). Oblačić je dijete cilja u
  DOM-u, pa mu je pozicija tačna gdje god cilj bio.
- **Red u listi** — samo kontura, bez oblačića. Red je širok koliko i sheet,
  pa ga kontura i podebljan tekst već izdvajaju, a oblačić bi — gdje god
  stao — pokrio susjedni red.

Maketa je `aria-hidden`, pa svaki korak nosi naslov i opis: čitač ekrana i
`prefers-reduced-motion` dobiju cijelu uputu bez animacije. Zato kontura i
oblačić stoje i bez pokreta — animacija nikad nije jedini nosilac
informacije. Kroz korake se ide dugmadima **Nazad / Dalje** ili strelicama.

Korak instalacije u uvodu koristi **iste makete**, ali sve na jednom ekranu i
bez koračanja: korisnik odlazi iz preglednika da to izvede, a čim otvori
listu dijeljenja stranica je pokrivena i „Dalje“ nema ko stisnuti. Vodič
korak-po-korak ostaje za dugmetom u postavkama.

### Samsung Internet i Play Protect

Instalirana aplikacija na Androidu nije prečica: preglednik naruči pravi APK
(WebAPK) sa svog servera i njega instalira. `targetSdkVersion` tog omota bira
**preglednik, ne stranica** — a Play Protect odbija sve što je više od dvije
verzije ispod uređaja:

> **Unsafe app blocked** · This app was built for an older version of Android
> and doesn't include the latest privacy protections.

Googleov server omot drži svježim, pa instalacija iz Chromea prođe bez ijedne
riječi. Samsungov zaostaje — prijava je otvorena od aprila 2026. i još stoji
(<https://github.com/SamsungInternet/support/issues/123>) — pa ista naša
adresa iz Samsung Interneta stane na tom dijalogu. Manifest, ikone i service
worker tu ništa ne mijenjaju; omot pravi preglednik.

Zato `okolina().samsung` skreće instalaciju u Chrome: dijalog tog preglednika
se ne zove (`instaliraj()`), vodič dobija prvi korak sa kopiranjem adrese, a
korak uvoda kaže isto. Koraci za instalaciju ostaju ispod tog prvog — ko nema
Chrome, ili mu uređaj još ne javlja ništa (dijalog zavisi od toga koliko je
omot zaostao za verzijom Androida), neka proba odavde. Isti izlaz nosi i uvod:
**Ovdje mogu dodati na ekran** vrati korak na obične upute.

Ako Samsung jednog dana podigne `targetSdkVersion`, briše se jedan `if` u
`vodicKoraci()`, jedan u `crtajKorakInstal()` i jedan u `instaliraj()`.

---

## Razvojne alatke

Vide se **samo na `localhost`**; na objavljenoj verziji ih nema:

- **Traka za dane** na dnu ekrana: `‹` / `›` pomjeraju dan (i u budućnost,
  da se poruke pregledaju unaprijed), `Danas` vraća na današnji. Ispisuje
  datum, pomak, koja je poruka po redu, njen `id` i knjigu — tako se odmah
  vidi da se knjige ne ponavljaju. Isto rade strelice na tastaturi i swipe
  po kartici, samo sa animacijom.
- **PWA** u istoj traci otvara spisak stanja instalacije i glumi platformu,
  pa se cijeli vodič (i iPhone i iPad i Android) provjeri sa računara, bez
  telefona. Isto radi i `?instal=<stanje>`:

  `android`, `android-bez`, `samsung`, `ios-1`, `ios-2`, `ios-3`, `ipad`,
  `ios-chrome`, `uapp`, `racunar`, `instalirano`

  Simulacija **ne dira pravi API preglednika** — `beforeinstallprompt` se ne
  glumi; za stanja sa dijalogom se samo kaže da bi ga preglednik otvorio.
  Van `localhost`-a je prekidač mrtav.
- **Pošalji test notifikaciju** i **Ponovi uvod** u postavkama.
- Uz uključena predavanja (`?predavanja=1`), u postavkama:
  **Simuliraj: dodano novo predavanje** otvori aplikaciju ispočetka kao kod
  korisnika koji je vidio sve osim zadnjeg dodanog (isto radi
  `?nova=zadnje`), a **Prikaži nova predavanja** pokaže sva nadolazeća kao
  neviđena (`?nova=1`).

Prekidači u URL-u rade i na objavljenoj adresi, pa se tok može provjeriti na
pravom telefonu: `?uvod=web`, `?uvod=pwa`, `?pwa=1`, `?reset`.

---

## Napomene

- **Hidžretski datum** računa `Intl` (`islamic-umalqura`); ako kalendar nije
  podržan, red se sakrije.
- **Dijeljenje slike** koristi `navigator.share` s fajlom; gdje toga nema,
  slika se preuzme. Formati: 9:16, 4:5, 1:1. Stilovi: Zelena i Krem.
- **Teme**: noćna i dnevna, uz prekidač za automatsko praćenje sistema.
- **Stariji Android.** Sav JavaScript staje u ono što zna Chrome 100 i noviji,
  pa se lomi samo CSS: `dvh` traži Chrome 108, `color-mix` 111, a Android 5 i 6
  stoje na Chromeu 106. Zato svako `dvh` ima `vh` ispred sebe (bez toga se
  odbaci cijela deklaracija i modal naraste preko ekrana), a `.hdr` ima punu
  podlogu pod `@supports not (color-mix)` — ostale color-mix podloge su tonovi
  nad već punom pozadinom, pa se tamo izgubi samo nijansa.
