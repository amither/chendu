import { openDB } from 'idb'

let dbPromise

export function getDB() {
  if (dbPromise) return dbPromise
  const opening = openDB('chendu', 2, {
    upgrade(db) {
      // Runs for every version step on databases that already exist, so only
      // add what is missing; re-creating a store aborts the upgrade.
      const store = (name, opts) => {
        if (db.objectStoreNames.contains(name)) return null
        return db.createObjectStore(name, opts)
      }
      store('packs', { keyPath: 'id' })
      store('plans', { keyPath: 'id' })
      store('pieces', { keyPath: 'id' })
      store('audio') // key: path inside the pack
      store('progress', { keyPath: 'subject' })
      store('checkins', { keyPath: 'date' })
      const rec = store('recordings', { keyPath: 'id', autoIncrement: true })
      rec?.createIndex('date', 'date')
      store('settings')
      store('cards') // v2: 西游记人物卡 collection
    },
    terminated() {
      dbPromise = undefined
    },
  })
  dbPromise = opening
  // A failed open must not stay cached, or every later call would fail too.
  opening.catch(() => {
    if (dbPromise === opening) dbPromise = undefined
  })
  return opening
}

// Tests swap in a fresh fake indexedDB and need a new connection.
export function resetDB() {
  dbPromise = undefined
}
