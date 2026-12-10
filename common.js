/* Quiz Live : briques communes à l'écran du prof (prof.html) et à la page étudiant (index.html).
   Rien à modifier ici : la configuration se fait dans config.js, les questions dans questions.js. */
(function () {
  "use strict";

  const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  const TS = { ".sv": "timestamp" }; // « heure du serveur », remplacée au moment de l'écriture

  // Accepte FIREBASE_CONFIG (config.js) ou firebaseConfig (copié tel quel depuis la console Firebase)
  const valid = c => !!c && !!c.apiKey && !/REMPLIR/i.test(c.apiKey) && !!c.databaseURL;
  const candidates = [
    typeof FIREBASE_CONFIG !== "undefined" ? FIREBASE_CONFIG : null,
    typeof firebaseConfig !== "undefined" ? firebaseConfig : null
  ];
  const cfg = candidates.find(valid) || null;
  // « ?demo » dans l'adresse force le mode démo (répétition seul, sans toucher à Firebase)
  const forceDemo = /[?&]demo\b/.test(location.search);
  const online = !!cfg && !forceDemo;

  // Charge un script externe ; un deuxième essai est tenté après une seconde (réseau instable)
  function loadScript(src, retry = true) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => {
        s.remove();
        if (retry) setTimeout(() => loadScript(src, false).then(resolve, reject), 1000);
        else reject(new Error("Impossible de charger " + src + " (pas de connexion internet ?)"));
      };
      document.head.appendChild(s);
    });
  }

  // Base en ligne : Firebase Realtime Database (offre gratuite)
  function firebaseDB() {
    let db = null, offset = 0;
    return {
      mode: "firebase",
      async ready() {
        await loadScript(SDK + "firebase-app-compat.js");
        await loadScript(SDK + "firebase-database-compat.js");
        firebase.initializeApp(cfg);
        db = firebase.database();
        db.ref(".info/serverTimeOffset").on("value", s => { offset = s.val() || 0; });
        // On attend la connexion (4 s au plus) : l'heure du serveur est alors connue avant le premier affichage d'une question
        await new Promise(res => {
          const ref = db.ref(".info/connected"), t = setTimeout(res, 4000);
          const h = ref.on("value", s => { if (s.val()) { clearTimeout(t); ref.off("value", h); setTimeout(res, 150); } });
        });
      },
      // Lecture / écriture directe par HTTPS : voie de secours quand la connexion « temps réel » reste bloquée
      rest(path, method = "GET", body) {
        return fetch(cfg.databaseURL.replace(/\/+$/, "") + "/" + path + ".json", {
          method, cache: "no-store",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined
        }).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
      },
      // true / false à chaque connexion ou coupure avec le serveur (le SDK se reconnecte tout seul)
      onConnection: cb => db.ref(".info/connected").on("value", s => cb(!!s.val())),
      get: path => db.ref(path).get().then(s => s.val()),
      set: (path, val) => db.ref(path).set(val),
      update: (path, obj) => db.ref(path).update(obj),
      // Première prise gagnante : écrit `val` seulement si la place est vide, de façon atomique (deux téléphones qui
      // choisissent le même nom au même instant : un seul l'obtient). Renvoie true si c'est nous.
      claim: (path, val) => db.ref(path).transaction(cur => cur === null || cur === undefined ? val : undefined).then(r => !!r.committed),
      on(path, cb) {
        const r = db.ref(path), h = s => cb(s.val());
        r.on("value", h);
        return () => r.off("value", h);
      },
      now: () => Date.now() + offset,
      TS
    };
  }

  // Base de démonstration : tout reste dans ce navigateur (onglets prof et étudiants sur le même ordinateur)
  function demoDB() {
    const KEY = "quizlive-demo-db";
    const listeners = [];
    const split = p => p.split("/").filter(Boolean);

    function load() {
      try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
    }
    function getAt(tree, path) {
      let n = tree;
      for (const k of split(path)) {
        if (n === null || typeof n !== "object") return null;
        n = n[k];
      }
      return n === undefined ? null : n;
    }
    function stamp(v) {
      if (Array.isArray(v)) return v.map(stamp);
      if (v && typeof v === "object") {
        if (v[".sv"] === "timestamp") return Date.now();
        const o = {};
        for (const k in v) {
          const r = stamp(v[k]);
          if (r !== null && r !== undefined) o[k] = r;
        }
        return Object.keys(o).length ? o : null;
      }
      return v;
    }
    function setAt(tree, path, v) {
      const ks = split(path);
      let n = tree;
      for (const k of ks.slice(0, -1)) {
        if (n[k] === null || typeof n[k] !== "object") n[k] = {};
        n = n[k];
      }
      const last = ks[ks.length - 1];
      if (v === null || v === undefined) delete n[last];
      else n[last] = v;
    }
    function notify() {
      const t = load();
      for (const l of listeners.slice()) {
        const v = getAt(t, l.path), s = JSON.stringify(v);
        if (s !== l.last) { l.last = s; l.cb(v); }
      }
    }
    function write(fn) {
      const t = load();
      fn(t);
      try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) {}
      notify();
      return Promise.resolve();
    }
    window.addEventListener("storage", e => { if (e.key === KEY) notify(); });

    return {
      mode: "demo",
      ready: () => Promise.resolve(),
      onConnection: cb => cb(true),
      rest: () => Promise.reject(new Error("pas de voie directe en mode démo")),
      get: path => Promise.resolve(getAt(load(), path)),
      set: (path, val) => write(t => setAt(t, path, stamp(val))),
      update: (path, obj) => write(t => { for (const k in obj) setAt(t, path + "/" + k, stamp(obj[k])); }),
      claim(path, val) {
        let ok = false;
        return write(t => { if (getAt(t, path) === null) { setAt(t, path, stamp(val)); ok = true; } }).then(() => ok);
      },
      on(path, cb) {
        const l = { path, cb, last: undefined };
        listeners.push(l);
        setTimeout(() => {
          if (!listeners.includes(l)) return;
          const v = getAt(load(), path);
          l.last = JSON.stringify(v);
          cb(v);
        }, 0);
        return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
      },
      now: () => Date.now(),
      TS
    };
  }

  // Triangle, losange, rond, carré : une forme par couleur de réponse
  const SHAPES = [
    '<path d="M16 3 30 28H2z"/>',
    '<path d="M16 2 30 16 16 30 2 16z"/>',
    '<circle cx="16" cy="16" r="13"/>',
    '<rect x="4" y="4" width="24" height="24" rx="2"/>'
  ];
  const shape = k => `<svg class="shape" viewBox="0 0 32 32" fill="#fff" aria-hidden="true">${SHAPES[k]}</svg>`;

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const ordinal = n => n === 1 ? "1<sup>er</sup>" : n + "<sup>e</sup>";

  // Compteur qui défile de « from » à « to » (votes, points), en ralentissant à la fin
  function countUp(el, from, to, ms) {
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // Si l'affichage est en pause (fenêtre masquée ou réduite), la valeur finale s'affiche quand même
    setTimeout(() => { el.textContent = to; }, ms + 200);
  }

  function studentUrl() {
    const u = typeof STUDENT_URL !== "undefined" ? String(STUDENT_URL || "").trim() : "";
    if (u && online) return u;
    return location.href.split(/[?#]/)[0].replace(/[^/]*$/, "index.html") + (forceDemo ? "?demo" : "");
  }

  // Petit stockage navigateur, sans jamais planter (navigation privée, etc.)
  const store = {
    get(k, kind) { try { return JSON.parse(window[kind + "Storage"].getItem(k)); } catch (e) { return null; } },
    set(k, v, kind) { try { window[kind + "Storage"].setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k, kind) { try { window[kind + "Storage"].removeItem(k); } catch (e) {} }
  };

  // Joker quitte ou double : points perdus quand il tombe sur une mauvaise réponse (lu par le prof et les téléphones)
  // Règles du jeu par défaut. Le prof peut les changer dans la feuille « Règles » de son Excel : la partie en cours envoie
  // ses règles aux téléphones dans `state.rules`, qui l'emportent sur ces valeurs (voir rulesOf).
  const DEFAULT_RULES = {
    pts_max: 1000, pts_min: 500,                     // bonne réponse : de pts_max (instantané) à pts_min (dernière seconde)
    serie_bonus: 100, serie_max: 500,                // bonus par bonne réponse d'affilée, et son plafond
    derniere_double: 1,                              // la dernière question compte double (1 = oui, 0 = non)
    final_secret: 3,                                 // nombre de dernières questions sans classement visible (0 = aucun)
    rang_telephone: 0,                               // 1 = chaque téléphone affiche aussi le rang du joueur ; 0 = classement au tableau seulement
    x2_nombre: 1, x2_penalite: 500,                  // joker quitte ou double : x2 si juste, −pénalité si faux
    gel_nombre: 1, gel_penalite: 300,                // chrono gelé : points maximum si juste, −pénalité si faux
    sabotage_nombre: 1, sabotage_penalite: 500,      // sabotage réussi : cible juste = 0 point, cible fausse = −pénalité
    sabotage_rate: 300,                              // sabotage raté (le saboteur s'est trompé) : −ces points au saboteur
    sabotage_secret: 0,                              // 1 = on voit qu'il y a eu sabotage, mais qui a saboté n'est dévoilé qu'à la fin
    alliance_nombre: 1, alliance_bonus: 300, alliance_penalite: 500,   // alliance : +bonus chacun si tous deux justes, sinon −pénalité
    fenetre_jokers: 5,                               // secondes, après l'arrivée des réponses, pendant lesquelles on peut encore jouer un joker
    jokers_max: 4                                    // nombre maximum de jokers sur une même question
  };
  const rulesOf = st => Object.assign({}, DEFAULT_RULES, (st && st.rules) || {});
  const JOKER_PENALTY = DEFAULT_RULES.x2_penalite;
  const JOKERS_X2 = DEFAULT_RULES.x2_nombre;
  const SABOTAGES = DEFAULT_RULES.sabotage_nombre;
  const SABOTAGE_PENALTY = DEFAULT_RULES.sabotage_penalite;
  // Jokers déjà utilisés par un joueur (les anciennes parties n'avaient qu'un champ `jokerQ`)
  const jokersUsed = p => !p ? 0 : p.nJ != null ? p.nJ : p.jokerQ != null ? 1 : 0;
  const sabotagesUsed = p => (p && p.nS) || 0;
  const gelsUsed = p => (p && p.nG) || 0;
  const alliancesUsed = p => (p && p.nA) || 0;

  // Un avatar animal par joueur, toujours le même pour un même identifiant (écran de présentation)
  const AVATARS = ["🦊", "🐼", "🐸", "🦁", "🐯", "🐙", "🦄", "🐧", "🐨", "🦉", "🐝", "🐢", "🦖", "🐬", "🦩", "🐹",
    "🐰", "🦝", "🐻", "🐮", "🐷", "🐵", "🦒", "🦓", "🦔", "🦦", "🦥", "🐳", "🦈", "🐞", "🐺", "🦘"];
  function avatar(id) {
    let h = 0;
    for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return AVATARS[h % AVATARS.length];
  }

  const DBX = online ? firebaseDB() : demoDB();

  // Bandeau « connexion perdue » : une micro-coupure (moins de 2,5 s) ne déclenche rien ; au retour, un message vert bref
  function watchConnection() {
    const bar = document.createElement("div");
    bar.className = "net-bar"; bar.hidden = true;
    document.body.appendChild(bar);
    let down = false, t1 = null, t2 = null;
    DBX.onConnection(up => {
      clearTimeout(t1); clearTimeout(t2);
      if (up) {
        if (!down) { bar.hidden = true; return; }
        down = false;
        bar.className = "net-bar ok"; bar.textContent = "✅ Connexion rétablie"; bar.hidden = false;
        t2 = setTimeout(() => { bar.hidden = true; }, 2500);
      } else {
        t1 = setTimeout(() => {
          down = true;
          bar.className = "net-bar"; bar.textContent = "⚠️ Connexion perdue : reconnexion en cours…"; bar.hidden = false;
        }, 2500);
      }
    });
  }

  window.QL = { DB: DBX, shape, esc, sleep, ordinal, countUp, studentUrl, store, JOKER_PENALTY, JOKERS_X2, SABOTAGES, SABOTAGE_PENALTY, jokersUsed, sabotagesUsed, gelsUsed, alliancesUsed, DEFAULT_RULES, rulesOf, avatar, watchConnection };
})();
