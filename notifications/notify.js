// Envoie les notifications de Gluci'Louise. Lancé toutes les 5 minutes par GitHub Actions.
// Nécessite le secret FIREBASE_SERVICE_ACCOUNT (voir NOTIFICATIONS.md).
const admin = require("firebase-admin");
const { compute, recipients } = require("./logic");

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.log("Secret FIREBASE_SERVICE_ACCOUNT absent : rien à faire."); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
const db = admin.firestore(), fcm = admin.messaging();
const APP_URL = process.env.APP_URL || "./";
const now = Date.now();

(async () => {
  let total = 0;
  for (const famDoc of (await db.collection("families").get()).docs) {
    const ref = famDoc.ref;
    const tokSnap = await ref.collection("tokens").get();
    const members = tokSnap.docs.map(d => { const x = d.data() || {}; return { uid: d.id, tokens: Object.values(x.tokens || {}).filter(Boolean), prefs: x.prefs || {} }; })
      .filter(m => m.tokens.length);
    console.log(`${famDoc.id} · ${members.length} personne(s) inscrite(s) aux notifications, ${members.reduce((t, m) => t + m.tokens.length, 0)} téléphone(s)`);
    if (!members.length) continue;

    const [repas, materiel, rdv, prefs, sentSnap] = await Promise.all([
      ref.collection("repas").where("at", ">", now - 2 * 3600000).get(),
      ref.collection("materiel").get(),
      ref.collection("rdv").where("at", ">", now).get(),
      ref.collection("prefs").doc("main").get(),
      ref.collection("notifs").where("at", ">", now - 3 * 86400000).get(),
    ]);
    const fam = {
      name: prefs.exists ? prefs.data().name : "Louise",
      repas: repas.docs.map(d => d.data()), materiel: materiel.docs.map(d => d.data()), rdv: rdv.docs.map(d => d.data()),
      sent: new Set(sentSnap.docs.map(d => d.id)),
    };
    // Au tout premier passage, on ne renvoie pas les repas déjà là (évite une rafale)
    const first = !(await ref.collection("notifs").doc("_init").get()).exists;
    const todo = compute(fam, now).filter(n => !(first && n.kind === "meals"));

    for (const n of todo) {
      const tokens = recipients(n, members);
      if (tokens.length) {
        const res = await fcm.sendEachForMulticast({
          tokens,
          data: { title: n.title, body: n.body, tag: n.key, link: APP_URL },
          webpush: { headers: { Urgency: "high", TTL: "21600" }, fcmOptions: { link: APP_URL } },
        });
        // Nettoie les téléphones désinscrits
        const dead = [];
        res.responses.forEach((r, i) => { const c = r.error && r.error.code; if (c && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) dead.push(tokens[i]); });
        for (const t of dead) for (const m of tokSnap.docs) {
          const map = (m.data() || {}).tokens || {};
          for (const [k, v] of Object.entries(map)) if (v === t) await m.ref.update({ ["tokens." + k]: admin.firestore.FieldValue.delete() });
        }
        total += res.successCount;
        console.log(`${famDoc.id} · ${n.key} → ${res.successCount}/${tokens.length}`);
      }
      await ref.collection("notifs").doc(n.key).set({ at: now });
    }
    if (first) await ref.collection("notifs").doc("_init").set({ at: now });
  }
  console.log(`Terminé : ${total} notification(s) envoyée(s).`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
