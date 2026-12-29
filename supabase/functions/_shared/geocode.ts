import { activeCountryCode } from "./currency.ts";

const USER_AGENT = "DeliverySPEEDLogistics/1.0 (delivery logistics geocoder)";
export type GeoPoint = { lat: number; lng: number; address: string };

const BBOXES: Record<string, [number, number, number, number]> = {
  NG: [2.6, 4.0, 14.9, 13.9],
  ZA: [16.3, -34.9, 32.9, -22.1]
};

type RegionRule = { key: string; hint: RegExp; state: RegExp };

const ZA_RULES: RegionRule[] = [
  { key: "gauteng", hint: /\bgauteng\b|\bgp\b|\bjohannesburg\b|\bjoburg\b|\bsandton\b|\bpretoria\b/i, state: /gauteng/i },
  { key: "western cape", hint: /western cape|\bwc\b|cape town/i, state: /western cape/i },
  { key: "kwazulu", hint: /kwazulu|kwa[-\s]?zulu|\bkzn\b|\bnatal\b|\bdurban\b/i, state: /kwazulu|natal/i },
  { key: "eastern cape", hint: /eastern cape|\bec\b/i, state: /eastern cape/i },
  { key: "free state", hint: /free state|\bfs\b/i, state: /free state/i },
  { key: "mpumalanga", hint: /mpumalanga|\bmp\b/i, state: /mpumalanga/i },
  { key: "limpopo", hint: /limpopo|\blp\b/i, state: /limpopo/i },
  { key: "north west", hint: /north[-\s]west|\bnw\b/i, state: /north[-\s]?west/i },
  { key: "northern cape", hint: /northern cape|\bnc\b/i, state: /northern cape/i }
];

const NG_RULES: RegionRule[] = [
  { key: "lagos", hint: /\blagos\b/i, state: /lagos/i },
  { key: "fct", hint: /\babuja\b|\bfct\b|federal capital/i, state: /abuja|federal capital|\bfct\b/i },
  { key: "ogun", hint: /\bogun\b/i, state: /ogun/i },
  { key: "oyo", hint: /\boyo\b/i, state: /oyo/i },
  { key: "osun", hint: /\bosun\b/i, state: /osun/i },
  { key: "ondo", hint: /\bondo\b/i, state: /ondo/i },
  { key: "ekiti", hint: /\bekiti\b/i, state: /ekiti/i },
  { key: "rivers", hint: /\brivers\b/i, state: /rivers/i },
  { key: "delta", hint: /\bdelta\b|\bdelta state\b/i, state: /\bdelta\b/i },
  { key: "anambra", hint: /\banambra\b/i, state: /anambra/i },
  { key: "enugu", hint: /\benugu\b/i, state: /enugu/i },
  { key: "imo", hint: /\bimo\b|\bimo state\b/i, state: /\bimo\b/i },
  { key: "abia", hint: /\babia\b/i, state: /abia/i },
  { key: "ebonyi", hint: /\bebonyi\b/i, state: /ebonyi/i },
  { key: "edo", hint: /\bedo\b|\bedo state\b/i, state: /\bedo\b/i },
  { key: "kaduna", hint: /\bkaduna\b/i, state: /kaduna/i },
  { key: "kano", hint: /\bkano\b/i, state: /kano/i },
  { key: "katsina", hint: /\bkatsina\b/i, state: /katsina/i },
  { key: "sokoto", hint: /\bsokoto\b/i, state: /sokoto/i },
  { key: "kebbi", hint: /\bkebbi\b/i, state: /kebbi/i },
  { key: "zamfara", hint: /\bzamfara\b/i, state: /zamfara/i },
  { key: "jigawa", hint: /\bjigawa\b/i, state: /jigawa/i },
  { key: "bauchi", hint: /\bbauchi\b/i, state: /bauchi/i },
  { key: "gombe", hint: /\bgombe\b/i, state: /gombe/i },
  { key: "yobe", hint: /\byobe\b/i, state: /yobe/i },
  { key: "borno", hint: /\bborno\b/i, state: /borno/i },
  { key: "adamawa", hint: /\badamawa\b/i, state: /adamawa/i },
  { key: "taraba", hint: /\btaraba\b/i, state: /taraba/i },
  { key: "plateau", hint: /\bplateau\b/i, state: /plateau/i },
  { key: "benue", hint: /\bbenue\b/i, state: /benue/i },
  { key: "nasarawa", hint: /\bnasarawa\b|\bnassarawa\b/i, state: /nass?arawa/i },
  { key: "niger", hint: /\bniger state\b/i, state: /niger/i },
  { key: "kwara", hint: /\bkwara\b/i, state: /kwara/i },
  { key: "kogi", hint: /\bkogi\b/i, state: /kogi/i },
  { key: "cross river", hint: /\bcross river\b/i, state: /cross river/i },
  { key: "akwa ibom", hint: /\bakwa ibom\b/i, state: /akwa ibom/i },
  { key: "bayelsa", hint: /\bbayelsa\b/i, state: /bayelsa/i }
];

const SA_HINT_RE = /\b(south africa|gauteng|western cape|kwazulu|kwa[-\s]?zulu|\bkzn\b|eastern cape|free state|mpumalanga|limpopo|north[-\s]west|northern cape|johannesburg|joburg|sandton|pretoria|tshwane|cape town|durban|benoni|midrand|centurion|randburg|rosebank|roodepoort|boksburg|germiston|nelspruit|mbombela|polokwane|bloemfontein|gqeberha|port elizabeth|east london|pietermaritzburg|stellenbosch|soweto|bryanston|fourways)\b/i;
const NG_HINT_RE = /\b(nigeria|lagos|abuja|lekki|ikeja|ikoyi|victoria island|ajah|surulere|yaba|wuse|maitama|asokoro|garki|festac|ikorodu|port harcourt|portharcourt|ibadan|benin city|calabar|warri|onitsha|jos|ilorin|abeokuta|uyo|owerri|akure|mushin|isolo|oshodi|maryland|gbagada|magodo|ogudu|badagry|abuja)\b/i;

export function locationNotFoundHint(): string {
  const cc = activeCountryCode();
  if (cc === "NG") return 'Try a suburb, street or city in Nigeria (e.g. "Lekki Phase 1, Lagos", "Ikeja, Lagos" or "Wuse 2, Abuja").';
  if (cc === "ZA") return 'Try a suburb/city with province (e.g. "Rosebank, Gauteng" or "Sandton, Johannesburg").';
  return "Try a suburb, street, or city name with country.";
}

export function geoHints(address: string): { biasCc: string; regionRule: RegionRule | null } {
  const lower = String(address || "").toLowerCase();
  const activeCc = activeCountryCode();
  const hasSaHint = SA_HINT_RE.test(lower);
  const hasNgHint = NG_HINT_RE.test(lower);

  let biasCc = activeCc;
  if (activeCc === "NG" && hasSaHint && !hasNgHint) biasCc = "ZA";
  else if (activeCc === "ZA" && hasNgHint && !hasSaHint) biasCc = "NG";
  if (/\bsouth africa\b/i.test(lower)) biasCc = "ZA";
  else if (/\bnigeria\b/i.test(lower)) biasCc = "NG";

  const rules = biasCc === "ZA" ? ZA_RULES : (biasCc === "NG" ? NG_RULES : []);
  const regionRule = rules.find(r => r.hint.test(lower)) || null;
  return { biasCc, regionRule };
}

type PlaceEntry = { names: string[]; lat: number; lng: number; label: string; cc: string; ruleKey?: string };

const RAW_PLACES: Array<[string, number, number, string, string?, string[]?]> = [
  // Nigeria - key Lagos districts, hubs and landmarks
  ["Victoria Island", 6.4281, 3.4219, "Victoria Island, Lagos, Nigeria", "lagos", ["vi"]],
  ["Oniru", 6.4278, 3.4472, "Oniru, Lagos, Nigeria", "lagos"],
  ["Ikoyi", 6.4525, 3.4358, "Ikoyi, Lagos, Nigeria", "lagos"],
  ["Lekki Phase 1", 6.4478, 3.4733, "Lekki Phase 1, Lagos, Nigeria", "lagos", ["lekki phase one"]],
  ["Lekki Peninsula", 6.4411, 3.5071, "Lekki Peninsula, Lagos, Nigeria", "lagos", ["lekki phase 2"]],
  ["Lekki", 6.4463, 3.4772, "Lekki, Lagos, Nigeria", "lagos"],
  ["Eti-Osa", 6.4431, 3.4616, "Eti-Osa, Lagos, Nigeria", "lagos"],
  ["Ajah", 6.4696, 3.5629, "Ajah, Lagos, Nigeria", "lagos"],
  ["Ikate", 6.4306, 3.4767, "Ikate, Lagos, Nigeria", "lagos"],
  ["CMS Lagos Island", 6.4541, 3.3947, "Lagos Island, Lagos, Nigeria", "lagos", ["lagos island", "cms", "marina"]],
  ["Apapa", 6.4433, 3.3667, "Apapa, Lagos, Nigeria", "lagos"],
  ["Tin Can Island", 6.4347, 3.3125, "Tin Can Island, Lagos, Nigeria", "lagos", ["tincan"]],
  ["Surulere", 6.5015, 3.3581, "Surulere, Lagos, Nigeria", "lagos"],
  ["Yaba", 6.5095, 3.3711, "Yaba, Lagos, Nigeria", "lagos"],
  ["Ebute Metta", 6.4833, 3.3833, "Ebute Metta, Lagos, Nigeria", "lagos"],
  ["Bariga", 6.5392, 3.3906, "Bariga, Lagos, Nigeria", "lagos"],
  ["Oworonshoki", 6.5439, 3.3997, "Oworonshoki, Lagos, Nigeria", "lagos"],
  ["Gbagada", 6.5483, 3.3889, "Gbagada, Lagos, Nigeria", "lagos"],
  ["Ketu", 6.5917, 3.3794, "Ketu, Lagos, Nigeria", "lagos"],
  ["Mile 12", 6.6011, 3.3856, "Mile 12, Lagos, Nigeria", "lagos"],
  ["Maryland", 6.5735, 3.3647, "Maryland, Lagos, Nigeria", "lagos"],
  ["Ikeja GRA", 6.5803, 3.3522, "Ikeja GRA, Lagos, Nigeria", "lagos", ["ikeja gra"]],
  ["Ikeja City Mall", 6.5833, 3.3333, "Ikeja City Mall, Ikeja, Lagos, Nigeria", "lagos"],
  ["Ikeja", 6.5965, 3.3420, "Ikeja, Lagos, Nigeria", "lagos"],
  ["Allen Avenue", 6.6028, 3.3428, "Allen Avenue, Ikeja, Lagos, Nigeria", "lagos"],
  ["Opebi", 6.6042, 3.3539, "Opebi, Ikeja, Lagos, Nigeria", "lagos", ["opebi road"]],
  ["Ogba", 6.6206, 3.3436, "Ogba, Lagos, Nigeria", "lagos"],
  ["Agege", 6.6214, 3.3228, "Agege, Lagos, Nigeria", "lagos"],
  ["Ojodu Berger", 6.6456, 3.3664, "Ojodu Berger, Lagos, Nigeria", "lagos", ["ojodu", "berger"]],
  ["Alimosho", 6.6181, 3.2872, "Alimosho, Lagos, Nigeria", "lagos"],
  ["Egbeda", 6.5876, 3.2958, "Egbeda, Lagos, Nigeria", "lagos"],
  ["Ipaja", 6.6033, 3.2764, "Ipaja, Lagos, Nigeria", "lagos"],
  ["Abule Egba", 6.6303, 3.2958, "Abule Egba, Lagos, Nigeria", "lagos"],
  ["Oshodi", 6.5556, 3.3300, "Oshodi, Lagos, Nigeria", "lagos"],
  ["Isolo", 6.5456, 3.3236, "Isolo, Lagos, Nigeria", "lagos"],
  ["Mushin", 6.5353, 3.3478, "Mushin, Lagos, Nigeria", "lagos"],
  ["Magodo", 6.6197, 3.3729, "Magodo, Lagos, Nigeria", "lagos"],
  ["Ogudu", 6.5869, 3.3833, "Ogudu, Lagos, Nigeria", "lagos"],
  ["Festac Town", 6.4667, 3.2833, "Festac Town, Lagos, Nigeria", "lagos", ["festac"]],
  ["Amuwo Odofin", 6.4574, 3.2858, "Amuwo Odofin, Lagos, Nigeria", "lagos"],
  ["Mile 2", 6.4719, 3.3103, "Mile 2, Lagos, Nigeria", "lagos"],
  ["Ikorodu", 6.6194, 3.5105, "Ikorodu, Lagos, Nigeria", "lagos"],
  ["Badagry", 6.4167, 2.8833, "Badagry, Lagos, Nigeria", "lagos"],
  ["Epe", 6.5833, 3.9833, "Epe, Lagos, Nigeria", "lagos"],
  ["Lagos", 6.4541, 3.3947, "Lagos, Nigeria", "lagos", ["lagos state"]],

  // Abuja / FCT districts
  ["Wuse 2", 9.0819, 7.4753, "Wuse 2, Abuja, Nigeria", "fct", ["wuse ii"]],
  ["Wuse", 9.0706, 7.4675, "Wuse, Abuja, Nigeria", "fct", ["wuse zone"]],
  ["Maitama", 9.0956, 7.4984, "Maitama, Abuja, Nigeria", "fct"],
  ["Asokoro", 9.0433, 7.5378, "Asokoro, Abuja, Nigeria", "fct"],
  ["Garki", 9.0348, 7.4894, "Garki, Abuja, Nigeria", "fct"],
  ["Gwarinpa", 9.1072, 7.3914, "Gwarinpa, Abuja, Nigeria", "fct"],
  ["Jabi", 9.0767, 7.4211, "Jabi, Abuja, Nigeria", "fct"],
  ["Utako", 9.0772, 7.4325, "Utako, Abuja, Nigeria", "fct"],
  ["Kubwa", 9.1528, 7.3419, "Kubwa, Abuja, Nigeria", "fct"],
  ["Lugbe", 9.0147, 7.3825, "Lugbe, Abuja, Nigeria", "fct"],
  ["Nyanya", 8.9986, 7.5758, "Nyanya, Abuja, Nigeria", "fct"],
  ["Karu", 9.0056, 7.5489, "Karu, Abuja, Nigeria", "fct"],
  ["Gwagwalada", 8.9525, 7.0806, "Gwagwalada, Abuja, Nigeria", "fct"],

  // Common Lagos delivery streets
  ["Admiralty Way", 6.4353, 3.4439, "Admiralty Way, Lekki Phase 1, Lagos, Nigeria", "lagos"],
  ["Adeola Odeku", 6.4283, 3.4225, "Adeola Odeku Street, Victoria Island, Lagos, Nigeria", "lagos", ["adeola odeku street"]],
  ["Ozumba Mbadiwe", 6.4354, 3.4136, "Ozumba Mbadiwe Avenue, Victoria Island, Lagos, Nigeria", "lagos", ["ozumba mbadiwe avenue"]],
  ["Akin Adesola", 6.4268, 3.4262, "Akin Adesola Street, Victoria Island, Lagos, Nigeria", "lagos", ["akin adesola street"]],
  ["Awolowo Road Ikoyi", 6.4543, 3.4358, "Awolowo Road, Ikoyi, Lagos, Nigeria", "lagos"],
  ["Lekki-Epe Expressway", 6.4550, 3.5200, "Lekki-Epe Expressway, Lagos, Nigeria", "lagos", ["lekki epe expressway"]],

  // Nigeria state capitals (for state-level queries)
  ["Abuja", 9.0579, 7.4951, "Abuja, FCT, Nigeria", "fct", ["fct", "federal capital territory"]],
  ["Abeokuta", 7.1608, 3.3483, "Abeokuta, Ogun State, Nigeria", "ogun", ["ogun state"]],
  ["Ibadan", 7.3775, 3.9470, "Ibadan, Oyo State, Nigeria", "oyo", ["oyo state"]],
  ["Osogbo", 7.5629, 4.5200, "Osogbo, Osun State, Nigeria", "osun", ["osun state"]],
  ["Akure", 7.2575, 5.2058, "Akure, Ondo State, Nigeria", "ondo", ["ondo state"]],
  ["Ado-Ekiti", 7.6210, 5.2215, "Ado-Ekiti, Ekiti State, Nigeria", "ekiti", ["ado ekiti", "ekiti state"]],
  ["Port Harcourt", 4.8156, 7.0498, "Port Harcourt, Rivers State, Nigeria", "rivers", ["port harcourt", "rivers state"]],
  ["Asaba", 6.1983, 6.7333, "Asaba, Delta State, Nigeria", "delta", ["asaba", "delta state"]],
  ["Awka", 6.2104, 7.0698, "Awka, Anambra State, Nigeria", "anambra", ["awka", "anambra state"]],
  ["Enugu", 6.5244, 7.5086, "Enugu, Nigeria", "enugu", ["enugu state"]],
  ["Owerri", 5.4836, 7.0333, "Owerri, Imo State, Nigeria", "imo", ["owerri", "imo state"]],
  ["Umuahia", 5.1167, 7.3667, "Umuahia, Abia State, Nigeria", "abia", ["umuahia", "abia state"]],
  ["Abakaliki", 6.3249, 8.1137, "Abakaliki, Ebonyi State, Nigeria", "ebonyi", ["abakaliki", "ebonyi state"]],
  ["Benin City", 6.3350, 5.6037, "Benin City, Edo State, Nigeria", "edo", ["benin city", "edo state"]],
  ["Kaduna", 10.5105, 7.4165, "Kaduna, Nigeria", "kaduna", ["kaduna state"]],
  ["Kano", 12.0022, 8.5920, "Kano, Nigeria", "kano", ["kano state"]],
  ["Katsina", 12.9908, 7.6018, "Katsina, Nigeria", "katsina", ["katsina state"]],
  ["Sokoto", 13.0059, 5.2476, "Sokoto, Nigeria", "sokoto", ["sokoto state"]],
  ["Birnin Kebbi", 12.4515, 4.1999, "Birnin Kebbi, Kebbi State, Nigeria", "kebbi", ["kebbi state"]],
  ["Gusau", 12.1703, 6.6642, "Gusau, Zamfara State, Nigeria", "zamfara", ["zamfara state"]],
  ["Dutse", 12.4564, 9.1124, "Dutse, Jigawa State, Nigeria", "jigawa", ["jigawa state"]],
  ["Bauchi", 10.3158, 9.8442, "Bauchi, Nigeria", "bauchi", ["bauchi state"]],
  ["Gombe", 10.2897, 11.1673, "Gombe, Nigeria", "gombe", ["gombe state"]],
  ["Damaturu", 11.7470, 11.9662, "Damaturu, Yobe State, Nigeria", "yobe", ["damaturu", "yobe state"]],
  ["Maiduguri", 11.8333, 13.1500, "Maiduguri, Borno State, Nigeria", "borno", ["maiduguri", "borno state"]],
  ["Yola", 9.3265, 12.3984, "Yola, Adamawa State, Nigeria", "adamawa", ["yola", "adamawa state"]],
  ["Jalingo", 8.9216, 11.4314, "Jalingo, Taraba State, Nigeria", "taraba", ["jalingo", "taraba state"]],
  ["Jos", 9.8965, 8.8583, "Jos, Plateau State, Nigeria", "plateau", ["jos", "plateau state"]],
  ["Makurdi", 7.7345, 8.5391, "Makurdi, Benue State, Nigeria", "benue", ["makurdi", "benue state"]],
  ["Lafia", 8.5378, 8.3805, "Lafia, Nasarawa State, Nigeria", "nasarawa", ["lafia", "nasarawa state"]],
  ["Minna", 9.6167, 6.5500, "Minna, Niger State, Nigeria", "niger", ["minna"]],
  ["Ilorin", 8.4799, 4.5414, "Ilorin, Kwara State, Nigeria", "kwara", ["ilorin", "kwara state"]],
  ["Lokoja", 7.7967, 6.7386, "Lokoja, Kogi State, Nigeria", "kogi", ["lokoja", "kogi state"]],
  ["Calabar", 4.9517, 8.3220, "Calabar, Cross River State, Nigeria", "cross river", ["calabar", "cross river state"]],
  ["Uyo", 5.0377, 7.9128, "Uyo, Akwa Ibom State, Nigeria", "akwa ibom", ["uyo", "akwa ibom state"]],
  ["Yenagoa", 4.9247, 6.2676, "Yenagoa, Bayelsa State, Nigeria", "bayelsa", ["yenagoa", "bayelsa state"]],
  ["Onitsha", 6.1498, 6.7855, "Onitsha, Anambra State, Nigeria", "anambra"],
  ["Aba", 5.1167, 7.3667, "Aba, Abia State, Nigeria", "abia"],
  ["Warri", 5.5167, 5.7500, "Warri, Delta State, Nigeria", "delta"],

  // South Africa - provinces and key cities/suburbs
  ["Gauteng", -26.2041, 28.0473, "Gauteng, South Africa", "gauteng", ["gauteng province"]],
  ["Western Cape", -33.9249, 18.4241, "Western Cape, South Africa", "western cape"],
  ["KwaZulu-Natal", -29.8587, 31.0218, "KwaZulu-Natal, South Africa", "kwazulu", ["kwa zulu natal", "kzn"]],
  ["Eastern Cape", -33.9627, 25.6022, "Eastern Cape, South Africa", "eastern cape"],
  ["Free State", -29.0852, 26.1596, "Free State, South Africa", "free state"],
  ["Mpumalanga", -25.4745, 30.9703, "Mpumalanga, South Africa", "mpumalanga"],
  ["Limpopo", -23.9045, 29.4689, "Limpopo, South Africa", "limpopo"],
  ["North West", -25.8650, 25.6443, "North West, South Africa", "north west"],
  ["Northern Cape", -28.7282, 24.7499, "Northern Cape, South Africa", "northern cape"],
  ["Johannesburg", -26.2041, 28.0473, "Johannesburg, Gauteng, South Africa", "gauteng", ["joburg"]],
  ["Sandton", -26.1076, 28.0567, "Sandton, Johannesburg, South Africa", "gauteng"],
  ["Benoni", -26.1885, 28.3208, "Benoni, Gauteng, South Africa", "gauteng"],
  ["Rosebank Johannesburg", -26.1456, 28.0359, "Rosebank, Gauteng, South Africa", "gauteng", ["rosebank"]],
  ["Rosebank Cape Town", -33.9556, 18.4742, "Rosebank, Western Cape, South Africa", "western cape"],
  ["Midrand", -25.9992, 28.1263, "Midrand, Gauteng, South Africa", "gauteng"],
  ["Pretoria", -25.7479, 28.2293, "Pretoria, Gauteng, South Africa", "gauteng", ["tshwane"]],
  ["Centurion", -25.8603, 28.1894, "Centurion, Gauteng, South Africa", "gauteng"],
  ["Randburg", -26.0941, 28.0012, "Randburg, Gauteng, South Africa", "gauteng"],
  ["Fourways", -26.0296, 28.0215, "Fourways, Gauteng, South Africa", "gauteng"],
  ["Bryanston", -26.0779, 28.0114, "Bryanston, Gauteng, South Africa", "gauteng"],
  ["Soweto", -26.2485, 27.8543, "Soweto, Gauteng, South Africa", "gauteng"],
  ["Roodepoort", -26.1625, 27.8725, "Roodepoort, Gauteng, South Africa", "gauteng"],
  ["Boksburg", -26.2125, 28.2597, "Boksburg, Gauteng, South Africa", "gauteng"],
  ["Germiston", -26.2167, 28.1667, "Germiston, Gauteng, South Africa", "gauteng"],
  ["Cape Town", -33.9249, 18.4241, "Cape Town, Western Cape, South Africa", "western cape"],
  ["Durban", -29.8587, 31.0218, "Durban, KwaZulu-Natal, South Africa", "kwazulu"],
  ["Gqeberha", -33.9627, 25.6022, "Gqeberha, Eastern Cape, South Africa", "eastern cape", ["port elizabeth"]],
  ["Mbombela", -25.4745, 30.9703, "Mbombela, Mpumalanga, South Africa", "mpumalanga", ["nelspruit"]],
  ["Bloemfontein", -29.0852, 26.1596, "Bloemfontein, Free State, South Africa", "free state"]
];

const COUNTRY_NAMES: Record<string, string> = { NG: "Nigeria", ZA: "South Africa" };

const PLACES: Array<PlaceEntry & { normNames: string[] }> = RAW_PLACES.map(([label, lat, lng, display, ruleKey, extra]) => {
  const baseName = label.split(",")[0].toLowerCase();
  const names = [baseName, ...((extra || []).map(s => s.toLowerCase()))];
  const cc = display.endsWith(", South Africa") ? "ZA" : "NG";
  return {
    names, normNames: names, lat, lng, label: display, cc, ruleKey
  };
});

function normPart(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/^\d{1,5}\s+/, "")
    .replace(/\s*,?\s*(nigeria|south africa)\b.*$/i, "")
    .replace(/\s+(state|province)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function lookupBuiltIn(address: string, cc: string, rule: RegionRule | null): GeoPoint | null {
  if (!cc) return null;
  const parts = address.split(",").map(normPart).filter(Boolean);
  const mainPart = parts[0] || normPart(address);
  if (!mainPart) return null;

  const extraParts = parts.slice(1).filter(s => !/^(nigeria|south africa)$/.test(s));
  let best: { point: GeoPoint; score: number } | null = null;
  PLACES.forEach((p, idx) => {
    if (p.cc !== cc) return;
    if (rule && p.ruleKey && p.ruleKey !== rule.key) return;

    let bestBase = 0;
    for (const alias of p.normNames) {
      if (!alias) continue;
      if (mainPart === alias) bestBase = Math.max(bestBase, 120 + alias.length);
      else if (mainPart.startsWith(alias + " ")) bestBase = Math.max(bestBase, 80 + alias.length);
      else if (alias.length >= 5) {
        const re = new RegExp(`(^|\\s)${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`);
        if (re.test(mainPart)) bestBase = Math.max(bestBase, 55 + alias.length + (/way|road|street|avenue/.test(alias) ? 6 : 0));
      }
    }
    if (!bestBase) return;

    let score = bestBase;
    if (rule && p.ruleKey === rule.key) score += 45;
    else if (p.ruleKey && cc === "NG" && (p.ruleKey === "lagos" || p.ruleKey === "fct")) score += 5;

    for (const sec of extraParts) {
      if (p.label.toLowerCase().includes(sec)) score += 25;
    }
    score -= idx * 0.001;

    if (!best || score > best.score) best = { point: { lat: p.lat, lng: p.lng, address: p.label }, score };
  });
  return best ? (best as { point: GeoPoint; score: number }).point : null;
}

function insideBbox(lat: number, lng: number, cc: string | null): boolean {
  const box = cc ? BBOXES[cc] : null;
  if (!box) return true;
  return lng >= box[0] && lng <= box[2] && lat >= box[1] && lat <= box[3];
}

function buildOmCandidates(address: string): { primary: string[]; fallback: string[] } {
  const rawParts = String(address).split(",").map(s => s.trim()).filter(Boolean);
  const primary: string[] = [];
  const fallback: string[] = [];
  const pushTo = (arr: string[], s: string) => {
    const v = s.trim();
    if (v.length >= 3 && v.length <= 48 && !arr.includes(v) && !primary.includes(v)) arr.push(v);
  };

  for (const [idx, part] of rawParts.entries()) {
    const target = idx === 0 ? primary : fallback;
    const stripped = part.replace(/^\d+\s+/, "").trim();
    const noSuffix = stripped.replace(/\b(street|st|road|rd|avenue|ave|drive|dr|lane|ln|way|close|boulevard|blvd)\b.*$/i, "").trim();
    const noPoi = stripped.replace(/\b(city mall|mall|shopping mall|shopping centre|shopping center|plaza|complex|market|tower|towers)\b.*$/i, "").trim();
    pushTo(target, stripped);
    if (noPoi !== stripped) pushTo(target, noPoi);
    if (noSuffix !== stripped) pushTo(target, noSuffix);
    const firstWord = stripped.split(/\s+/)[0] || "";
    if (firstWord.length >= 4 && firstWord.toLowerCase() !== stripped.toLowerCase() && !/\d/.test(stripped)) pushTo(target, firstWord);
  }
  return { primary: primary.slice(0, 3), fallback: fallback.slice(0, 2) };
}

async function openMeteoOnce(name: string, cc: string | null): Promise<Array<Record<string, unknown>>> {
  const params = new URLSearchParams({ name, count: "10", language: "en", format: "json" });
  if (cc) params.set("countryCode", cc);
  const resp = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(7000)
  });
  if (!resp.ok) return [];
  const data = await resp.json();
  return Array.isArray(data?.results) ? data.results as Array<Record<string, unknown>> : [];
}

async function tryOpenMeteoList(cands: string[], cc: string | null, rule: RegionRule | null, allowNameBonus: boolean, fallbackAddress: string): Promise<GeoPoint | null> {
  if (!cands.length) return null;
  const batches = await Promise.all(cands.map(c => openMeteoOnce(c, cc).then(results => ({ c, results })).catch(() => ({ c, results: [] as Array<Record<string, unknown>> }))));

  let best: { point: GeoPoint; score: number } | null = null;
  batches.forEach(({ c, results }, ci) => {
    results.forEach((r) => {
      const rcc = String(r.country_code || "").toUpperCase();
      if (cc && rcc && rcc !== cc) return;
      const lat = Number(r.latitude), lng = Number(r.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !insideBbox(lat, lng, cc)) return;

      const name = String(r.name || "");
      const lowName = name.toLowerCase();
      const lowC = c.toLowerCase();
      let score = allowNameBonus ? Math.max(0, 30 - ci * 8) : Math.max(0, 8 - ci * 4);

      if (allowNameBonus) {
        if (lowName === lowC) score += 35;
        else if (lowName.startsWith(lowC + " ") || lowC.startsWith(lowName + " ")) score += 18;
      }

      const hasState = Boolean(String(r.admin1 || "").trim());
      if (rule) {
        if (rule.state.test(String(r.admin1 || ""))) score += allowNameBonus ? 55 : 30;
        else if (hasState) score -= 35;
      }
      const fc = String(r.feature_code || "");
      if (fc.startsWith("AIR")) score -= 25;
      else if (["PPLC", "PPLA", "PPLA2", "PPL", "PPLX"].includes(fc)) score += 8;

      const pop = Number(r.population || 0);
      if (pop > 0) score += Math.min(6, Math.max(0, Math.log10(pop) - 4));

      const countryName = String(r.country || (cc ? COUNTRY_NAMES[cc] : "") || "");
      const label = [name, r.admin1, countryName].filter(Boolean).map(String).filter((v, i, arr) => arr.indexOf(v) === i).join(", ");

      if (!best || score > best.score) best = { point: { lat, lng, address: label || fallbackAddress }, score };
    });
  });

  return best ? (best as { point: GeoPoint; score: number }).point : null;
}

const WIKI_STOP = new Set(["the", "and", "for", "street", "road", "avenue", "drive", "lane", "close", "way", "phase", "estate", "area", "town", "city", "state", "province", "nigeria", "lagos", "abuja", "south", "africa", "fct", "mall"]);

async function tryWikipedia(address: string, cc: string | null): Promise<GeoPoint | null> {
  try {
    const cleaned = address.split(",").map(s => s.trim()).filter(s => s && !/^(nigeria|south africa)$/i.test(s)).join(" ");
    const q = cleaned || address;
    const params = new URLSearchParams({
      action: "query", generator: "search", gsrsearch: q, gsrlimit: "6",
      prop: "coordinates|pageprops", colimit: "6", redirects: "1", format: "json"
    });
    const resp = await fetch(`https://en.wikipedia.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const pages = data?.query?.pages && typeof data.query.pages === "object" ? Object.values(data.query.pages) as Array<Record<string, any>> : [];
    if (!pages.length) return null;

    const tokens = q.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !WIKI_STOP.has(w));
    if (!tokens.length) return null;

    let best: { point: GeoPoint; score: number } | null = null;
    pages.forEach((p, idx) => {
      const c = p?.coordinates?.[0];
      if (!c || p?.pageprops?.disambiguation) return;
      const lat = Number(c.lat), lng = Number(c.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !insideBbox(lat, lng, cc)) return;

      const title = String(p.title || "").toLowerCase();
      if (!title) return;
      const hits = tokens.filter(t => {
        const stem = t.slice(0, Math.min(t.length, 6));
        return new RegExp(`(^|[^a-z0-9])${t}([^a-z0-9]|$)`).test(title) || title.includes(stem);
      }).length;
      const ratio = hits / tokens.length;
      if (hits < 1 || ratio < 0.5) return;

      const score = ratio * 100 - idx * 3 + (hits === tokens.length ? 20 : 0);
      if (!best || score > best.score) {
        const ccName = cc ? (COUNTRY_NAMES[cc] || "") : "";
        const label = ccName ? `${p.title}, ${ccName}` : String(p.title);
        best = { point: { lat, lng, address: label }, score };
      }
    });
    return best ? (best as { point: GeoPoint; score: number }).point : null;
  } catch (_) {}
  return null;
}

export async function geocodeLookup(address: string): Promise<GeoPoint | null> {
  const full = String(address || "").trim();
  if (!full) return null;
  const { biasCc, regionRule } = geoHints(full);

  const builtIn = lookupBuiltIn(full, biasCc, regionRule);
  if (builtIn) return builtIn;

  const { primary, fallback } = buildOmCandidates(full);
  const omPrimary = await tryOpenMeteoList(primary, biasCc, regionRule, true, full);
  if (omPrimary) return omPrimary;

  const wiki = await tryWikipedia(full, biasCc);
  if (wiki) return wiki;

  const omFallback = await tryOpenMeteoList(fallback, biasCc, regionRule, false, full);
  if (omFallback) return omFallback;

  if (biasCc) {
    const omGlobal = await tryOpenMeteoList([...primary, ...fallback], null, null, true, full);
    if (omGlobal) return omGlobal;
  }

  return null;
}
