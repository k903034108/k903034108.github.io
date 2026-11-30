import { lookupPublicPlace, placeKey } from "./route-places.js?v=1";

const maps = "https://www.google.com/maps/";
const storageKey = "tohoku-route-manual-points-v1";
const scenes = new WeakMap();
const manualPoints = new Map();

function node(tag, className, text) {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text) value.textContent = text;
  return value;
}

function link(label, url) {
  const value = node("a","",label);
  value.href = url;
  value.target = "_blank";
  value.rel = "noopener noreferrer";
  return value;
}

function button(label, action) {
  const value = node("button","",label);
  value.type = "button";
  value.addEventListener("click",action);
  return value;
}

function coordinates(value) {
  const match = String(value || "").trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,，]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!match) return null;
  const point = match.slice(1).map(Number);
  return Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180 ? point : null;
}

function mapReference(value) {
  try {
    const url = new URL(value);
    if (!["www.google.com","maps.google.com","www.google.co.jp"].includes(url.hostname) ||
        !url.pathname.startsWith("/maps")) return {};
    const destination = url.searchParams.get("destination") || url.searchParams.get("query") || url.searchParams.get("q") || "";
    const pin = url.pathname.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    return {
      origin:url.searchParams.get("origin") || "",
      destination,
      point:coordinates(destination) || (pin && coordinates(pin.slice(1).join(",")))
    };
  } catch { return {}; }
}

function movement(item) {
  const text = item.kind + " " + item.title;
  if (/航班|飛機|航空|搭機|起飛/.test(text)) return "flight";
  if (/步行|徒歩|徒步|走路/.test(text)) return "walking";
  if (/交通|移動|搭車|搭乘|新幹線|列車|機場快線|巴士|公車|電車|遊船|渡輪|纜車|ロープウェイ/.test(text)) return "transit";
  return "";
}

function cleanPlace(raw) {
  const name = String(raw || "").trim().slice(0,180);
  return /^(?:目前位置|未定|未安排|待定|同上|原地|車上|飯店未定|住宿未定|不適用|[-—])$/.test(name) ? "" : name;
}

function privatePlace(name) {
  return /(?:苗栗家|^家裡$|^家中$|^回家$|我家|住家地址|^自家$)/.test(name);
}

export function routeStops(items) {
  const stops = [];
  function append(raw, transport, pin = null) {
    const label = cleanPlace(raw);
    if (!label) return;
    const privateStop = privatePlace(label);
    const known = privateStop ? null : lookupPublicPlace(label);
    const precise = privateStop ? null : pin || coordinates(label) || mapReference(label).point;
    const point = precise || known?.point || null;
    const key = privateStop ? "private-place" : precise ? precise.join(",") : placeKey(known?.name || label);
    const previous = stops.at(-1);
    if (previous?.key === key) return;
    stops.push({
      key,label:privateStop ? "私人地點" : label,query:known?.name || label,
      point,privateStop,transport,precise:Boolean(precise),
      approximate:!precise && known && placeKey(label) !== placeKey(known.name) ? known.name : ""
    });
  }
  for (const item of items) {
    const mode = movement(item);
    const navigation = mapReference(item.navigationUrl);
    const location = cleanPlace(item.location);
    const endpoints = mode ? String(item.title || "").split(/[→➜➡]/u) : [];
    const origin = endpoints.length > 1 ? endpoints[0].split(/[：:]/u).at(-1).trim() : "";
    const destination = endpoints.length > 1 ? endpoints.at(-1).split(/[（(]/u)[0].trim() : "";
    const stationName = (name) => name === "河口湖" ? "河口湖駅" : name;
    const start = lookupPublicPlace(stationName(origin)) ? stationName(origin) : "";
    const end = lookupPublicPlace(stationName(destination)) ? stationName(destination) : "";
    if (location) {
      const sameDestination = placeKey(location) === placeKey(navigation.destination);
      if (start && !stops.length && !privatePlace(location)) append(start,"");
      const points = coordinates(location) || mapReference(location).point
        ? [location] : location.split(/[；;→➜➡]/u);
      const pin = points.length === 1 && (sameDestination || !navigation.destination || coordinates(navigation.destination))
        ? navigation.point : null;
      for (const part of points) append(part,mode,pin);
      if (end) append(end,mode);
    } else {
      if (start || (mode && navigation.origin)) append(start || navigation.origin,"");
      if (navigation.destination || navigation.point) {
        append(navigation.destination || navigation.point.join(","),mode,navigation.point);
      }
      if (end) append(end,mode);
    }
  }
  return stops;
}

function savedPoints() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey) || "{}"); }
  catch { saved = {}; }
  return new Map([...Object.entries(saved || {}),...manualPoints]);
}

function savePoint(key, point) {
  manualPoints.set(key,point);
  try { localStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(savedPoints()))); return true; }
  catch { return false; }
}

function mapQuery(stop) {
  if (stop.precise && stop.point) return stop.point.join(",");
  // The name of a hotel or venue is more useful to Google than an area marker.
  return stop.approximate && !placeKey(stop.query).startsWith(placeKey(stop.label)) ? stop.label : stop.query;
}

function searchUrl(stop) {
  const url = new URL("search/",maps);
  url.search = new URLSearchParams({ api:"1",query:mapQuery(stop) });
  return url;
}

export function directionsUrl(from, to, travelmode = "transit") {
  const url = new URL("dir/",maps);
  url.search = new URLSearchParams({ api:"1",origin:mapQuery(from),destination:mapQuery(to),travelmode });
  return url;
}

export function transitMapUrl(point) {
  const url = new URL("@",maps);
  url.search = new URLSearchParams({ api:"1",map_action:"map",center:point.join(","),zoom:"14",layer:"transit" });
  return url;
}

const isAirport = (stop) => /機場|空港|航廈|ターミナル|\b(?:TPE|SDJ|NRT|HND)\b/i.test(stop.label+" "+stop.query);

function isFlight(from, to) {
  if (from.point && to.point) {
    const low = Math.min(from.point[0],to.point[0]);
    const high = Math.max(from.point[0],to.point[0]);
    if (low < 27 && high > 30) return true;
  }
  return to.transport === "flight" && isAirport(from) && isAirport(to);
}

const xml = (value) => String(value).replace(/[<>&"']/g,(char) => ({
  "<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"
})[char]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"");
const longitudeFirst = ([lat,lng]) => lng + "," + lat + ",0";

export function makeRouteKml(data, stops) {
  const known = stops.map((stop,index) => ({...stop,index})).filter((stop) => stop.point);
  const pins = known.map((stop) => "<Placemark><name>"+(stop.index+1)+". "+xml(stop.label)+
    "</name><Point><coordinates>"+longitudeFirst(stop.point)+"</coordinates></Point></Placemark>").join("\n");
  const trail = known.length > 1 ? "<Placemark><name>移動順序（示意）</name><LineString>"+
    "<tessellate>1</tessellate><coordinates>"+known.map((stop) => longitudeFirst(stop.point)).join(" ")+
    "</coordinates></LineString></Placemark>" : "";
  return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+
    xml(data.key+" "+data.headline)+"</name>\n"+pins+"\n"+trail+"\n</Document></kml>";
}

function downloadKml(data, stops) {
  const url = URL.createObjectURL(new Blob([makeRouteKml(data,stops)],{ type:"application/vnd.google-earth.kml+xml" }));
  const anchor = node("a");
  anchor.href = url;
  anchor.download = "snow-trip-"+data.key+".kml";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}

function makeTransitOverview(scene) {
  const center = node("select");
  const field = node("label","","附近鐵路與公車地圖中心");
  field.append(center);
  const mapLink = link("開啟 Google 大眾運輸地圖 ↗",maps);
  mapLink.className = "google-transit-action";
  const overview = node("div","google-transit-overview");
  overview.append(field,mapLink);
  scene.center = center;
  scene.mapLink = mapLink;
  center.addEventListener("change",() => updateTransitMap(scene));
  return overview;
}

function updateTransitMap(scene) {
  const point = scene.stops[Number(scene.center.value)]?.point;
  if (point) scene.mapLink.href = transitMapUrl(point);
}

function makeTransitLegs(scene) {
  const list = node("ol","daily-route-stops google-transit-steps");
  scene.legs = [];
  scene.stops.forEach((to,index) => {
    const from = scene.stops[index-1];
    if (!from || from.privateStop || to.privateStop) return;
    const flight = isFlight(from,to);
    const leg = node("li","daily-route-stop");
    const endpoints = node("div","google-transit-endpoints");
    const divider = node("span","","→");
    divider.setAttribute("aria-hidden","true");
    endpoints.append(node("strong","",from.label),divider,node("strong","",to.label));
    const body = node("div");
    body.append(endpoints);
    if (flight) {
      body.append(node("p","daily-route-stop-meta","航班"));
    } else {
      const actions = node("div","daily-route-actions");
      const transit = link("Google 大眾運輸 ↗",directionsUrl(from,to));
      transit.className = "google-transit-action";
      transit.setAttribute("aria-label","Google 大眾運輸："+from.label+" 到 "+to.label);
      actions.append(transit);
      const walking = to.transport === "walking" ? link("步行路線 ↗",directionsUrl(from,to,"walking")) : null;
      if (walking) actions.append(walking);
      scene.legs.push({from,to,transit,walking});
      body.append(actions);
    }
    leg.append(node("span","daily-route-number",String(index)),body);
    list.append(leg);
  });
  return list;
}

function renderRoute(scene) {
  const located = [];
  scene.stops.forEach((stop,index) => { if (stop.point && !stop.privateStop) located.push(index); });
  const unresolved = scene.stops.filter((stop) => !stop.point && !stop.privateStop).length;
  scene.download.disabled = !located.length;
  scene.status.textContent = "KML 可匯出 "+located.length+" 個停靠點"+
    (unresolved ? "，另有 "+unresolved+" 個可補座標。" : "。");
  const selected = scene.center.value;
  const options = located.map((index) => {
    const option = node("option","",scene.stops[index].label);
    option.value = String(index);
    return option;
  });
  scene.center.replaceChildren(...options);
  if (located.some((index) => String(index) === selected)) scene.center.value = selected;
  scene.overview.hidden = !located.length;
  updateTransitMap(scene);
  scene.legs.forEach(({from,to,transit,walking}) => {
    transit.href = directionsUrl(from,to);
    if (walking) walking.href = directionsUrl(from,to,"walking");
  });
  scene.stops.forEach((stop,index) => {
    const row = scene.rows[index];
    row.meta.textContent = stop.privateStop ? "私人地點未匯出" : stop.point
      ? (stop.approximate ? "KML 概略位置 · "+stop.approximate : "")
      : "KML 尚無座標";
    row.meta.hidden = !row.meta.textContent;
    if (row.search) row.search.href = searchUrl(stop);
  });
}

function coordinateForm(scene, stop, redraw) {
  const details = node("div","daily-route-coordinates");
  const form = node("form");
  form.hidden = true;
  const toggle = button("填入座標",() => {
    form.hidden = !form.hidden;
    toggle.setAttribute("aria-expanded",String(!form.hidden));
  });
  toggle.setAttribute("aria-expanded","false");
  const label = node("label","","緯度、經度或含座標的 Google 地圖網址");
  const input = node("input");
  input.type = "text";
  input.required = true;
  input.placeholder = "例如 38.26028, 140.88222";
  const status = node("p","daily-route-stop-meta");
  status.setAttribute("role","status");
  const submit = node("button","","儲存座標");
  submit.type = "submit";
  label.append(input);
  form.append(label,submit,status);
  form.addEventListener("submit",(event) => {
    event.preventDefault();
    const point = coordinates(input.value) || mapReference(input.value).point;
    if (!point) { status.textContent = "請填入有效的緯度和經度，或含座標的完整網址。"; return; }
    const stored = savePoint(scene.data.key+"|"+stop.key,point);
    for (const entry of scene.stops) {
      if (entry.key === stop.key) { entry.point = point; entry.approximate = ""; entry.precise = true; }
    }
    status.textContent = stored ? "已存到這台裝置的地圖。" : "這次已標到地圖，本機儲存暫不可用。";
    redraw();
  });
  details.append(toggle,form);
  return details;
}

export function suspendDailyRoute(content) {
  scenes.delete(content);
}

export function showDailyRoute(content, data) {
  const stops = routeStops(data.items);
  const signature = JSON.stringify([data.key,data.headline,stops]);
  if (scenes.get(content)?.signature === signature) return;
  if (!stops.length) {
    suspendDailyRoute(content);
    content.textContent = "這天還沒有可用的地點。在行程的「地點」欄填入站名或景點，就能開啟導航。";
    return;
  }
  const saved = savedPoints();
  for (const stop of stops) {
    const stored = saved.get(data.key+"|"+stop.key);
    const point = Array.isArray(stored) && coordinates(stored.join(","));
    if (!stop.privateStop && point) {
      stop.point = point;
      stop.approximate = "";
      stop.precise = true;
    }
  }
  const status = node("p","daily-route-status");
  status.setAttribute("role","status");
  const download = button("下載 KML",() => downloadKml(data,stops));
  const scene = { status,download,data,stops,signature };
  scenes.set(content,scene);
  scene.overview = makeTransitOverview(scene);
  const legs = makeTransitLegs(scene);
  const tools = node("details","daily-route-tools");
  tools.append(node("summary","","停靠點、補座標與 KML"));
  const toolbar = node("div","daily-route-actions");
  toolbar.append(download);
  const list = node("ol","daily-route-stops");
  scene.rows = stops.map((stop,index) => {
    const entry = node("li","daily-route-stop");
    const body = node("div");
    const meta = node("p","daily-route-stop-meta");
    const actions = node("div","daily-route-actions");
    const search = stop.privateStop ? null : link("Google 地圖開啟地點 ↗",searchUrl(stop));
    if (search) actions.append(search);
    body.append(node("strong","",stop.label),meta,actions);
    if (!stop.privateStop && (!stop.point || stop.approximate)) {
      body.append(coordinateForm(scene,stop,() => renderRoute(scene)));
    }
    entry.append(node("span","daily-route-number",String(index+1)),body);
    list.append(entry);
    return { search,meta };
  });
  tools.append(status,toolbar,list);
  const intro = node("p","daily-route-description","打開 Google 地圖查看地鐵、鐵路與公車，或選下方路段查看起訖與轉乘。");
  const heading = node("h3","google-transit-heading","當天交通路段");
  const empty = node("p","daily-route-description","這天沒有可連接的大眾運輸路段，可開啟附近地圖或查看停靠點。");
  content.replaceChildren(intro,scene.overview,heading,legs.children.length ? legs : empty,tools);
  renderRoute(scene);
}
