// 분석 기록을 이 브라우저 안(IndexedDB)에 저장한다. 서버로 보내지 않는다.
const DB = 'swingscan', VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const rq = indexedDB.open(DB, VER);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('data')) db.createObjectStore('data', { keyPath: 'id' });
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return dbp;
}
const wrap = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });

export async function saveSession(meta, data) {
  const db = await open();
  const tx = db.transaction(['meta', 'data'], 'readwrite');
  tx.objectStore('meta').put(meta);
  tx.objectStore('data').put({ id: meta.id, ...data });
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}
export async function listSessions() {
  const db = await open();
  const all = await wrap(db.transaction('meta').objectStore('meta').getAll());
  return all.sort((a, b) => b.date - a.date);
}
export async function loadData(id) {
  const db = await open();
  return wrap(db.transaction('data').objectStore('data').get(id));
}
export async function deleteSession(id) {
  const db = await open();
  const tx = db.transaction(['meta', 'data'], 'readwrite');
  tx.objectStore('meta').delete(id);
  tx.objectStore('data').delete(id);
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}

// 기록 정보(meta)의 일부만 고친다. 영상·관절 자료는 건드리지 않는다.
export async function patchMeta(id, patch) {
  const db = await open();
  const tx = db.transaction('meta', 'readwrite'), os = tx.objectStore('meta');
  const rq = os.get(id);
  rq.onsuccess = () => { if (rq.result) os.put({ ...rq.result, ...patch }); };
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
