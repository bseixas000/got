// Catalogo do cliente: lista, busca, filtra e mostra o detalhe dos anuncios.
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

  const esc = (s = '') =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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
    return `
      <article class="card" data-id="${esc(ad.id)}" tabindex="0">
        <div class="card-media">${cover}${ad.images.length > 1 ? `<span class="card-count">📷 ${ad.images.length}</span>` : ''}</div>
        <div class="card-body">
          <div class="card-price">${esc(ad.priceFormatted)}</div>
          <h3 class="card-title">${esc(ad.title)}</h3>
          <p class="card-desc">${esc((ad.description || '').slice(0, 90))}${(ad.description || '').length > 90 ? '…' : ''}</p>
          ${cat}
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

      const contact = ad.contact
        ? `<a class="btn-contact" href="${contactHref(ad.contact)}" target="_blank" rel="noopener">Falar com o vendedor</a>`
        : '';

      modalBody.innerHTML = `
        ${gallery}
        <div class="detail">
          <div class="detail-price">${esc(ad.priceFormatted)}</div>
          <h2 class="detail-title">${esc(ad.title)}</h2>
          ${ad.category ? `<span class="card-cat">${esc(ad.category)}</span>` : ''}
          <p class="detail-desc">${esc(ad.description || '').replace(/\n/g, '<br>')}</p>
          ${ad.contact ? `<p class="detail-contact">Contato: ${esc(ad.contact)}</p>` : ''}
          ${contact}
        </div>`;

      // Troca de imagem na galeria
      modalBody.querySelectorAll('.gallery-thumb').forEach((t) => {
        t.addEventListener('click', () => {
          modalBody.querySelector('#gal-main').src = t.dataset.src;
          modalBody.querySelectorAll('.gallery-thumb').forEach((x) => x.classList.remove('active'));
          t.classList.add('active');
        });
      });
    } catch (err) {
      modalBody.innerHTML = '<p class="loading">Anúncio indisponível.</p>';
    }
  }

  function contactHref(contact) {
    const c = String(contact);
    if (c.includes('@') && !c.includes(' ')) return 'mailto:' + c;
    const phone = c.replace(/[^\d]/g, '');
    if (phone.length >= 8) return 'https://wa.me/' + phone;
    return '#';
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
