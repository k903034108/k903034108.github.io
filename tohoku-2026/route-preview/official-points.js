import { placeKey } from "../route-places.js";

const googleHosts = new Set(["google.com","www.google.com","maps.google.com","google.co.jp","www.google.co.jp","maps.google.co.jp"]);

function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
  } catch { /* Unrecognized input. */ }
  return null;
}

function decimalPoint(latitude, longitude) {
  const parts = [latitude,longitude].map((value) => String(value ?? "").trim());
  if (!parts.every((value) => /^-?\d{1,3}(?:\.\d+)?$/.test(value))) return null;
  const [lat,lng] = parts.map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat,lng] : null;
}

function coordinatePair(value) {
  const parts = String(value ?? "").split(",");
  return parts.length === 2 ? decimalPoint(...parts) : null;
}

export function parsedMapPin(value) {
  const url = httpsUrl(value);
  if (!url || !googleHosts.has(url.hostname)) return null;
  let path;
  try { path = decodeURIComponent(url.pathname); }
  catch { return null; }

  // A search for an exact coordinate qualifies. A place ID can override that
  // query, and ll/center/@ positions describe a camera rather than a pin.
  if (/^\/maps(?:\/search)?\/?$/.test(path)) {
    if (url.searchParams.has("query_place_id") || url.searchParams.has("cid")) return null;
    const queries = [...url.searchParams.getAll("query"), ...url.searchParams.getAll("q")];
    return queries.length === 1 ? coordinatePair(queries[0]) : null;
  }
  const place = path.match(/^\/maps\/place\/([^/]+)(?:\/|$)/);
  if (!place) return null;
  const direct = coordinatePair(place[1]);
  if (direct) return direct;
  const data = path.split("/data=")[1];
  const pin = Array.from(String(data ?? "").matchAll(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)(?=!|\/|$)/g));
  return pin.length === 1 ? decimalPoint(pin[0][1],pin[0][2]) : null;
}

// Verified destinations are keyed by both the place and the official page.
// A link to a timetable, booking platform, directions URL, or another branch
// does not provide a new pin. No runtime scraping or redirect expansion.
const verifiedPlaces = [
  {
    name:"岩清水料理の宿 季の里", point:[38.161398,140.391426],
    names:["蔵王温泉 岩清水料理の宿 季の里","岩清水料理之宿 季之里","季の里","季之里","蔵王温泉1271-1","1271-1 Zaoonsen, Yamagata, 990-2301日本"],
    urls:["https://www.zao-kinosato.co.jp/","https://www.zao-kinosato.co.jp/acc/","https://www.zao-kinosato.co.jp/info/index.html"],
    source:{ label:"季の里官方交通地圖",url:"https://www.zao-kinosato.co.jp/acc/" }
  },
  {
    name:"西友錦糸町店", point:[35.6964712334,139.8157936335],
    names:["西友 錦糸町店","西友 錦系町店","SEIYU Kinshicho"],
    urls:["https://www.seiyu.co.jp/shop/西友錦糸町店/"],
    source:{ label:"SEIYU 官方店舖地圖",url:"https://www.seiyu.co.jp/shop/%E8%A5%BF%E5%8F%8B%E9%8C%A6%E7%B3%B8%E7%94%BA%E5%BA%97/" }
  },
  {
    name:"ねぶたの家 ワ・ラッセ", point:[40.829411,140.7354848],
    names:["睡魔之家","睡魔之家 WA RASSE","睡魔之家WARASSE","WA RASSE","Nebuta Museum WA RASSE"],
    urls:["https://www.nebuta.jp/warasse/","https://www.nebuta.jp/warasse/access.html","https://www.nebuta.jp/warasse/shisetsu/business-day.html","https://www.nebuta.jp/warasse/foreign/english.html"],
    source:{ label:"睡魔之家官方交通地圖",url:"https://www.nebuta.jp/warasse/access.html" }
  },
  {
    name:"AER 展望テラス", point:[38.26275552,140.8819107],
    names:["AER","AER 展望台","アエル","アエル展望テラス","アエル展望台"],
    urls:["https://www.sendai-aer.jp/","https://sendai-aer.jp/","https://sendai-aer.jp/info/access.php","https://www.sendai-aer.jp/info/access.php"],
    source:{ label:"仙台市公布座標",url:"https://www.city.sendai.jp/kekan/jigyosha/taisaku/kenchiku/toshikekan/toshikekan/viewpoint/documents/a083-a107.pdf" }
  },
  {
    name:"横浜赤レンガ倉庫", point:[35.4526321,139.6428944],
    names:["橫濱紅磚倉庫","橫濱赤煉瓦倉庫","Yokohama Red Brick Warehouse"],
    urls:["https://www.yokohama-akarenga.jp/","https://www.yokohama-akarenga.jp/access/","https://www.yokohama-akarenga.jp/access/?vm=r"],
    source:{ label:"横浜赤レンガ倉庫官方交通地圖",url:"https://www.yokohama-akarenga.jp/access/" }
  }
];

function addressKey(url) {
  try { return url.origin + decodeURIComponent(url.pathname).replace(/\/$/,"") + url.search; }
  catch { return ""; }
}

const indexed = new Map();
for (const {name,point,names,urls,source} of verifiedPlaces) {
  const places = new Map([name,...names].map((value) => [placeKey(value),{name,point,source}]));
  for (const url of urls) indexed.set(addressKey(new URL(url)),places);
}

// Exact public venues verified against their own addresses and linked map pins.
// These aliases can also be the origin of an explicitly planned walk.
const walkingAnchors = new Map([
  [["廣田神社","広田神社","Hirota Shrine"],[40.822494,140.7426334],"廣田神社官方交通資訊","https://hirotajinja.or.jp/"],
  [["青い森わんど","Aoimori Wando"],[40.8274119,140.7400136],"青い森わんど官網","https://a-wando.com/"],
  [["煮干結社 弘前店"],[40.6034247,140.4696556],"行程附帶的公開餐廳地圖","https://maps.app.goo.gl/ZnoR9Rz3o7KE81Uz7"],
  [["大正浪漫喫茶室"],[40.603496,140.461388],"弘前市觀光網站","https://www.hirosaki-kanko.or.jp/details.html?id=CNT00405111649209766"],
  [["八十八良葉舍 淺草","八十八浅草"],[35.71454149,139.80146476],"八十八淺草公開店址","https://www.8108kyoto.com/"],
  [["東京ソラマチ"],[35.7101127,139.8107014],"東京 Solamachi 官方交通地圖","https://www.tokyo-solamachi.jp/access/"],
  [["仙台駅前22番","仙台西出口 22番公車站"],[38.260722872,140.880283579],"山交巴士上車資訊","https://www.yamagatakotsu.jp/highwaybus/sy/"],
  [["山形駅前（參考下車點）"],[38.2475823298,140.3292873731],"山交巴士下車站資料","https://www.yamagatakotsu.jp/highwaybus/sy/"],
  [["仙台駅東口（藏王巴士）"],[38.259575,140.8839861],"藏王直達巴士業者站牌圖","https://www.yamagatakotsu.jp/highwaybus/post-9.html"],
  [["青森駅東口2番","青森駅前 2 號月台"],[40.828131,140.7345873],"青森市公車站牌資料","https://www.city.aomori.aomori.jp/koutsu/noriba_location-system_jikokuhyou/1002332.html"],
  [["武家屋敷通り","角館武家屋敷通り"],[39.5992618,140.5617163],"角館武家屋敷通景點資訊","https://www.city.semboku.akita.jp/sightseeing/spot/07_matinami.html"],
  [["成田国際空港 第2ターミナル","NRT 成田 T2"],[35.77297,140.38764],"成田機場航廈資訊","https://www.narita-airport.jp/ja/service/ud/guide/"],
  [["仙台麵包超人兒童博物館","仙台アンパンマンこどもミュージアム"],[38.2640996,140.8875088],"博物館官方交通地圖","https://www.sendai-anpanman.jp/access/"],
  [["Maison Cœlacanthe","Maison Coelacanthe"],[38.2587233,140.8749906],"Maison Cœlacanthe 店家資訊","https://www.kazunoriikeda.com/topics/"],
  [["成城石井 錦糸町テルミナ2店"],[35.697108,139.814406],"成城石井官方店舖地圖","https://shop.seijoishii.com/seijoishii/spot/detail?code=0110"],
  [["西友錦糸町店","西友錦糸町店&シャトレーゼ"],[35.6963119,139.8156604],"錦糸町店舖資訊","https://shop.jr-cross.co.jp/eki/spot/detail?code=1364100"],
  [["日本橋三越店","日本橋三越本店"],[35.6857845,139.7737792],"日本橋三越本店官方交通資訊","https://www.mistore.jp/store/nihombashi/access.html"],
  [["とんかつ檍 銀座4丁目店","銀座とんかつ檍 銀座4丁目店"],[35.672581,139.764903],"店家官方分店資訊","https://tonkatsu-aoki.com/shop/"],
  [["松屋銀座","銀座&松屋百貨"],[35.67223834,139.76663881],"松屋銀座官方交通資訊","https://www.matsuyaginza.com/jp/ginza/access"],
  [["石臼挽きうどん しゅはり"],[35.698252,139.813172],"錦糸町店家地圖","https://map.yahoo.co.jp/v3/place/_jOUrDcP-a2"],
  [["東京駅丸の内南口"],[35.6803132,139.765407],"東京站丸之內南口","https://www.jreast.co.jp/estation/stations/1039.html"],
  [["新倉山淺間公園","新倉山浅間公園"],[35.5013908,138.8016313],"富士吉田市官方地圖","https://www.city.fujiyoshida.yamanashi.jp/map/map36.html"],
  [["日川時計店"],[35.49267738,138.80407241],"日川時計店地圖","https://map.yahoo.co.jp/v3/place/xM0-wxxjOhI"],
  [["忍野八海"],[35.46015,138.832855],"山梨官方觀光地圖","https://www.yamanashi-kankou.jp/kankou/spot/p1_4910.html"],
  [["河口湖大石公園","大石公園"],[35.5237711,138.7470637],"富士河口湖町公園資訊","https://www.town.fujikawaguchiko.lg.jp/relation/info.php?if_id=2346&rt_id=439"],
  [["河口湖羅森（站前店參考）"],[35.4985581,138.7671071],"LAWSON 站前店地圖（行程未指定分店）","https://crew.lawson.co.jp/jobfind-pc/job/All/41211/map"],
  [["淺草寺","浅草寺"],[35.71477,139.79666],"淺草寺官方資訊","https://www.senso-ji.jp/english/"]
].flatMap(([names,point,label,url]) => names.map((name) => [placeKey(name),{point,source:{label,url}}])));

export function verifiedWalkingAnchor(label) {
  return walkingAnchors.get(placeKey(label)) || null;
}

export function officialPoint(item) {
  const url = httpsUrl(item?.officialUrl);
  if (!url) return null;
  const location = String(item?.location || "").trim();
  const point = parsedMapPin(url.href);
  if (point) {
    const sourceUrl = new URL("https://www.google.com/maps/search/");
    sourceUrl.search = new URLSearchParams({ api:"1",query:point.join(",") });
    return { name:location || "Google 地圖標記",point,source:{label:"行程附帶的 Google 地圖座標",url:sourceUrl.href} };
  }
  const match = indexed.get(addressKey(url))?.get(placeKey(location));
  return match ? { name:match.name,point:[...match.point],source:{...match.source} } : null;
}
