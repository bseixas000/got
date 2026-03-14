/**
 * Tips - Tips and information section for LinfaTracker
 */
const Tips = {
    render(containerId) {
        const container = document.getElementById(containerId);
        const tips = ContentPTBR.tips;
        const categories = [...new Set(tips.map(t => t.category))];

        // Tip of the day
        const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24)) % tips.length;
        const todayTip = tips[dayIndex];

        container.innerHTML = `
            <h2 class="card-title mb-16">Dicas e Informações</h2>

            <div class="tip-of-day">
                <div class="tod-label">Dica do Dia</div>
                <div class="tod-title">${todayTip.title}</div>
                <div class="tod-content">${todayTip.content}</div>
            </div>

            <div class="search-bar">
                <input type="text" id="tips-search" placeholder="Buscar dicas..." oninput="Tips.filter()">
            </div>

            <div id="tips-list">
                ${categories.map(cat => {
                    const catTips = tips.filter(t => t.category === cat);
                    return `
                        <div class="accordion-item" data-category="${cat}">
                            <div class="accordion-header" onclick="Tips.toggleAccordion(this)">
                                <span>${cat} (${catTips.length})</span>
                                <span class="arrow">&#9654;</span>
                            </div>
                            <div class="accordion-body">
                                ${catTips.map(tip => `
                                    <div class="tip-card" data-search="${(tip.title + ' ' + tip.content).toLowerCase()}">
                                        <div class="tip-title">${tip.title}</div>
                                        <div class="tip-content">${tip.content}</div>
                                        <div class="tip-source">
                                            Fonte: <a href="${tip.sourceUrl}" target="_blank" rel="noopener">${tip.source}</a>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    },

    toggleAccordion(header) {
        const item = header.parentElement;
        item.classList.toggle('open');
    },

    filter() {
        const query = document.getElementById('tips-search').value.toLowerCase().trim();
        const items = document.querySelectorAll('#tips-list .accordion-item');

        if (!query) {
            items.forEach(item => {
                item.style.display = '';
                item.querySelectorAll('.tip-card').forEach(card => card.style.display = '');
            });
            return;
        }

        items.forEach(item => {
            const cards = item.querySelectorAll('.tip-card');
            let hasVisible = false;

            cards.forEach(card => {
                const text = card.getAttribute('data-search');
                if (text.includes(query)) {
                    card.style.display = '';
                    hasVisible = true;
                } else {
                    card.style.display = 'none';
                }
            });

            if (hasVisible) {
                item.style.display = '';
                item.classList.add('open');
            } else {
                item.style.display = 'none';
            }
        });
    }
};
