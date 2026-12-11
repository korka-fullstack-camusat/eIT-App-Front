import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Phone, Monitor, Receipt, KeyRound, ArrowRight, ArrowUpRight, ArrowDownRight,
  Package, UserCheck, CheckCircle2, Wrench, Smartphone, RadioTower, Car, Wallet,
  FileText, Calculator, Activity, ShieldCheck, Clock, AlertTriangle,
} from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { materielService, simService, attributionService, factureService, siteService, ax } from "@/services/api";
import type { FactureTelecom, NumeroSIM, Attribution, SiteGSM } from "@/types";

// ══ Types & constantes ════════════════════════════════════════════════════════
interface Stats {
  total: number; disponible: number; attribue: number; maintenance: number; reforme: number;
  en_panne?: number; hors_service?: number; vole?: number;
}
interface TypeRow   { type: string; count: number; }
interface AttrStats { active: number; cloturee: number; employees_actifs: number; par_service: { service: string; count: number }[]; }
type Evolution = { mois: number; annee: number; total: number; nombre_numeros: number; ecart: number | null; ecart_pct: number | null };

const MOIS        = ["", "Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const MOIS_COURTS = ["", "J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

const TYPE_LABELS: Record<string, string> = {
  ORDINATEUR_PORTABLE: "PC portable", ORDINATEUR_FIXE: "PC bureau", ECRAN: "Écran",
  SOURIS: "Souris", CLAVIER: "Clavier", TELEPHONE: "Téléphone", IMPRIMANTE: "Imprimante",
  SWITCH: "Switch", ROUTEUR: "Routeur", ONDULEUR: "Onduleur", TABLETTE: "Tablette",
  AP: "Point d'accès", SERVEUR: "Serveur", PARE_FEU: "Pare-feu", CASQUE: "Casque", AUTRE: "Autre",
};

const BRAND = "#003c71";

type Onglet = "parc" | "telephonie" | "factures" | "licences";
const ONGLETS: { id: Onglet; label: string; icon: typeof Monitor }[] = [
  { id: "parc",       label: "Parc informatique", icon: Monitor },
  { id: "telephonie", label: "Téléphonie",        icon: Phone },
  { id: "factures",   label: "Factures",          icon: Receipt },
  { id: "licences",   label: "Licences",          icon: KeyRound },
];

// ══ Formatage ═════════════════════════════════════════════════════════════════
const nombre  = (n: number) => Math.round(n).toLocaleString("fr-FR");
const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`
  : n >= 1e4 ? `${Math.round(n / 1e3)} k`
  : nombre(n);
const pourcent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

// ══ Composants de base ════════════════════════════════════════════════════════
function Kpi({ label, value, unit, sub, icon: Icon, tone = "brand" }: {
  label: string; value: React.ReactNode; unit?: string; sub?: React.ReactNode;
  icon: typeof Monitor; tone?: "brand" | "green" | "amber" | "red" | "violet";
}) {
  const tones = {
    brand:  "bg-camublue-900/5 text-camublue-900",
    green:  "bg-emerald-50 text-emerald-600",
    amber:  "bg-amber-50 text-amber-600",
    red:    "bg-red-50 text-red-600",
    violet: "bg-violet-50 text-violet-600",
  };
  return (
    <div className="rounded-2xl bg-white border border-gray-100 p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-gray-500">{label}</p>
        <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${tones[tone]}`}>
          <Icon size={16} />
        </span>
      </div>
      <p className="mt-2 text-[28px] leading-none font-semibold tracking-tight text-gray-900 tabular-nums">
        {value}{unit && <span className="ml-1 text-sm font-medium text-gray-400">{unit}</span>}
      </p>
      {sub && <div className="mt-2 text-xs text-gray-400">{sub}</div>}
    </div>
  );
}

function Card({ title, hint, action, children, className = "" }: {
  title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={`rounded-2xl bg-white border border-gray-100 p-5 ${className}`}>
      <header className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[15px] font-semibold text-gray-900 truncate">{title}</h2>
          {hint && <span className="text-xs text-gray-400 shrink-0">{hint}</span>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-gray-400 text-center py-10">{children}</p>;
}

function Tendance({ pct, inverse = true }: { pct: number | null | undefined; inverse?: boolean }) {
  if (pct == null) return null;
  if (Math.abs(pct) < 0.05) return <span className="text-gray-400">stable</span>;
  const hausse = pct > 0;
  const mauvais = inverse ? hausse : !hausse; // pour un coût, la hausse est défavorable
  const Icon = hausse ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 font-medium ${mauvais ? "text-red-500" : "text-emerald-600"}`}>
      <Icon size={13} />{hausse ? "+" : ""}{pct.toFixed(1)} %
    </span>
  );
}

/** Barre empilée fine + légende en liste */
function Repartition({ items, total, format = nombre }: {
  items: { label: string; value: number; color: string; extra?: React.ReactNode }[];
  total: number; format?: (n: number) => string;
}) {
  const visibles = items.filter(i => i.value > 0);
  if (total <= 0 || visibles.length === 0) return <Vide>Aucune donnée</Vide>;
  return (
    <div>
      <div className="flex h-2.5 rounded-full overflow-hidden bg-gray-100 gap-0.5">
        {visibles.map(i => (
          <div key={i.label} style={{ width: `${(i.value / total) * 100}%`, backgroundColor: i.color }} title={`${i.label} : ${format(i.value)}`} />
        ))}
      </div>
      <ul className="mt-5 space-y-3">
        {visibles.map(i => (
          <li key={i.label} className="flex items-center gap-3 text-sm">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: i.color }} />
            <span className="text-gray-600 flex-1 min-w-0 truncate">{i.label}</span>
            {i.extra && <span className="text-xs text-gray-400 shrink-0">{i.extra}</span>}
            <span className="font-semibold text-gray-900 tabular-nums">{format(i.value)}</span>
            <span className="w-10 text-right text-xs text-gray-400 tabular-nums">{pourcent(i.value, total)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Classement horizontal */
function Classement({ items, format = nombre, max = 6 }: {
  items: { label: string; value: number }[]; format?: (n: number) => string; max?: number;
}) {
  const top = items.filter(i => i.value > 0).slice(0, max);
  if (top.length === 0) return <Vide>Aucune donnée</Vide>;
  const plusGrand = Math.max(...top.map(i => i.value));
  return (
    <ul className="space-y-3.5">
      {top.map(i => (
        <li key={i.label}>
          <div className="flex justify-between gap-3 text-sm mb-1.5">
            <span className="text-gray-600 truncate">{i.label}</span>
            <span className="font-semibold text-gray-900 tabular-nums">{format(i.value)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
            <div className="h-full rounded-full bg-camublue-900" style={{ width: `${(i.value / plusGrand) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Histogramme sur 12 mois */
function Histogramme({ valeurs, moisActif = 0, format = nombre }: {
  valeurs: number[]; moisActif?: number; format?: (n: number) => string;
}) {
  const max = Math.max(0, ...valeurs);
  if (max <= 0) return <Vide>Aucune donnée sur l'année</Vide>;
  return (
    <div className="flex items-end gap-1.5 h-44">
      {valeurs.map((v, i) => {
        const m = i + 1;
        const actif = moisActif === 0 || moisActif === m;
        return (
          <div key={m} className="flex-1 h-full flex flex-col items-center justify-end gap-2 group">
            <span className="text-[10px] font-medium text-gray-500 tabular-nums opacity-0 group-hover:opacity-100 transition whitespace-nowrap">
              {v > 0 ? format(v) : ""}
            </span>
            <div className="w-full flex-1 flex items-end justify-center">
              <div className="w-full max-w-[36px] rounded-md transition-all"
                title={`${MOIS[m]} : ${format(v)}`}
                style={{
                  height: v > 0 ? `${Math.max(4, (v / max) * 100)}%` : "3px",
                  backgroundColor: v > 0 ? BRAND : "#e5e7eb",
                  opacity: actif ? 1 : 0.25,
                }} />
            </div>
            <span className={`text-[11px] ${moisActif === m ? "font-semibold text-gray-900" : "text-gray-400"}`}>{MOIS_COURTS[m]}</span>
          </div>
        );
      })}
    </div>
  );
}

// ══ Licences ══════════════════════════════════════════════════════════════════
const LICENCE_SOURCES = [
  { id: "kaspersky", label: "Kaspersky",     color: "#003c71" },
  { id: "m365",      label: "Microsoft 365", color: "#2563eb" },
  { id: "adobe",     label: "Adobe",         color: "#dc2626" },
  { id: "powerbi",   label: "Power BI",      color: "#f59e0b" },
] as const;
type LicencesData = Record<(typeof LICENCE_SOURCES)[number]["id"], any[]>;

const ajouterJours = (d: string, n: number) => {
  const dt = new Date(d); dt.setDate(dt.getDate() + n); return dt.toISOString().slice(0, 10);
};
// Même règle que la page Suivi Licences : date d'expiration, sinon début / activation + 1 an
const echeance = (item: any): string | null =>
  item.date_expiration || (item.date_debut ? ajouterJours(item.date_debut, 365)
    : item.date_activation ? ajouterJours(item.date_activation, 365) : null);
const joursRestants = (d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);

function resumeLicences(data: LicencesData) {
  const lignes = LICENCE_SOURCES.map(src => {
    const items = data[src.id] ?? [];
    let actives = 0, bientot = 0, expirees = 0;
    items.forEach(it => {
      const e = echeance(it);
      if (!e) return;
      const j = joursRestants(e);
      if (j < 0) expirees++; else if (j <= 90) bientot++; else actives++;
    });
    return { ...src, total: items.length, actives, bientot, expirees };
  });
  const prochaines = LICENCE_SOURCES.flatMap(src => (data[src.id] ?? []).map(it => ({
    source: src.label, color: src.color,
    nom: it.produit || it.compte_organisateur || it.compte_powerbi || it.utilisateur || it.email_compte || it.code_activation || "—",
    detail: [it.produit && it.code_activation, it.produit && it.utilisateur, it.fournisseur].filter(Boolean).join(" · "),
    exp: echeance(it),
  }))).filter((x): x is typeof x & { exp: string } => !!x.exp && joursRestants(x.exp) <= 90)
    .sort((a, b) => a.exp.localeCompare(b.exp));
  const alertes = lignes.reduce((n, l) => n + l.bientot + l.expirees, 0);
  return { lignes, prochaines, alertes };
}

function OngletLicences({ licences }: { licences: LicencesData | null }) {
  if (!licences) return <Vide>Chargement…</Vide>;
  const { lignes, prochaines } = resumeLicences(licences);
  const t = lignes.reduce((a, l) => ({
    total: a.total + l.total, actives: a.actives + l.actives, bientot: a.bientot + l.bientot, expirees: a.expirees + l.expirees,
  }), { total: 0, actives: 0, bientot: 0, expirees: 0 });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Kpi label="Licences suivies"     value={t.total}    icon={KeyRound} />
        <Kpi label="À jour"               value={t.actives}  icon={ShieldCheck}   tone="green" />
        <Kpi label="Expirent sous 3 mois" value={t.bientot}  icon={Clock}         tone="amber" />
        <Kpi label="Expirées"             value={t.expirees} icon={AlertTriangle} tone="red" />
      </div>

      <div className="grid lg:grid-cols-5 gap-5 items-start">
        <Card title="Par éditeur" className="lg:col-span-2">
          <ul className="space-y-5">
            {lignes.map(l => (
              <li key={l.id}>
                <div className="flex items-center justify-between text-sm mb-2">
                  <span className="flex items-center gap-2 font-medium text-gray-700">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: l.color }} />{l.label}
                  </span>
                  <span className="font-semibold text-gray-900 tabular-nums">{l.total}</span>
                </div>
                <div className="flex h-1.5 rounded-full overflow-hidden bg-gray-100 gap-0.5">
                  {l.total > 0 && <>
                    <div className="bg-emerald-500" style={{ width: `${(l.actives / l.total) * 100}%` }} />
                    <div className="bg-amber-400"   style={{ width: `${(l.bientot / l.total) * 100}%` }} />
                    <div className="bg-red-500"     style={{ width: `${(l.expirees / l.total) * 100}%` }} />
                  </>}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-6 text-xs text-gray-400">
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" />À jour</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" />Sous 3 mois</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-500" />Expirée</span>
          </div>
        </Card>

        <Card title="Échéances à traiter" hint={prochaines.length ? `${prochaines.length}` : undefined} className="lg:col-span-3"
          action={<Link to="/licences" className="text-xs font-medium text-camublue-900 hover:underline flex items-center gap-1">Gérer <ArrowRight size={12} /></Link>}>
          {prochaines.length === 0 ? (
            <Vide>Aucune licence n'expire dans les 3 prochains mois</Vide>
          ) : (
            <ul className="-mx-2 max-h-[360px] overflow-y-auto">
              {prochaines.map((p, i) => {
                const j = joursRestants(p.exp);
                return (
                  <li key={i} className="flex items-center gap-3 px-2 py-3 rounded-xl hover:bg-gray-50">
                    <span className="w-1 self-stretch rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900 truncate">{p.nom}</p>
                      <p className="text-xs text-gray-400 truncate">{p.source}{p.detail ? ` · ${p.detail}` : ""}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full ${j < 0 ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600"}`}>
                        {j < 0 ? "Expirée" : `J-${j}`}
                      </span>
                      <p className="text-xs text-gray-400 mt-1">{new Date(p.exp).toLocaleDateString("fr-FR")}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

// ══ PAGE ══════════════════════════════════════════════════════════════════════
export default function DashboardPage() {
  const { user } = useAuth();
  const [filterAnnee, setFilterAnnee] = useState(new Date().getFullYear());
  const [filterMois,  setFilterMois]  = useState(0);

  const [stats,        setStats]        = useState<Stats | null>(null);
  const [byType,       setByType]       = useState<TypeRow[]>([]);
  const [attrStats,    setAttrStats]    = useState<AttrStats | null>(null);
  const [attributions, setAttributions] = useState<Attribution[]>([]);
  const [sims,         setSims]         = useState<NumeroSIM[]>([]);
  const [sitesRMS,     setSitesRMS]     = useState<SiteGSM[]>([]);
  const [factures,     setFactures]     = useState<FactureTelecom[]>([]);
  const [factLoading,  setFactLoading]  = useState(true);
  const [evolRms,      setEvolRms]      = useState<Evolution[]>([]);
  const [evolSims,     setEvolSims]     = useState<Evolution[]>([]);
  const [evolVeh,      setEvolVeh]      = useState<Evolution[]>([]);
  const [licences,     setLicences]     = useState<LicencesData | null>(null);

  const [onglet, setOngletState] = useState<Onglet>(() => {
    const o = localStorage.getItem("dashboard_onglet") as Onglet | null;
    return o && ONGLETS.some(x => x.id === o) ? o : "parc";
  });
  const setOnglet = (o: Onglet) => { setOngletState(o); localStorage.setItem("dashboard_onglet", o); };

  useEffect(() => {
    materielService.stats().then(setStats).catch(() => {});
    materielService.statsByType().then(setByType).catch(() => {});
    attributionService.stats().then(setAttrStats).catch(() => {});
    attributionService.getAll().then(setAttributions).catch(() => {});
    simService.getAll().then(setSims).catch(() => {});
    siteService.getAll().then(setSitesRMS).catch(() => {});
    siteService.statsEvolution().then(setEvolRms).catch(() => {});
    simService.statsEvolution("EMPLOYE").then(setEvolSims).catch(() => {});
    simService.statsEvolution("M2M_VEHICULE").then(setEvolVeh).catch(() => {});
    Promise.all(LICENCE_SOURCES.map(src => ax.get<any[]>(`/licences/${src.id}`).then(r => r.data).catch(() => [])))
      .then(lists => setLicences(Object.fromEntries(LICENCE_SOURCES.map((src, i) => [src.id, lists[i]])) as LicencesData));
  }, []);

  useEffect(() => {
    setFactLoading(true);
    setFilterMois(0);
    factureService.getAll({ annee: filterAnnee })
      .then(setFactures).catch(() => {}).finally(() => setFactLoading(false));
  }, [filterAnnee]);

  // ── Période ────────────────────────────────────────────────────────────────
  const annees = Array.from(new Set([
    ...evolSims.map(p => p.annee), ...evolRms.map(p => p.annee), new Date().getFullYear(),
  ])).sort((a, b) => b - a);
  const moisDisponibles = Array.from(new Set([
    ...evolSims, ...evolRms, ...evolVeh,
  ].filter(p => p.annee === filterAnnee).map(p => p.mois).concat(factures.map(f => f.mois)))).sort((a, b) => a - b);
  const periode = filterMois > 0 ? `${MOIS[filterMois]} ${filterAnnee}` : `${filterAnnee}`;
  const dansPeriode = (p: { annee: number; mois: number }) => p.annee === filterAnnee && (filterMois === 0 || p.mois === filterMois);
  const parMois = (arr: Evolution[]) => Array.from({ length: 12 }, (_, i) =>
    arr.filter(p => p.annee === filterAnnee && p.mois === i + 1).reduce((s, p) => s + p.total, 0));
  const derniere = (arr: Evolution[]) => [...arr].filter(p => p.annee === filterAnnee).sort((a, b) => b.mois - a.mois)[0];

  // ── Parc ───────────────────────────────────────────────────────────────────
  const total = stats?.total ?? 0;
  const aTraiter = (stats?.maintenance ?? 0) + (stats?.en_panne ?? 0);
  const etatParc = stats ? [
    { label: "Attribué",     value: stats.attribue,          color: BRAND },
    { label: "Disponible",   value: stats.disponible,        color: "#10b981" },
    { label: "Maintenance",  value: stats.maintenance,       color: "#f59e0b" },
    { label: "En panne",     value: stats.en_panne ?? 0,     color: "#f97316" },
    { label: "Réformé",      value: stats.reforme,           color: "#94a3b8" },
    { label: "Hors service", value: stats.hors_service ?? 0, color: "#64748b" },
    { label: "Volé",         value: stats.vole ?? 0,         color: "#8b5cf6" },
  ] : [];
  const attributionsParMois = useMemo(() => Array.from({ length: 12 }, (_, i) =>
    attributions.filter(a => {
      if (!a.date_attribution) return false;
      const d = new Date(a.date_attribution);
      return d.getFullYear() === filterAnnee && d.getMonth() === i;
    }).length), [attributions, filterAnnee]);

  // ── Téléphonie ─────────────────────────────────────────────────────────────
  const simsEmp  = sims.filter(s => s.categorie === "EMPLOYE");
  const simsVeh  = sims.filter(s => s.categorie === "M2M_VEHICULE");
  const actives  = (l: NumeroSIM[]) => l.filter(s => s.statut === "ACTIVE").length;
  const sitesAvecSim = sitesRMS.filter(s => s.sim_numero).length;
  const sitesOrange  = sitesRMS.filter(s => (s.sim_operateur ?? "Orange") === "Orange").length;
  const sitesFree    = sitesRMS.filter(s => s.sim_operateur === "Free").length;
  const somme = (arr: Evolution[]) => arr.filter(dansPeriode).reduce((s, p) => s + p.total, 0);
  const coutSims = somme(evolSims), coutRms = somme(evolRms), coutVeh = somme(evolVeh);
  const coutTotal = coutSims + coutRms + coutVeh;
  const coutsParMois = parMois(evolSims).map((v, i) => v + parMois(evolRms)[i] + parMois(evolVeh)[i]);
  // Tendance du coût total : mois sélectionné (ou dernier mois connu) vs mois précédent
  const moisRef = filterMois || Math.max(0, ...coutsParMois.map((v, i) => (v > 0 ? i + 1 : 0)));
  const tendanceCout = moisRef > 1 && coutsParMois[moisRef - 2] > 0
    ? ((coutsParMois[moisRef - 1] - coutsParMois[moisRef - 2]) / coutsParMois[moisRef - 2]) * 100 : null;
  const postes = [
    { label: "SIM employés",  value: coutSims, color: BRAND,     nb: simsEmp.length,  unite: "SIM",  trend: derniere(evolSims)?.ecart_pct },
    { label: "Sites RMS",     value: coutRms,  color: "#2d9cdb", nb: sitesRMS.length, unite: "site", trend: derniere(evolRms)?.ecart_pct },
    { label: "Véhicules M2M", value: coutVeh,  color: "#94a3b8", nb: simsVeh.length,  unite: "SIM",  trend: derniere(evolVeh)?.ecart_pct },
  ];

  // ── Factures ───────────────────────────────────────────────────────────────
  const montant = (f: FactureTelecom) => (f.solde_facture != null ? parseFloat(f.solde_facture) : 0);
  const facturesPeriode = factures.filter(f => filterMois === 0 || f.mois === filterMois);
  const totalFactures = facturesPeriode.reduce((s, f) => s + montant(f), 0);
  const facturesParMois = Array.from({ length: 12 }, (_, i) =>
    factures.filter(f => f.mois === i + 1).reduce((s, f) => s + montant(f), 0));
  const derniereFacture = [...facturesPeriode].sort((a, b) => b.annee - a.annee || b.mois - a.mois)[0];
  const parOperateur = Array.from(facturesPeriode.reduce((m, f) => {
    const k = f.operateur ?? "Inconnu"; m.set(k, (m.get(k) ?? 0) + montant(f)); return m;
  }, new Map<string, number>())).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const top10 = facturesPeriode
    .flatMap(f => f.lignes.map(l => ({
      numero: l.numero_raw,
      montant: l.solde_facture != null ? parseFloat(l.solde_facture) : l.montant_ttc != null ? parseFloat(l.montant_ttc) : parseFloat(l.montant),
      mois: f.mois, annee: f.annee, operateur: f.operateur ?? "—",
    })))
    .filter(l => !isNaN(l.montant) && l.montant > 0)
    .sort((a, b) => b.montant - a.montant)
    .slice(0, 10);

  const alertesLicences = licences ? resumeLicences(licences).alertes : 0;
  const prenom = (user?.full_name || "").split(" ")[0];
  const aujourdhui = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <AppLayout>
      <div className="max-w-[1400px] mx-auto">

        {/* ── En-tête ── */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Tableau de bord</h1>
            <p className="text-sm text-gray-500 mt-1 first-letter:uppercase">
              {prenom ? `Bonjour ${prenom} · ` : ""}{aujourdhui}
            </p>
          </div>
          {onglet !== "licences" && (
            <div className="flex items-center gap-2">
              {(onglet === "telephonie" || onglet === "factures") && (
                <select value={filterMois} onChange={e => setFilterMois(Number(e.target.value))}
                  className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-camublue-900/20">
                  <option value={0}>Toute l'année</option>
                  {moisDisponibles.map(m => <option key={m} value={m}>{MOIS[m]}</option>)}
                </select>
              )}
              <select value={filterAnnee} onChange={e => setFilterAnnee(Number(e.target.value))}
                className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-camublue-900/20">
                {annees.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          )}
        </div>

        {/* ── Onglets ── */}
        <nav className="flex gap-6 border-b border-gray-200 mb-6 overflow-x-auto">
          {ONGLETS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setOnglet(id)}
              className={`relative flex items-center gap-2 pb-3 -mb-px text-sm font-medium whitespace-nowrap border-b-2 transition ${
                onglet === id ? "border-camublue-900 text-camublue-900" : "border-transparent text-gray-500 hover:text-gray-800"
              }`}>
              <Icon size={16} /> {label}
              {id === "licences" && alertesLicences > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold flex items-center justify-center">
                  {alertesLicences}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* ══ PARC INFORMATIQUE ══════════════════════════════════════════════ */}
        {onglet === "parc" && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <Kpi label="Équipements" value={nombre(total)} icon={Package}
                sub={<Link to="/parc" className="hover:text-camublue-900">Voir le parc →</Link>} />
              <Kpi label="Attribués" value={nombre(stats?.attribue ?? 0)} icon={UserCheck}
                sub={`${pourcent(stats?.attribue ?? 0, total)} % du parc · ${attrStats?.employees_actifs ?? 0} employés`} />
              <Kpi label="Disponibles" value={nombre(stats?.disponible ?? 0)} icon={CheckCircle2} tone="green"
                sub="Prêts à être attribués" />
              <Kpi label="À traiter" value={nombre(aTraiter)} icon={Wrench} tone={aTraiter > 0 ? "amber" : "brand"}
                sub={`${stats?.maintenance ?? 0} en maintenance · ${stats?.en_panne ?? 0} en panne`} />
            </div>

            <div className="grid lg:grid-cols-2 gap-5 items-start">
              <Card title="État du parc" hint={`${nombre(total)} équipements`}>
                <Repartition items={etatParc} total={total} />
              </Card>
              <Card title="Par type d'équipement">
                <Classement items={byType.map(r => ({ label: TYPE_LABELS[r.type] ?? r.type, value: r.count }))} max={7} />
              </Card>
            </div>

            <div className="grid lg:grid-cols-3 gap-5 items-start">
              <Card title="Attributions" hint={String(filterAnnee)} className="lg:col-span-2"
                action={attrStats && <span className="text-xs text-gray-400">{attrStats.active} actives · {attrStats.cloturee} clôturées</span>}>
                <Histogramme valeurs={attributionsParMois} />
              </Card>
              <Card title="Services les plus équipés">
                <Classement items={(attrStats?.par_service ?? []).map(r => ({ label: r.service || "—", value: r.count }))} max={6} />
              </Card>
            </div>
          </div>
        )}

        {/* ══ TÉLÉPHONIE ═════════════════════════════════════════════════════ */}
        {onglet === "telephonie" && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <Kpi label="SIM employés" value={nombre(simsEmp.length)} icon={Smartphone}
                sub={`${actives(simsEmp)} actives · ${simsEmp.length - actives(simsEmp)} inactives`} />
              <Kpi label="Sites RMS" value={nombre(sitesRMS.length)} icon={RadioTower}
                sub={`${sitesAvecSim} avec SIM · ${sitesOrange} Orange · ${sitesFree} Free`} />
              <Kpi label="Véhicules M2M" value={nombre(simsVeh.length)} icon={Car}
                sub={`${actives(simsVeh)} SIM actives`} />
              <Kpi label={`Coût · ${periode}`} value={compact(coutTotal)} unit="FCFA" icon={Wallet}
                sub={tendanceCout != null ? <><Tendance pct={tendanceCout} /> <span>en {MOIS[moisRef].toLowerCase()}</span></> : undefined} />
            </div>

            <div className="grid lg:grid-cols-5 gap-5 items-start">
              <Card title="Répartition du budget" hint={periode} className="lg:col-span-2">
                {coutTotal > 0 ? (
                  <>
                    <Repartition total={coutTotal} format={compact}
                      items={postes.map(p => ({ label: p.label, value: p.value, color: p.color }))} />
                    <div className="mt-5 pt-4 border-t border-gray-100 grid grid-cols-3 gap-3 text-xs">
                      {postes.map(p => (
                        <div key={p.label}>
                          <p className="text-gray-400 truncate">{p.label}</p>
                          <p className="mt-1 font-semibold text-gray-800 tabular-nums">
                            {p.nb > 0 ? `${nombre(p.value / p.nb)} F` : "—"}<span className="font-normal text-gray-400"> / {p.unite}</span>
                          </p>
                          <p className="mt-0.5"><Tendance pct={p.trend} /></p>
                        </div>
                      ))}
                    </div>
                  </>
                ) : <Vide>Aucune donnée de coût pour {periode}</Vide>}
              </Card>
              <Card title="Évolution des coûts" hint={`${filterAnnee} · FCFA`} className="lg:col-span-3">
                <Histogramme valeurs={coutsParMois} moisActif={filterMois} format={compact} />
              </Card>
            </div>

            {top10.length > 0 && (
              <Card title="Lignes les plus coûteuses" hint={periode}>
                <ol className="divide-y divide-gray-50">
                  {top10.map((l, i) => (
                    <li key={`${l.numero}-${l.mois}-${i}`} className="flex items-center gap-4 py-2.5">
                      <span className="w-6 text-sm font-semibold text-gray-300 tabular-nums">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-900 font-mono">{l.numero}</p>
                        <p className="text-xs text-gray-400">{l.operateur} · {MOIS[l.mois]} {l.annee}</p>
                      </div>
                      <div className="hidden sm:block w-40 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full bg-camublue-900" style={{ width: `${(l.montant / top10[0].montant) * 100}%` }} />
                      </div>
                      <span className="w-28 text-right text-sm font-semibold text-gray-900 tabular-nums">{nombre(l.montant)} F</span>
                    </li>
                  ))}
                </ol>
              </Card>
            )}
          </div>
        )}

        {/* ══ FACTURES ═══════════════════════════════════════════════════════ */}
        {onglet === "factures" && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <Kpi label="Factures" value={facturesPeriode.length} icon={FileText} sub={periode} />
              <Kpi label="Montant total" value={compact(totalFactures)} unit="FCFA" icon={Wallet} />
              <Kpi label="Moyenne par facture" icon={Calculator} unit="FCFA"
                value={compact(facturesPeriode.length ? totalFactures / facturesPeriode.length : 0)} />
              <Kpi label="Dernière évolution" icon={Activity}
                value={derniereFacture?.ecart_pct != null ? `${derniereFacture.ecart_pct > 0 ? "+" : ""}${derniereFacture.ecart_pct.toFixed(1)} %` : "—"}
                tone={derniereFacture?.ecart_pct != null && derniereFacture.ecart_pct > 0 ? "red" : "green"}
                sub={derniereFacture ? `${MOIS[derniereFacture.mois]} vs mois précédent` : undefined} />
            </div>

            <div className="grid lg:grid-cols-3 gap-5 items-start">
              <Card title="Montant mensuel" hint={`${filterAnnee} · FCFA`} className="lg:col-span-2">
                {factLoading ? <Vide>Chargement…</Vide> : <Histogramme valeurs={facturesParMois} moisActif={filterMois} format={compact} />}
              </Card>
              <Card title="Par opérateur" hint={periode}>
                <Classement items={parOperateur} format={compact} />
              </Card>
            </div>

            <Card title="Détail des factures" hint={periode}
              action={<Link to="/factures" className="text-xs font-medium text-camublue-900 hover:underline flex items-center gap-1">Toutes les factures <ArrowRight size={12} /></Link>}>
              {factLoading ? <Vide>Chargement…</Vide> : facturesPeriode.length === 0 ? <Vide>Aucune facture pour {periode}</Vide> : (
                <div className="overflow-x-auto -mx-5">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-gray-400 border-b border-gray-100">
                        <th className="text-left font-medium px-5 pb-3">Mois</th>
                        <th className="text-left font-medium px-5 pb-3">Opérateur</th>
                        <th className="text-right font-medium px-5 pb-3">Lignes</th>
                        <th className="text-right font-medium px-5 pb-3">Montant</th>
                        <th className="text-right font-medium px-5 pb-3">Évolution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {[...facturesPeriode].sort((a, b) => b.mois - a.mois).map(f => (
                        <tr key={f.id} className="hover:bg-gray-50/70">
                          <td className="px-5 py-3 font-medium text-gray-900">
                            <Link to={`/factures/${f.id}`} className="hover:text-camublue-900">{MOIS[f.mois]}</Link>
                          </td>
                          <td className="px-5 py-3 text-gray-500">{f.operateur ?? "—"}</td>
                          <td className="px-5 py-3 text-right text-gray-500 tabular-nums">{f.lignes.length}</td>
                          <td className="px-5 py-3 text-right font-semibold text-gray-900 tabular-nums">{nombre(montant(f))} F</td>
                          <td className="px-5 py-3 text-right text-xs">
                            {f.ecart_pct != null ? <Tendance pct={f.ecart_pct} /> : <span className="text-gray-300">—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-gray-100">
                        <td colSpan={3} className="px-5 pt-3 text-sm font-medium text-gray-500">Total</td>
                        <td className="px-5 pt-3 text-right font-semibold text-camublue-900 tabular-nums">{nombre(totalFactures)} F</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* ══ LICENCES ═══════════════════════════════════════════════════════ */}
        {onglet === "licences" && <OngletLicences licences={licences} />}
      </div>
    </AppLayout>
  );
}
