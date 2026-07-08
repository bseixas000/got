// Painel do operador: login, revisao do backlog, edicao, publicacao e criacao manual.
(function () {
  const el = (id) => document.getElementById(id);
  const login = el('login');
  const app = el('app');
  const list = el('list');
  const adminEmpty = el('admin-empty');

  const state = { status: 'backlog', search: '' };

  const esc = (s = '') =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const attr = (s = '') => esc(s).replace(/'/g, '&#39;');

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
  function showApp() {
    login.classList.add('hidden');
    app.classList.remove('hidden');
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
  };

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
        </div>
        <div class="ad-actions">
          <button class="btn btn-save" data-act="save">Salvar</button>
          ${ad.status !== 'published' ? '<button class="btn btn-approve" data-act="approve">✓ Publicar</button>' : '<button class="btn btn-ghost" data-act="archive">Despublicar</button>'}
          ${ad.status !== 'rejected' ? '<button class="btn btn-reject" data-act="reject">Rejeitar</button>' : ''}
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
