// Cliente de API minimalista compartilhado entre catalogo e admin.
window.API = (function () {
  const TOKEN_KEY = 'mkt_admin_token';

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }
  function setToken(t) {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  }

  async function req(method, url, { body, auth = false, isForm = false } = {}) {
    const headers = {};
    if (auth) headers['Authorization'] = 'Bearer ' + getToken();
    let payload = body;
    if (body && !isForm) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(url, { method, headers, body: payload });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const err = new Error((data && data.error) || res.statusText);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function download(url, filename) {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + getToken() } });
    if (!res.ok) throw new Error('Falha ao baixar arquivo');
    const href = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(href);
  }

  return {
    getToken,
    setToken,
    // Publico
    listAds: (params = {}) => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
      return req('GET', '/api/ads?' + q.toString());
    },
    getAd: (id) => req('GET', '/api/ads/' + id),
    categories: () => req('GET', '/api/categories'),
    // Admin
    login: (password) => req('POST', '/api/admin/login', { body: { password } }),
    logout: () => req('POST', '/api/admin/logout', { auth: true }),
    stats: () => req('GET', '/api/admin/stats', { auth: true }),
    adminAds: (params = {}) => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
      return req('GET', '/api/admin/ads?' + q.toString(), { auth: true });
    },
    createAd: (formData) => req('POST', '/api/admin/ads', { body: formData, auth: true, isForm: true }),
    updateAd: (id, patch) => req('PUT', '/api/admin/ads/' + id, { body: patch, auth: true }),
    addImages: (id, formData) => req('POST', `/api/admin/ads/${id}/images`, { body: formData, auth: true, isForm: true }),
    removeImage: (id, image) => req('DELETE', `/api/admin/ads/${id}/images`, { body: { image }, auth: true }),
    approve: (id) => req('POST', `/api/admin/ads/${id}/approve`, { auth: true }),
    reject: (id) => req('POST', `/api/admin/ads/${id}/reject`, { auth: true }),
    archive: (id) => req('POST', `/api/admin/ads/${id}/archive`, { auth: true }),
    remove: (id) => req('DELETE', '/api/admin/ads/' + id, { auth: true }),
    companies: () => req('GET', '/api/admin/companies', { auth: true }),
    createCompany: (body) => req('POST', '/api/admin/companies', { body, auth: true }),
    updateCompany: (code, body) => req('PUT', `/api/admin/companies/${code}`, { body, auth: true }),
    deleteCompany: (code) => req('DELETE', `/api/admin/companies/${code}`, { auth: true }),
    sell: (id, body) => req('POST', `/api/admin/ads/${id}/sell`, { body, auth: true }),
    sales: (params = {}) => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
      return req('GET', '/api/admin/sales?' + q.toString(), { auth: true });
    },
    reconciliations: (params = {}) => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
      return req('GET', '/api/admin/reconciliations?' + q.toString(), { auth: true });
    },
    createReconciliation: (body) => req('POST', '/api/admin/reconciliations', { body, auth: true }),
    reconciliationReady: (id) => req('POST', `/api/admin/reconciliations/${id}/ready`, { auth: true }),
    reconciliationPaid: (id, body) => req('POST', `/api/admin/reconciliations/${id}/paid`, { body, auth: true }),
    reconciliationCancel: (id) => req('POST', `/api/admin/reconciliations/${id}/cancel`, { auth: true }),
    monthlyReport: (month) => req('GET', `/api/admin/reports/monthly?month=${encodeURIComponent(month)}`, { auth: true }),
    generateMonthly: (month) => req('POST', `/api/admin/reports/monthly/${month}/generate`, { auth: true }),
    closeMonthly: (month) => req('POST', `/api/admin/reports/monthly/${month}/close`, { auth: true }),
    downloadReconciliation: (id) => download(`/api/admin/reconciliations/${id}/export.csv`, `conciliacao-${id.slice(0, 8)}.csv`),
    downloadMonthlyOverview: (month) => download(`/api/admin/reports/monthly/${month}/overview.csv`, `fechamento-${month}-geral.csv`),
    downloadMonthlyCompany: (month, code) => download(`/api/admin/reports/monthly/${month}/companies/${code}.csv`, `fechamento-${month}-empresa-${code}.csv`),
  };
})();
