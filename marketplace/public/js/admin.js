// Painel do operador: login, lista com filtros, detalhe/edição, venda e reservas.
(function () {
  const el = (id) => document.getElementById(id);
  const loginBox = el('login');
  const app = el('app');
  const list = el('list');
  const adminEmpty = el('admin-empty');
  const detailModal = el('detail-modal');
  const detailBody = el('detail-body');

  const state = { status: 'backlog', search: '', category: '', sold: '', date: '', company: '' };
  let companies = []; // cache do cadastro de empresas (agrupador interno)

  const esc = (s = '') =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const attr = (s = '') => esc(s).replace(/'/g, '&#39;');
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
  const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');

  const debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };

  function toast(msg, kind = 'ok') {
    const t = el('toast');
    t.textContent = msg;
    t.className = 'toast ' + kind;
    setTimeout(() => t.classList.add('hidden'), 2600);
  }

  const SOURCE_BADGE = { telegram: '📨', email: '✉️', whatsapp: '🟢', manual: '✍️' };
  const STATUS_LABEL = { backlog: 'Em revisão', published: 'Publicado', rejected: 'Rejeitado', archived: 'Arquivado' };

  // ---- Login ----
  function showApp() {
    loginBox.classList.add('hidden');
    app.classList.remove('hidden');
    loadCategoryFilter();
    loadCompanies();
    refresh();
  }
  function showLogin() {
    app.classList.add('hidden');
    loginBox.classList.remove('hidden');
  }

  el('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = el('login-error');
    err.classList.add('hidden');
    try {
      const { token } = await API.login(el('login-password').value);
      API.setToken(token);
      el('login-password').value = '';
      showApp();
    } catch (ex) {
      err.textContent = ex.status === 401 ? 'Senha incorreta.' : 'Erro ao entrar.';
      err.classList.remove('hidden');
    }
  });

  el('logout-btn').addEventListener('click', async () => {
    try {
      await API.logout();
    } catch {}
    API.setToken('');
    showLogin();
  });

  // ---- Stats + filtros ----
  async function loadStats() {
    try {
      const s = await API.stats();
      el('stats').innerHTML = `
        <span class="stat"><b>${s.backlog}</b> em revisão</span>
        <span class="stat"><b>${s.published}</b> publicados</span>
        <span class="stat"><b>${s.sold ?? 0}</b> vendidos</span>
        <span class="stat"><b>${s.total}</b> no total</span>`;
      el('badge-backlog').textContent = s.backlog;
      el('badge-backlog').style.display = s.backlog ? '' : 'none';
    } catch (ex) {
      if (ex.status === 401) showLogin();
    }
  }

  // Popula o filtro de categorias a partir de todos os anúncios.
  async function loadCategoryFilter() {
    try {
      const { ads } = await API.adminAds({ sort: 'recent' });
      const cats = [...new Set(ads.map((a) => a.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      const sel = el('filter-category');
      const current = sel.value;
      sel.innerHTML =
        '<option value="">Todas categorias</option>' +
        cats.map((c) => `<option value="${attr(c)}">${esc(c)}</option>`).join('');
      sel.value = current;
    } catch {}
  }

  // ---- Empresas: cache + selects -----------------------------------------
  async function loadCompanies() {
    try {
      companies = (await API.companies()).companies || [];
    } catch {
      companies = [];
    }
    // Filtro da barra
    const filter = el('filter-company');
    const cur = filter.value;
    filter.innerHTML =
      '<option value="">Todas empresas</option>' +
      companies.map((c) => `<option value="${attr(c.code)}">${attr(c.code)} · ${esc(c.name)}</option>`).join('');
    filter.value = cur;
    // Select do formulario de novo anuncio
    fillCompanySelect(el('new-company'), '');
  }

  function fillCompanySelect(sel, selected) {
    if (!sel) return;
    sel.innerHTML =
      '<option value="">— sem empresa —</option>' +
      companies
        .map(
          (c) =>
            `<option value="${attr(c.code)}" ${c.code === selected ? 'selected' : ''}>${attr(c.code)} · ${esc(c.name)}</option>`
        )
        .join('');
  }

  // Codigo composto interno: 001·NNB-000021 (so o do item quando sem empresa).
  const composedRef = (ad) => (ad.companyCode ? `${ad.companyCode}·${ad.ref || ''}` : ad.ref || '');

  const analyticsSection = el('analytics-section');
  const filtersBar = document.querySelector('.filters-bar');

  function showListView() {
    analyticsSection.classList.add('hidden');
    list.classList.remove('hidden');
    filtersBar.classList.remove('hidden');
  }
  function showAnalyticsView() {
    list.classList.add('hidden');
    adminEmpty.classList.add('hidden');
    filtersBar.classList.add('hidden');
    analyticsSection.classList.remove('hidden');
    loadAnalytics();
  }

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      if (tab.id === 'tab-analytics') return showAnalyticsView();
      showListView();
      state.status = tab.dataset.status;
      loadList();
    });
  });

  el('admin-search').addEventListener(
    'input',
    debounce((e) => {
      state.search = e.target.value.trim();
      loadList();
    }, 300)
  );
  el('filter-category').addEventListener('change', (e) => {
    state.category = e.target.value;
    loadList();
  });
  el('filter-sold').addEventListener('change', (e) => {
    state.sold = e.target.value;
    loadList();
  });
  el('filter-company').addEventListener('change', (e) => {
    state.company = e.target.value;
    loadList();
  });
  el('filter-date').addEventListener('change', (e) => {
    state.date = e.target.value;
    loadList();
  });

  function fromForDate(days) {
    if (!days) return undefined;
    const d = new Date();
    d.setDate(d.getDate() - Number(days) + 1);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }

  // ---- Lista (linhas) ----
  function rowHtml(ad) {
    const img = ad.images && ad.images[0];
    const thumb = img
      ? `<img class="row-thumb" src="${esc(img)}" alt="" loading="lazy" />`
      : `<div class="row-thumb row-thumb--empty">—</div>`;
    const badges = [
      `<span class="status-badge status-${ad.status}">${STATUS_LABEL[ad.status] || ad.status}</span>`,
      ad.soldAt ? '<span class="status-badge status-sold">Vendido</span>' : '',
      ad.reserved ? '<span class="status-badge status-reserved">Reservado</span>' : '',
    ].join('');
    return `
      <div class="row" data-id="${esc(ad.id)}" tabindex="0">
        ${thumb}
        <div class="row-main">
          <div class="row-title">${esc(ad.title)}</div>
          <div class="row-sub">
            <span class="row-ref" title="${attr(ad.companyName || '')}">${esc(composedRef(ad))}</span>
            <span>${SOURCE_BADGE[ad.source] || ''} ${esc(ad.category || 'sem categoria')}</span>
          </div>
        </div>
        <div class="row-price">${esc(ad.priceFormatted)}</div>
        <div class="row-badges">${badges}</div>
        <div class="row-metrics">
          <span title="Visualizações">👁 ${ad.views ?? 0}</span>
          <span title="Dias em catálogo">📅 ${ad.daysInCatalog ?? 0}d</span>
          <span title="Reservas">🔖 ${ad.reserveCount ?? 0}</span>
        </div>
        <div class="row-date">${esc(fmtDate(ad.publishedAt || ad.createdAt))}</div>
      </div>`;
  }

  function sectionHtml(title, ads) {
    if (!ads.length) return '';
    return `<div class="row-section-title">${esc(title)} · ${ads.length}</div>` + ads.map(rowHtml).join('');
  }

  async function loadList() {
    list.setAttribute('aria-busy', 'true');
    try {
      const params = {
        status: state.status,
        search: state.search,
        category: state.category,
        sold: state.sold,
        from: fromForDate(state.date),
        company: state.company,
        sort: 'recent',
      };
      const { ads, count } = await API.adminAds(params);
      adminEmpty.classList.toggle('hidden', count > 0);

      if (state.sold === '') {
        // Separa vendidos e não vendidos.
        const unsold = ads.filter((a) => !a.soldAt);
        const sold = ads.filter((a) => a.soldAt);
        list.innerHTML = sectionHtml('Não vendidos', unsold) + sectionHtml('Vendidos', sold);
      } else {
        list.innerHTML = ads.map(rowHtml).join('');
      }
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro ao carregar.', 'err');
    } finally {
      list.removeAttribute('aria-busy');
    }
  }

  list.addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    if (row) openDetail(row.dataset.id);
  });
  list.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const row = e.target.closest('.row');
      if (row) openDetail(row.dataset.id);
    }
  });

  // ---- Detalhe / edição (modal) ----
  let currentAd = null;

  function detailHtml(ad, reservations) {
    const thumbs = (ad.images || [])
      .map(
        (im) =>
          `<div class="thumb"><img src="${esc(im)}" alt="" /><button class="thumb-del" data-img="${attr(im)}" title="Remover">&times;</button></div>`
      )
      .join('');
    const resRows = reservations.length
      ? reservations
          .map(
            (r) => `
        <div class="res-row">
          <div>
            <b>${esc(r.buyerName)}</b> · ${esc(r.buyerEmail)}<br>
            <span class="res-meta">CPF ${esc(r.cpfMasked || '—')} · ${esc(fmtDateTime(r.createdAt))} · expira ${esc(fmtDateTime(r.expiresAt))}</span>
          </div>
          <div class="res-status">
            <span class="res-badge res-${r.status}">${esc(r.status)}</span>
            ${r.status === 'active' ? `<button class="btn btn-ghost btn-sm" data-release="${esc(r.id)}">Liberar</button>` : ''}
          </div>
        </div>`
          )
          .join('')
      : '<p class="res-empty">Nenhuma reserva.</p>';

    const priceVal = ad.price != null ? ad.price : '';
    return `
      <div class="detail-head">
        <h2>${esc(composedRef(ad))} <span class="status-badge status-${ad.status}">${STATUS_LABEL[ad.status] || ad.status}</span>
          ${ad.soldAt ? '<span class="status-badge status-sold">Vendido</span>' : ''}
          ${ad.reserved ? '<span class="status-badge status-reserved">Reservado</span>' : ''}
        </h2>
        <div class="detail-sub">${SOURCE_BADGE[ad.source] || ''} ${esc(ad.source)} · publicado ${esc(fmtDate(ad.publishedAt || ad.createdAt))} · ${ad.daysInCatalog ?? 0} dias em catálogo</div>
      </div>

      <div class="ad-images">${thumbs || '<div class="no-img">sem imagens</div>'}
        <label class="thumb-add" title="Adicionar imagens">＋<input type="file" accept="image/*" multiple hidden data-add-img /></label>
      </div>

      <div class="ad-fields">
        <label class="fld">Título<input data-f="title" value="${attr(ad.title)}" /></label>
        <div class="fld-row">
          <label class="fld">Preço (R$)<input data-f="price" type="number" step="0.01" value="${priceVal}" placeholder="a combinar" /></label>
          <label class="fld">Categoria<input data-f="category" value="${attr(ad.category || '')}" placeholder="—" /></label>
        </div>
        <label class="fld">Empresa<select data-f="companyCode" id="detail-company"></select></label>
        <label class="fld">Descrição<textarea data-f="description" rows="3">${esc(ad.description || '')}</textarea></label>
        <label class="fld">Contato<input data-f="contact" value="${attr(ad.contact || '')}" placeholder="—" /></label>
      </div>

      <div class="ad-actions">
        <button class="btn btn-save" data-act="save">Salvar</button>
        ${ad.status !== 'published' ? '<button class="btn btn-approve" data-act="approve">✓ Publicar</button>' : '<button class="btn btn-ghost" data-act="archive">Despublicar</button>'}
        ${ad.status !== 'rejected' ? '<button class="btn btn-reject" data-act="reject">Rejeitar</button>' : ''}
        ${ad.soldAt ? '<button class="btn btn-ghost" data-act="unsell">Desfazer venda</button>' : '<button class="btn btn-sold" data-act="sell">💰 Confirmar venda</button>'}
        <button class="btn btn-danger" data-act="delete">Excluir</button>
      </div>

      <div class="res-block">
        <h3>Visualizações · últimos 30 dias <span class="detail-views-total">(total: ${ad.views ?? 0})</span></h3>
        <div class="detail-chart-wrap">
          <div id="detail-chart" class="chart"><p class="loading">Carregando…</p></div>
          <div id="detail-chart-tooltip" class="chart-tooltip hidden"></div>
        </div>
      </div>

      <div class="res-block">
        <h3>Reservas (${reservations.length})</h3>
        ${resRows}
      </div>`;
  }

  async function openDetail(id) {
    detailModal.classList.remove('hidden');
    detailBody.innerHTML = '<p class="loading">Carregando…</p>';
    document.body.style.overflow = 'hidden';
    try {
      const [ad, resp] = await Promise.all([API.getAdAdmin(id), API.reservations(id)]);
      currentAd = ad;
      detailBody.innerHTML = detailHtml(ad, resp.reservations || []);
      fillCompanySelect(el('detail-company'), ad.companyCode || '');
      loadDetailChart(id);
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      detailBody.innerHTML = '<p class="loading">Erro ao carregar.</p>';
    }
  }

  // Grafico de visualizacoes do anuncio (serie de eventos; passa a contar a
  // partir da ativacao do analytics — o total historico fica no contador).
  async function loadDetailChart(id) {
    const wrap = el('detail-chart');
    if (!wrap) return;
    try {
      const { byDay } = await API.adViewsSeries(id, 30);
      renderColumnChart(
        wrap,
        el('detail-chart-tooltip'),
        byDay.map((d) => ({
          day: d.day,
          value: d.views,
          tipHtml: `<b>${fmtDay(d.day)}</b><br>${d.views} visualizaç${d.views === 1 ? 'ão' : 'ões'}`,
        })),
        { height: 120, label: 'Visualizações por dia' }
      );
    } catch {
      wrap.innerHTML = '<p class="res-empty">Sem dados de visualização ainda.</p>';
    }
  }

  function closeDetail() {
    detailModal.classList.add('hidden');
    document.body.style.overflow = '';
    currentAd = null;
  }
  detailModal.addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-close-detail')) closeDetail();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !detailModal.classList.contains('hidden')) closeDetail();
  });

  function collectFields() {
    const val = (f) => {
      const node = detailBody.querySelector(`[data-f="${f}"]`);
      return node ? node.value : undefined;
    };
    const priceRaw = val('price');
    return {
      title: val('title'),
      price: priceRaw === '' ? null : Number(priceRaw),
      description: val('description'),
      category: val('category'),
      contact: val('contact'),
      companyCode: val('companyCode') ?? '',
    };
  }

  // Ações dentro do detalhe.
  detailBody.addEventListener('click', async (e) => {
    if (!currentAd) return;
    const id = currentAd.id;

    const del = e.target.closest('.thumb-del');
    if (del) {
      try {
        await API.removeImage(id, del.dataset.img);
        del.closest('.thumb').remove();
        toast('Imagem removida.');
      } catch {
        toast('Falha ao remover imagem.', 'err');
      }
      return;
    }

    const release = e.target.closest('[data-release]');
    if (release) {
      try {
        await API.releaseReservation(release.dataset.release);
        toast('Reserva liberada.');
        openDetail(id);
        loadList();
      } catch (ex) {
        toast('Erro: ' + ex.message, 'err');
      }
      return;
    }

    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    try {
      if (act === 'save') {
        await API.updateAd(id, collectFields());
        toast('Alterações salvas.');
        refresh();
      } else if (act === 'approve') {
        await API.updateAd(id, collectFields());
        await API.approve(id);
        toast('Anúncio publicado!');
        closeDetail();
        refresh();
      } else if (act === 'reject') {
        await API.reject(id);
        toast('Anúncio rejeitado.');
        closeDetail();
        refresh();
      } else if (act === 'archive') {
        await API.archive(id);
        toast('Anúncio despublicado.');
        closeDetail();
        refresh();
      } else if (act === 'sell') {
        if (!confirm('Confirmar a venda deste anúncio?')) return;
        await API.sell(id);
        toast('Venda confirmada.');
        closeDetail();
        refresh();
      } else if (act === 'unsell') {
        await API.unsell(id);
        toast('Venda desfeita.');
        closeDetail();
        refresh();
      } else if (act === 'delete') {
        if (!confirm('Excluir este anúncio definitivamente?')) return;
        await API.remove(id);
        toast('Anúncio excluído.');
        closeDetail();
        refresh();
      }
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro: ' + ex.message, 'err');
    }
  });

  // Upload de imagens dentro do detalhe.
  detailBody.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-add-img]');
    if (!input || !input.files.length || !currentAd) return;
    const fd = new FormData();
    for (const f of input.files) fd.append('images', f);
    try {
      await API.addImages(currentAd.id, fd);
      toast('Imagens adicionadas.');
      openDetail(currentAd.id);
    } catch {
      toast('Falha ao enviar imagens.', 'err');
    }
  });

  // ---- Analytics ----
  const CHART_HUE = '#2563eb'; // série única, validado p/ contraste no fundo claro
  let lastAnalytics = null; // último resumo carregado (usado no export CSV)

  async function loadAnalytics() {
    const days = Number(el('analytics-days').value) || 30;
    const tiles = el('analytics-tiles');
    tiles.innerHTML = '<p class="loading">Carregando…</p>';
    try {
      const a = await API.analytics(days);
      lastAnalytics = a;
      renderTiles(a);
      renderChart(a);
      renderTopAds(a);
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      tiles.innerHTML = '<p class="loading">Erro ao carregar analytics.</p>';
    }
  }
  el('analytics-days').addEventListener('change', loadAnalytics);

  // ---- Export CSV ----
  // Ponto-e-virgula + BOM: abre certinho no Excel/LibreOffice em pt-BR.
  function downloadCsv(filename, rows) {
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  el('csv-visits').addEventListener('click', () => {
    if (!lastAnalytics) return toast('Carregue o analytics primeiro.', 'err');
    const rows = [['Dia', 'Visitas', 'Visitantes', 'Sessões']];
    for (const d of lastAnalytics.byDay) rows.push([d.day, d.pageviews, d.visitors, d.sessions]);
    downloadCsv(`visitas-${lastAnalytics.days}dias.csv`, rows);
    toast('CSV de visitas exportado.');
  });

  el('csv-ads').addEventListener('click', async () => {
    try {
      const { ads } = await API.adminAds({ sort: 'recent' });
      const rows = [
        ['Código', 'Empresa', 'Título', 'Categoria', 'Preço', 'Status', 'Vendido em', 'Views', 'Reservas', 'Dias em catálogo', 'Criado em', 'Publicado em', 'Origem'],
      ];
      for (const a of ads) {
        const empresa = a.companyCode ? `${a.companyCode} · ${a.companyName || ''}`.trim() : '';
        rows.push([
          composedRef(a), empresa, a.title, a.category || '', a.price ?? '', STATUS_LABEL[a.status] || a.status,
          a.soldAt ? a.soldAt.slice(0, 10) : '', a.views ?? 0, a.reserveCount ?? 0, a.daysInCatalog ?? 0,
          (a.createdAt || '').slice(0, 10), (a.publishedAt || '').slice(0, 10), a.source,
        ]);
      }
      downloadCsv('anuncios.csv', rows);
      toast('CSV de anúncios exportado.');
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro ao exportar.', 'err');
    }
  });

  function tile(label, value, sub = '') {
    return `<div class="tile"><div class="tile-value">${value}</div><div class="tile-label">${label}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ''}</div>`;
  }

  function renderTiles(a) {
    const t = a.totals;
    const parts = [
      tile('Visitas hoje', t.today.pageviews, `${t.today.visitors} visitantes · ${t.today.sessions} sessões`),
    ];
    // Evita tile duplicado quando o proprio periodo ja e de 7 dias.
    if (a.days > 7) {
      parts.push(tile('Visitas · 7 dias', t.last7.pageviews, `${t.last7.visitors} visitantes · ${t.last7.sessions} sessões`));
    }
    parts.push(
      tile(`Visitas · ${a.days} dias`, t.range.pageviews, `${t.range.visitors} visitantes · ${t.range.sessions} sessões`),
      tile('Visualizações de anúncios', a.adViewsTotal, 'total acumulado')
    );
    el('analytics-tiles').innerHTML = parts.join('');
  }

  const fmtDay = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

  // Grafico de colunas generico (serie unica): topo arredondado ancorado na base,
  // grade discreta, rotulos esparsos e tooltip por dia (área de hover cheia).
  // series = [{ day, value, tipHtml }]
  function renderColumnChart(wrap, tip, series, { height = 200, label = '' } = {}) {
    const W = Math.max(wrap.clientWidth || 640, 320);
    const H = height;
    const pad = { top: 12, right: 8, bottom: 24, left: 34 };
    const iw = W - pad.left - pad.right;
    const ih = H - pad.top - pad.bottom;
    const max = Math.max(1, ...series.map((d) => d.value));
    const step = iw / series.length;
    const barW = Math.max(3, Math.min(28, step - 2)); // 2px de respiro entre colunas

    const yTicks = [0, Math.ceil(max / 2), max];
    const y = (v) => pad.top + ih - (v / max) * ih;

    // Coluna com topo arredondado (r=3) ancorada na linha de base.
    const bar = (x, v) => {
      const h = Math.max(0, (v / max) * ih);
      const yTop = pad.top + ih - h;
      const r = Math.min(3, barW / 2, h);
      if (h <= 0) return '';
      return `M${x},${pad.top + ih} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${pad.top + ih} Z`;
    };

    const every = Math.max(1, Math.ceil(series.length / 6));

    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${label}">`;
    for (const tval of yTicks) {
      svg += `<line x1="${pad.left}" y1="${y(tval)}" x2="${W - pad.right}" y2="${y(tval)}" stroke="#e2e8f0" stroke-width="1"/>`;
      svg += `<text x="${pad.left - 6}" y="${y(tval) + 4}" text-anchor="end" font-size="10" fill="#64748b">${tval}</text>`;
    }
    series.forEach((d, i) => {
      const x = pad.left + i * step + (step - barW) / 2;
      const path = bar(x, d.value);
      if (path) svg += `<path d="${path}" fill="${CHART_HUE}"/>`;
      if (i % every === 0) {
        svg += `<text x="${pad.left + i * step + step / 2}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#64748b">${fmtDay(d.day)}</text>`;
      }
      svg += `<rect class="hit" data-i="${i}" x="${pad.left + i * step}" y="${pad.top}" width="${step}" height="${ih}" fill="transparent"/>`;
    });
    svg += '</svg>';
    wrap.innerHTML = svg;

    wrap.querySelectorAll('.hit').forEach((r) => {
      r.addEventListener('mouseenter', () => {
        tip.innerHTML = series[Number(r.dataset.i)].tipHtml;
        tip.classList.remove('hidden');
      });
      r.addEventListener('mousemove', (ev) => {
        const box = wrap.getBoundingClientRect();
        tip.style.left = Math.min(ev.clientX - box.left + 12, box.width - 150) + 'px';
        tip.style.top = ev.clientY - box.top - 10 + 'px';
      });
      r.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    });
  }

  function renderChart(a) {
    renderColumnChart(
      el('analytics-chart'),
      el('chart-tooltip'),
      a.byDay.map((d) => ({
        day: d.day,
        value: d.pageviews,
        tipHtml: `<b>${fmtDay(d.day)}</b><br>${d.pageviews} visitas<br>${d.visitors} visitantes · ${d.sessions} sessões`,
      })),
      { label: 'Visitas por dia' }
    );
  }

  function renderTopAds(a) {
    const wrap = el('analytics-top');
    if (!a.topAds.length) {
      wrap.innerHTML = '<p class="res-empty">Nenhuma visualização registrada ainda.</p>';
      return;
    }
    wrap.innerHTML = `
      <table class="top-table">
        <thead><tr><th>#</th><th>Código</th><th>Anúncio</th><th class="num">👁 Views</th><th>Status</th></tr></thead>
        <tbody>
          ${a.topAds
            .map(
              (ad, i) => `
            <tr data-id="${esc(ad.id)}">
              <td>${i + 1}</td>
              <td class="row-ref">${esc(ad.ref || '')}</td>
              <td class="top-title">${esc(ad.title)}</td>
              <td class="num"><b>${ad.views}</b></td>
              <td>${ad.soldAt ? '<span class="status-badge status-sold">Vendido</span>' : `<span class="status-badge status-${esc(ad.status)}">${esc(STATUS_LABEL[ad.status] || ad.status)}</span>`}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`;
    wrap.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', () => openDetail(tr.dataset.id));
    });
  }

  // ---- Gestão de empresas (modal) ----
  const companiesModal = el('companies-modal');
  el('companies-btn').addEventListener('click', () => {
    companiesModal.classList.remove('hidden');
    renderCompaniesList();
  });
  companiesModal.addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-close-companies')) companiesModal.classList.add('hidden');
  });

  function renderCompaniesList() {
    const wrap = el('companies-list');
    if (!companies.length) {
      wrap.innerHTML = '<p class="res-empty">Nenhuma empresa cadastrada.</p>';
      return;
    }
    wrap.innerHTML = companies
      .map(
        (c) => `
      <div class="company-row" data-code="${attr(c.code)}">
        <span class="row-ref">${esc(c.code)}</span>
        <span class="company-name">${esc(c.name)}</span>
        <span class="company-count">${c.adCount} anúncio${c.adCount === 1 ? '' : 's'}</span>
        <span class="company-actions">
          <button class="btn btn-ghost btn-sm" data-rename="${attr(c.code)}">Renomear</button>
          <button class="btn btn-danger btn-sm" data-delete="${attr(c.code)}">Excluir</button>
        </span>
      </div>`
      )
      .join('');
  }

  el('companies-list').addEventListener('click', async (e) => {
    const rename = e.target.closest('[data-rename]');
    if (rename) {
      const code = rename.dataset.rename;
      const current = companies.find((c) => c.code === code);
      const name = prompt(`Novo nome para a empresa ${code}:`, current ? current.name : '');
      if (!name || !name.trim()) return;
      try {
        await API.updateCompany(code, { name: name.trim() });
        toast('Empresa renomeada.');
        await loadCompanies();
        renderCompaniesList();
      } catch (ex) {
        toast('Erro: ' + ex.message, 'err');
      }
      return;
    }
    const del = e.target.closest('[data-delete]');
    if (del) {
      const code = del.dataset.delete;
      if (!confirm(`Excluir a empresa ${code}? Só é possível sem anúncios vinculados.`)) return;
      try {
        await API.deleteCompany(code);
        toast('Empresa excluída.');
        await loadCompanies();
        renderCompaniesList();
      } catch (ex) {
        toast(ex.message, 'err'); // 409: possui anuncios vinculados
      }
    }
  });

  el('company-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await API.createCompany({ code: f.code.value.trim(), name: f.name.value.trim() });
      toast('Empresa criada.');
      f.reset();
      await loadCompanies();
      renderCompaniesList();
    } catch (ex) {
      toast(ex.message, 'err');
    }
  });

  // ---- Novo anúncio ----
  const newModal = el('new-modal');
  el('new-btn').addEventListener('click', () => newModal.classList.remove('hidden'));
  newModal.addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-close')) newModal.classList.add('hidden');
  });

  const newForm = el('new-form');
  newForm.querySelector('[name="images"]').addEventListener('change', (e) => {
    const prev = el('new-preview');
    prev.innerHTML = '';
    for (const f of e.target.files) {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(f);
      prev.appendChild(img);
    }
  });

  newForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(newForm);
    if (fd.get('publish')) fd.set('status', 'published');
    fd.delete('publish');
    try {
      await API.createAd(fd);
      toast('Anúncio criado.');
      newForm.reset();
      el('new-preview').innerHTML = '';
      newModal.classList.add('hidden');
      loadCategoryFilter();
      refresh();
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro ao criar: ' + ex.message, 'err');
    }
  });

  function refresh() {
    loadStats();
    loadList();
  }

  // ---- Boot ----
  if (API.getToken()) {
    API.stats()
      .then(showApp)
      .catch(() => showLogin());
  } else {
    showLogin();
  }
})();
