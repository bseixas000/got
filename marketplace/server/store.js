// Seleciona o backend de dados em tempo de carga:
//   - Supabase Postgres  (se SUPABASE_URL/SERVICE_ROLE_KEY estiverem definidos)
//   - Arquivo JSON local (caso contrario) -> mantem o modo local funcionando.
// As funcoes tem a mesma assinatura nos dois; no JSON sao sincronas, mas os
// chamadores usam `await` (que funciona igual sobre valores sincronos).
import { config } from './config.js';

const impl = config.supabase.enabled ? await import('./db.supabase.js') : await import('./db.js');

export const listAds = impl.listAds;
export const getAd = impl.getAd;
export const createAd = impl.createAd;
export const updateAd = impl.updateAd;
export const deleteAd = impl.deleteAd;
export const addImages = impl.addImages;
export const stats = impl.stats;
export const categories = impl.categories;

// Reservas
export const createReservation = impl.createReservation;
export const getReservation = impl.getReservation;
export const listReservations = impl.listReservations;
export const updateReservation = impl.updateReservation;
export const activeReservation = impl.activeReservation;
export const releaseExpiredReservations = impl.releaseExpiredReservations;

// Rascunhos do Telegram
export const getTgDraft = impl.getTgDraft;
export const saveTgDraft = impl.saveTgDraft;
export const deleteTgDraft = impl.deleteTgDraft;

// Analytics
export const incrementAdViews = impl.incrementAdViews;
export const trackEvent = impl.trackEvent;
export const analyticsSummary = impl.analyticsSummary;
export const adViewsSeries = impl.adViewsSeries;

// Empresas (agrupador interno)
export const listCompanies = impl.listCompanies;
export const getCompany = impl.getCompany;
export const createCompany = impl.createCompany;
export const updateCompany = impl.updateCompany;
export const deleteCompany = impl.deleteCompany;

// Financeiro
export const confirmSale = impl.confirmSale;
export const hasFinancialSale = impl.hasFinancialSale;
export const listSales = impl.listSales;
export const createReconciliation = impl.createReconciliation;
export const listReconciliations = impl.listReconciliations;
export const getReconciliation = impl.getReconciliation;
export const updateReconciliationStatus = impl.updateReconciliationStatus;
export const getMonthlyReport = impl.getMonthlyReport;
export const generateMonthlyReport = impl.generateMonthlyReport;
