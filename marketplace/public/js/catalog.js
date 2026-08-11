// Catalogo do cliente: lista, busca, filtra, mostra o detalhe e reserva com Pix.
(function () {
  const grid = document.getElementById('grid');
  const empty = document.getElementById('empty');
  const info = document.getElementById('result-info');
  const searchInput = document.getElementById('search');
  const sortSelect = document.getElementById('sort');
  const chips = document.getElementById('categories');
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modal-body');

  const state = { search: '', category: '', sort: 'recent' };

  // ---- Analytics primario: ids de visitante (persistente) e sessao ----
  function randomId() {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  function getId(storage, key) {
    try {
      let v = storage.getItem(key);
      if (!v) {
        v = randomId();
        storage.setItem(key, v);
      }
      return v;
    } catch {
      return 'anon';
    }
  }
  const vid = getId(localStorage, 'mkt_vid'); // visitante (persiste entre visitas)
  const sid = getId(sessionStorage, 'mkt_sid'); // sessao (zera ao fechar a aba)
  // Operador logado neste navegador nao conta como visita.
  if (!API.getToken()) {
    API.track({ vid, sid, events: [{ t: 'pv', path: location.pathname || '/' }] });
  }

  // Google Analytics 4 (opcional): injeta o gtag se GA_MEASUREMENT_ID estiver configurado.
  API.config()
    .then((cfg) => {
      if (!cfg.ga) return;
      const s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.ga);
      document.head.appendChild(s);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
      window.gtag('js', new Date());
      window.gtag('config', cfg.ga);
    })
    .catch(() => {});

  const esc = (s = '') =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
  const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '');

  const debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };

  function cardHtml(ad) {
    const img = ad.images && ad.images[0];
    const cover = img
      ? `<img class="card-img" src="${esc(img)}" alt="${esc(ad.title)}" loading="lazy" />`
      : `<div class="card-img card-img--empty">sem foto</div>`;
    const cat = ad.category ? `<span class="card-cat">${esc(ad.category)}</span>` : '';
    const reservedBadge = ad.reserved ? `<span class="card-reserved">Reservado</span>` : '';
    return `
      <article class="card" data-id="${esc(ad.id)}" tabindex="0">
        <div class="card-media">${cover}${reservedBadge}${ad.images.length > 1 ? `<span class="card-count">📷 ${ad.images.length}</span>` : ''}</div>
        <div class="card-body">
          <div class="card-price">${esc(ad.priceFormatted)}</div>
          <h3 class="card-title">${esc(ad.title)}</h3>
          <p class="card-desc">${esc((ad.description || '').slice(0, 90))}${(ad.description || '').length > 90 ? '…' : ''}</p>
          <div class="card-meta">
            ${cat}
            <span class="card-ref">${esc(ad.ref || '')} · ${esc(fmtDate(ad.publishedAt || ad.createdAt))} · 👁 ${ad.views || 0}</span>
          </div>
        </div>
      </article>`;
  }

  async function loadCategories() {
    try {
      const { categories } = await API.categories();
      chips.innerHTML =
        `<button class="chip ${state.category === '' ? 'active' : ''}" data-cat="">Todos</button>` +
        categories
          .map((c) => `<button class="chip ${state.category === c ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`)
          .join('');
    } catch {
      chips.innerHTML = '';
    }
  }

  async function load() {
    grid.setAttribute('aria-busy', 'true');
    try {
      const { ads, count } = await API.listAds(state);
      grid.innerHTML = ads.map(cardHtml).join('');
      empty.classList.toggle('hidden', count > 0);
      info.textContent = count ? `${count} anúncio${count > 1 ? 's' : ''}` : '';
    } catch (err) {
      grid.innerHTML = '';
      info.textContent = 'Erro ao carregar anúncios.';
      console.error(err);
    } finally {
      grid.removeAttribute('aria-busy');
    }
  }

  // ---- Detalhe (modal) ----
  async function openDetail(id) {
    modal.classList.remove('hidden');
    modalBody.innerHTML = '<p class="loading">Carregando…</p>';
    document.body.style.overflow = 'hidden';
    try {
      const ad = await API.getAd(id);
      const gallery = ad.images.length
        ? `<div class="gallery">
             <img id="gal-main" class="gallery-main" src="${esc(ad.images[0])}" alt="${esc(ad.title)}" />
             ${
               ad.images.length > 1
                 ? `<div class="gallery-thumbs">${ad.images
                     .map((im, i) => `<img class="gallery-thumb ${i === 0 ? 'active' : ''}" src="${esc(im)}" data-src="${esc(im)}" alt="" />`)
                     .join('')}</div>`
                 : ''
             }
           </div>`
        : `<div class="gallery"><div class="gallery-main gallery-main--empty">sem foto</div></div>`;

      const reserveArea = ad.reserved
        ? `<div class="reserved-note">🔒 Reservado${ad.reservedUntil ? ` até ${esc(fmtDateTime(ad.reservedUntil))}` : ''}</div>`
        : `<button class="btn-reserve" id="reserve-btn">Reservar com Pix</button>
           <div id="reserve-area" class="reserve-area hidden"></div>`;

      modalBody.innerHTML = `
        ${gallery}
        <div class="detail">
          <div class="detail-meta">${esc(ad.ref || '')} · Publicado em ${esc(fmtDate(ad.publishedAt || ad.createdAt))} · 👁 ${ad.views || 0} visualizações</div>
          <div class="detail-price">${esc(ad.priceFormatted)}</div>
          <h2 class="detail-title">${esc(ad.title)}</h2>
          ${ad.category ? `<span class="card-cat">${esc(ad.category)}</span>` : ''}
          <p class="detail-desc">${esc(ad.description || '').replace(/\n/g, '<br>')}</p>
          ${ad.contact ? `<p class="detail-contact">Contato: ${esc(ad.contact)}</p>` : ''}
          ${reserveArea}
        </div>`;

      // Troca de imagem na galeria
      modalBody.querySelectorAll('.gallery-thumb').forEach((t) => {
        t.addEventListener('click', () => {
          modalBody.querySelector('#gal-main').src = t.dataset.src;
          modalBody.querySelectorAll('.gallery-thumb').forEach((x) => x.classList.remove('active'));
          t.classList.add('active');
        });
      });

      const reserveBtn = modalBody.querySelector('#reserve-btn');
      if (reserveBtn) reserveBtn.addEventListener('click', () => showReserveForm(ad));
    } catch (err) {
      modalBody.innerHTML = '<p class="loading">Anúncio indisponível.</p>';
    }
  }

  // ---- Reserva ----
  function showReserveForm(ad) {
    const area = modalBody.querySelector('#reserve-area');
    const btn = modalBody.querySelector('#reserve-btn');
    if (!area) return;
    btn.classList.add('hidden');
    area.classList.remove('hidden');
    area.innerHTML = `
      <form id="reserve-form" class="reserve-form">
        <p class="reserve-info">Preencha para reservar por 8 horas. Enviaremos o Pix por e-mail.</p>
        <label>Nome<input name="name" required autocomplete="name" /></label>
        <label>E-mail<input name="email" type="email" required autocomplete="email" /></label>
        <label>CPF <span class="opt">(opcional)</span><input name="cpf" inputmode="numeric" placeholder="000.000.000-00" /></label>
        <div class="reserve-actions">
          <button type="button" class="btn-ghost" id="reserve-cancel">Cancelar</button>
          <button type="submit" class="btn-reserve">Confirmar reserva</button>
        </div>
        <p id="reserve-error" class="reserve-error hidden"></p>
      </form>`;

    area.querySelector('#reserve-cancel').addEventListener('click', () => {
      area.classList.add('hidden');
      btn.classList.remove('hidden');
    });

    area.querySelector('#reserve-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const err = area.querySelector('#reserve-error');
      err.classList.add('hidden');
      const submitBtn = f.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Reservando…';
      try {
        const data = { name: f.name.value.trim(), email: f.email.value.trim(), cpf: f.cpf.value.trim() || undefined };
        const r = await API.reserve(ad.id, data);
        showPix(area, r);
      } catch (ex) {
        err.textContent = ex.message || 'Não foi possível reservar.';
        err.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Confirmar reserva';
      }
    });
  }

  function showPix(area, r) {
    const emailed = r.emailed ? 'Também enviamos o Pix para o seu e-mail. ' : '';
    area.innerHTML = `
      <div class="pix-result">
        <p class="pix-ok">✅ Reserva confirmada${r.priceFormatted ? ` — ${esc(r.priceFormatted)}` : ''}</p>
        <p class="reserve-info">${emailed}Pague com o Pix abaixo. Válido até ${esc(fmtDateTime(r.expiresAt))}.</p>
        ${r.pixQr ? `<img class="pix-qr" src="${esc(r.pixQr)}" alt="QR Code Pix" />` : ''}
        <label class="pix-label">Pix copia e cola</label>
        <textarea class="pix-code" readonly rows="3">${esc(r.pixCode)}</textarea>
        <button type="button" class="btn-reserve" id="pix-copy">Copiar código Pix</button>
      </div>`;
    const copyBtn = area.querySelector('#pix-copy');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(r.pixCode);
        copyBtn.textContent = 'Copiado!';
        setTimeout(() => (copyBtn.textContent = 'Copiar código Pix'), 1800);
      } catch {
        const ta = area.querySelector('.pix-code');
        ta.select();
        document.execCommand('copy');
        copyBtn.textContent = 'Copiado!';
      }
    });
  }

  function closeModal() {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  // ---- Eventos ----
  searchInput.addEventListener(
    'input',
    debounce((e) => {
      state.search = e.target.value.trim();
      load();
    }, 300)
  );
  sortSelect.addEventListener('change', (e) => {
    state.sort = e.target.value;
    load();
  });
  chips.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    state.category = btn.dataset.cat;
    chips.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    load();
  });
  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (card) openDetail(card.dataset.id);
  });
  grid.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const card = e.target.closest('.card');
      if (card) openDetail(card.dataset.id);
    }
  });
  modal.addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-close')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
  });

  // ---- Inicializa ----
  loadCategories();
  load();
})();
