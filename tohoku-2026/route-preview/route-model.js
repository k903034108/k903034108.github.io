import { routeStops } from "../day-route.js";
import { lookupPublicPlace, placeKey } from "../route-places.js";
import { matchRail } from "./rail-match.js";
import { officialPoint, verifiedWalkingAnchor } from "./official-points.js";

const syncTestId = "sync-test-device-v1";
const uphillMap = "https://www.yamagatakotsu.jp/busroute1/z90/";
const downhillMap = "https://www.yamagatakotsu.jp/busroute1/c2z/";
const loopleMap = "https://loople-sendai.jp/en/about/";
const times = (value) => [...String(value || "").matchAll(/(?:^|\D)([01]?\d|2[0-3]):([0-5]\d)/g)]
  .map(([,h,m]) => String(h).padStart(2,"0")+":"+m);
const minute = (item) => {
  const value = item.startTime || times(item.time || item.timeLabel)[0];
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value || "") ? Number(value.slice(0,2))*60+Number(value.slice(3)) : 1440;
};
const stamp = (value) => typeof value === "number" ? value
  : value?.toMillis?.() || (value?.seconds || 0)*1000;

export function baseDays(itinerary) {
  return itinerary.filter((day) => /^\d{1,2}\/\d{1,2}$/.test(day.date)).map((day) => {
    const [month,date] = day.date.split("/").map((value) => value.padStart(2,"0"));
    return { ...day,key:(month === "12" ? "2026" : "2027")+"-"+month+"-"+date };
  });
}

export function itemsForPreview(days, cloud, key) {
  const docs = cloud.filter((doc) => doc && doc.id !== syncTestId);
  const overrides = new Map(docs.filter((doc) => doc.baseId).map((doc) => [doc.baseId,doc]));
  const seeds = days.flatMap((day) => (day.schedule || []).map((entry,index) => {
    const id = entry.id || "plan-"+day.key.replaceAll("-","")+"-"+String(index+1).padStart(2,"0");
    const [startTime = ""] = times(entry.time);
    return {
      date:day.key,time:entry.time || "",startTime,sortOrder:index,
      location:entry.place || "",title:entry.title || "",kind:entry.kind || "行程",
      officialUrl:entry.official || "",navigationUrl:entry.nav || "",notes:entry.detail || "",
      ...overrides.get(id),id,baseId:id
    };
  }));
  const added = docs.filter((doc) => !doc.baseId);
  return [...seeds,...added].filter((item) => !item.hidden && item.date === key)
    .sort((a,b) => minute(a)-minute(b) || Number(a.sortOrder ?? 999)-Number(b.sortOrder ?? 999)
      || stamp(a.createdAt)-stamp(b.createdAt));
}

export function movement(item) {
  const label = (item.kind || "")+" "+(item.title || "");
  if (/備案|候補|替代/.test(label)) return "備案";
  // A meeting point can be a bus bay without representing a journey.
  if (/^(?:集合|排隊|取票|購票|報到|候車)$/u.test(String(item.kind || "").trim()) &&
      !/(?:→|➜|➡|搭乘|乘車|乘坐|發車)/u.test(String(item.title || ""))) return "";
  if (/航班|飛機|搭機|航空|起飛/.test(label)) return "航班";
  if (/纜車|ロープウェイ/.test(label)) return "纜車";
  if (/步行|徒歩|徒步|走路|走去|走到|散步/.test(label)) return "步行";
  if (/巴士|バス|公車|接駁|Loople/i.test(label)) return "巴士";
  if (/新[幹干][線线]|鐵路|鉄道|铁路|列[車车]|電[車车]|捷運|地下[鐵鉄]|地[鐵铁]|[東南][西北]線|山手線|仙山線|仙石線|五能線|空港\s*Access\s*Line|JR\s|Komachi|Hayabusa|Shirakami/i.test(label)) return "鐵路";
  if (/渡輪|遊船/.test(label)) return "船";
  if (/交通|移動|搭車|搭乘|轉乘/.test(label)) return "交通";
  return "";
}

function googleNav(item) {
  try {
    const url = new URL(item.navigationUrl);
    if (url.protocol !== "https:" || !["www.google.com","maps.google.com","www.google.co.jp"].includes(url.hostname)
        || !url.pathname.startsWith("/maps/dir")) return {};
    return { from:url.searchParams.get("origin") || "", to:url.searchParams.get("destination") || "",
      mode:url.searchParams.get("travelmode") || "" };
  } catch { return {}; }
}

const canonical = (label) => placeKey(lookupPublicPlace(label)?.name || label);
const headingTerms = (value) => String(value || "").split(/[→➜➡⇄]/u).map((part) =>
  part.split(/[：:]/u).at(-1).split(/[（(]/u)[0].trim()).filter(Boolean);
const aquarium = /仙台海洋森林水族館|仙台うみの杜水族館/u;
const castle = /仙台城跡|仙台城址|青葉城跡/u;
const sendaiStation = /仙台(?:車站|车站|站|駅)/u;
const aobadori = /青葉通(?:車站|车站|站|駅)|あおば通(?:駅)?/u;
const nakanosakae = /中野[榮栄荣](?:車站|车站|站|駅)?/u;
const kokusai = /國際中心|国際中心|国際センター/u;
const aquariumAccess = "https://www.uminomori.jp/umino/access/index.html";
const castleAccess = "https://www.city.sendai.jp/shisekichosa/sendaijoaccess.html";

function inOrder(value,patterns) {
  let remaining = String(value || "").normalize("NFKC");
  for (const pattern of patterns) {
    const part = pattern.exec(remaining);
    if (!part) return false;
    remaining = remaining.slice(part.index+part[0].length);
  }
  return true;
}

function plannedStage(kind,name,from,to) {
  const link = new URL("https://www.google.com/maps/dir/");
  link.search = new URLSearchParams({api:"1",origin:from,destination:to,travelmode:kind === "步行" ? "walking" : "transit"});
  return {
    kind,title:name+"："+from+" → "+to,location:to,navigationUrl:link.href,listedTransfer:true
  };
}

function pedestrianStage(name,from,to,officialUrl,suggested = false) {
  return {...plannedStage("步行",name,from,to),hintEndpoints:[from,to],officialUrl,
    listedTransfer:false,suggested};
}

// These itinerary phrases use venue-to-venue titles and boarding-stop links.
// Only split when the notes also name the route and its stops in the same
// order; don't guess the trip between a venue and its nearest train station.
export function plannedRailStagesFor(item) {
  if (movement(item) !== "鐵路") return [];
  const note = item.notes;
  if (/捷運|地[鐵铁]|地下[鐵鉄]|南北線/u.test(String(item.title || "")) &&
      sendaiStation.test(String(item.location || "")) &&
      inOrder(note,[/南北線/u,sendaiStation,/廣瀨通|広瀬通/u])) {
    return [plannedStage("地鐵","仙台地鐵南北線","仙台駅","広瀬通駅")];
  }
  const [from,to,...extra] = headingTerms(item.title);
  if (!from || !to || extra.length) return [];
  const boarding = String(item.location || "").split(/[;；]/u).map((part) => part.trim());
  if (castle.test(from) && aquarium.test(to) && boarding.length === 2 &&
      kokusai.test(boarding[0]) && aobadori.test(boarding[1]) &&
      inOrder(note,[/東西線/u,kokusai,sendaiStation,/走到|步行|徒歩|走路/u,aobadori,/仙石線/u,aobadori,nakanosakae])) {
    return [
      pedestrianStage("往地鐵的步行參考","仙台城跡（Loople）","国際センター駅",castleAccess,true),
      plannedStage("地鐵","仙台地鐵東西線","国際センター駅","仙台駅"),
      plannedStage("步行","站間轉乘（步行參考）","仙台駅","あおば通駅"),
      plannedStage("鐵路","JR 仙石線","あおば通駅","中野栄駅"),
      pedestrianStage("往水族館的步行參考","中野栄駅","仙台うみの杜水族館",aquariumAccess,true)
    ];
  }
  if (aquarium.test(from) && sendaiStation.test(to) && boarding.length === 1 &&
      nakanosakae.test(boarding[0]) && inOrder(note,[/仙石線/u,nakanosakae,sendaiStation])) {
    return [
      pedestrianStage("回車站的步行參考","仙台うみの杜水族館","中野栄駅",aquariumAccess,true),
      plannedStage("鐵路","JR 仙石線","中野栄駅","仙台駅")
    ];
  }
  return [];
}

const tazawakoBus = "https://ugokotsu.co.jp/wp-content/jikoku/latest/tazawa2026.pdf";
const tazawaHints = [
  {from:/田[澤沢]湖(?:車站|站|駅)/u,to:/潟尻/u,fromLabel:"田沢湖駅",toLabel:"潟尻"},
  {from:/潟尻/u,to:/御座(?:の)?石神社/u,fromLabel:"潟尻",toLabel:"御座の石神社前"},
  {from:/御座(?:の)?石神社/u,to:/田[澤沢]湖(?:車站|站|駅)/u,fromLabel:"御座の石神社前",toLabel:"田沢湖駅"}
];

export function plannedMapStagesFor(item,previous,next) {
  const train = plannedRailStagesFor(item);
  if (train.length) return train;
  const mode = movement(item);
  const title = String(item.title || "");
  const scope = title+" "+String(item.location || "");
  // The shared timeline can place the start and end in adjacent activity
  // cards. Match both named public venues before overriding incomplete URLs.
  const at = (entry,label) => placeKey(entry?.location) === placeKey(label);
  if (mode === "步行" && /^散步去吃甜點$/u.test(title) && !item.location &&
      at(previous,"煮干結社 弘前店") && at(next,"大正浪漫喫茶室")) {
    return [pedestrianStage("弘前散步去吃甜點","煮干結社 弘前店","大正浪漫喫茶室",
      "https://www.hirosaki-kanko.or.jp/details.html?id=CNT00405111649209766")];
  }
  if (mode === "步行" && /^隅田川散步$/u.test(title) && at(previous,"八十八良葉舍 淺草") &&
      at(item,"東京ソラマチ") && ["", "表参道"].includes(googleNav(item).from || "")) {
    return [pedestrianStage("隅田川散步","八十八良葉舍 淺草","東京ソラマチ",
      "https://www.gotokyo.org/jp/spot/1795/index.html")];
  }
  if (mode === "步行" && /Aoimori\s*Wando|青い森わんど/i.test(scope) &&
      /廣田神社|広田神社|Hirota Shrine/iu.test(title+" "+String(item.notes || ""))) {
    return [{...plannedStage("步行","廣田神社到青い森わんど","廣田神社","青い森わんど"),listedTransfer:false}];
  }
  if (mode === "巴士" && /田[澤沢]湖|環湖|一周/u.test(title)) {
    const pair = tazawaHints.find(({from,to}) => from.test(String(item.location || "")) && inOrder(item.notes,[from,to]));
    if (pair) return [{
      ...plannedStage("巴士",title,pair.fromLabel,pair.toLabel),
      officialUrl:tazawakoBus,hintEndpoints:[pair.fromLabel,pair.toLabel],listedTransfer:false
    }];
  }
  return [];
}

// Fixed public operator sources, never dynamically fetched using itinerary input.
function officialServiceLink(item,mode,loople,bus) {
  if (bus) return endpointMatches(bus[0],"山形駅") ? uphillMap : downhillMap;
  if (mode === "巴士" && (loople || /Loople|るーぷる/i.test(item.title || ""))) return loopleMap;
  if (mode === "纜車" && /藏王|蔵王|地藏山頂/u.test(String(item.title || ""))) return "https://www.zaoropeway.co.jp/winter/guide.php";
  if (mode === "船" && (/松島|仁王丸/u.test(String(item.title || "")) ||
      /^https:\/\/(?:www\.)?matsushima\.or\.jp\//u.test(item.officialUrl || ""))) return "https://www.matsushima.or.jp/course/";
  if (mode !== "巴士") return "";
  const [from,to] = headingTerms(item.title);
  if (/高速巴士/u.test(item.title || "") && /^仙台$/u.test(from) && /^山形$/u.test(to) &&
      /22番|22號/u.test(item.location || "")) return "https://www.yamagatakotsu.jp/highwaybus/sy/";
  if (/直達巴士/u.test(item.title || "") && /^(?:藏王|蔵王)$/u.test(from) && /^仙台$/u.test(to) &&
      /(?:藏王|蔵王)(?:溫泉|温泉).*?(?:巴士|バス)/u.test(item.location || "")) {
    return "https://www.yamagatakotsu.jp/highwaybus/post-9.html";
  }
  const raw = String(item.officialUrl || "");
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    const sources = new Map([
      ["www.yamagatakotsu.jp",/^\/(?:busroute[12]\/|highwaybus\/)/u],
      ["www.miyakou.co.jp",/^\/bus-express\//u],
      ["ugokotsu.co.jp",/^\/(?:rosen\/|fare\/|wp-content\/jikoku\/)/u],
      ["loople-sendai.jp",/^\//u],
      ["www.city.aomori.aomori.jp",/^\//u]
    ]);
    return sources.get(url.hostname)?.test(url.pathname) ? url.href : "";
  } catch { return ""; }
}

function endpointMatches(input, station) {
  const known = canonical(input);
  return Boolean(known) && known === canonical(station);
}

function loopleStop(value) {
  const label = String(value || "").normalize("NFKC").replace(/\s+/gu,"");
  if (/^仙台(?:駅|站|車站)前(?:(?:西口)?16(?:號|号)(?:月台|公車站)|\(Loople\))?$/iu.test(label)) return "仙台駅前（Loople）";
  if (/^瑞鳳殿前(?:公車站牌|バス停)?$/u.test(label)) return "瑞鳳殿前";
  if (/^仙台城跡(?:公車站牌|バス停|\(Loople\))?$/iu.test(label)) return "仙台城跡（Loople）";
  return "";
}

function looplePair(item) {
  const declared = (item.kind || "")+" "+(item.title || "");
  if (!/觀光巴士|Loople|るーぷる/i.test(declared)) return null;
  const heading = headingTerms(item.title);
  const nav = googleNav(item);
  for (const pair of [heading,[nav.from,nav.to]]) {
    if (pair.length !== 2) continue;
    const [from,to] = pair.map(loopleStop);
    if ((from === "仙台駅前（Loople）" && to === "瑞鳳殿前")
        || (from === "瑞鳳殿前" && to === "仙台城跡（Loople）")) return [from,to];
  }
  return null;
}

function pathFor(item,candidates,{loople = null} = {}) {
  const nav = googleNav(item);
  const direct = headingTerms(item.title);
  const location = headingTerms(item.location);
  const texts = [item.kind,item.title].filter(Boolean).join(" ");
  for (const route of candidates) {
    if (typeof route.match === "string" && !new RegExp(route.match,"iu").test(texts)) continue;
    for (const reversed of [false,true]) {
      if (reversed && route.reversible === false) continue;
      const from = reversed ? route.to : route.from, to = reversed ? route.from : route.to;
      const pair = (a,b) => endpointMatches(a,from) && endpointMatches(b,to);
      if ((item.hintEndpoints && pair(...item.hintEndpoints)) ||
          pair(nav.from,nav.to) || (direct.length === 2 && pair(direct[0],direct[1]))
          || (location.length === 2 && pair(location[0],location[1])) ||
          (loople && loopleStop(from) === loople[0] && loopleStop(to) === loople[1])) {
        return { route,from,to,reversed };
      }
    }
  }
  return null;
}

function directBus(item) {
  const z = "蔵王温泉バスターミナル";
  const y = "山形駅";
  const nav = googleNav(item);
  const title = headingTerms(item.title);
  const loc = headingTerms(item.location);
  const pairs = [[nav.from,nav.to],title,loc];
  return pairs.find(([from,to]) =>
    (endpointMatches(from,y) && endpointMatches(to,z)) || (endpointMatches(from,z) && endpointMatches(to,y)));
}

function stopWithSource(stop, anchors) {
  if (!stop || stop.privateStop || stop.precise) return stop;
  const key = placeKey(stop.label);
  const point = anchors.has(key) ? anchors.get(key) : verifiedWalkingAnchor(stop.label);
  return point ? {...stop,point:point.point,precise:true,approximate:"",pointSource:point.source} : stop;
}

function exactStop(label,anchors) {
  if (!label || /住家|我家|家裡|私人地點|目前位置|居住地址/.test(label)) return null;
  const stop = stopWithSource(routeStops([{location:label}])[0],anchors);
  return stop?.point && !stop.privateStop && !stop.approximate ? stop : null;
}

function possiblePublicEndpoints(item,anchors) {
  const nav = googleNav(item), title = headingTerms(item.title), location = headingTerms(item.location);
  return [[nav.from,nav.to], title, location].find((pair) =>
    pair.length === 2 && pair.every((place) => lookupPublicPlace(place) || exactStop(place,anchors)));
}

const privateEndpoint = /苗栗家|私人|住家|我家|家裡|家中|自家|居住地址|目前位置|^回家$/u;
const airports = new Map([["TPE","桃園機場第一航廈"],["SDJ","仙台空港"],["NRT","成田機場第二航廈"]]);

function flightEndpoint(label) {
  const raw = String(label || "").normalize("NFKC").trim();
  if (privateEndpoint.test(raw)) return "";
  const code = raw.match(/\b(?:TPE|SDJ|NRT)\b/i)?.[0].toUpperCase();
  return airports.get(code) ||
    (/桃園(?:國際)?機場|桃園.*(?:T1|第一航廈)/u.test(raw) ? airports.get("TPE")
      : /仙台(?:國際機場|機場|空港)/u.test(raw) ? airports.get("SDJ")
      : /成田(?:國際機場|機場|国際空港).*?(?:第二|第2|T2)/iu.test(raw) ? airports.get("NRT")
      : raw);
}

function schematicPoint(label,anchors) {
  if (!label || privateEndpoint.test(label)) return null;
  // A curated public alias can be a station/terminal even when displayed as
  // a nearby area pin. Never replace an edited unknown label with a guess.
  const stop = exactStop(label,anchors);
  return stop?.point || lookupPublicPlace(label)?.point || null;
}

function referenceEndpoints(item,mode) {
  const [from,to] = headingTerms(item.title);
  const title = String(item.title || "");
  const location = String(item.location || "");
  if (mode !== "巴士") return null;
  if (/高速巴士/u.test(title) && from === "仙台" && to === "山形" && /22番|22號/u.test(location)) {
    return {pair:["仙台駅前22番","山形駅前（參考下車點）"],venue:true};
  }
  if (/直達巴士/u.test(title) && /^(?:藏王|蔵王)$/u.test(from) && to === "仙台" &&
      /(?:藏王溫泉|蔵王温泉)(?:巴士|バス)/u.test(location)) {
    return {pair:["蔵王温泉バスターミナル","仙台駅東口（藏王巴士）"]};
  }
  if (/^搭公車去神社$/u.test(title) && /^青森駅前\s*2\s*號月台$/u.test(location)) {
    return {pair:["青森駅東口2番","廣田神社"],venue:true};
  }
  if (/^搭公車去武家屋敷通/u.test(title) && /角館遊客中心/u.test(location)) {
    return {pair:["角館遊客中心","武家屋敷通り"],venue:true};
  }
  if (/^搭公車回角館車站$/u.test(title) && !location) {
    return {pair:["武家屋敷通り","角館駅"],venue:true};
  }
  return null;
}

export function schematicFor(item,mode,anchors,recognized,walk) {
  const title = String(item.title || "");
  const location = String(item.location || "");
  const nav = googleNav(item);
  if (privateEndpoint.test([title,location,nav.from,nav.to].join(" "))) return null;
  const written = headingTerms(title);
  const at = headingTerms(location);
  const named = referenceEndpoints(item,mode);
  const candidates = [named?.pair,written.length === 2 && written,at.length === 2 && at,
    recognized,[nav.from,nav.to]];
  for (const pair of candidates) {
    if (!pair || pair.length !== 2 || pair.some((label) => !label || privateEndpoint.test(label))) continue;
    const labels = mode === "航班" ? pair.map(flightEndpoint) : pair;
    const points = labels.map((label) => schematicPoint(label,anchors));
    if (points.every(Boolean) && Math.hypot(points[0][0]-points[1][0],points[0][1]-points[1][1]) > 0.00002) {
      return {labels,path:points.map(([lat,lng])=>[lng,lat]),flight:mode === "航班",venue:pair === named?.pair && named.venue};
    }
  }
  // An explicitly planned walk can retain its already checked endpoints if
  // Google's path hasn't arrived. These are not arbitrary adjacent pins.
  if (walk) return {path:[walk.from,walk.to].map(([lat,lng])=>[lng,lat]),flight:false};
  return null;
}

function walkJob(item,endpoints,anchors,previous) {
  const nav = googleNav(item);
  if (nav.mode && nav.mode !== "walking" && nav.mode !== "transit") return null;
  const from = exactStop(endpoints?.[0],anchors) || (!endpoints && !nav.from ? previous : null);
  const to = exactStop(endpoints?.[1] || item.location,anchors);
  if (!from?.point || !to?.point || from.privateStop || to.privateStop || from.approximate || to.approximate) return null;
  const [lat1,lng1] = from.point, [lat2,lng2] = to.point;
  const roughKm = Math.hypot((lat2-lat1)*111,(lng2-lng1)*111*Math.cos(lat1*Math.PI/180));
  // Avoid duplicate pins and implausible long intercity walks. Only request coordinates.
  return roughKm > .025 && roughKm <= 20 ? {from:from.point,to:to.point} : null;
}

const stationGuides = new Map([
  ["新青森駅","https://www.jreast.co.jp/zh-CHT/jujutsukaisen-jreastkaiyu/assets/pdf/shinaomori.pdf"],
  ["仙台駅","https://www.kotsu.city.sendai.jp/subway/station/list/sendai/"],
  ["あおば通駅","https://www.jreast.co.jp/estation/station/info.aspx?StationCd=1710"],
  ["国際センター駅","https://www.kotsu.city.sendai.jp/subway/station/list/kokusai-center/"],
  ["天童駅","https://www.jreast.co.jp/estation/stations/1032.html"],
  ["山形駅","https://www.jreast.co.jp/estation/stations/1600.html"],
  ["田沢湖駅","https://www.jreast.co.jp/estation/stations/955.html"],
  ["中野栄駅",aquariumAccess]
].map(([name,url]) => [canonical(name),url]));

function pathEnds(match) {
  const paths = match?.route?.paths;
  const a = paths?.[0]?.[0], b = paths?.at(-1)?.at(-1);
  return match?.reversed ? [b,a] : [a,b];
}

const nearby = (a,b,meters) => Boolean(a && b) &&
  Math.hypot((a[0]-b[0])*Math.cos(a[1]*Math.PI/180),a[1]-b[1])*111000 < meters;
const lngLat = ([lat,lng]) => [lng,lat];

// Link the visit order only where there is no drawn/pending transport leg.
// An unresolved or private stop breaks the chain; don't skip it and invent
// a direct movement between the surrounding visits.
export function itineraryOverview(stops,legs,correction = () => null) {
  const covered = legs.flatMap((leg) => {
    if (!(leg.matched || leg.walk || leg.schematic)) return [];
    const points = leg.matched ? pathEnds(leg.matched) : leg.schematic?.path ||
      [lngLat(leg.walk.from),lngLat(leg.walk.to)];
    return [{labels:[leg.from,leg.to],points}];
  });
  const links = [];
  const alreadyDrawn = new Set();
  let previous = null;
  const matches = ({label,query,xy}, name, point) =>
    endpointMatches(label,name) || endpointMatches(query,name) || nearby(xy,point,45);
  for (const stop of stops) {
    const adjusted = correction(stop);
    const point = adjusted || ((!stop.approximate || stop.precise) && stop.point);
    if (!point || stop.privateStop || stop.overviewBarrier || privateEndpoint.test(stop.label)) {
      previous = null;
      continue;
    }
    const current = {...stop,xy:lngLat(point)};
    if (previous && !nearby(previous.xy,current.xy,22)) {
      const hasLeg = covered.some(({labels:[a,b],points:[x,y]}) =>
        (matches(previous,a,x) && matches(current,b,y)) ||
        (matches(previous,b,y) && matches(current,a,x)));
      const id = [previous.xy,current.xy].map((coord) => coord.map((n) => n.toFixed(5)).join(",")).sort().join("|");
      if (!hasLeg && !alreadyDrawn.has(id)) {
        alreadyDrawn.add(id);
        links.push({
          mode:"停靠順序",title:previous.label+" → "+current.label,from:previous.label,to:current.label,
          status:"依行程停靠順序連線，交通方式未指定，非導航路徑。",
          schematic:{path:[previous.xy,current.xy],flight:false,overview:true}
        });
      }
    }
    previous = current;
  }
  return links;
}

function interchange(name,url,start,finish) {
  if (!start || !finish) return [];
  const distance = 111000*Math.hypot((start[0]-finish[0])*Math.cos(start[1]*Math.PI/180),start[1]-finish[1]);
  if (distance < 12 || distance > 475) return [];
  const route = {name:"同站轉乘示意",paths:[[start,finish]],reference:true};
  return [{title:name,mode:"轉乘",status:"只連接同一車站的線形端點，不是站內或月台導航。請依現場指標通行。",
    reference:url,matched:{route,from:name,to:name,reversed:false}}];
}

export function sameStationTransfers(legs) {
  return legs.flatMap((after,i) => {
    const before = legs[i-1];
    if (!before?.matched || !after.matched || ![before.mode,after.mode].includes("鐵路") ||
        ![before.mode,after.mode].every((mode) => ["鐵路","步行","巴士"].includes(mode)) ||
        !endpointMatches(before.to,after.from)) return [];
    const name = before.to;
    const guide = stationGuides.get(canonical(name));
    if (!guide) return [];
    const start = pathEnds(before.matched)[1], finish = pathEnds(after.matched)[0];
    // The train tracks and walkable entrances are on separate layers. This
    // line only joins known endpoints visually; it is not an indoor route.
    return interchange(name,guide,start,finish);
  });
}

function expandPublicVisitCards(items) {
  let tourPlaces = new Set();
  return items.flatMap((item) => {
    const title = String(item.title || "").normalize("NFKC").trim();
    const places = headingTerms(title);
    if (/^(?:包車|巴士|公車)?一日遊\s*:/u.test(title) && places.length >= 3 && places.length <= 18) {
      tourPlaces = new Set(places.map(placeKey));
      // This tour names the famous Fuji-facing Lawson, but not a branch.
      // Use the public station-front photo spot only as a labeled reference.
      const thisTour = /^https:\/\/www\.kkday\.com\/zh-tw\/product\/573307(?:[/?#]|$)/u.test(item.officialUrl || "");
      return places.map((location) => ({
        location:thisTour && location === "河口湖羅森便利商店" ? "河口湖羅森（站前店參考）" : location
      }));
    }
    if (/^東京車站丸之內南口等巴士$/u.test(title) &&
        lookupPublicPlace(item.location)?.name === "東京駅") {
      tourPlaces.clear();
      return [{...item,location:"東京駅丸の内南口"}];
    }
    const location = String(item.location || "").trim();
    if (!movement(item) && tourPlaces.has(placeKey(location || title))) return [];
    if (location || movement(item)) tourPlaces.clear();
    return [item];
  });
}

export function buildScene(items, routes = [], busRoutes = [], extraRoutes = []) {
  const enriched = [];
  const legs = [];
  const anchors = new Map();
  const planned = items.flatMap((item,i) => {
    const stages = Array.isArray(item.routeStages) ? item.routeStages : plannedMapStagesFor(item,items[i-1],items[i+1]);
    return stages.length ? stages : [item];
  });
  const prepared = expandPublicVisitCards(planned).map((item) => {
    const point = officialPoint(item);
    if (!point) {
      const label = String(item.title || "").trim();
      if (!item.location && verifiedWalkingAnchor(label)) return {...item,location:label};
      return item;
    }
    const location = item.location || point.name;
    // An official page must match a single destination. Never splash one
    // venue's coordinates across the endpoints of a whole trip.
    if (headingTerms(location).length > 1) return item;
    const stop = routeStops([{location}])[0];
    if (!stop || stop.privateStop) return item;
    const key = placeKey(stop.label);
    const old = anchors.get(key);
    if (old && (old.point[0] !== point.point[0] || old.point[1] !== point.point[1])) anchors.set(key,null);
    else if (!anchors.has(key)) anchors.set(key,point);
    return {...item,location};
  });
  const lodging = /^(?:住宿|入住|退房|飯店|旅館|民宿|check[ -]?(?:in|out))/iu;
  const accommodationStops = new Set(prepared.filter((item) => !movement(item) &&
    [item.title,item.kind].some((text) => lodging.test(String(text || "").trim())))
    .flatMap((item) => routeStops([item]).map(({label}) => placeKey(label))));
  let previous = null;
  const missingStationPoints = new Map();
  for (const item of prepared) {
    const declared = movement(item);
    const mode = (!declared || declared === "交通") && googleNav(item).mode === "walking" ? "步行" : declared;
    const own = routeStops([item]);
    const priorStop = previous;
    if (mode !== "備案" && own.length) previous = stopWithSource(own.at(-1),anchors);
    if (!mode || mode === "備案") {
      if (mode) legs.push({ title:item.title,mode,status:"行程中的備案，未加入主要動線。" });
      else enriched.push(item);
      continue;
    }
    const rail = ["鐵路","交通"].includes(mode)
      ? matchRail(item,routes,{parseNav:googleNav,canonical,headingTerms}) : null;
    const bus = !rail && ["巴士","交通"].includes(mode) ? directBus(item) : null;
    const loople = !rail && mode === "巴士" ? looplePair(item) : null;
    const busShape = mode === "巴士" ? pathFor(item,busRoutes,{loople}) : null;
    const extraShape = ["纜車","步行"].includes(mode)
      ? pathFor(item,extraRoutes.filter((route) => (route.mode || "步行") === mode)) : null;
    const matched = rail || busShape || extraShape;
    const endpoints = matched ? [matched.from,matched.to] : bus || loople || item.hintEndpoints || possiblePublicEndpoints(item,anchors);
    if (matched) {
      const paths = matched.route.paths;
      const first = paths?.[0]?.[0];
      const last = paths?.at(-1)?.at(-1);
      if (first?.length === 2 && last?.length === 2) {
        missingStationPoints.set(placeKey(matched.from),[...(matched.reversed ? last : first)].reverse());
        missingStationPoints.set(placeKey(matched.to),[...(matched.reversed ? first : last)].reverse());
      }
    }
    const walk = mode === "步行" && !extraShape ? walkJob(item,endpoints,anchors,priorStop) : null;
    const schematic = matched ? null : schematicFor(item,mode,anchors,endpoints,walk);
    const shownPair = schematic?.labels || endpoints;
    if (shownPair && (!loople || matched || schematic)) {
      enriched.push({ location:shownPair[0] },item);
      // Preserve an explicitly pinned arrival; add the route endpoint only if it was not already extracted.
      if (!own.some((stop) => endpointMatches(stop.label,shownPair[1]))) enriched.push({ location:shownPair[1] });
    } else enriched.push(item);
    const status = rail ? "已核對鐵路線形"
      : busShape ? (busShape.route.reference ? "依公開資料重建的巴士參考路徑" : "已核對巴士線形")
      : extraShape ? (mode === "纜車" ? "已核對纜車線形" : "已顯示公開步行路徑")
      : schematic ? (schematic.flight ? "航班起訖示意，非實際航跡"
        : schematic.venue ? "直線示意，參考點不代表實際上下車站"
        : "尚無路線線形，暫以起訖點的直線示意")
      : bus ? "山交巴士 · 暫無可用線形"
      : loople ? "Loople 仙台 · 停靠點已確認，尚無可用線形"
      : mode === "航班" ? "尚未確認起飛或抵達機場的位置"
      : mode === "鐵路" ? "尚未配對鐵路線形：請確認起訖站及車種"
      : mode === "步行" ? (walk ? "可用 Google 查詢步行路線" : "尚未確認步行起點或終點")
      : "目前沒有已核對的路線線形";
    legs.push({
      title:item.title,mode:rail ? "鐵路" : bus || busShape ? "巴士" : mode,from:shownPair?.[0],to:shownPair?.[1],
      matched,walk,schematic,status,listedTransfer:item.listedTransfer,suggested:item.suggested,
      reference:extraShape?.route.url || busShape?.route.url || ((item.hintEndpoints && mode === "步行") ? item.officialUrl : "") ||
        officialServiceLink(item,mode,loople,bus)
    });
  }
  const stops = routeStops(enriched).map((stop) => {
    const sourced = stopWithSource(stop,anchors);
    const point = missingStationPoints.get(placeKey(stop.label));
    const result = !sourced.point && !sourced.privateStop && point ? {...sourced,point} : sourced;
    return accommodationStops.has(placeKey(stop.label)) ? {...result,overviewBarrier:true} : result;
  });
  const ropeTransfers = legs.filter(({mode}) => mode === "纜車").flatMap(({matched}) => {
    const paths = matched?.route.paths;
    return (matched?.route.interchanges || []).flatMap(({afterPath,name,url}) => {
      const a = paths[afterPath]?.at(-1), b = paths[afterPath+1]?.[0];
      return matched.reversed ? interchange(name,url,b,a) : interchange(name,url,a,b);
    });
  });
  return {stops,legs,transfers:[...sameStationTransfers(legs),...ropeTransfers]};
}
