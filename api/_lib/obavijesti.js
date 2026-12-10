/* Obavijest o predavanju: samo podsjetnik NA DAN predavanja, oko 9 h po
   vremenu mjesta, i samo onima koji planiraju ići. Ništa unaprijed i ništa
   pri dodavanju ili izmjeni u adminu. Šalje je cron (/api/send?predavanja=1
   i ?nadoknadi=1).

   Sve ide kroz dnevnik isporuka (`isporuke`, ključ 'danas:<id>'): uređaj
   koji je podsjetnik već dobio ne dobija ga opet, a onaj do kojeg nije
   stigao — dobije ga u sljedećem pozivu, dok traje jutro (do 12 h). */
import { razasalji } from './push.js';
import {
  svePretplate, kojiNemaju, skiniPretplate, zabiljeziIsporuke, zabiljeziSlanje,
  predavanjaUskoro,
} from './baza.js';

const ZAJEDNICKO = { icon: '/assets/icons/icon-192.png', badge: '/assets/icons/badge-96.png' };
const kad = p => `${p.vrijeme} h${p.vrijeme_opis ? ` (${p.vrijeme_opis})` : ''}`;
const gdje = p => [p.mjesto, p.grad].filter(Boolean).join(', ');

export function sadrzajPodsjetnika(p) {
  return {
    ...ZAJEDNICKO,
    title: `Danas: ${p.naslov}`,
    body: `U ${kad(p)}${gdje(p) ? ` · ${gdje(p)}` : ''}`,
    tag: `danas-${p.id}`,
    kljuc: `danas:${p.id}`,
    url: `/?predavanje=${p.id}`,
    akcija: 'Pogledaj predavanje',
  };
}

/**
 * Sažetak jednog slanja ide u `slanja` (pregled na /analytics). Ne smije
 * oboriti slanje — bez tabele samo nema pregleda.
 */
export async function zapisiSlanje(kljuc, nacin, { pretplata, dostavljeno, r, pocetak, naslov = null, poruka = null }) {
  try {
    await zabiljeziSlanje({
      kljuc, nacin, naslov, poruka, pretplata, dostavljeno,
      poslano: r.poslano, palo: r.palo, preskoceno: r.preskoceno, greske: r.greske,
      trajanje_ms: Date.now() - pocetak,
    });
  } catch { /* pregled je dodatak */ }
}

/**
 * Šalje obavijest `kljuc` pretplatama (filter kao u `svePretplate`) koje je
 * još nemaju, bilježi isporuke i briše mrtve pretplate. Kad su svi već
 * dobili, čita samo id-eve — poziv crona ostaje jeftin. Bez dnevnika (tabela
 * još nije napravljena) baca grešku — tada se ne šalje ništa, umjesto da isti
 * ljudi dobijaju istu obavijest na svaki poziv crona.
 */
export async function dostavi(kljuc, filter, sadrzaj, opcije = {}, nacin = 'nadoknada', naslov = null) {
  const pocetak = Date.now();
  let ukupno, dobilo = 0, ostali, dnevnik = true;
  try { ({ ukupno, dobilo, ostali } = await kojiNemaju(kljuc, filter)); }
  catch (e) {
    // prvo slanje (iz admina) ide i bez dnevnika — jednom je, pa nema ponavljanja
    if (nacin !== 'slanje') throw e;
    ostali = await svePretplate(filter); ukupno = ostali.length; dnevnik = false;
  }
  if (!ostali.length) return { kljuc, vec: dobilo, poslano: 0 };
  const r = await razasalji(ostali, sadrzaj, { ...opcije, zabiljezi: dnevnik ? idevi => zabiljeziIsporuke(kljuc, idevi) : null });
  if (r.mrtve.length) { try { await skiniPretplate(r.mrtve); } catch { /* sljedeći put */ } }
  // naslov ostaje u pregledu i kad se prošlo predavanje obriše
  await zapisiSlanje(kljuc, nacin, { pretplata: ukupno - r.mrtve.length, dostavljeno: dobilo + r.poslano, r, pocetak, naslov });
  return { kljuc, vec: dobilo, ...r, mrtve: r.mrtve.length };
}

/** Datum ('YYYY-MM-DD') i minute od ponoći u zoni predavanja. `sada` je
    zadan samo u simulaciji na testu (vidi api/send.js), inače je pravo vrijeme. */
function sadaU(zona, sada = new Date()) {
  const d = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zona || 'Europe/Sarajevo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(sada).map(x => [x.type, x.value]));
  return { dan: `${d.year}-${d.month}-${d.day}`, min: Number(d.hour) * 60 + Number(d.minute) };
}

/* Kad podsjetnik smije ići, u minutama po vremenu mjesta. Cron zove svaki sat
   od 7 do 21 h po Sarajevu (u 10 h kroz ?nadoknadi=1).

   Jutro: od 9 h (ranije samo kad predavanje počinje prije 10 h — sat ranije,
   ali ne prije 7 h) do 12 h. Za BiH i Evropu to je cron u 9 h, London u
   10 h po našem, Istanbul u 7 h, Zaljev u 7 h po našem (10 h njihovih),
   Amerika popodne i navečer po našem (9 h njihovih). Poslije 12 h se više ne
   šalje: ko tek tada označi „Planiram ići“ ili mu se pretplata obnovi, ne
   dobija obavijest usred dana.

   Gdje cron to jutro ne dočeka (Malezija, Australija — tamošnje jutro je kod
   nas noć), podsjetnik ide prvim pozivom tog dana između 7 i 22 h njihovih,
   ako predavanje još nije počelo. */
const SAT = 60, JUTRO = 9 * SAT, PODNE = 12 * SAT;
function prozor(p, sada) {
  const [h, m] = p.vrijeme.split(':').map(Number);
  const pocetak = h * SAT + m;
  const od = Math.max(7 * SAT, Math.min(JUTRO, Math.floor((pocetak - SAT) / SAT) * SAT));
  const doo = Math.min(PODNE, pocetak);
  const razlika = sadaU(p.zona, sada).min - sadaU('Europe/Sarajevo', sada).min;  // preko ponoći ispravi % niže
  for (let nas = 7; nas <= 21; nas++) {
    const tamo = ((nas * SAT + razlika) % 1440 + 1440) % 1440;
    if (tamo >= od && tamo < doo) return { od, do: doo };
  }
  return { od: 7 * SAT, do: Math.min(22 * SAT, pocetak) };
}

/** Ide li podsjetnik za `p` u ovom pozivu crona: danas je dan predavanja
    (po vremenu mjesta) i vrijeme je u prozoru. */
export function vrijemeZaPodsjetnik(p, sada = new Date()) {
  const s = sadaU(p.zona, sada);
  if (p.datum !== s.dan) return false;
  const { od, do: doo } = prozor(p, sada);
  return s.min >= od && s.min < doo;
}

/**
 * Podsjetnik za predavanja koja su danas (po vremenu mjesta), onima koji ih
 * prate, u jutarnjem prozoru (vidi `prozor`). Zove je /api/send. Svako
 * predavanje ima svoj try: greška u jednom ne zaustavlja ostala.
 */
export async function nadoknadiPredavanja(opcije) {
  const sada = opcije.sada || new Date();              // simulacija na testu, inače sada
  const izv = [];
  for (const p of await predavanjaUskoro(sada).catch(() => [])) {
    if (!vrijemeZaPodsjetnik(p, sada)) continue;
    try {
      izv.push(await dostavi(`danas:${p.id}`, { prati: p.id }, sadrzajPodsjetnika(p), opcije, 'nadoknada', p.naslov));
    } catch (e) { izv.push({ kljuc: `danas:${p.id}`, greska: e.message }); }
  }
  return izv;
}
