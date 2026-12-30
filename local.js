/* Хранилище в самом телефоне (IndexedDB) вместо сервера. Интернет не нужен. */
{
  const OLD_COPY = 864e5, META = { fromCache: false, hasPendingWrites: false };
  const get = k => { try { return localStorage.getItem('ub.' + k); } catch { return null; } };
  const put = (k, v) => { try { localStorage.setItem('ub.' + k, v); } catch {} };
  const ru = () => get('lang') !== 'tr';

  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open('uchetnaya-baza', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  /* изменение читается и пишется одной операцией: две вкладки не затрут друг друга */
  const change = (base, path, fn) => new Promise((ok, no) => {
    const tx = base.transaction('docs', 'readwrite', { durability: 'strict' }), s = tx.objectStore('docs'), r = s.get(path);
    let out;
    r.onsuccess = () => { try { out = fn(r.result); if (out === undefined) s.delete(path); else s.put(out, path); } catch (e) { tx.abort(); no(e); } };
    tx.oncomplete = () => ok(out); tx.onerror = tx.onabort = () => no(tx.error || { code: 'unavailable' });
  });
  const readAll = base => new Promise((ok, no) => {
    const m = new Map(), r = base.transaction('docs').objectStore('docs').openCursor();
    r.onsuccess = () => { const c = r.result; if (c) { m.set(c.key, c.value); c.continue(); } else ok(m); };
    r.onerror = () => no(r.error);
  });
  const plain = v => v && typeof v === 'object' && !Array.isArray(v);
  const merge = (a, b) => { const o = { ...a }; for (const k of Object.keys(b)) o[k] = plain(b[k]) && plain(o[k]) ? merge(o[k], b[k]) : b[k]; return o; };
  const START = { firm: '', open: 0, resp: {}, cli: {}, item: {}, lot: {}, sup: {}, ocli: {}, osup: {}, ostk: {}, art: {} };
  ['Оплата долга / Borç ödemesi', 'Оплата поставщику / Tedarikçiye ödeme', 'Аванс от покупателя / Müşteri avansı', 'Прочий приход / Diğer giriş', 'Транспорт / Nakliye', 'Зарплата / Maaş', 'Аренда / Kira', 'Прочий расход / Diğer gider'].forEach((n, i) => START.art[n] = { o: i + 1 });

  async function makeDb() {
    const base = await open();
    await change(base, 'base/main', v => v || START);
    let docs = await readAll(base);
    navigator.storage?.persist?.().catch(() => {});
    const subs = [], ch = 'BroadcastChannel' in window ? new BroadcastChannel('ub') : null;
    const fire = p => subs.forEach(f => f(p));
    const reload = async () => { docs = await readAll(base); fire(null); };
    if (ch) ch.onmessage = reload;
    const write = async (p, fn) => { const v = await change(base, p, fn); if (v === undefined) docs.delete(p); else docs.set(p, v); ch?.postMessage(1); fire(p); };
    const snap = p => ({ id: p.split('/').pop(), exists: docs.has(p), data: () => docs.get(p), metadata: META });
    return {
      doc: p => ({
        get: async () => snap(p), set: v => write(p, () => v), delete: () => write(p, () => undefined),
        update: v => write(p, old => { if (!old) throw { code: 'invalid_argument' }; return merge(old, v); }),
        onSnapshot(f) { subs.push(q => { if (q === null || q === p) f(snap(p)); }); setTimeout(() => f(snap(p))); }
      }),
      collection: c => {
        const all = () => { const d = [...docs.keys()].filter(k => k.startsWith(c + '/')).map(snap); return { docs: d, size: d.length, empty: !d.length, metadata: META }; };
        return { onSnapshot(f) { subs.push(q => { if (q === null || q.startsWith(c + '/')) f(all()); }); setTimeout(() => f(all())); } };
      }
    };
  }

  const TYPES = { png: 'image/png', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const base64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(b); });
  /* печать: на Android готовый PDF уходит в системное окно печати, в браузере печатаются листы-картинки */
  async function print(name, pdf, P) {
    if (window.AndroidApp) { if (AndroidApp.print(name, await base64(pdf), P.jpg.length, P.wide) !== 'ok') throw { code: 'unavailable' }; return; }
    document.getElementById('paper')?.remove();
    const d = document.createElement('div'); d.id = 'paper';
    d.innerHTML = `<style>@page{size:A4 ${P.wide ? 'landscape' : 'portrait'};margin:0}</style>`;
    for (const b of P.jpg) { const i = new Image(); i.src = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); d.append(i); await i.decode(); }
    document.body.append(d);
    window.print();
  }
  async function save({ filename, data }) {
    const ext = filename.split('.').pop(), file = new File([data], filename, { type: TYPES[ext] || '' });
    if (window.AndroidApp) {
      const b64 = await base64(file);
      const res = AndroidApp.save(filename, TYPES[ext], b64);
      if (res === 'no') throw { code: 'unavailable' };
      if (res === 'ask') throw { code: 'declined' }; /* дальше телефон сам спросит, куда сохранить */
      if (ext === 'xlsx') put('copy', Date.now());
      return;
    }
    let sent = false;
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); sent = true; } catch (e) { if (e.name === 'AbortError') throw { code: 'declined' }; }
    }
    if (!sent) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    if (ext === 'xlsx') put('copy', Date.now());
  }

  /* кнопка «Назад» на Android: закрыть форму, затем вернуться на главную, затем свернуть */
  window.BACK = () => {
    const el = i => document.getElementById(i);
    if (el('ask').innerHTML || el('over').innerHTML) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; }
    const home = document.querySelector('#nav [data-v=home]');
    if (home && !home.hasAttribute('aria-current')) { home.click(); return true; }
    return false;
  };
  let made;
  window.claude = { use: async n => n === 'db' ? (made ||= makeDb().catch(e => { console.error(e); return null; })) : n === 'downloads' ? { save } : null };
  window.LOCAL = {
    print,
    note(count) {
      const app = window.AndroidApp || matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      if (!app && matchMedia('(pointer:coarse)').matches) return `<p class="note">${ru() ? 'Сначала добавьте программу на экран телефона и вносите записи уже оттуда: iPhone: «Поделиться», «На экран Домой». Android: меню браузера, «Добавить на главный экран».' : 'Önce programı ana ekrana ekleyin ve kayıtları oradan girin.'}</p>`;
      if (count && Date.now() - (+get('copy') || 0) > OLD_COPY) return `<button class="note warn" data-a="more" data-v="xls" style="text-align:start">${ru() ? '<b>Сделайте резервную копию.</b> Записи есть только в этом телефоне.' : '<b>Yedek alın.</b> Kayıtlar yalnızca bu telefonda.'}</button>`;
      return '';
    }
  };
  if (!window.AndroidApp && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(e => console.error(e));
}
