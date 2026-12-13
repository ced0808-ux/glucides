// Calcule les notifications à envoyer, sans accès au réseau (testable).
const DAY = 86400000;
const PARIS = { timeZone: "Europe/Paris" };
const hhmm = ms => new Date(ms).toLocaleTimeString("fr-FR", { ...PARIS, hour: "2-digit", minute: "2-digit" });
const dayKey = ms => new Date(ms).toLocaleDateString("fr-FR", PARIS);
const DUR = { P2D: 2 * DAY, P1D: DAY, PT2H: 7200000, PT1H: 3600000, PT30M: 1800000, PT5M: 300000 };
const GEAR_DEFAULT_NAMES = { "g-cath": "Cathéter / site de pose", "g-res": "Réservoir / cartouche", "g-cgm": "Capteur de glucose" };

function dur(ms) {
  ms = Math.abs(ms);
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return d ? `${d} j ${h} h` : h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}

/**
 * fam = { name, repas:[], materiel:[], rdv:[], sent:Set<string> }
 * Renvoie [{ key, kind:"meals"|"gear"|"rdv", title, body, exceptUid }]
 */
function compute(fam, now) {
  const out = [], name = fam.name || "Louise", sent = fam.sent;
  const add = n => { if (!sent.has(n.key)) out.push(n); };

  // Repas enregistrés dans les 4 dernières heures (GitHub lance la tâche avec du retard, parfois plus d'une heure)
  for (const r of fam.repas || []) {
    if (!r || !r.id || !(r.at > now - 4 * 3600000) || r.at > now + 60000) continue;
    const who = r.by ? `${r.by}${r.byRel ? " (" + r.byRel + ")" : ""}` : "Quelqu'un";
    const total = String(Math.round((+r.total || 0) * 10) / 10).replace(".", ",");
    add({ key: "meal-" + r.id, kind: "meals", exceptUid: r.byUid || null,
      title: `Repas de ${name}`, body: `${who} a enregistré le ${String(r.type || "repas").toLowerCase()} à ${hhmm(r.at)} : ${total} g de glucides` });
  }

  // Matériel : 12 h avant l'échéance, puis à l'échéance
  for (const g of fam.materiel || []) {
    if (!g || g.gone || !g.last || !(g.days > 0)) continue;
    const due = g.last + g.days * DAY, n = g.n || GEAR_DEFAULT_NAMES[g.id] || "Matériel";
    if (now >= due - 12 * 3600000 && now < due)
      add({ key: `gear-${g.id}-${g.last}-soon`, kind: "gear", title: `À changer bientôt : ${n}`, body: `Dans ${dur(due - now)} (vers ${hhmm(due)}).` });
    if (now >= due && now < due + DAY)
      add({ key: `gear-${g.id}-${g.last}-due`, kind: "gear", title: `À changer maintenant : ${n}`, body: `L'échéance était à ${hhmm(due)}.` });
  }

  // Rendez-vous : selon les rappels choisis (la veille, 1 h avant…)
  for (const r of fam.rdv || []) {
    if (!r || !r.id || !(r.at > now)) continue;
    for (const t of String(r.rappel || "P1D,PT1H").split(",")) {
      const ms = DUR[t]; if (!ms) continue;
      const fire = r.at - ms;
      if (now >= fire && now - fire < 6 * 3600000) {
        const when = dayKey(r.at) === dayKey(now) ? "aujourd'hui" : dayKey(r.at) === dayKey(now + DAY) ? "demain" : "le " + dayKey(r.at);
        add({ key: `rdv-${r.id}-${t}`, kind: "rdv", title: `Rendez-vous : ${r.type || "médical"}`,
          body: `${when} à ${hhmm(r.at)}${r.lieu ? " · " + r.lieu : ""}` });
      }
    }
  }
  return out;
}

/** Destinataires : [{uid, tokens:[...], prefs}] → tokens à prévenir pour une notification */
function recipients(notif, members) {
  const toks = [];
  for (const m of members) {
    if (notif.exceptUid && m.uid === notif.exceptUid) continue;
    const p = m.prefs || {};
    if (p[notif.kind] === false) continue;
    toks.push(...(m.tokens || []));
  }
  return [...new Set(toks)];
}

module.exports = { compute, recipients, DAY };
