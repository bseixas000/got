// Painel do operador: login, revisao do backlog, edicao, publicacao e criacao manual.
(function () {
  const el = (id) => document.getElementById(id);
  const login = el('login');
  const app = el('app');
  const list = el('list');
  const adminEmpty = el('admin-empty');

  const state = { status: 'backlog', search: '', companies: [], module: 'ads', report: null };

  const esc = (s = '') =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const attr = (s = '') => esc(s).replace(/'/g, '&#39;');
  const brl = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cents || 0) / 100);
  const date = (value) => value ? new Date(value).toLocaleString('pt-BR') : '—';
  const toCents = (value) => Math.round(Number(value || 0) * 100);
  const currentMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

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

  // ---- Login ----
  async function showApp() {
    login.classList.add('hidden');
    app.classList.remove('hidden');
    await loadCompanies();
    refresh();
  }
  function showLogin() {
    app.classList.add('hidden');
    login.classList.remove('hidden');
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

  // ---- Stats + tabs ----
  async function loadStats() {
    try {
      const s = await API.stats();
      el('stats').innerHTML = `
        <span class="stat"><b>${s.backlog}</b> em revisão</span>
        <span class="stat"><b>${s.published}</b> publicados</span>
        <span class="stat"><b>${s.sold || 0}</b> vendidos</span>
        <span class="stat"><b>${s.total}</b> no total</span>`;
      el('badge-backlog').textContent = s.backlog;
      el('badge-backlog').style.display = s.backlog ? '' : 'none';
    } catch (ex) {
      if (ex.status === 401) showLogin();
    }
  }

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      state.status = tab.dataset.status;
      loadList();
    });
  });

  document.querySelectorAll('.module-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchModule(tab.dataset.module));
  });

  function switchModule(module) {
    state.module = module;
    document.querySelectorAll('.module-tab').forEach((t) => t.classList.toggle('active', t.dataset.module === module));
    el('ads-nav').classList.toggle('hidden', module !== 'ads');
    el('ads-section').classList.toggle('hidden', module !== 'ads');
    el('finance-section').classList.toggle('hidden', module !== 'finance');
    el('reports-section').classList.toggle('hidden', module !== 'reports');
    el('new-btn').classList.toggle('hidden', module !== 'ads');
    if (module === 'finance') loadFinance();
    if (module === 'reports') loadReport();
  }

  el('admin-search').addEventListener(
    'input',
    debounce((e) => {
      state.search = e.target.value.trim();
      loadList();
    }, 300)
  );

  // ---- Lista ----
  const SOURCE_BADGE = {
    telegram: '📨 Telegram',
    email: '✉️ E-mail',
    whatsapp: '🟢 WhatsApp',
    manual: '✍️ Manual',
  };
  const STATUS_LABEL = {
    backlog: 'Em revisão',
    published: 'Publicado',
    rejected: 'Rejeitado',
    archived: 'Arquivado',
    sold: 'Vendido',
  };

  function companyOptions(selected = '') {
    return `<option value="">— sem empresa —</option>` + state.companies.map((c) => `<option value="${attr(c.code)}" ${c.code === selected ? 'selected' : ''}>${esc(c.code)} · ${esc(c.name)}</option>`).join('');
  }

  function cardHtml(ad) {
    const thumbs = (ad.images || [])
      .map(
        (im) =>
          `<div class="thumb"><img src="${esc(im)}" alt="" /><button class="thumb-del" data-img="${attr(im)}" title="Remover imagem">&times;</button></div>`
      )
      .join('');
    const priceVal = ad.price != null ? ad.price : '';
    return `
      <article class="ad" data-id="${esc(ad.id)}">
        <div class="ad-head">
          <span class="src-badge">${SOURCE_BADGE[ad.source] || ad.source}</span>
          <span class="status-badge status-${ad.status}">${STATUS_LABEL[ad.status] || ad.status}</span>
          <span class="src-badge">${esc(ad.companyCode || 'sem empresa')} · ${esc(ad.ref || '')}</span>
          <span class="ad-date">${new Date(ad.createdAt).toLocaleString('pt-BR')}</span>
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
          <label class="fld">Descrição<textarea data-f="description" rows="3">${esc(ad.description || '')}</textarea></label>
          <label class="fld">Contato<input data-f="contact" value="${attr(ad.contact || '')}" placeholder="—" /></label>
          <label class="fld">Empresa<select data-f="companyCode">${companyOptions(ad.companyCode || '')}</select></label>
        </div>
        <div class="ad-actions">
          <button class="btn btn-save" data-act="save">Salvar</button>
          ${ad.status !== 'published' ? '<button class="btn btn-approve" data-act="approve">✓ Publicar</button>' : '<button class="btn btn-ghost" data-act="archive">Despublicar</button>'}
          ${ad.status !== 'rejected' ? '<button class="btn btn-reject" data-act="reject">Rejeitar</button>' : ''}
          ${['published', 'reserved'].includes(ad.status) ? '<button class="btn btn-approve" data-act="sell">Confirmar venda</button>' : ''}
          <button class="btn btn-danger" data-act="delete">Excluir</button>
        </div>
      </article>`;
  }

  async function loadList() {
    list.setAttribute('aria-busy', 'true');
    try {
      const { ads, count } = await API.adminAds({ status: state.status, search: state.search, sort: 'recent' });
      list.innerHTML = ads.map(cardHtml).join('');
      adminEmpty.classList.toggle('hidden', count > 0);
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro ao carregar.', 'err');
    } finally {
      list.removeAttribute('aria-busy');
    }
  }

  function collectFields(card) {
    const val = (f) => {
      const node = card.querySelector(`[data-f="${f}"]`);
      return node ? node.value : undefined;
    };
    const priceRaw = val('price');
    return {
      title: val('title'),
      price: priceRaw === '' ? null : Number(priceRaw),
      description: val('description'),
      category: val('category'),
      contact: val('contact'),
      companyCode: val('companyCode') || null,
    };
  }

  // Delegacao de eventos na lista (acoes, thumbs, upload)
  list.addEventListener('click', async (e) => {
    const card = e.target.closest('.ad');
    if (!card) return;
    const id = card.dataset.id;

    // Remover imagem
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

    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    try {
      if (act === 'save') {
        await API.updateAd(id, collectFields(card));
        toast('Alterações salvas.');
      } else if (act === 'approve') {
        await API.updateAd(id, collectFields(card)); // salva edicoes antes de publicar
        await API.approve(id);
        toast('Anúncio publicado!');
        refresh();
      } else if (act === 'reject') {
        await API.reject(id);
        toast('Anúncio rejeitado.');
        refresh();
      } else if (act === 'archive') {
        await API.archive(id);
        toast('Anúncio despublicado.');
        refresh();
      } else if (act === 'delete') {
        if (!confirm('Excluir este anúncio definitivamente?')) return;
        await API.remove(id);
        card.remove();
        toast('Anúncio excluído.');
        loadStats();
      } else if (act === 'sell') {
        const fields = collectFields(card);
        if (!fields.companyCode) throw new Error('Selecione a empresa antes de confirmar a venda.');
        await API.updateAd(id, fields);
        openSellModal(id, fields.title, fields.price);
      }
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro: ' + ex.message, 'err');
    }
  });

  // Upload de imagens adicionais dentro de um card
  list.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-add-img]');
    if (!input || !input.files.length) return;
    const card = e.target.closest('.ad');
    const fd = new FormData();
    for (const f of input.files) fd.append('images', f);
    try {
      await API.addImages(card.dataset.id, fd);
      toast('Imagens adicionadas.');
      loadList();
    } catch {
      toast('Falha ao enviar imagens.', 'err');
    }
  });

  // ---- Novo anuncio ----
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
      const url = URL.createObjectURL(f);
      const img = document.createElement('img');
      img.src = url;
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
      refresh();
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      toast('Erro ao criar: ' + ex.message, 'err');
    }
  });

  // ---- Empresas ----
  async function loadCompanies() {
    try {
      const { companies } = await API.companies();
      state.companies = companies;
      el('new-company').innerHTML = companyOptions();
      for (const id of ['sales-company']) {
        const current = el(id).value;
        el(id).innerHTML = '<option value="">Todas</option>' + companies.map((c) => `<option value="${attr(c.code)}">${esc(c.code)} · ${esc(c.name)}</option>`).join('');
        el(id).value = current;
      }
      renderCompanies();
    } catch (ex) {
      if (ex.status === 401) showLogin();
    }
  }

  function renderCompanies() {
    el('companies-list').innerHTML = state.companies.map((c) => `
      <div class="company-row" data-code="${attr(c.code)}">
        <strong>${esc(c.code)}</strong>
        <input data-company-name value="${attr(c.name)}" />
        <span class="batch-meta">${c.adCount || 0} itens</span>
        <button class="btn" data-company-save>Salvar</button>
        <button class="btn btn-danger" data-company-delete>Excluir</button>
      </div>`).join('');
  }

  const companiesModal = el('companies-modal');
  el('companies-btn').addEventListener('click', () => companiesModal.classList.remove('hidden'));
  companiesModal.addEventListener('click', async (e) => {
    if (e.target.hasAttribute('data-close')) return companiesModal.classList.add('hidden');
    const row = e.target.closest('.company-row');
    if (!row) return;
    try {
      if (e.target.hasAttribute('data-company-save')) await API.updateCompany(row.dataset.code, { name: row.querySelector('[data-company-name]').value });
      if (e.target.hasAttribute('data-company-delete')) {
        if (!confirm(`Excluir a empresa ${row.dataset.code}?`)) return;
        await API.deleteCompany(row.dataset.code);
      }
      await loadCompanies(); loadList(); toast('Empresas atualizadas.');
    } catch (ex) { toast(ex.message, 'err'); }
  });

  el('company-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await API.createCompany(Object.fromEntries(fd));
      e.currentTarget.reset(); await loadCompanies(); toast('Empresa adicionada.');
    } catch (ex) { toast(ex.message, 'err'); }
  });

  // ---- Confirmar venda ----
  const sellModal = el('sell-modal');
  function openSellModal(adId, title, price) {
    const form = el('sell-form');
    form.elements.adId.value = adId;
    form.elements.saleAmount.value = price == null ? '' : Number(price).toFixed(2);
    form.elements.adjustment.value = '0';
    form.elements.adjustmentReason.value = '';
    el('sell-description').textContent = title;
    sellModal.classList.remove('hidden');
  }
  sellModal.addEventListener('click', (e) => { if (e.target.hasAttribute('data-close')) sellModal.classList.add('hidden'); });
  el('sell-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget.elements;
    try {
      await API.sell(f.adId.value, { saleAmountCents: toCents(f.saleAmount.value), adjustmentCents: toCents(f.adjustment.value), adjustmentReason: f.adjustmentReason.value });
      sellModal.classList.add('hidden'); toast('Venda registrada.'); refresh();
    } catch (ex) { toast(ex.message, 'err'); }
  });

  // ---- Vendas e conciliacao ----
  el('sales-month').value = currentMonth();
  el('report-month').value = currentMonth();

  function metricsHtml(values) {
    return values.map(([label, value]) => `<div class="metric"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
  }

  async function loadFinance() {
    try {
      const params = { month: el('sales-month').value, company: el('sales-company').value, state: el('sales-state').value };
      const [result, { batches }] = await Promise.all([API.sales(params), API.reconciliations({ month: params.month, company: params.company })]);
      el('sales-summary').innerHTML = metricsHtml([
        ['Itens vendidos', result.summary.itemCount], ['Valor bruto', brl(result.summary.saleAmountCents)],
        ['Ajustes', brl(result.summary.adjustmentCents)], ['Valor devido', brl(result.summary.payableAmountCents)],
      ]);
      el('sales-body').innerHTML = result.sales.length ? result.sales.map((s) => `
        <tr>
          <td><input type="checkbox" data-sale-check value="${attr(s.id)}" ${s.reconciliationState !== 'pending' ? 'disabled' : ''}></td>
          <td>${esc(s.companyCode)} · ${esc(s.companyNameSnapshot)}</td><td><strong>${esc(s.itemRef)}</strong><br>${esc(s.itemTitleSnapshot)}</td>
          <td>${date(s.soldAt)}</td><td class="num">${brl(s.saleAmountCents)}</td><td class="num">${brl(s.adjustmentCents)}</td>
          <td class="num"><strong>${brl(s.payableAmountCents)}</strong></td><td><span class="state-pill state-${s.reconciliationState}">${esc(s.reconciliationState)}</span></td>
        </tr>`).join('') : '<tr><td colspan="8">Nenhuma venda no período.</td></tr>';
      renderBatches(batches);
      el('prepare-btn').disabled = true;
    } catch (ex) { toast(ex.message, 'err'); }
  }

  function renderBatches(batches) {
    el('batches-list').innerHTML = batches.length ? batches.map((b) => `
      <div class="batch" data-batch="${attr(b.id)}">
        <div><div class="batch-title">${esc(b.companyCode)} · ${esc(b.companyNameSnapshot)} — ${brl(b.totalAmountCents)}</div>
        <div class="batch-meta">${b.itemCount} itens · ${date(b.createdAt)} · <span class="state-pill state-${b.status}">${esc(b.status)}</span></div></div>
        <div class="batch-actions">
          <button class="btn" data-batch-export>CSV</button>
          ${b.status === 'draft' ? '<button class="btn btn-primary" data-batch-ready>Deixar pronto</button><button class="btn btn-danger" data-batch-cancel>Cancelar</button>' : ''}
          ${b.status === 'ready' ? '<button class="btn btn-approve" data-batch-paid>Marcar pago</button><button class="btn btn-danger" data-batch-cancel>Cancelar</button>' : ''}
        </div>
      </div>`).join('') : '<p class="batch-meta">Nenhum lote neste período.</p>';
  }

  el('sales-refresh').addEventListener('click', loadFinance);
  el('sales-company').addEventListener('change', loadFinance);
  el('sales-state').addEventListener('change', loadFinance);
  el('sales-body').addEventListener('change', () => { el('prepare-btn').disabled = !document.querySelector('[data-sale-check]:checked'); });
  el('prepare-btn').addEventListener('click', async () => {
    const checked = [...document.querySelectorAll('[data-sale-check]:checked')];
    const rows = checked.map((c) => c.closest('tr'));
    const companies = new Set(rows.map((r) => r.children[1].textContent.split('·')[0].trim()));
    if (companies.size !== 1) return toast('Selecione vendas de uma única empresa.', 'err');
    const notes = prompt('Observações do lote (opcional):', '') ?? null;
    if (notes === null) return;
    try { await API.createReconciliation({ saleIds: checked.map((c) => c.value), notes }); toast('Conciliação preparada.'); loadFinance(); } catch (ex) { toast(ex.message, 'err'); }
  });

  el('batches-list').addEventListener('click', async (e) => {
    const batch = e.target.closest('[data-batch]');
    if (!batch) return;
    const id = batch.dataset.batch;
    try {
      if (e.target.hasAttribute('data-batch-export')) return API.downloadReconciliation(id);
      if (e.target.hasAttribute('data-batch-ready')) await API.reconciliationReady(id);
      if (e.target.hasAttribute('data-batch-cancel')) { if (!confirm('Cancelar este lote e liberar as vendas?')) return; await API.reconciliationCancel(id); }
      if (e.target.hasAttribute('data-batch-paid')) {
        const paymentReference = prompt('Referência/comprovante do pagamento:');
        if (!paymentReference) return;
        await API.reconciliationPaid(id, { paymentReference, paidAt: new Date().toISOString() });
      }
      toast('Lote atualizado.'); loadFinance();
    } catch (ex) { toast(ex.message, 'err'); }
  });

  // ---- Fechamento mensal ----
  async function loadReport() {
    const month = el('report-month').value;
    if (!month) return;
    try {
      const report = await API.monthlyReport(month);
      state.report = report;
      renderReport(report);
    } catch (ex) { toast(ex.message, 'err'); }
  }

  function renderReport(report) {
    const o = report.overview;
    el('report-status').textContent = report.status === 'closed' ? `Fechado em ${date(report.closedAt)} — valores congelados` : report.status === 'draft' ? `Rascunho gerado em ${date(report.generatedAt)}` : 'Prévia ao vivo — ainda não fechada';
    el('report-close').disabled = report.status === 'closed';
    el('report-generate').disabled = report.status === 'closed';
    el('report-summary').innerHTML = metricsHtml([
      ['Empresas', o.companyCount], ['Itens vendidos', o.itemCount], ['Valor bruto', brl(o.saleAmountCents)], ['Ajustes', brl(o.adjustmentCents)],
      ['Valor devido', brl(o.payableAmountCents)], ['Pendente', brl(o.pendingAmountCents)], ['Em conciliação', brl(o.batchedAmountCents)], ['Pago', brl(o.paidAmountCents)],
    ]);
    el('report-companies-body').innerHTML = report.byCompany.length ? report.byCompany.map((c) => `
      <tr><td><strong>${esc(c.companyCode)}</strong> · ${esc(c.companyName)}</td><td>${c.itemCount}</td><td class="num">${brl(c.saleAmountCents)}</td><td class="num">${brl(c.adjustmentCents)}</td><td class="num"><strong>${brl(c.payableAmountCents)}</strong></td><td class="num">${brl(c.pendingAmountCents)}</td><td class="num">${brl(c.batchedAmountCents)}</td><td class="num">${brl(c.paidAmountCents)}</td></tr>`).join('') : '<tr><td colspan="8">Nenhuma venda no mês.</td></tr>';
    const select = el('report-company');
    const previous = select.value;
    select.innerHTML = report.byCompany.map((c) => `<option value="${attr(c.companyCode)}">${esc(c.code || c.companyCode)} · ${esc(c.companyName)}</option>`).join('');
    if (report.byCompany.some((c) => c.companyCode === previous)) select.value = previous;
    renderCompanyReport();
  }

  function renderCompanyReport() {
    const report = state.report;
    const code = el('report-company').value;
    const items = report ? report.items.filter((s) => s.companyCode === code) : [];
    el('report-items-body').innerHTML = items.length ? items.map((s) => `<tr><td>${esc(s.itemRef)}</td><td>${esc(s.itemTitleSnapshot)}</td><td>${date(s.soldAt)}</td><td class="num">${brl(s.saleAmountCents)}</td><td class="num">${brl(s.adjustmentCents)}</td><td class="num"><strong>${brl(s.payableAmountCents)}</strong></td><td><span class="state-pill state-${s.reconciliationState}">${esc(s.reconciliationState)}</span></td></tr>`).join('') : '<tr><td colspan="7">Selecione uma empresa com vendas.</td></tr>';
    el('report-company-export').disabled = !code;
  }

  el('report-refresh').addEventListener('click', loadReport);
  el('report-company').addEventListener('change', renderCompanyReport);
  el('report-generate').addEventListener('click', async () => { try { state.report = await API.generateMonthly(el('report-month').value); renderReport(state.report); toast('Fechamento recalculado.'); } catch (ex) { toast(ex.message, 'err'); } });
  el('report-close').addEventListener('click', async () => {
    if (!confirm('Fechar este mês? O relatório ficará imutável.')) return;
    try { state.report = await API.closeMonthly(el('report-month').value); renderReport(state.report); toast('Mês fechado.'); } catch (ex) { toast(ex.message, 'err'); }
  });
  el('report-export').addEventListener('click', () => API.downloadMonthlyOverview(el('report-month').value).catch((ex) => toast(ex.message, 'err')));
  el('report-company-export').addEventListener('click', () => API.downloadMonthlyCompany(el('report-month').value, el('report-company').value).catch((ex) => toast(ex.message, 'err')));
  el('report-print').addEventListener('click', () => window.print());

  function refresh() {
    loadStats();
    loadList();
  }

  // ---- Boot ----
  if (API.getToken()) {
    // Verifica se o token ainda vale.
    API.stats()
      .then(showApp)
      .catch(() => showLogin());
  } else {
    showLogin();
  }
})();
