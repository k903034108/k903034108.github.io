import { plannedMapStagesFor } from "./route-model.js";

const scenes = new WeakMap();

function createFrame(content) {
  const frame = document.createElement("iframe");
  frame.src = new URL("./?embedded=1&v=20261201",import.meta.url).href;
  frame.title = "當天停靠點與搭車地圖";
  frame.style.cssText = "display:block;width:100%;border:0";
  frame.height = "240";
  const scene = { frame, payload:null, ready:false, open:false };
  function send() {
    if (scene.ready && scene.open && scene.payload) {
      frame.contentWindow?.postMessage({type:"snow-trip:route-day",...scene.payload},location.origin);
    }
  }
  scene.send = send;
  window.addEventListener("message",(event) => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === "snow-trip:route-ready") {
      scene.ready = true;
      send();
    }
    if (event.data?.type === "snow-trip:route-height" && Number.isFinite(event.data.height)) {
      frame.height = String(Math.max(160,Math.min(7500,Math.ceil(event.data.height))));
    }
  });
  content.replaceChildren(frame);
  return scene;
}

export function showDailyRoute(content,{key,headline,items}) {
  let scene = scenes.get(content);
  if (!scene) {
    scene = createFrame(content);
    scenes.set(content,scene);
  }
  scene.open = true;
  scene.payload = {
    key,headline,
    items:items.map((item,i) => {
      const {title,kind,location,navigationUrl,officialUrl} = item;
      return {title,kind,location,navigationUrl,officialUrl,routeStages:plannedMapStagesFor(item,items[i-1],items[i+1])};
    })
  };
  scene.send();
}

// Keep the same map alive while visitors switch dates or close the panel.
export function suspendDailyRoute(content) {
  const scene = scenes.get(content);
  if (!scene) return;
  scene.open = false;
  if (scene.ready) {
    scene.frame.contentWindow?.postMessage({type:"snow-trip:route-hidden"},location.origin);
  }
}
