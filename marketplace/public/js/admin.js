// Painel do operador: login, lista com filtros, detalhe/edição, venda e reservas.
(function () {
  const el = (id) => document.getElementById(id);
  const loginBox = el('login');
  const app = el('app');
  const list = el('list');
  const adminEmpty = el('admin-empty');
  const detailModal = el('detail-modal');
  const detailBody = el('detail-body');

  const state = { status: 'backlog', search: '', category: '', sold: '', date: '' };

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

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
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
            <span class="row-ref">${esc(ad.ref || '')}</span>
            <span>${SOURCE_BADGE[ad.source] || ''} ${esc(ad.category || 'sem categoria')}</span>
          </div>
        </div>
        <div class="row-price">${esc(ad.priceFormatted)}</div>
        <div class="row-badges">${badges}</div>
        <div class="row-metrics">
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
        <h2>${esc(ad.ref || '')} <span class="status-badge status-${ad.status}">${STATUS_LABEL[ad.status] || ad.status}</span>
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
    } catch (ex) {
      if (ex.status === 401) return showLogin();
      detailBody.innerHTML = '<p class="loading">Erro ao carregar.</p>';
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
