/**
 * Doctors - Specialists in France for LinfaTracker
 */
const Doctors = {
    render(containerId) {
        const container = document.getElementById(containerId);
        const doctors = ContentPTBR.doctors;
        const regions = [...new Set(doctors.map(d => d.region))].sort();

        container.innerHTML = `
            <h2 class="card-title mb-16">Especialistas na França</h2>

            <div class="card" style="background: var(--primary-light); border: 1px solid var(--primary);">
                <p style="font-size: 0.85rem; color: var(--primary-dark);">
                    <strong>Aviso:</strong> Esta lista é informativa e não constitui recomendação médica.
                    Verifique a disponibilidade e consulte seu médico antes de agendar consultas.
                    Para encontrar um especialista credenciado, consulte também a
                    <strong>Société Française de Lymphologie</strong>.
                </p>
            </div>

            <div class="filter-bar">
                <select id="doctor-region-filter" onchange="Doctors.filterByRegion()">
                    <option value="">Todas as regiões</option>
                    ${regions.map(r => `<option value="${r}">${r}</option>`).join('')}
                </select>
            </div>

            <div id="doctors-list">
                ${doctors.map(doc => this._renderDoctorCard(doc)).join('')}
            </div>

            <div class="card mt-16">
                <h3 class="card-title">Recursos para Encontrar Especialistas</h3>
                <p style="font-size: 0.9rem; margin-bottom: 8px;">
                    <strong>AKTL</strong> - Association des Kinésithérapeutes pour le Traitement des Atteintes Lympho-veineuses:
                    lista de fisioterapeutas especializados em drenagem linfática.
                </p>
                <p style="font-size: 0.9rem; margin-bottom: 8px;">
                    <strong>Ameli.fr</strong> - O site do seguro saúde francês permite buscar médicos por especialidade e região.
                </p>
                <p style="font-size: 0.9rem;">
                    <strong>Doctolib.fr</strong> - Plataforma de agendamento onde muitos especialistas vasculares estão cadastrados.
                </p>
            </div>
        `;
    },

    _renderDoctorCard(doc) {
        const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(doc.address)}`;

        return `
            <div class="doctor-card" data-region="${doc.region}">
                <div class="doctor-name">${doc.name}</div>
                <div class="doctor-specialty">${doc.specialty}</div>
                ${doc.hospital ? `<div class="doctor-info"><strong>Hospital:</strong> ${doc.hospital}</div>` : ''}
                <div class="doctor-info"><strong>Cidade:</strong> ${doc.city} (${doc.region})</div>
                <div class="doctor-info"><strong>Endereço:</strong> <a href="${mapsUrl}" target="_blank" rel="noopener">${doc.address} &#128205;</a></div>
                ${doc.phone ? `<div class="doctor-info"><strong>Telefone:</strong> ${doc.phone}</div>` : ''}
                ${doc.website ? `<div class="doctor-info"><strong>Site:</strong> <a href="${doc.website}" target="_blank" rel="noopener">${doc.website}</a></div>` : ''}
                ${doc.notes ? `<div class="doctor-info" style="margin-top: 8px; font-size: 0.85rem; color: var(--text-light); font-style: italic;">${doc.notes}</div>` : ''}
            </div>
        `;
    },

    filterByRegion() {
        const region = document.getElementById('doctor-region-filter').value;
        const cards = document.querySelectorAll('#doctors-list .doctor-card');

        cards.forEach(card => {
            if (!region || card.getAttribute('data-region') === region) {
                card.style.display = '';
            } else {
                card.style.display = 'none';
            }
        });
    }
};
