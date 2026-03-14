/**
 * DailyEntry - Daily tracking form for LinfaTracker
 */
const DailyEntry = {
    currentSwelling: 'nenhum',

    render(containerId) {
        const container = document.getElementById(containerId);
        const settings = StorageManager.getSettings() || StorageManager.DEFAULT_SETTINGS;
        const limbInfo = StorageManager.getLimbLabels(settings.affectedLimb);
        const today = new Date().toISOString().split('T')[0];

        container.innerHTML = `
            <h2 class="card-title mb-16">Registro Diário</h2>

            <div class="card">
                <div class="form-group">
                    <label for="entry-date">Data:</label>
                    <input type="date" id="entry-date" value="${today}" onchange="DailyEntry.onDateChange()">
                </div>
                <div id="existing-entry-notice" class="hidden" style="background: var(--primary-light); padding: 8px 12px; border-radius: var(--radius-sm); margin-bottom: 16px; font-size: 0.9rem;">
                    Editando registro existente para esta data.
                </div>
            </div>

            <div class="card">
                <div class="card-title">Medições - ${limbInfo.name}</div>
                <p style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 16px;">
                    Meça a circunferência em centímetros em cada ponto indicado.
                </p>
                ${limbInfo.points.map((point, i) => `
                    <div class="form-group">
                        <label for="measure-${i}">Ponto ${i + 1}: ${point}</label>
                        <input type="number" id="measure-${i}" step="0.1" min="0" max="100" placeholder="cm" inputmode="decimal">
                    </div>
                `).join('')}
            </div>

            <div class="card">
                <div class="card-title">Nível de Dor</div>
                <div class="range-group">
                    <span style="font-size: 0.8rem;">0</span>
                    <input type="range" id="pain-level" min="0" max="10" value="0" oninput="DailyEntry.updatePainDisplay()">
                    <span style="font-size: 0.8rem;">10</span>
                    <span id="pain-display" class="range-value pain-low">0</span>
                </div>
            </div>

            <div class="card">
                <div class="card-title">Nível de Inchaço</div>
                <div class="radio-cards">
                    <div class="radio-card selected" onclick="DailyEntry.selectSwelling('nenhum', this)">
                        <span style="font-size: 1.5rem;">&#128994;</span>
                        <span class="radio-label">Nenhum</span>
                    </div>
                    <div class="radio-card" onclick="DailyEntry.selectSwelling('leve', this)">
                        <span style="font-size: 1.5rem;">&#128993;</span>
                        <span class="radio-label">Leve</span>
                    </div>
                    <div class="radio-card" onclick="DailyEntry.selectSwelling('moderado', this)">
                        <span style="font-size: 1.5rem;">&#128992;</span>
                        <span class="radio-label">Moderado</span>
                    </div>
                    <div class="radio-card" onclick="DailyEntry.selectSwelling('severo', this)">
                        <span style="font-size: 1.5rem;">&#128308;</span>
                        <span class="radio-label">Severo</span>
                    </div>
                </div>
            </div>

            <div class="card">
                <div class="card-title">Atividades Realizadas</div>
                <div class="check-group">
                    <label class="check-item">
                        <input type="checkbox" id="act-compression"> Malha compressiva
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="act-drainage"> Drenagem linfática
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="act-exercises"> Exercícios
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="act-skincare"> Cuidados com a pele
                    </label>
                </div>
            </div>

            <div class="card">
                <div class="card-title">Sintomas</div>
                <div class="check-group">
                    <label class="check-item">
                        <input type="checkbox" id="sym-redness"> Vermelhidão
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="sym-warmth"> Calor local
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="sym-hardness"> Endurecimento
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="sym-heaviness"> Sensação de peso
                    </label>
                    <label class="check-item">
                        <input type="checkbox" id="sym-tingling"> Formigamento
                    </label>
                </div>
            </div>

            <div class="card">
                <div class="card-title">Ingestão de Água</div>
                <div class="quantity-control">
                    <button class="btn-round" onclick="DailyEntry.adjustWater(-0.25)">-</button>
                    <div>
                        <span id="water-value" class="quantity-value">0.00</span>
                        <span class="quantity-unit">litros</span>
                    </div>
                    <button class="btn-round" onclick="DailyEntry.adjustWater(0.25)">+</button>
                </div>
            </div>

            <div class="card">
                <div class="form-group">
                    <label for="entry-weight">Peso (kg):</label>
                    <input type="number" id="entry-weight" step="0.1" min="20" max="300" placeholder="kg" inputmode="decimal">
                </div>
            </div>

            <div class="card">
                <div class="form-group">
                    <label for="entry-notes">Observações:</label>
                    <textarea id="entry-notes" placeholder="Anotações sobre como se sentiu, atividades do dia, etc."></textarea>
                </div>
            </div>

            <div class="btn-group" style="margin-bottom: 20px;">
                <button class="btn btn-primary btn-full" onclick="DailyEntry.save()">Salvar Registro</button>
                <button class="btn btn-secondary btn-full" onclick="DailyEntry.clear()">Limpar Formulário</button>
            </div>
        `;

        this.waterValue = 0;
        this.currentSwelling = 'nenhum';
        this.editingId = null;

        // Check if entry exists for today
        this.onDateChange();
    },

    onDateChange() {
        const date = document.getElementById('entry-date').value;
        const existing = StorageManager.getEntryByDate(date);
        const notice = document.getElementById('existing-entry-notice');

        if (existing) {
            notice.classList.remove('hidden');
            this.loadEntry(existing);
        } else {
            notice.classList.add('hidden');
            this.editingId = null;
        }
    },

    loadEntry(entry) {
        this.editingId = entry.id;

        // Measurements
        if (entry.measurements) {
            entry.measurements.points.forEach((point, i) => {
                const el = document.getElementById(`measure-${i}`);
                if (el && point.value) el.value = point.value;
            });
        }

        // Pain
        const painSlider = document.getElementById('pain-level');
        if (painSlider) {
            painSlider.value = entry.painLevel || 0;
            this.updatePainDisplay();
        }

        // Swelling
        if (entry.swellingLevel) {
            this.currentSwelling = entry.swellingLevel;
            document.querySelectorAll('.radio-card').forEach(card => card.classList.remove('selected'));
            const swellingMap = { 'nenhum': 0, 'leve': 1, 'moderado': 2, 'severo': 3 };
            const idx = swellingMap[entry.swellingLevel];
            const cards = document.querySelectorAll('.radio-card');
            if (cards[idx]) cards[idx].classList.add('selected');
        }

        // Activities
        if (entry.activities) {
            document.getElementById('act-compression').checked = entry.activities.compressionGarment || false;
            document.getElementById('act-drainage').checked = entry.activities.manualDrainage || false;
            document.getElementById('act-exercises').checked = entry.activities.exercises || false;
            document.getElementById('act-skincare').checked = entry.activities.skinCare || false;
        }

        // Symptoms
        if (entry.symptoms) {
            document.getElementById('sym-redness').checked = entry.symptoms.redness || false;
            document.getElementById('sym-warmth').checked = entry.symptoms.warmth || false;
            document.getElementById('sym-hardness').checked = entry.symptoms.hardness || false;
            document.getElementById('sym-heaviness').checked = entry.symptoms.heaviness || false;
            document.getElementById('sym-tingling').checked = entry.symptoms.tingling || false;
        }

        // Water
        this.waterValue = entry.waterIntake || 0;
        document.getElementById('water-value').textContent = this.waterValue.toFixed(2);

        // Weight
        if (entry.weight) document.getElementById('entry-weight').value = entry.weight;

        // Notes
        if (entry.notes) document.getElementById('entry-notes').value = entry.notes;
    },

    updatePainDisplay() {
        const value = parseInt(document.getElementById('pain-level').value);
        const display = document.getElementById('pain-display');
        display.textContent = value;
        display.className = 'range-value ' + (value <= 3 ? 'pain-low' : value <= 6 ? 'pain-medium' : 'pain-high');
    },

    selectSwelling(level, element) {
        this.currentSwelling = level;
        document.querySelectorAll('.radio-card').forEach(card => card.classList.remove('selected'));
        element.classList.add('selected');
    },

    adjustWater(amount) {
        this.waterValue = Math.max(0, (this.waterValue || 0) + amount);
        document.getElementById('water-value').textContent = this.waterValue.toFixed(2);
    },

    save() {
        const settings = StorageManager.getSettings() || StorageManager.DEFAULT_SETTINGS;
        const limbInfo = StorageManager.getLimbLabels(settings.affectedLimb);
        const date = document.getElementById('entry-date').value;

        if (!date) {
            App.showToast('Selecione uma data.', 'error');
            return;
        }

        const measurements = {
            limb: settings.affectedLimb,
            points: limbInfo.points.map((label, i) => ({
                label: label,
                value: parseFloat(document.getElementById(`measure-${i}`).value) || null
            }))
        };

        const hasAnyMeasurement = measurements.points.some(p => p.value !== null);
        if (!hasAnyMeasurement) {
            App.showToast('Preencha pelo menos uma medição.', 'error');
            return;
        }

        const entry = {
            id: this.editingId || StorageManager.generateId(),
            date: date,
            measurements: measurements,
            painLevel: parseInt(document.getElementById('pain-level').value) || 0,
            swellingLevel: this.currentSwelling,
            activities: {
                compressionGarment: document.getElementById('act-compression').checked,
                manualDrainage: document.getElementById('act-drainage').checked,
                exercises: document.getElementById('act-exercises').checked,
                skinCare: document.getElementById('act-skincare').checked
            },
            symptoms: {
                redness: document.getElementById('sym-redness').checked,
                warmth: document.getElementById('sym-warmth').checked,
                hardness: document.getElementById('sym-hardness').checked,
                heaviness: document.getElementById('sym-heaviness').checked,
                tingling: document.getElementById('sym-tingling').checked
            },
            waterIntake: this.waterValue,
            weight: parseFloat(document.getElementById('entry-weight').value) || null,
            notes: document.getElementById('entry-notes').value.trim()
        };

        if (StorageManager.saveEntry(entry)) {
            App.showToast('Registro salvo com sucesso!', 'success');
            AlertEngine.renderAlerts('alerts-container');
            this.editingId = entry.id;
            document.getElementById('existing-entry-notice').classList.remove('hidden');
        } else {
            App.showToast('Erro ao salvar. Verifique o armazenamento.', 'error');
        }
    },

    clear() {
        const settings = StorageManager.getSettings() || StorageManager.DEFAULT_SETTINGS;
        const limbInfo = StorageManager.getLimbLabels(settings.affectedLimb);

        limbInfo.points.forEach((_, i) => {
            document.getElementById(`measure-${i}`).value = '';
        });
        document.getElementById('pain-level').value = 0;
        this.updatePainDisplay();
        this.selectSwelling('nenhum', document.querySelectorAll('.radio-card')[0]);
        document.getElementById('act-compression').checked = false;
        document.getElementById('act-drainage').checked = false;
        document.getElementById('act-exercises').checked = false;
        document.getElementById('act-skincare').checked = false;
        document.getElementById('sym-redness').checked = false;
        document.getElementById('sym-warmth').checked = false;
        document.getElementById('sym-hardness').checked = false;
        document.getElementById('sym-heaviness').checked = false;
        document.getElementById('sym-tingling').checked = false;
        this.waterValue = 0;
        document.getElementById('water-value').textContent = '0.00';
        document.getElementById('entry-weight').value = '';
        document.getElementById('entry-notes').value = '';
        this.editingId = null;
        document.getElementById('existing-entry-notice').classList.add('hidden');
    },

    editEntry(id) {
        const entry = StorageManager.getEntries().find(e => e.id === id);
        if (entry) {
            document.getElementById('entry-date').value = entry.date;
            this.loadEntry(entry);
            App.navigate('registro');
            App.showToast('Editando registro de ' + AlertEngine._formatDate(entry.date), 'info');
        }
    }
};
