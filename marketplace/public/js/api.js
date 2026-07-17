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

  async function req(method, url, { body, auth = false, isForm = false, extraHeaders = null } = {}) {
    const headers = {};
    if (auth) headers['Authorization'] = 'Bearer ' + getToken();
    if (extraHeaders) Object.assign(headers, extraHeaders);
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

  return {
    getToken,
    setToken,
    // Publico
    listAds: (params = {}) => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
      return req('GET', '/api/ads?' + q.toString());
    },
    // Envia o token de admin (se logado neste navegador) para a visita do
    // OPERADOR nao contar nas metricas.
    getAd: (id) => {
      const t = getToken();
      return req('GET', '/api/ads/' + id, t ? { extraHeaders: { 'x-admin-token': t } } : {});
    },
    categories: () => req('GET', '/api/categories'),
    reserve: (id, data) => req('POST', `/api/ads/${id}/reserve`, { body: data }),
    config: () => req('GET', '/api/config'),
    // Envia eventos de analytics sem bloquear a navegacao (sendBeacon quando possivel).
    track: (payload) => {
      try {
        const body = JSON.stringify(payload);
        if (navigator.sendBeacon) {
          navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
          return Promise.resolve();
        }
        return fetch('/api/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => {});
      } catch {
        return Promise.resolve();
      }
    },
    // Admin
    login: (password) => req('POST', '/api/admin/login', { body: { password } }),
    logout: () => req('POST', '/api/admin/logout', { auth: true }),
    stats: () => req('GET', '/api/admin/stats', { auth: true }),
    adminAds: (params = {}) => {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
      return req('GET', '/api/admin/ads?' + q.toString(), { auth: true });
    },
    getAdAdmin: (id) => req('GET', '/api/admin/ads/' + id, { auth: true }),
    createAd: (formData) => req('POST', '/api/admin/ads', { body: formData, auth: true, isForm: true }),
    updateAd: (id, patch) => req('PUT', '/api/admin/ads/' + id, { body: patch, auth: true }),
    addImages: (id, formData) => req('POST', `/api/admin/ads/${id}/images`, { body: formData, auth: true, isForm: true }),
    removeImage: (id, image) => req('DELETE', `/api/admin/ads/${id}/images`, { body: { image }, auth: true }),
    approve: (id) => req('POST', `/api/admin/ads/${id}/approve`, { auth: true }),
    reject: (id) => req('POST', `/api/admin/ads/${id}/reject`, { auth: true }),
    archive: (id) => req('POST', `/api/admin/ads/${id}/archive`, { auth: true }),
    remove: (id) => req('DELETE', '/api/admin/ads/' + id, { auth: true }),
    sell: (id) => req('POST', `/api/admin/ads/${id}/sell`, { auth: true }),
    unsell: (id) => req('POST', `/api/admin/ads/${id}/unsell`, { auth: true }),
    analytics: (days = 30) => req('GET', '/api/admin/analytics?days=' + days, { auth: true }),
    adViewsSeries: (id, days = 30) => req('GET', `/api/admin/ads/${id}/views-series?days=` + days, { auth: true }),
    companies: () => req('GET', '/api/admin/companies', { auth: true }),
    createCompany: (data) => req('POST', '/api/admin/companies', { body: data, auth: true }),
    updateCompany: (code, data) => req('PUT', '/api/admin/companies/' + code, { body: data, auth: true }),
    deleteCompany: (code) => req('DELETE', '/api/admin/companies/' + code, { auth: true }),
    reservations: (id) => req('GET', `/api/admin/ads/${id}/reservations`, { auth: true }),
    releaseReservation: (id) => req('POST', `/api/admin/reservations/${id}/release`, { auth: true }),
  };
})();
