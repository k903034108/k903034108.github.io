export const maxWalkingLookups = 12;
export const walkKey = (walk) => JSON.stringify([walk.from,walk.to]);

export function walkingJobs(legs) {
  return [...new Map(legs.flatMap((leg) => leg.walk ? [[walkKey(leg.walk),leg.walk]] : [])).values()];
}

export async function computeWalkingPath(maps,{from,to}) {
  const {Route} = await maps.importLibrary("routes");
  const {routes} = await Route.computeRoutes({
    origin:{lat:from[0],lng:from[1]},
    destination:{lat:to[0],lng:to[1]},
    travelMode:"WALKING",
    fields:["path"]
  });
  const path = routes?.[0]?.path?.map((point) => [
    typeof point.lng === "function" ? point.lng() : point.lng,
    typeof point.lat === "function" ? point.lat() : point.lat
  ]);
  return path?.length > 1 && path.every(([lng,lat]) =>
    Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90) ? path : null;
}

export async function timedWalkingPath(maps,walk) {
  let timer;
  try {
    return await Promise.race([
      computeWalkingPath(maps,walk),
      new Promise((_,reject) => { timer = setTimeout(() => reject(new Error("walking timeout")),14000); })
    ]);
  } finally { clearTimeout(timer); }
}
