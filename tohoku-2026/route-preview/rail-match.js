// Match only explicit rail movements. Map geometry comes from the small,
// reviewed catalog: this module does not infer travel from adjacent visits.
const alternative = /備[案用]|候補|替代|取消|不搭|不坐|改搭(?:巴士|公車)|改乘(?:巴士|公車)/u;
const otherModes = /巴士|公[車车]|客運|客运|バス|接[送駁驳]|包[車车]|計程[車车]|的士|出租[車车]|タクシー|taxi|shuttle|\bbus\b|步行|徒[歩步]|自[駕驾]|飛[機机]|航班|纜[車车]|ロープウェイ|渡輪|遊船/iu;
const shinkansen = /新[幹干]線|新[幹干]线|shinkansen|bullet train|Komachi|こまち|小町|Hayabusa|はやぶさ|Yamabiko|やまびこ|Hayate|はやて|Nasuno|なすの|Tsubasa|つばさ/iu;
const railCue = /電[車车]|电车|列[車车]|火[車车]|鐵路|铁路|軌道|捷運|地下[鐵鉄]|地[鐵铁]|東西線|南北線|(?:^|[^a-z])JR(?![a-z])|鉄道|仙山線|仙石線|[奧奥]羽(?:本)?線|五能線|白神|しらかみ|Shirakami|空港アクセス線|(?:airport|空港)\s*access\s*line|青い森|青森鐵道|総武線|總武線/iu;

const specialStationAliases = {
  "仙台空港": ["仙台機場", "仙台国际机场", "仙台國際機場", "Sendai Airport", "SDJ"],
  "田沢湖駅": ["田澤湖", "田澤湖站", "田澤湖車站", "田泽湖", "田泽湖站", "Tazawako Station", "Tazawako"],
  "角館駅": ["角馆", "角馆站", "Kakunodate Station", "Kakunodate"],
  "新青森駅": ["Shin-Aomori", "Shin-Aomori Station"],
  "八戸駅": ["八戶", "八户", "Hachinohe Station", "Hachinohe"],
  "秋田駅": ["Akita Station", "Akita"],
  "仙台駅": ["Sendai Station", "Sendai"],
  "広瀬通駅": ["廣瀨通", "廣瀨通站", "廣瀨通車站", "Hirose-dori"],
  "東京駅": ["东京", "东京站", "Tokyo Station", "Tokyo"],
  "弘前駅": ["Hirosaki Station", "Hirosaki"],
  "青森駅": ["Aomori Station", "Aomori"]
};

const trainService = {
  akita: /Komachi|こまち|小町|秋田新[幹干][線线]/iu,
  tohoku: /Hayabusa|はやぶさ|Yamabiko|やまびこ|Hayate|はやて|Nasuno|なすの|東北新[幹干][線线]|东北新[幹干][線线]/iu,
  yamagata: /Tsubasa|つばさ|山形新[幹干][線线]/iu,
  other: /のぞみ|Nozomi|ひかり|Hikari|こだま|Kodama|かがやき|Kagayaki|はくたか|Hakutaka|(?:東海[道东]|北陸|北陆|上越|西九州|九州|山陽|山阳)新[幹干][線线]/iu
};

const normalize = (s) => String(s ?? "").normalize("NFKC").trim();
const ends = /(?:駅|車站|车站|站)$/u;
const qualifier = /^(?:搭乘|乘坐|乘搭|搭|乘|坐|從|从|由|自|JR(?:東日本|东日本)?\b)\s*/iu;
const trainPrefix = /^(?:[\[【]?新[幹干][線线][\]】]?|[\[【]?新幹線こまち[\]】]?|Komachi|こまち|Hayabusa|はやぶさ)\s*(?:[：:—-]+\s*|\s+)/iu;
const explicitOrigin = /^(?:從|从|由|自|出發(?:地)?\s*[:：]|出发(?:地)?\s*[:：])/u;
const explicitDestination = /^(?:抵達|抵达|目的(?:地|站)\s*[:：]|下車\s*[:：]|下车\s*[:：])/u;

function cleanPart(s) {
  let result = normalize(s);
  for (let i = 0; i < 3; i++) result = result.replace(qualifier, "").replace(trainPrefix, "").trim();
  return result.replace(/(?:出發|出发|上車|上车|下車|下车|出発|抵達|抵达)$/u, "").trim();
}

function aliasesFor(candidates, canonical) {
  const byKey = new Map();
  for (const station of new Set(candidates.flatMap(({from,to}) => [from,to]))) {
    if (typeof station !== "string" || !station) continue;
    const bare = station.replace(ends, "");
    for (const alias of [station, bare, `${bare}駅`, `${bare}站`, `${bare}車站`, `${bare}车站`, ...(specialStationAliases[station] || [])]) {
      const key = canonical(alias);
      if (!key) continue;
      if (byKey.has(key) && byKey.get(key) !== station) byKey.set(key, null);
      else if (!byKey.has(key)) byKey.set(key, station);
    }
  }
  return byKey;
}

function pairsFromText(value, headingTerms) {
  const text = normalize(value);
  const fallback = text.split(/(?:→|➜|➡|⇒|⇄|->|⟶|至)/u);
  // NFKC converts Chinese parentheses; preserve conventional "A 到 B"
  // and "A 搭新幹線到 B" syntax by stripping only that explicit rail verb.
  const spoken = text.match(/^(?:(?:搭乘)?新[幹干][線线]\s*[:：]\s*)?(?:從|从|由|自)?\s*(.+?)(?:\s*(?:搭乘|乘坐|搭|乘|坐)\s*(?:[\w-]+\s*)?(?:新[幹干][線线]|電[車车]|列[車车]|火[車车]))?\s*到\s*(.+)$/iu);
  return [headingTerms(text), fallback.map(part => part.split(/[:：]/u).at(-1).split(/[(（]/u)[0].trim()), spoken?.slice(1)]
    .filter(pair => pair?.length === 2);
}

function declaredRailKind(route) {
  return route.mode || (shinkansen.test(route.name || "") ? "shinkansen" : "rail");
}

export function matchRail(item, candidates, { parseNav, canonical, headingTerms }) {
  const title = normalize(item.title), kind = normalize(item.kind), location = normalize(item.location);
  const primary = `${kind} ${title}`;
  if (alternative.test(primary) || otherModes.test(primary)) return null;
  const wantsShinkansen = shinkansen.test(primary);
  // "交通" may describe a train, but a generally labelled transfer or a
  // directions link alone isn't evidence that the travellers will take rail.
  if (!wantsShinkansen && !railCue.test(primary)) return null;

  const aliases = aliasesFor(candidates, canonical);
  const resolve = value => aliases.get(canonical(cleanPart(value))) || null;
  const nav = parseNav(item) || {};
  const endpointEvidence = [[nav.from,nav.to], ...pairsFromText(title,headingTerms), ...pairsFromText(location,headingTerms)];
  if (explicitOrigin.test(title) && location && !explicitDestination.test(title)) {
    endpointEvidence.push([title.replace(explicitOrigin,""),location.replace(explicitDestination,"")]);
  }
  if (explicitOrigin.test(location) && explicitDestination.test(title)) {
    endpointEvidence.push([location.replace(explicitOrigin,""),title.replace(explicitDestination,"")]);
  }
  const resolved = new Map();
  for (const [a,b] of endpointEvidence) {
    const from = resolve(a), to = resolve(b);
    if (from && to && from !== to) resolved.set(`${from}\n${to}`,{from,to});
  }
  // Never let a stale directions URL silently override two explicitly typed
  // station names (or vice versa); the UI can show that this leg wasn't drawn.
  if (resolved.size !== 1) return null;
  const [{from,to}] = resolved.values();
  const services = Object.entries(trainService).filter(([,pattern]) => pattern.test(primary)).map(([service]) => service);
  if (services.length > 1) return null;
  const hits = [];
  for (const route of candidates) {
    const exact = route.from === from && route.to === to;
    const reversed = route.from === to && route.to === from;
    if (!exact && !reversed) continue;
    if (wantsShinkansen !== (declaredRailKind(route) === "shinkansen")) continue;
    if (services.length && route.corridor && route.corridor !== services[0] && !route.alsoServices?.includes(services[0])) continue;
    if (typeof route.match === "string" && !new RegExp(route.match,"iu").test(primary)) continue;
    hits.push({route,from,to,reversed});
  }
  return hits.length === 1 ? hits[0] : null;
}
