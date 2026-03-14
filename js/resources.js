/**
 * Resources - Treatment resources for LinfaTracker
 */
const Resources = {
    render(containerId) {
        const container = document.getElementById(containerId);
        const resources = ContentPTBR.resources;

        container.innerHTML = `
            <h2 class="card-title mb-16">Tratamentos e Recursos</h2>

            <div class="card" style="background: var(--primary-light); border: 1px solid var(--primary);">
                <p style="font-size: 0.85rem; color: var(--primary-dark);">
                    <strong>Importante:</strong> As informações abaixo são educativas e não substituem
                    orientação médica profissional. Sempre consulte seu médico antes de iniciar
                    ou modificar qualquer tratamento.
                </p>
            </div>

            ${resources.map(resource => `
                <div class="resource-section">
                    <h3>${resource.title}</h3>
                    <div class="resource-content">${this._formatContent(resource.content)}</div>
                    ${resource.links && resource.links.length > 0 ? `
                        <div style="margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border);">
                            <strong style="font-size: 0.85rem;">Fontes e links:</strong>
                            <ul style="margin-top: 4px;">
                                ${resource.links.map(link => `
                                    <li><a href="${link.url}" target="_blank" rel="noopener">${link.text}</a></li>
                                `).join('')}
                            </ul>
                        </div>
                    ` : ''}
                </div>
            `).join('')}
        `;
    },

    _formatContent(text) {
        // Convert markdown-like formatting to HTML
        let html = text
            // Bold
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            // Bullet points
            .replace(/^• (.+)$/gm, '<li>$1</li>')
            // Checkmarks
            .replace(/^✓ (.+)$/gm, '<li style="list-style-type: none;">&#9989; $1</li>')
            // Numbered items
            .replace(/^(\d+)\. (.+)$/gm, '<li>$2</li>')
            // Double newlines to paragraphs
            .replace(/\n\n/g, '</p><p>')
            // Single newlines within list context
            .replace(/\n/g, '<br>');

        // Wrap list items in ul
        html = html.replace(/(<li>[\s\S]*?<\/li>)/g, function(match) {
            return match;
        });

        // Clean up br tags around list items
        html = html.replace(/<br><li>/g, '<li>');
        html = html.replace(/<\/li><br>/g, '</li>');

        return `<p>${html}</p>`;
    }
};
