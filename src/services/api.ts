import axios from "axios";
import type {
  Materiel, Attribution, NumeroSIM, SiteGSM, Vehicule,
  AffectationSIM, FactureTelecom, ImportResult, Employee,
} from "../types";

const BASE = "/api";
export const ax = axios.create({ baseURL: BASE });

// Attache automatiquement le token JWT à chaque requête
ax.interceptors.request.use(config => {
  const token = localStorage.getItem("parc_it_token");
  if (token) {
    config.headers = config.headers ?? {};
    (config.headers as any).Authorization = `Bearer ${token}`;
  }
  return config;
});

// Gestion globale des erreurs 403 (lecture seule)
ax.interceptors.response.use(
  res => res,
  err => {
    if (err?.response?.status === 403) {
      const detail = err.response.data?.detail || "Action non autorisée pour votre compte.";
      import("react-hot-toast").then(({ default: toast }) => toast.error(detail));
    }
    return Promise.reject(err);
  }
);

export interface RapportRemplacement {
  ok: boolean;
  dry_run: boolean;
  total_fichier: number;
  crees?: number;
  mis_a_jour?: number;
  supprimes?: number;
  attributions_supprimees?: number;
  attributions_cloturees?: number;
  supprimes_apercu?: string[];
  erreurs: { ligne: number; message: string }[];
  avertissements: { ligne: number; message: string }[];
}

// ── Pièces jointes ────────────────────────────────────────────────────────────
const uploadFile = <T,>(url: string, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return ax.post<T>(url, form, { headers: { "Content-Type": "multipart/form-data" } }).then(r => r.data);
};

// Télécharge un fichier protégé (le token est ajouté par l'intercepteur)
const downloadFile = async (url: string, filename: string) => {
  const resp = await ax.get(url, { responseType: "blob" });
  const blobUrl = URL.createObjectURL(resp.data);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.setAttribute("download", filename);
  document.body.appendChild(link); link.click();
  document.body.removeChild(link); URL.revokeObjectURL(blobUrl);
};

// Affiche un fichier dans un nouvel onglet du navigateur (PDF, image) ;
// les autres formats (Word…) sont téléchargés. `win` : onglet ouvert à l'avance
// (au moment du clic) pour ne pas être bloqué par le navigateur.
const VIEWABLE = /^(application\/pdf|image\/|text\/plain)/;
export const ouvrirOnglet = () => {
  const w = window.open("", "_blank");
  if (w) w.document.write("<p style='font-family:sans-serif;color:#64748b;padding:2rem'>Chargement du document…</p>");
  return w;
};
export const openBlob = (blob: Blob, filename: string, win?: Window | null) => {
  const url = URL.createObjectURL(blob);
  if (VIEWABLE.test(blob.type)) {
    const w = win && !win.closed ? win : window.open("", "_blank");
    if (w) {
      w.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
      return;
    }
  } else if (win && !win.closed) {
    win.close();
  }
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link); link.click();
  document.body.removeChild(link); URL.revokeObjectURL(url);
};
const viewFile = async (url: string, filename: string, dejaOuvert?: Window | null) => {
  const win = dejaOuvert ?? ouvrirOnglet();
  try {
    const resp = await ax.get(url, { responseType: "blob" });
    openBlob(resp.data, filename, win);
  } catch (e) {
    win?.close();
    throw e;
  }
};

// ── Matériels ─────────────────────────────────────────────────────────────────
export const materielService = {
  // kind : "rebut" (Hors service) | "perte" (certificat de perte, Volé)
  uploadPiece:   (id: number, kind: "rebut" | "perte", file: File) => uploadFile<Materiel>(`/materiels/${id}/fichier-${kind}`, file),
  downloadPiece: (id: number, kind: "rebut" | "perte", filename: string) => downloadFile(`/materiels/${id}/fichier-${kind}`, filename),
  viewPiece:     (id: number, kind: "rebut" | "perte", filename: string) => viewFile(`/materiels/${id}/fichier-${kind}?inline=true`, filename),
  ficheRebut:    (id: number, ref?: string | null, win?: Window | null) =>
    viewFile(`/materiels/${id}/fiche-rebut`, `fiche_rebut_${ref || id}.pdf`, win),
  deletePiece:   (id: number, kind: "rebut" | "perte") => ax.delete<Materiel>(`/materiels/${id}/fichier-${kind}`).then(r => r.data),
  getAll:   (params?: { statut?: string; type_materiel?: string; etat?: string; projet?: string; assigne?: string; search?: string }) => ax.get<Materiel[]>("/materiels/", { params }).then(r => r.data),
  get:      (id: number)    => ax.get<Materiel>(`/materiels/${id}`).then(r => r.data),
  create:   (data: any)     => ax.post<Materiel>("/materiels/", data).then(r => r.data),
  update:   (id: number, data: any) => ax.patch<Materiel>(`/materiels/${id}`, data).then(r => r.data),
  delete:   (id: number)    => ax.delete(`/materiels/${id}`),
  stats:       ()           => ax.get("/materiels/stats/summary").then(r => r.data),
  statsByType: ()           => ax.get("/materiels/stats/par-type").then(r => r.data),
  statsByBrand:()           => ax.get("/materiels/stats/par-marque").then(r => r.data),
  statsByProjet:()          => ax.get("/materiels/stats/par-projet").then(r => r.data),
  exportExcel: async (params: {
    statut?: string; type_materiel?: string; etat?: string; search?: string;
    projet?: string; assigne?: string;
    date_debut?: string; date_fin?: string; cols?: string;
  }) => {
    const q = new URLSearchParams();
    if (params.statut)        q.set("statut",        params.statut);
    if (params.type_materiel) q.set("type_materiel", params.type_materiel);
    if (params.etat)          q.set("etat",          params.etat);
    if (params.search)        q.set("search",        params.search);
    if (params.projet)        q.set("projet",        params.projet);
    if (params.assigne)       q.set("assigne",       params.assigne);
    if (params.date_debut)    q.set("date_debut",    params.date_debut);
    if (params.date_fin)      q.set("date_fin",      params.date_fin);
    if (params.cols)          q.set("cols",          params.cols);
    const resp = await ax.get(`/materiels/export-excel?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([resp.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href  = url;
    let fname  = "materiels";
    if (params.date_debut) fname += `_du_${params.date_debut}`;
    if (params.date_fin)   fname += `_au_${params.date_fin}`;
    link.setAttribute("download", `${fname}.xlsx`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
  import:   (file: File)   => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ created: number; errors: { ligne: number; message: string }[]; total_lignes: number }>(
      "/materiels/import", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
  // Remplacement complet du parc (admin) — dryRun=true : analyse sans modification
  importRemplacement: (file: File, dryRun: boolean) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<RapportRemplacement>(
      `/materiels/import-remplacement?dry_run=${dryRun}`, form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
  importUpdate: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ updated: number; skipped: number; errors: { ligne: number; message: string }[] }>(
      "/materiels/import-update", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
};

// ── Attributions ──────────────────────────────────────────────────────────────
export const attributionService = {
  uploadDecharge:   (id: number, file: File) => uploadFile<Attribution>(`/attributions/${id}/fichier-decharge`, file),
  downloadDecharge: (id: number, filename: string) => downloadFile(`/attributions/${id}/fichier-decharge`, filename),
  viewDecharge:     (id: number, filename: string) => viewFile(`/attributions/${id}/fichier-decharge?inline=true`, filename),
  // Fiche de décharge à signer (un PDF pour tous les matériels remis à l'employé)
  ficheDecharge: async (attributionIds: number[], win?: Window | null) => {
    const resp = await ax.post("/attributions/decharge", { attribution_ids: attributionIds }, { responseType: "blob" });
    openBlob(resp.data, "fiche_decharge.pdf", win);
  },
  deleteDecharge:   (id: number) => ax.delete<Attribution>(`/attributions/${id}/fichier-decharge`).then(r => r.data),
  getAll:         (params?: { employee_id?: number; statut?: string }) =>
    ax.get<Attribution[]>("/attributions/", { params }).then(r => r.data),
  getByEmployee:  (id: number) => ax.get<Attribution[]>(`/attributions/employee/${id}`).then(r => r.data),
  getByMateriel:  (id: number) => ax.get<Attribution[]>(`/attributions/materiel/${id}`).then(r => r.data),
  transferer:     (id: number, data: any) => ax.post(`/attributions/${id}/transferer`, data).then(r => r.data),
  create:         (data: any)  => ax.post<Attribution>("/attributions/", data).then(r => r.data),
  update:         (id: number, data: any) =>
    ax.patch<Attribution>(`/attributions/${id}`, data).then(r => r.data),
  restituer:      (id: number, data: any) =>
    ax.post<Attribution>(`/attributions/${id}/restitution`, data).then(r => r.data),
  stats:           ()           => ax.get("/attributions/stats/summary").then(r => r.data),
  dechargeUrl:     (id: number) => `${BASE}/templates/decharge/${id}`,
  attestationUrl:  (employeeId: number) => `${BASE}/templates/attestation/employee/${employeeId}`,
  bulkAssign: async (payload: any): Promise<number[]> => {
    const response = await ax.post("/attributions/bulk", payload, { responseType: "blob" });
    const ids = String(response.headers["x-attribution-ids"] || "")
      .split(",").map(s => parseInt(s, 10)).filter(n => !isNaN(n));
    const contentType = String(response.headers["content-type"] || "application/pdf");
    const isDocx = contentType.includes("wordprocessingml");
    const ext  = isDocx ? "docx" : "pdf";
    const blob = new Blob([response.data], { type: contentType });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href  = url;
    link.setAttribute("download", `attestation_assignation.${ext}`);
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
    return ids;
  },
  bulkRecuperation: async (payload: any) => {
    const response = await ax.post("/attributions/bulk-recuperation", payload, { responseType: "blob" });
    const contentType = String(response.headers["content-type"] || "application/pdf");
    const isDocx = contentType.includes("wordprocessingml");
    const ext  = isDocx ? "docx" : "pdf";
    const blob = new Blob([response.data], { type: contentType });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href  = url;
    link.setAttribute("download", `attestation_recuperation.${ext}`);
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
  },
  getActiveByEmployee: (employeeId: number) =>
    ax.get<any[]>("/attributions/", { params: { employee_id: employeeId, statut: "ACTIVE" } }).then(r => r.data),
  exportExcel: async (params?: { date_debut?: string; date_fin?: string; statut?: string; service?: string; search?: string; cols?: string }) => {
    const q = new URLSearchParams();
    if (params?.date_debut) q.set("date_debut", params.date_debut);
    if (params?.date_fin)   q.set("date_fin",   params.date_fin);
    if (params?.statut)     q.set("statut",     params.statut);
    if (params?.service)    q.set("service",    params.service);
    if (params?.search)     q.set("search",     params.search);
    if (params?.cols)       q.set("cols",       params.cols);
    const response = await ax.get(`/attributions/export-excel?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([response.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href  = url;
    let fname  = "attributions";
    if (params?.date_debut) fname += `_du_${params.date_debut}`;
    if (params?.date_fin)   fname += `_au_${params.date_fin}`;
    link.setAttribute("download", `${fname}.xlsx`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
  exportCsv: async (params?: { date_debut?: string; date_fin?: string; statut?: string }) => {
    const q = new URLSearchParams();
    if (params?.date_debut) q.set("date_debut", params.date_debut);
    if (params?.date_fin)   q.set("date_fin",   params.date_fin);
    if (params?.statut)     q.set("statut",     params.statut);
    const response = await ax.get(`/attributions/export?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([response.data], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    const suffix = (params?.date_debut ? `_${params.date_debut}` : "") + (params?.date_fin ? `_au_${params.date_fin}` : "");
    link.setAttribute("download", `attributions${suffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
  exportWithTemplate: async (
    file: File,
    params?: { date_debut?: string; date_fin?: string; statut?: string },
  ) => {
    const q = new URLSearchParams();
    if (params?.date_debut) q.set("date_debut", params.date_debut);
    if (params?.date_fin)   q.set("date_fin",   params.date_fin);
    if (params?.statut)     q.set("statut",     params.statut);
    const form = new FormData();
    form.append("file", file);
    const response = await ax.post(`/attributions/export-template?${q.toString()}`, form, {
      headers: { "Content-Type": "multipart/form-data" },
      responseType: "blob",
    });
    const url  = URL.createObjectURL(new Blob([response.data], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "attributions_filled.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
};

// ── Téléphonie ────────────────────────────────────────────────────────────────
export const simService = {
  getAll:    (params?: { categorie?: string; statut?: string; search?: string }) =>
    ax.get<NumeroSIM[]>("/telephonie/sims", { params }).then(r => r.data),
  create:    (data: any)          => ax.post<NumeroSIM>("/telephonie/sims", data).then(r => r.data),
  update:    (id: number, data: any) => ax.patch<NumeroSIM>(`/telephonie/sims/${id}`, data).then(r => r.data),
  delete:    (id: number)         => ax.delete(`/telephonie/sims/${id}`),
  affecter:    (id: number, data: any) =>
    ax.post<AffectationSIM>(`/telephonie/sims/${id}/affecter`, data).then(r => r.data),
  desaffecter: (id: number, motif?: string) =>
    ax.patch<AffectationSIM>(`/telephonie/sims/${id}/desaffecter`, { motif: motif || null }).then(r => r.data),
  historique:  (id: number) => ax.get<AffectationSIM[]>(`/telephonie/sims/${id}/historique`).then(r => r.data),
  statsCounts: (params?: { categorie?: string; search?: string }) =>
    ax.get<Record<string, number>>("/telephonie/sims/stats-counts", { params }).then(r => r.data),
  exportExcel: async (params?: { categorie?: string; statut?: string; search?: string; cols?: string }) => {
    const q = new URLSearchParams();
    if (params?.categorie) q.set("categorie", params.categorie);
    if (params?.statut)    q.set("statut",    params.statut);
    if (params?.search)    q.set("search",    params.search);
    if (params?.cols)      q.set("cols",      params.cols);
    const resp = await ax.get(`/telephonie/sims/export-excel?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([resp.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href  = url; link.setAttribute("download", "numeros_sim.xlsx");
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
  },
  exportCsv: async (params?: { categorie?: string; statut?: string; search?: string }) => {
    const q = new URLSearchParams();
    if (params?.categorie) q.set("categorie", params.categorie);
    if (params?.statut)    q.set("statut",    params.statut);
    if (params?.search)    q.set("search",    params.search);
    const response = await ax.get(`/telephonie/sims/export?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([response.data], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "numeros_sim.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
  importSims: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ created: number; updated: number; errors: { ligne: number; message: string }[]; total_lignes: number }>(
      "/telephonie/sims/import", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
  statsPeriodes: (categorie?: string) =>
    ax.get<{ mois: number; annee: number }[]>("/telephonie/sims/stats/periodes", { params: { categorie } }).then(r => r.data),
  statsMensuel: (mois: number, annee: number, categorie?: string) =>
    ax.get<{ mois: number; annee: number; total: number; nombre_numeros: number }>(
      "/telephonie/sims/stats/mensuel", { params: { mois, annee, categorie } }
    ).then(r => r.data),
  statsEcart: (mois1: number, annee1: number, mois2: number, annee2: number, categorie?: string) =>
    ax.get<{
      periode1: { mois: number; annee: number; total: number; nombre_numeros: number };
      periode2: { mois: number; annee: number; total: number; nombre_numeros: number };
      ecart: number; ecart_pct: number | null;
    }>("/telephonie/sims/stats/ecart", { params: { mois1, annee1, mois2, annee2, categorie } }).then(r => r.data),
  statsEvolution: (categorie?: string) =>
    ax.get<{
      mois: number; annee: number; total: number; nombre_numeros: number;
      ecart: number | null; ecart_pct: number | null;
    }[]>("/telephonie/sims/stats/evolution", { params: { categorie } }).then(r => r.data),
  statsMensuelDetail: (mois: number, annee: number, categorie?: string) =>
    ax.get<{
      mois: number; annee: number; total_count: number; total_montant: number;
      par_statut: Record<string, { count: number; montant: number }>;
    }>("/telephonie/sims/stats/mensuel-detail", { params: { mois, annee, categorie } }).then(r => r.data),
};

export const siteService = {
  getAll:  (params?: { search?: string }) =>
    ax.get<SiteGSM[]>("/telephonie/sites", { params }).then(r => r.data),
  create:  (data: any) => ax.post<SiteGSM>("/telephonie/sites", data).then(r => r.data),
  update:  (id: number, data: any) => ax.patch<SiteGSM>(`/telephonie/sites/${id}`, data).then(r => r.data),
  delete:  (id: number) => ax.delete(`/telephonie/sites/${id}`),
  exportCsv: async () => {
    const response = await ax.get("/telephonie/sites/export", { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([response.data], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "sites_rms.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
  exportExcel: async (params?: { filter_sim?: string; search?: string; cols?: string; date_debut?: string; date_fin?: string }) => {
    const q = new URLSearchParams();
    if (params?.filter_sim)  q.set("filter_sim",  params.filter_sim);
    if (params?.search)      q.set("search",      params.search);
    if (params?.cols)        q.set("cols",         params.cols);
    if (params?.date_debut)  q.set("date_debut",  params.date_debut);
    if (params?.date_fin)    q.set("date_fin",    params.date_fin);
    const resp = await ax.get(`/telephonie/sites/export-excel?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([resp.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    let fname = "sites_rms";
    if (params?.date_debut) fname += `_du_${params.date_debut}`;
    if (params?.date_fin)   fname += `_au_${params.date_fin}`;
    link.href = url; link.setAttribute("download", `${fname}.xlsx`);
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
  },
  importSites: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ created: number; updated: number; affecte?: number; sims_crees?: number; errors: { ligne: number; message: string }[]; total_lignes: number }>(
      "/telephonie/sites/import", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
  facturation: (id: number) =>
    ax.get<{ sim_numero: string | null; lignes: { mois: number; annee: number; operateur: string | null; montant: number | null; montant_ttc: number | null; solde_facture: number | null }[] }>(
      `/telephonie/sites/${id}/facturation`
    ).then(r => r.data),
  statsPeriodes: () =>
    ax.get<{ mois: number; annee: number }[]>("/telephonie/sites/stats/periodes").then(r => r.data),
  statsMensuel: (mois: number, annee: number) =>
    ax.get<{ mois: number; annee: number; total: number; nombre_numeros: number }>(
      "/telephonie/sites/stats/mensuel", { params: { mois, annee } }
    ).then(r => r.data),
  statsEcart: (mois1: number, annee1: number, mois2: number, annee2: number) =>
    ax.get<{
      periode1: { mois: number; annee: number; total: number; nombre_numeros: number };
      periode2: { mois: number; annee: number; total: number; nombre_numeros: number };
      ecart: number; ecart_pct: number | null;
    }>("/telephonie/sites/stats/ecart", { params: { mois1, annee1, mois2, annee2 } }).then(r => r.data),
  statsEvolution: () =>
    ax.get<{
      mois: number; annee: number; total: number; nombre_numeros: number;
      ecart: number | null; ecart_pct: number | null;
    }[]>("/telephonie/sites/stats/evolution").then(r => r.data),
};

export const vehiculeService = {
  getAll:  () => ax.get<Vehicule[]>("/telephonie/vehicules").then(r => r.data),
  create:  (data: any) => ax.post<Vehicule>("/telephonie/vehicules", data).then(r => r.data),
  update:  (id: number, data: any) => ax.patch<Vehicule>(`/telephonie/vehicules/${id}`, data).then(r => r.data),
  delete:  (id: number) => ax.delete(`/telephonie/vehicules/${id}`),
  exportCsv: async () => {
    const response = await ax.get("/telephonie/vehicules/export", { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([response.data], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "vehicules.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
  exportExcel: async (params?: { filter_sim?: string; search?: string; cols?: string; date_debut?: string; date_fin?: string }) => {
    const q = new URLSearchParams();
    if (params?.filter_sim)  q.set("filter_sim",  params.filter_sim);
    if (params?.search)      q.set("search",      params.search);
    if (params?.cols)        q.set("cols",         params.cols);
    if (params?.date_debut)  q.set("date_debut",  params.date_debut);
    if (params?.date_fin)    q.set("date_fin",    params.date_fin);
    const resp = await ax.get(`/telephonie/vehicules/export-excel?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([resp.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    let fname = "vehicules";
    if (params?.date_debut) fname += `_du_${params.date_debut}`;
    if (params?.date_fin)   fname += `_au_${params.date_fin}`;
    link.href = url; link.setAttribute("download", `${fname}.xlsx`);
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
  },
  importVehicules: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ created: number; updated: number; errors: { ligne: number; message: string }[]; total_lignes: number }>(
      "/telephonie/vehicules/import", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
};

// ── Import global ────────────────────────────────────────────────────────────
export interface ImportGlobalResult {
  employes: {
    created: number; updated: number; affecte: number;
    errors: string[];
  };
  vehicules: {
    created_sim: number; updated_sim: number;
    created_vehicule: number; updated_vehicule: number;
    affecte: number; errors: string[];
  };
  sites: {
    created: number; updated: number; affecte: number;
    sims_crees: number; relinked: number; errors: { ligne: number; message: string }[];
    total_lignes: number;
  };
}

export interface ImportGlobalLog {
  id:          number;
  nom_fichier: string | null;
  utilisateur: string | null;
  resultat:    string | null;
  created_at:  string;
}

export const importGlobalService = {
  importer: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<ImportGlobalResult>(
      "/telephonie/import-global", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
  historique: () =>
    ax.get<ImportGlobalLog[]>("/telephonie/import-global/historique").then(r => r.data),
};

// ── Factures ──────────────────────────────────────────────────────────────────
export const factureService = {
  getAll:       (params?: { annee?: number }) =>
    ax.get<FactureTelecom[]>("/factures/", { params }).then(r => r.data),
  get:          (id: number) => ax.get<FactureTelecom>(`/factures/${id}`).then(r => r.data),
  importer:     (file: File, meta: { mois: number; annee: number; operateur?: string; notes?: string }) => {
    const form = new FormData();
    form.append("file", file);
    form.append("mois", String(meta.mois));
    form.append("annee", String(meta.annee));
    if (meta.operateur) form.append("operateur", meta.operateur);
    if (meta.notes)     form.append("notes", meta.notes);
    return ax.post<ImportResult>("/factures/import", form, {
      headers: { "Content-Type": "multipart/form-data" },
    }).then(r => r.data);
  },
  delete:       (id: number) => ax.delete(`/factures/${id}`),
  exportExcel: async (params?: { annee?: number; mois?: number }) => {
    const q = new URLSearchParams();
    if (params?.annee) q.set("annee", String(params.annee));
    if (params?.mois)  q.set("mois",  String(params.mois));
    const resp = await ax.get(`/factures/export-excel?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([resp.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `factures_${params?.annee ?? "all"}${params?.mois ? `_${String(params.mois).padStart(2,"0")}` : ""}.xlsx`);
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
  },
  statsMensuel: (annee: number) => ax.get("/factures/stats/mensuel", { params: { annee } }).then(r => r.data),
};

// ── Templates Word ────────────────────────────────────────────────────────────
export const templateService = {
  info: () => ax.get<Record<string, {
    uploaded: boolean; size_kb?: number;
    placeholders: Array<{ raw: string; canonical: string }>;
    text?: string;
  }>>("/templates/info").then(r => r.data),

  upload: async (type: "attestation" | "recuperation" | "decharge", file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ message: string; filename: string; placeholders: Array<{ raw: string; canonical: string }> }>(
      `/templates/${type}/upload`, form,
      { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },

  delete: (type: "attestation" | "recuperation" | "decharge") =>
    ax.delete(`/templates/${type}`).then(r => r.data),

  attestationUrl:  (employeeId: number)    => `${BASE}/templates/attestation/employee/${employeeId}`,
  dechargeUrl:     (attributionId: number) => `${BASE}/templates/decharge/${attributionId}`,
};

// ── Planning ──────────────────────────────────────────────────────────────────
export const planningService = {
  list:   (params?: { date_debut?: string; date_fin?: string; statut?: string; responsable?: string }) =>
    ax.get<any[]>("/planning/", { params }).then(r => r.data),
  create: (data: any) => ax.post<any>("/planning/", data).then(r => r.data),
  update: (id: number, data: any) => ax.patch<any>(`/planning/${id}`, data).then(r => r.data),
  delete: (id: number) => ax.delete(`/planning/${id}`),
};

// ── Licences ──────────────────────────────────────────────────────────────────
export const licenceService = {
  list:             (search?: string) => ax.get<any[]>("/licences/", { params: search ? { search } : {} }).then(r => r.data),
  create:           (data: any)       => ax.post<any>("/licences/", data).then(r => r.data),
  update:           (id: number, data: any) => ax.patch<any>(`/licences/${id}`, data).then(r => r.data),
  delete:           (id: number)      => ax.delete(`/licences/${id}`),
  addAttribution:   (licenceId: number, data: any) => ax.post<any>(`/licences/${licenceId}/attributions`, data).then(r => r.data),
  removeAttribution:(licenceId: number, attrId: number) => ax.delete(`/licences/${licenceId}/attributions/${attrId}`),
};

// ── Flotte SIM ────────────────────────────────────────────────────────────────
export const flotteSimService = {
  importFichier: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return ax.post<{ message: string; stats: Record<string, number>; total: number }>(
      "/sims/import", form, { headers: { "Content-Type": "multipart/form-data" } }
    ).then(r => r.data);
  },
  mobiles:    (search?: string) => ax.get<any[]>("/sims/mobiles",    { params: search ? { search } : {} }).then(r => r.data),
  gps:        (search?: string) => ax.get<any[]>("/sims/gps",        { params: search ? { search } : {} }).then(r => r.data),
  rmsOrange:  (search?: string) => ax.get<any[]>("/sims/rms-orange", { params: search ? { search } : {} }).then(r => r.data),
  rmsFree:    (search?: string) => ax.get<any[]>("/sims/rms-free",   { params: search ? { search } : {} }).then(r => r.data),
  alertes:    () => ax.get<{ total: number; seuil: string; alertes: any[] }>("/sims/alertes").then(r => r.data),
  stats:      () => ax.get<{ mobiles: number; gps: number; rms_orange: number; rms_free: number; alertes: number }>("/sims/stats").then(r => r.data),
};

// ── Export Global ─────────────────────────────────────────────────────────────
export interface ExportLogEntry {
  id: number;
  user_name: string;
  filename: string;
  filters: Record<string, string | number>;
  nb_rows: Record<string, number>;
  created_at: string;
}

export const exportGlobalService = {
  getLogs: () => ax.get<ExportLogEntry[]>("/export-global/logs").then(r => r.data),

  export: async (params?: {
    mat_statut?: string; mat_type?: string;
    att_statut?: string;
    sim_categorie?: string; sim_statut?: string;
    site_filter_sim?: string;
    veh_filter_sim?: string;
    fact_annee?: number; fact_mois?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.mat_statut)      q.set("mat_statut",      params.mat_statut);
    if (params?.mat_type)        q.set("mat_type",        params.mat_type);
    if (params?.att_statut)      q.set("att_statut",      params.att_statut);
    if (params?.sim_categorie)   q.set("sim_categorie",   params.sim_categorie);
    if (params?.sim_statut)      q.set("sim_statut",      params.sim_statut);
    if (params?.site_filter_sim) q.set("site_filter_sim", params.site_filter_sim);
    if (params?.veh_filter_sim)  q.set("veh_filter_sim",  params.veh_filter_sim);
    if (params?.fact_annee)      q.set("fact_annee",      String(params.fact_annee));
    if (params?.fact_mois)       q.set("fact_mois",       String(params.fact_mois));
    const resp = await ax.get(`/export-global?${q.toString()}`, { responseType: "blob" });
    const url  = URL.createObjectURL(new Blob([resp.data],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href = url;
    const date = new Date().toISOString().slice(0, 10);
    link.setAttribute("download", `export_global_${date}.xlsx`);
    document.body.appendChild(link); link.click();
    document.body.removeChild(link); URL.revokeObjectURL(url);
  },
};

// ── Employés (proxy eRh-App) ──────────────────────────────────────────────────
export const employeeService = {
  search: (search: string, status = "ACTIVE") =>
    ax.get<Employee[]>("/employees/", { params: { search, status } }).then(r => r.data),
  get: (matricule: number) =>
    ax.get<Employee>(`/employees/${matricule}`).then(r => r.data),
};
