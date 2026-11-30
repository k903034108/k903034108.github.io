const leaflet = "https://unpkg.com/leaflet@1.9.4/dist/";
let loading;

function include(tag,url,integrity) {
  return new Promise((resolve,reject) => {
    const element = document.createElement(tag);
    element.integrity = integrity;
    element.crossOrigin = "anonymous";
    if (tag === "link") {
      element.rel = "stylesheet";
      element.href = url;
    } else element.src = url;
    const done = (error) => {
      clearTimeout(timer);
      element.onload = element.onerror = null;
      if (error) {
        element.remove();
        reject(error);
      } else resolve();
    };
    const timer = setTimeout(() => done(new Error("Leaflet load timeout")),12000);
    element.onload = () => done();
    element.onerror = () => done(new Error("Leaflet asset unavailable"));
    document.head.append(element);
  });
}

function adapter(L) {
  const coords = ({lat,lng}) => [lat,lng];
  class Map {
    constructor(container,{center,zoom}) {
      this.map = L.map(container,{scrollWheelZoom:false,zoomControl:true,zoomAnimation:false});
      this.map.attributionControl.setPrefix(false);
      this.map.setView(coords(center),zoom);
      this.tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
        maxZoom:19,
        referrerPolicy:"strict-origin-when-cross-origin",
        attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
      });
    }
    showTiles() {
      if (!this.map.hasLayer(this.tiles)) this.tiles.addTo(this.map);
    }
    fitBounds(bounds,padding) {
      if (!bounds.bounds.isValid()) return;
      this.map.invalidateSize({pan:false});
      const pixels = Math.min(32,padding);
      this.map.fitBounds(bounds.bounds,{maxZoom:16,padding:[pixels,pixels],animate:false});
      this.showTiles();
    }
    setCenter(point) {
      this.map.invalidateSize({pan:false});
      this.map.panTo(coords(point),{animate:false});
    }
    setZoom(zoom) { this.map.setZoom(zoom,{animate:false}); this.showTiles(); }
  }
  class LatLngBounds {
    constructor() { this.bounds = L.latLngBounds([]); }
    extend(point) { this.bounds.extend(coords(point)); }
  }
  class Layer {
    setMap(map) {
      this.layer.remove();
      if (map) this.layer.addTo(map.map);
    }
  }
  class Marker extends Layer {
    constructor({map,position,title,label}) {
      super();
      const badge = document.createElement("span");
      badge.textContent = label.text;
      const width = Math.max(28,12+label.text.length*7);
      this.layer = L.marker(coords(position),{title,alt:title,
        icon:L.divIcon({html:badge,className:"open-map-marker",iconSize:[width,28],iconAnchor:[width/2,14]})});
      const popup = document.createElement("div");
      popup.append(document.createTextNode(title));
      this.layer.bindPopup(popup);
      this.setMap(map);
    }
  }
  class Polyline extends Layer {
    constructor({map,path,strokeColor,strokeOpacity,strokeWeight,icons}) {
      super();
      const dashed = icons?.[0]?.icon;
      this.layer = L.polyline(path.map(coords),{interactive:false,
        color:dashed?.strokeColor || strokeColor,
        opacity:dashed?.strokeOpacity ?? strokeOpacity,
        weight:dashed?.strokeWeight ?? strokeWeight,
        ...(dashed ? {dashArray:"6 7"} : {})
      });
      this.setMap(map);
    }
  }
  return { Map,LatLngBounds,Marker,Polyline,SymbolPath:{CIRCLE:"circle"} };
}

export function loadPublicMap() {
  loading ||= Promise.all([
    include("link",leaflet+"leaflet.css","sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="),
    include("script",leaflet+"leaflet.js","sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=")
  ]).then(() => adapter(window.L)).catch((error) => { loading = null; throw error; });
  return loading;
}
