import { baseDays, buildScene, itemsForPreview, itineraryOverview } from "./route-model.js";
import { watchPublicTrip } from "./read-trip.js";
import { parsedMapPin } from "./official-points.js";
import { timedWalkingPath, maxWalkingLookups, walkKey, walkingJobs } from "./walking.js";
import { makeRouteKml } from "../day-route.js";

const el = (id) => document.getElementById(id);
const output = (id,text) => { el(id).textContent = text; };
const make = (tag,text = "",className = "") => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
};
const dateMenu = el("day");
const googleForm = el("googleForm");
const keyInput = el("demoKey");
const mapDiv = el("map");
const $status = el("mapStatus");
const useDemoMap = location.hostname === "127.0.0.1" &&
  /^\/route-preview\/(?:index\.html)?$/.test(location.pathname);
let days = [], cloudItems = [], metaByDay = new Map(), rails = [], buses = [], otherPaths = [];
let scene, map, maps, mapObjects = [], authRejected = false, mapRequested = false;
let loadPromise;
let publicMapLoading;
let activeDay = null;
let routeVisible = true;
let routeAssetsReady = false;
let walkingBusy = false;
const newWalkingState = () => ({paths:new Map(),attempted:new Set(),pending:false,blocked:false});
let walkingState = newWalkingState();
const corrections = new Map();
const correctionKey = (stop) => activeDay.key+"|"+stop.key;
const correction = (stop) => corrections.get(correctionKey(stop));

function setActiveDay(day) {
  if (activeDay?.key !== day.key) walkingState = newWalkingState();
  activeDay = day;
}

function routeStatus(message) {
  $status.hidden = !message;
  $status.textContent = message;
}

function httpsLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

function mapsUrl(action,params) {
  const url = new URL(action === "@" ? action : action+"/","https://www.google.com/maps/");
  url.search = new URLSearchParams({api:"1",...params});
  return url.href;
}

function externalLink(label,url) {
  const link = make("a",label,"map-link leg-meta");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function schematicsToShow() {
  return [...scene.legs,...scene.overview].flatMap((leg) => leg.schematic && !(leg.walk && walkingState.paths.has(walkKey(leg.walk)))
    ? [leg.schematic] : []);
}

function renderLists() {
  el("stops").replaceChildren(...scene.stops.map((stop,i) => {
    const row = make("li");
    const info = make("div");
    const point = correction(stop) || stop.point;
    info.append(make("strong",stop.label));
    if (stop.privateStop) {
      info.append(make("p","私人地點不會送往地圖。","leg-meta"));
    } else if (stop.pointSource) {
      const source = make("a",stop.pointSource.label,"leg-meta");
      source.href = stop.pointSource.url;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      info.append(source);
    } else if (!point || (stop.approximate && !correction(stop))) {
      info.append(make("p",point ? "概略位置："+stop.approximate : "尚無座標，先保留在清單。","leg-meta"));
      const details = make("details");
      details.append(make("summary","在本次預覽補座標","leg-meta"));
      const form = make("form");
      const input = make("input");
      input.required = true;
      input.placeholder = "座標或完整 Google 地圖地標網址";
      input.setAttribute("aria-label","緯度經度或完整 Google 地圖地標網址");
      const submit = make("button","標到地圖");
      submit.type = "submit";
      form.append(input,submit);
      form.addEventListener("submit",(event) => {
        event.preventDefault();
        const pair = input.value.trim().split(/[,，]/).map((value) => value.trim());
        const value = parsedMapPin(input.value) || (pair.length === 2 &&
          pair.every((entry) => /^-?\d+(?:\.\d+)?$/.test(entry)) ? pair.map(Number) : null);
        if (!value || !value.every(Number.isFinite) || Math.abs(value[0]) > 90 || Math.abs(value[1]) > 180) {
          input.setCustomValidity("請輸入有效的緯度、經度，或含有明確地標座標的完整 Google Maps 網址。");
          input.reportValidity();
          return;
        }
        corrections.set(correctionKey(stop),value);
        renderDay();
      });
      input.addEventListener("input",() => input.setCustomValidity(""));
      details.append(form);
      info.append(details);
    }
    if (point && !stop.privateStop && !stop.overviewBarrier) {
      info.append(externalLink("在 Google 地圖查看",mapsUrl("search",{query:point.join(",")})));
    }
    row.append(make("span",String(i+1),"pin"),info);
    return row;
  }));
  if (!scene.stops.length) el("stops").append(make("li","這天還沒有可顯示的停靠點。"));
  el("legs").replaceChildren(...[...scene.legs,...scene.transfers,...scene.overview].map((leg) => {
    const row = make("li");
    row.append(make("strong",leg.mode+" · "+leg.title));
    const description = leg.walk && walkingState.paths.has(walkKey(leg.walk))
      ? (leg.listedTransfer ? "依行程備註 · Google 站間步行參考，非地下通道導航" : "已顯示 Google 步行路線")
      : leg.matched?.route.name ? leg.matched.route.name+" · "+leg.status
      : !useDemoMap && leg.walk && !leg.schematic ? "可在 Google 地圖查詢步行路線" : leg.status;
    row.append(make("p",description,"leg-meta"));
    if (leg.suggested) row.append(make("p","官方步行選項，非原行程指定的交通方式。","leg-meta"));
    if (leg.matched?.route.notes) row.append(make("p",leg.matched.route.notes,"leg-meta"));
    if (leg.from && leg.to && leg.title && !leg.title.includes(leg.from)) {
      row.append(make("p",leg.from+" → "+leg.to,"leg-meta"));
    }
    const href = httpsLink(leg.reference);
    if (href) {
      const ref = make("a",leg.mode === "巴士" ? "巴士官方路線與時刻" : "查看官方交通資料","leg-meta");
      ref.href = href;
      ref.target = "_blank";
      ref.rel = "noopener noreferrer";
      row.append(ref);
    }
    if (leg.walk) {
      row.append(externalLink("Google 步行導航",mapsUrl("dir",{
        origin:leg.walk.from.join(","),destination:leg.walk.to.join(","),travelmode:"walking"
      })));
    }
    return row;
  }));
  if (!scene.legs.length && !scene.overview.length) el("legs").append(make("li","沒有兩個相鄰且已定位的公開停靠點可連線。"));
}

function renderMapActions(stops) {
  const toolbar = el("mapActions");
  toolbar.replaceChildren();
  const publicStops = stops.filter((stop) => !stop.overviewBarrier);
  if (!publicStops.length) return;
  const point = publicStops[0].point;
  toolbar.append(externalLink("Google 地圖・大眾運輸",mapsUrl("@",{
    map_action:"map",center:point.join(","),zoom:"14",layer:"transit"
  })));
  const download = make("button","下載 KML");
  download.type = "button";
  download.addEventListener("click",() => {
    const kml = makeRouteKml({key:activeDay.key,headline:activeDay.label},publicStops);
    const url = URL.createObjectURL(new Blob([kml],{type:"application/vnd.google-earth.kml+xml"}));
    const link = make("a");
    link.href = url;
    link.download = "snow-trip-"+activeDay.key+".kml";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  });
  toolbar.append(download);
  if (!useDemoMap) {
    toolbar.append(externalLink("回報底圖問題","https://www.openstreetmap.org/fixthemap"));
  }
}

function updateDay() {
  const day = days.find(({key}) => key === dateMenu.value);
  if (!day) return;
  const details = metaByDay.get(day.key);
  setActiveDay({
    key:day.key,
    label:day.date+"（週"+day.day+"）· "+(details?.dayTitle || day.title),
    items:itemsForPreview(days,cloudItems,day.key)
  });
  renderDay();
}

function renderDay() {
  if (!activeDay) return;
  scene = buildScene(activeDay.items,rails,buses,otherPaths);
  scene.overview = itineraryOverview(scene.stops,scene.legs,correction);
  const activeJobs = new Set(walkingJobs(scene.legs).map(walkKey));
  for (const key of walkingState.paths.keys()) {
    if (!activeJobs.has(key)) walkingState.paths.delete(key);
  }
  const placed = scene.stops.filter((stop) => !stop.privateStop && (correction(stop) || stop.point));
  renderMapActions(placed.map((stop) => ({...stop,point:correction(stop) || stop.point})));
  const listedOnly = scene.stops.length-placed.length;
  const railCount = scene.legs.filter((leg) => leg.matched && leg.mode === "鐵路").length;
  const busCount = scene.legs.filter((leg) => leg.matched && leg.mode === "巴士").length;
  const busWithoutShape = scene.legs.filter((leg) => !leg.matched && !leg.schematic && leg.mode === "巴士").length;
  const walkCount = walkingState.paths.size;
  const staticWalkCount = scene.legs.filter((leg) => leg.matched && leg.mode === "步行").length;
  const ropeCount = scene.legs.filter((leg) => leg.matched && leg.mode === "纜車").length;
  const schematics = schematicsToShow();
  const flights = schematics.filter(({flight}) => flight).length;
  const overview = scene.overview.length;
  const straight = schematics.length-flights-overview;
  output("mapHeading",activeDay.label);
  output("mapSummary",placed.length+" 個地圖停靠點 · "+railCount+" 段鐵路線形" +
    (busCount ? " · "+busCount+" 段巴士線形" : "") +
    (ropeCount ? " · "+ropeCount+" 段纜車" : "") +
    (walkCount ? " · "+walkCount+" 段 Google 步行" : "") +
    (staticWalkCount ? " · "+staticWalkCount+" 段開放資料步行" : "") +
    (scene.transfers.length ? " · "+scene.transfers.length+" 段轉乘銜接" : "") +
    (flights ? " · "+flights+" 段航班示意" : "") +
    (straight ? " · "+straight+" 段直線示意" : "") +
    (overview ? " · "+overview+" 段停靠順序" : "") +
    (busWithoutShape ? " · "+busWithoutShape+" 段巴士暫無線形" : "") +
    (listedOnly ? " · "+listedOnly+" 個僅列於清單" : ""));
  renderLists();
  updateDisplayedMap();
}

function drawGoogleMap() {
  const placed = scene.stops.map((stop,index) => ({
    ...stop, index, point:correction(stop) || stop.point
  })).filter((stop) => !stop.privateStop && stop.point);
  const matched = [...scene.legs,...scene.transfers].flatMap((leg) => leg.matched ? [{...leg.matched,mode:leg.mode}] : []);
  const walkPaths = [...walkingState.paths.values()];
  const schematics = schematicsToShow();
  for (const object of mapObjects) object.setMap(null);
  mapObjects = [];
  if (!placed.length && !matched.length && !schematics.length && !walkPaths.length) {
    mapDiv.hidden = true;
    el("mapOsmCredit").hidden = true;
    el("legend").hidden = true;
    routeStatus("這天還沒有可定位的停靠點。有座標的話，可以在清單補上，不會修改行程。");
    return;
  }
  mapDiv.hidden = false;
  el("mapOsmCredit").hidden = !matched.some(({route}) => route.osmCredit);
  if (!map) map = new maps.Map(mapDiv,{
    center:{lat:38.26,lng:140.88},zoom:8,gestureHandling:"cooperative",mapTypeControl:false,
    streetViewControl:false,fullscreenControl:false,clickableIcons:false
  });
  const bounds = new maps.LatLngBounds();
  const group = new Map();
  for (const stop of placed) {
    const id = stop.point.map((value) => value.toFixed(5)).join(",");
    if (!group.has(id)) group.set(id,[]);
    group.get(id).push(stop);
  }
  for (const samePoint of group.values()) {
    const [{point:[lat,lng]}] = samePoint;
    const position = {lat,lng};
    const label = samePoint.map(({index}) => String(index+1)).join("·");
    const title = samePoint.map(({index,label}) => String(index+1)+" "+label).join(" / ");
    bounds.extend(position);
    mapObjects.push(new maps.Marker({
      map,position,title,
      label:{text:label.length > 8 ? String(samePoint[0].index+1)+"+" : label,color:"#fff",fontWeight:"700"},
      icon:{path:maps.SymbolPath.CIRCLE,scale:label.length > 4 ? 17 : 13,fillColor:"#133c65",fillOpacity:1,strokeColor:"#fff",strokeWeight:2}
    }));
  }
  for (const {flight,overview,path:coordinates} of schematics) {
    const path = coordinates.map(([lng,lat]) => ({lat,lng}));
    path.forEach((point) => bounds.extend(point));
    const strokeColor = flight ? "#964271" : overview ? "#54667a" : "#77818e";
    mapObjects.push(new maps.Polyline({map,path,strokeOpacity:0,geodesic:false,zIndex:0,clickable:false,
      icons:[{icon:{path:"M 0,-2 0,2",strokeColor,strokeOpacity:.9,strokeWeight:3,scale:2},repeat:"16px"}]}));
  }
  for (const {route,reversed,mode} of matched) {
    const paths = reversed ? [...route.paths].reverse().map((path) => [...path].reverse()) : route.paths;
    for (const coordinates of paths) {
      const path = coordinates.map(([lng,lat]) => ({lat,lng}));
      path.forEach((point) => bounds.extend(point));
      const strokeColor = ({巴士:"#b65000",步行:"#007963",纜車:"#6844a3",轉乘:"#52637a"})[mode] || "#1465bf";
      const reference = mode === "步行" || mode === "轉乘" || (mode === "巴士" && route.reference);
      mapObjects.push(new maps.Polyline({map,path,strokeColor,strokeOpacity:reference ? 0 : .86,
        strokeWeight:5,clickable:false,
        ...(reference ? {icons:[{icon:{path:"M 0,-2 0,2",strokeColor,strokeOpacity:1,strokeWeight:4,scale:2},repeat:"15px"}]} : {})}));
    }
  }
  for (const coordinates of walkPaths) {
    const path = coordinates.map(([lng,lat]) => ({lat,lng}));
    path.forEach((point) => bounds.extend(point));
    mapObjects.push(new maps.Polyline({map,path,strokeOpacity:0,clickable:false,
      icons:[{icon:{path:"M 0,-1 0,1",strokeColor:"#007963",strokeOpacity:1,strokeWeight:4,scale:2},repeat:"12px"}]}));
  }
  const hasRoutes = Boolean(matched.length || walkPaths.length || schematics.length);
  if (!hasRoutes && group.size === 1) {
    const [{point:[lat,lng]}] = placed;
    map.setCenter({lat,lng});
    map.setZoom(15);
  } else map.fitBounds(bounds,48);
  el("railLegend").hidden = !matched.some((leg) => leg.mode === "鐵路");
  el("busLegend").hidden = !matched.some((leg) => leg.mode === "巴士" && !leg.route.reference);
  el("busReferenceLegend").hidden = !matched.some((leg) => leg.mode === "巴士" && leg.route.reference);
  el("ropeLegend").hidden = !matched.some((leg) => leg.mode === "纜車");
  el("transferLegend").hidden = !matched.some((leg) => leg.mode === "轉乘");
  el("straightLegend").hidden = !schematics.some(({flight,overview}) => !flight && !overview);
  el("flightLegend").hidden = !schematics.some(({flight}) => flight);
  el("overviewLegend").hidden = !scene.overview.length;
  el("walkLegend").hidden = !walkPaths.length && !matched.some((leg) => leg.mode === "步行");
  el("walkWarning").hidden = !walkPaths.length;
  el("legend").hidden = !hasRoutes;
  routeStatus(hasRoutes ? "" : "已標出可定位的停靠點。這天沒有兩端可定位的移動路線。");
}

function renderWalkingStatus() {
  const jobs = walkingJobs(scene.legs);
  const show = useDemoMap && jobs.length > 0 && mapRequested;
  el("walkTools").hidden = !show;
  el("walkWarning").hidden = !walkingState.paths.size;
  if (!show) return;
  const count = walkingState.paths.size;
  const progress = "已顯示 "+count+"／"+jobs.length+" 段步行";
  const pending = hasWalkingJob(walkingState,jobs) || walkingState.pending;
  const message = !maps || authRejected ? "使用免費 Demo Key 開啟地圖後，會自動查詢步行路線。"
    : walkingState.blocked ? progress+"。Google 暫時無法查詢其餘步行路線，可能是權限、連線或每日額度。"
    : pending ? "正在載入 Google 步行路線，先顯示直線示意。 "+progress+"。"
    : progress+(count === jobs.length ? "。" : "。未取得的路段仍可在下方清單查看。");
  output("walkStatus",message);
}

function hasWalkingJob(state,jobs) {
  return !state.blocked && state.attempted.size < maxWalkingLookups
    && jobs.some((walk) => !state.attempted.has(walkKey(walk)));
}

const mapCanShow = () => routeVisible && mapRequested && maps && scene && !authRejected;

function updateDisplayedMap() {
  if (!scene) return;
  renderWalkingStatus();
  if (!mapCanShow()) return;
  drawGoogleMap();
  void loadWalking();
}

async function loadWalking() {
  if (!useDemoMap || !routeAssetsReady || walkingBusy || !mapCanShow()) return;
  const request = walkingState;
  if (!hasWalkingJob(request,walkingJobs(scene.legs))) return;
  walkingBusy = true;
  request.pending = true;
  renderWalkingStatus();
  try {
    while (walkingState === request && mapCanShow()) {
      const jobs = walkingJobs(scene.legs);
      if (!hasWalkingJob(request,jobs)) break;
      const walk = jobs.find((job) => !request.attempted.has(walkKey(job)));
      const key = walkKey(walk);
      request.attempted.add(key);
      try {
        const path = await timedWalkingPath(maps,walk);
        if (walkingState !== request) break;
        if (path && walkingJobs(scene.legs).some((job) => walkKey(job) === key)) {
          request.paths.set(key,path);
        }
      } catch (error) {
        // A single unavailable pedestrian leg must not prevent the rest
        // of the day from appearing. Only shared authorization/quota stops the queue.
        if (/permission.denied|request.denied|resource.exhausted|over.query.limit|unauthenticated|quota/i.test(
          String(error?.code || "")+" "+String(error?.message || ""))) {
          request.blocked = true;
          break;
        }
      }
    }
  } finally {
    request.pending = false;
    walkingBusy = false;
    // If the user changed days during a request, this only renders the
    // current day's paths and lets its queue run whenever the map is visible.
    renderDay();
  }
}

function openKeyForm(message) {
  googleForm.hidden = false;
  routeStatus(message);
}

function loadGoogle(key) {
  if (maps) return Promise.resolve(maps);
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve,reject) => {
    const callback = "__snowTripDemoMapReady";
    const script = document.createElement("script");
    let finished = false;
    const done = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      delete window[callback];
      if (error) { script.remove(); reject(error); }
      else resolve(window.google.maps);
    };
    window.gm_authFailure = () => {
      authRejected = true;
      mapDiv.hidden = true;
      el("mapOsmCredit").hidden = true;
      el("legend").hidden = true;
      openKeyForm("Google 拒絕了金鑰，可能無效或已達今日限額。請重新整理再試；停靠點清單仍可使用。");
      done(new Error("auth"));
    };
    const timer = setTimeout(() => done(new Error("timeout")),17000);
    window[callback] = () => done();
    const params = new URLSearchParams({key,callback,language:"zh-TW",loading:"async",v:"weekly"});
    script.src = "https://maps.googleapis.com/maps/api/js?"+params;
    script.referrerPolicy = "strict-origin";
    script.async = true;
    script.onerror = () => done(new Error("network"));
    document.head.append(script);
  }).finally(() => { loadPromise = undefined; });
  return loadPromise;
}

function requestMap(shouldFocus) {
  mapRequested = true;
  if (authRejected) return;
  if (!maps) {
    if (!useDemoMap) {
      if (publicMapLoading) return;
      routeStatus("正在開啟免金鑰地圖…");
      publicMapLoading = import("./public-map.js?v=20261201").then(({loadPublicMap}) => loadPublicMap())
        .then((provider) => { maps = provider; updateDisplayedMap(); })
        .catch(() => {
          routeStatus("底圖暫時無法載入，仍可查看下方停靠點或用 Google 地圖開啟。");
          const retry = make("button","重新載入底圖");
          retry.type = "button";
          retry.addEventListener("click",() => requestMap(false));
          $status.append(" ",retry);
        }).finally(() => { publicMapLoading = null; });
      return;
    }
    openKeyForm("第一次請輸入 Google Demo Key。啟用後會一起載入停靠點、交通線和可查詢的步行段。");
    renderWalkingStatus();
    if (shouldFocus) keyInput.focus();
    return;
  }
  updateDisplayedMap();
}

dateMenu.addEventListener("change",updateDay);
el("showMap").addEventListener("click",() => requestMap(true));
googleForm.addEventListener("submit",async (event) => {
  event.preventDefault();
  if (!useDemoMap || authRejected) return;
  const key = keyInput.value.trim();
  if (!/^AIza[\w-]{25,100}$/.test(key)) {
    routeStatus("這個格式不像 Google Maps 金鑰。請貼上完整的 Demo Key，不要加引號。");
    return;
  }
  keyInput.value = "";
  el("enableKey").disabled = true;
  routeStatus("正在開啟 Google 地圖…");
  try {
    maps = await loadGoogle(key);
    if (authRejected) return;
    googleForm.hidden = true;
    updateDisplayedMap();
  } catch {
    if (!authRejected) openKeyForm("無法載入 Google 地圖。請確認網路後再試。停靠點清單仍可使用。");
  } finally { el("enableKey").disabled = false; }
});

async function readRails() {
  const response = await fetch(new URL("./rail-paths.json",import.meta.url));
  if (!response.ok) throw new Error("rail");
  return response.json();
}

async function readPaths(file) {
  const response = await fetch(new URL(file,import.meta.url));
  return response.ok ? response.json() : {routes:[]};
}

function renderPathSource(source) {
  const container = el("busSource");
  if (!source?.url || !source?.name) return;
  const ref = make("a",source.name);
  ref.href = source.url;
  ref.target = "_blank";
  ref.rel = "noopener noreferrer";
  container.append(" 路線資料：",ref,source.license ? "（"+source.license+"）" : "。");
  if (source.licenseUrl) {
    const license = make("a","授權");
    license.href = source.licenseUrl;
    license.target = "_blank";
    license.rel = "noopener noreferrer";
    container.append(" ",license);
  }
  if (source.gtfsUrl) {
    const stops = make("a","業者公開停靠站資料");
    stops.href = source.gtfsUrl;
    stops.target = "_blank";
    stops.rel = "noopener noreferrer";
    container.append(" · ",stops);
  }
  if (source.fixUrl) {
    const fix = make("a","回報地圖錯誤");
    fix.href = source.fixUrl;
    fix.target = "_blank";
    fix.rel = "noopener noreferrer";
    container.append(" · ",fix);
  }
}

function loadRoutePaths() {
  const files = [["./bus-paths.json","巴士"],["./zao-bus-paths.json","巴士"],
    ["./tazawa-bus-paths.json","巴士"],["./other-bus-paths.json","巴士"],
    ["./sendai-walk-paths.json","步行"],["./city-walk-paths.json","步行"],
    ["./zao-ropeway-paths.json","纜車"]];
  return Promise.allSettled(files.map(([file]) => readPaths(file))).then((results) => {
    const loaded = results.flatMap((result,i) => result.status === "fulfilled" ? [{...result.value,mode:files[i][1]}] : []);
    const all = loaded.flatMap(({routes,source,mode}) => (routes || []).map((route) => ({
      ...route,mode,osmCredit:/ODbL/i.test(source?.license || "")
    })));
    buses = all.filter((route) => route.mode === "巴士");
    otherPaths = all.filter((route) => route.mode !== "巴士");
    loaded.forEach(({source}) => renderPathSource(source));
    routeAssetsReady = true;
    renderDay();
  });
}

async function initialize() {
  // Existing base content is imported without running legacy application boot.
  window.__TOHOKU_V2__ = true;
  await import("../app.js");
  days = baseDays(window.TRIP_DATA.itinerary);
  void loadRoutePaths();
  readRails().then((result) => { rails = result.routes; renderDay(); }).catch(() =>
    output("railDataNotice","鐵路線形暫時無法載入，有座標的路段會先用直線示意。"));
  const requestedDate = new URLSearchParams(location.search).get("date");
  const renderDates = (selected) => {
    dateMenu.replaceChildren(...days.map((day) => {
      const detail = metaByDay.get(day.key);
      const option = make("option",day.date+"（週"+day.day+"） · "+(detail?.daytime || detail?.title || day.city));
      option.value = day.key;
      return option;
    }));
    dateMenu.value = days.some((day) => day.key === selected) ? selected : days[0]?.key;
    dateMenu.disabled = el("showMap").disabled = !days.length;
    updateDay();
  };
  renderDates(requestedDate);
  const controller = new AbortController();
  window.addEventListener("pagehide",(event) => { if (!event.persisted) controller.abort(); });
  let loaded = false;
  const disconnected = () => {
    if (!controller.signal.aborted) output("dataStatus",loaded
      ? "暫時無法即時同步，保留最後一次讀到的行程。"
      : "目前讀不到雲端，以下是網站內建行程，可能不是你們最新版本。");
  };
  watchPublicTrip(({items,meta}) => {
    loaded = true;
    cloudItems = items;
    metaByDay = meta;
    output("dataStatus","已連線，唯讀同步雲端行程。請在原網站編輯。");
    renderDates(dateMenu.value);
  },disconnected,controller.signal).catch(disconnected);
}

function initializeEmbedded() {
  routeVisible = false;
  document.body.classList.add("embedded");
  const main = document.querySelector("main");
  const lists = document.querySelector(".lists");
  const details = make("details","","embedded-details");
  details.append(make("summary","查看停靠順序與搭車紀錄"));
  lists.before(details);
  details.append(lists);
  const send = (type,data = {}) => parent.postMessage({type,...data},location.origin);
  let lastHeight = 0;
  new ResizeObserver(() => {
    const height = main.offsetHeight + 4;
    if (height !== lastHeight) {
      lastHeight = height;
      send("snow-trip:route-height",{height});
    }
  }).observe(main);

  let signature;
  window.addEventListener("message",(event) => {
    if (event.origin !== location.origin || event.source !== parent) return;
    const day = event.data;
    if (day?.type === "snow-trip:route-hidden") {
      routeVisible = false;
      return;
    }
    if (day?.type !== "snow-trip:route-day" || !/^\d{4}-\d{2}-\d{2}$/.test(day.key) || !Array.isArray(day.items)) return;
    const wasVisible = routeVisible;
    routeVisible = true;
    const version = JSON.stringify([day.key,day.headline,day.items]);
    if (version === signature) {
      if (!wasVisible) updateDisplayedMap();
      return;
    }
    signature = version;
    const [,month,date] = day.key.split("-");
    setActiveDay({key:day.key,label:Number(month)+"/"+Number(date)+" · "+(day.headline || "全天路線"),items:day.items});
    renderDay();
    if (!mapRequested) requestMap(false);
  });
  readRails().then((result) => { rails = result.routes; renderDay(); }).catch(() => {
    output("railDataNotice","鐵路線形資料暫時無法載入，仍可查看停靠點。");
  });
  void loadRoutePaths();
  send("snow-trip:route-ready");
}

const embedded = parent !== window && new URLSearchParams(location.search).get("embedded") === "1";
if (embedded) initializeEmbedded();
else initialize().catch(() => output("dataStatus","預覽無法初始化。請用本機 HTTP 測試連結開啟，再重新整理。"));
