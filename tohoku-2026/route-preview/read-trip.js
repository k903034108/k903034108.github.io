function deadline(promise,ms) {
  let timer;
  return Promise.race([promise,new Promise((_,reject) => {
    timer = setTimeout(() => reject(new Error("timeout")),ms);
  })]).finally(() => clearTimeout(timer));
}

const extract = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(),id:doc.id }));
const asMeta = (snapshot) => new Map(extract(snapshot).map((doc) => [doc.id,doc]));

function publicQueries(sdk,f,name) {
  const app = sdk.initializeApp(window.TRIP_FIREBASE_CONFIG,name);
  const db = f.getFirestore(app);
  const board = window.TRIP_BOARD_ID;
  return [
    f.query(f.collection(db,"boards",board,"itineraryItems"),f.where(f.documentId(),"!=","sync-test-device-v1")),
    f.collection(db,"boards",board,"dayMeta")
  ];
}

export async function readPublicTrip() {
  await import("../firebase-config.js");
  const firebase = "https://www.gstatic.com/firebasejs/12.15.0/";
  const [sdk,f] = await Promise.all([
    import(firebase+"firebase-app.js"),
    import(firebase+"firebase-firestore-lite.js")
  ]);
  // No Auth, write operations, snapshot listener, or local-draft migration.
  const [itinerary,dayMeta] = publicQueries(sdk,f,"snow-trip-read-only-preview");
  const [itineraryResult,metaResult] = await Promise.allSettled([
    deadline(f.getDocs(itinerary),12000),
    deadline(f.getDocs(dayMeta),12000)
  ]);
  if (itineraryResult.status !== "fulfilled") throw itineraryResult.reason;
  return {
    items:extract(itineraryResult.value),
    meta:metaResult.status === "fulfilled" ? asMeta(metaResult.value) : new Map()
  };
}

export async function watchPublicTrip(onData,onError,signal) {
  await import("../firebase-config.js");
  const firebase = "https://www.gstatic.com/firebasejs/12.15.0/";
  const [sdk,f] = await Promise.all([import(firebase+"firebase-app.js"),import(firebase+"firebase-firestore.js")]);
  if (signal?.aborted) return;
  // Read-only public listeners, with no Auth, writes, or persistent cache.
  const [itinerary,dayMeta] = publicQueries(sdk,f,"snow-trip-live-read-only-preview");
  let items, meta, previousSignature;
  const emit = () => {
    if (!items || !meta || signal?.aborted) return;
    const signature = JSON.stringify([items,[...meta]]);
    if (signature === previousSignature) return;
    previousSignature = signature;
    onData({items,meta});
  };
  const hasServerItems = (snapshot) => !snapshot.metadata.fromCache;
  const stopItems = f.onSnapshot(itinerary,{includeMetadataChanges:true},(snapshot) => {
    if (!hasServerItems(snapshot)) return;
    items = extract(snapshot);
    emit();
  },onError);
  const stopMeta = f.onSnapshot(dayMeta,{includeMetadataChanges:true},(snapshot) => {
    if (!hasServerItems(snapshot)) return;
    meta = asMeta(snapshot);
    emit();
  },() => { meta ||= new Map(); emit(); });
  signal?.addEventListener("abort",() => { stopItems(); stopMeta(); },{once:true});
}
