import { lookupPublicPlace, placeKey } from "./route-places.js?v=1";

const maps = "https://www.google.com/maps/";
const storageKey = "tohoku-route-manual-points-v1";
const scenes = new WeakMap();
const manualPoints = new Map();
let leafletPromise;
let outlinePromise;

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
      point,privateStop,transport,approximate:!precise && known && placeKey(label) !== placeKey(known.name) ? known.name : ""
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
  return stop.point ? stop.point.join(",") : stop.query;
}

function searchUrl(stop) {
  const url = new URL("search/",maps);
  url.search = new URLSearchParams({ api:"1",query:mapQuery(stop) });
  return url;
}

function directionsUrl(from, to) {
  const url = new URL("dir/",maps);
  url.search = new URLSearchParams({
    api:"1",origin:mapQuery(from),destination:mapQuery(to),
    travelmode:to.transport === "walking" ? "walking" : "transit"
  });
  return url;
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

function loadLeaflet() {
  if (!leafletPromise) {
    const base = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/";
    leafletPromise = Promise.all([
      ["link","leaflet.css","sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="],
      ["script","leaflet.js","sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="]
    ].map(([tag,file,hash]) => new Promise((resolve,reject) => {
      const value = node(tag);
      value.integrity = hash;
      value.crossOrigin = "anonymous";
      if (tag === "link") { value.rel = "stylesheet"; value.href = base+file; }
      else value.src = base+file;
      const timer = setTimeout(() => { value.remove(); reject(new Error("Map resource timeout")); },8000);
      value.onload = () => { clearTimeout(timer); resolve(); };
      value.onerror = () => { clearTimeout(timer); value.remove(); reject(new Error("Map resource unavailable")); };
      document.head.append(value);
    }))).then(() => window.L).catch((error) => {
      leafletPromise = null;
      throw error;
    });
  }
  return leafletPromise;
}

function loadOutline() {
  if (!outlinePromise) {
    outlinePromise = fetch("./route-outline.json?v=1").then((response) => {
      if (!response.ok) throw new Error("Map outline unavailable");
      return response.json();
    }).catch(() => { outlinePromise = null; return null; });
  }
  return outlinePromise;
}

function createMap(scene, L, outline) {
  scene.mapNode.hidden = false;
  scene.map = L.map(scene.mapNode,{ scrollWheelZoom:false,attributionControl:true });
  scene.map.attributionControl.setPrefix(false);
  if (outline) {
    scene.outline = L.geoJSON(outline,{
      style:{ color:"#8fa69d",weight:1,fillColor:"#ebead9",fillOpacity:1 },
      interactive:false,attribution:'<a href="https://www.naturalearthdata.com/">Natural Earth</a>'
    }).addTo(scene.map);
  }
  scene.layers = L.layerGroup().addTo(scene.map);
  scene.tiles.hidden = false;
  scene.tiles.addEventListener("click",() => {
    if (scene.streetLayer) return;
    // The user requests street imagery separately. No address text is sent to the tile service.
    scene.streetLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
      maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(scene.map);
    scene.outline?.remove();
    scene.tiles.hidden = true;
  });
}

function drawMap(scene, L, outline) {
  const pins = scene.stops.filter((stop) => stop.point);
  if (!pins.length || scene.cancelled) return;
  if (!scene.map) createMap(scene,L,outline);
  scene.layers.clearLayers();
  if (pins.length > 1) L.polyline(pins.map((stop) => stop.point),{
    color:"#235d9e",weight:4,dashArray:"7 7",opacity:.92,interactive:false
  }).addTo(scene.layers);
  const groups = new Map();
  scene.stops.forEach((stop,index) => {
    if (!stop.point) return;
    const key = stop.point.map((value) => value.toFixed(4)).join(",");
    const group = groups.get(key) || {point:stop.point,labels:[],numbers:[]};
    group.labels.push((index+1)+". "+stop.label);
    group.numbers.push(index+1);
    groups.set(key,group);
  });
  for (const group of groups.values()) {
    const text = group.labels.join(" · ");
    const icon = L.divIcon({
      className:"daily-route-pin",html:group.numbers.length > 3 ? group.numbers[0]+"+" : group.numbers.join("·"),
      iconSize:[28,28],iconAnchor:[14,14]
    });
    L.marker(group.point,{ icon,title:text,alt:text }).bindPopup(node("span","",text)).addTo(scene.layers);
  }
  scene.map.invalidateSize();
  scene.map.fitBounds(pins.map((stop) => stop.point),{ padding:[30,30],maxZoom:15,animate:false });
}

function renderRoute(scene) {
  const pins = scene.stops.filter((stop) => stop.point).length;
  const unresolved = scene.stops.filter((stop) => !stop.point && !stop.privateStop).length;
  scene.download.disabled = !pins;
  scene.status.textContent = "已定位 "+pins+" 個停靠點"+(unresolved ? "，另有 "+unresolved+" 個可補座標。" : "。")+
    (scene.mapFailed ? " 地圖元件暫時無法載入，仍可查看清單和下載。" : "");
  scene.rows.forEach((row,index) => {
    const stop = scene.stops[index];
    row.focus.hidden = !scene.map || !stop.point;
    row.meta.textContent = stop.privateStop ? "私人地點未標在地圖" : stop.point
      ? (stop.approximate ? "概略位置 · "+stop.approximate : stop.transport === "flight" ? "航班" : "")
      : "未有座標";
    row.meta.hidden = !row.meta.textContent;
    if (row.search) row.search.href = searchUrl(stop);
    if (row.directions) row.directions.href = directionsUrl(scene.stops[index-1],stop);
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
      if (entry.key === stop.key) { entry.point = point; entry.approximate = false; }
    }
    status.textContent = stored ? "已存到這台裝置的地圖。" : "這次已標到地圖，本機儲存暫不可用。";
    redraw();
  });
  details.append(toggle,form);
  return details;
}

export function suspendDailyRoute(content) {
  const scene = scenes.get(content);
  if (!scene) return;
  scene.cancelled = true;
  scene.map?.remove();
  scenes.delete(content);
}

export function showDailyRoute(content, data) {
  const stops = routeStops(data.items);
  const signature = JSON.stringify([data.key,data.headline,stops]);
  if (scenes.get(content)?.signature === signature) return;
  suspendDailyRoute(content);
  if (!stops.length) {
    content.textContent = "這天還沒有可用的地點。在行程的「地點」欄填入站名或景點後，就會出現在這裡。";
    return;
  }
  const saved = savedPoints();
  for (const stop of stops) {
    const stored = saved.get(data.key+"|"+stop.key);
    const point = Array.isArray(stored) && coordinates(stored.join(","));
    if (!stop.privateStop && point) {
      stop.point = point;
      stop.approximate = false;
    }
  }
  const status = node("p","daily-route-status");
  status.setAttribute("role","status");
  const mapNode = node("div","daily-route-map");
  mapNode.hidden = true;
  mapNode.setAttribute("aria-label","當天移動路線地圖");
  const download = button("下載 KML",() => downloadKml(data,stops));
  const tiles = node("button","","載入街道底圖（OpenStreetMap）");
  tiles.type = "button";
  tiles.hidden = true;
  const toolbar = node("div","daily-route-actions");
  toolbar.append(download,tiles);
  const scene = { status,mapNode,download,tiles,data,stops,signature };
  scenes.set(content,scene);
  let mapResources;
  const redraw = () => {
    renderRoute(scene);
    if (!stops.some((stop) => stop.point)) return;
    mapResources ||= Promise.all([loadLeaflet(),loadOutline()]);
    mapResources.then(([L,outline]) => {
      if (scene.cancelled) return;
      drawMap(scene,L,outline);
      renderRoute(scene);
    }).catch(() => { if (!scene.cancelled) { scene.mapFailed = true; renderRoute(scene); } });
  };
  const list = node("ol","daily-route-stops");
  scene.rows = stops.map((stop,index) => {
    const entry = node("li","daily-route-stop");
    const body = node("div");
    const meta = node("p","daily-route-stop-meta");
    const actions = node("div","daily-route-actions");
    const previous = stops[index-1];
    const search = stop.privateStop ? null : link("Google 地圖 ↗",searchUrl(stop));
    const directions = previous && !previous.privateStop && !stop.privateStop && stop.transport !== "flight"
      ? link(stop.transport === "walking" ? "從上站步行 ↗" : "從上站搭車 ↗",directionsUrl(previous,stop)) : null;
    const focus = button("地圖定位",() => {
      if (!scene.map || !stop.point) return;
      mapNode.scrollIntoView({ block:"nearest" });
      scene.map.setView(stop.point,15);
    });
    if (search) actions.append(search);
    if (directions) actions.append(directions);
    actions.append(focus);
    body.append(node("strong","",stop.label),meta,actions);
    if (!stop.privateStop && (!stop.point || stop.approximate)) body.append(coordinateForm(scene,stop,redraw));
    entry.append(node("span","daily-route-number",String(index+1)),body);
    list.append(entry);
    return { search,directions,focus,meta };
  });
  content.replaceChildren(status,
    node("p","daily-route-description","連線顯示已定位地點的造訪順序。各段導航可查看實際交通。"),mapNode,toolbar,list);
  redraw();
}
